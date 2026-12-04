// governance/governed-agent.ts: same agent loop, but every bid and spend goes through the BasicAccount.
//   npx tsx --env-file=.env governance/governed-agent.ts treasury          (normal run)
//   FAKE_AUCTION=0x... npx tsx --env-file=.env governance/governed-agent.ts treasury   (the rejection demo)
import { readFileSync } from 'node:fs';
import { encodeAbiParameters, formatEther, parseEther, parseEventLogs, parseAbiParameters, type Address } from 'viem';
import { publicClient, walletFor, env, etherscan } from '../shared/config';
import { discover } from '../shared/ens';
import { prevTickHint, auctionAbi, ethToQ96, q96ToEth } from '../shared/cca';
import { historyFor } from '../shared/history';
import { readMarket } from '../agents/market';
import { decide, affordableCredits, raceRetryPrice, weiForCredits, type Profile } from '../agents/strategy';
import { initializedTicks } from '../agents/bid';
import { settle } from '../agents/settle';
import { redeem } from '../agents/redeem';
import { sourceFor } from '../agents/source';
import { creditAbi } from '../shared/abis';
import { weiToCredits } from '../shared/credits';
import { logEvent, reason, readLog } from '../agents/eventlog';
import { agentCall, account, SUBMIT_BID, SPEND } from './blox';

// Kept back for the day's remaining transactions: bid, exit, claim, redeem.
const GAS_RESERVE = parseEther('0.0025');

const label = process.argv[2] ?? 'treasury';
const profile: Profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
const acct = account();
const log = (e: Record<string, unknown>) => logEvent(label, e);
const { day, gateway } = await discover(publicClient, env('PROVIDER_ENS'));
const target = (process.env.FAKE_AUCTION || day.auction) as Address; // the injected address, in the demo
log({ step: 'discovered', day: day.name, auction: day.auction, governed: acct, target });

// The rejection demo bids into a lookalike auction, so the window it must respect is that auction's, not the
// real day's: gating on the real day made the demo fail with AuctionNotStarted (test-6) and then refuse to run
// at all once the real day ended.
let m = await readMarket(target);
while (m.head < m.startBlock) { await new Promise((r) => setTimeout(r, 12_000)); m = await readMarket(target); }
if (m.head >= m.endBlock) throw new Error(`${target} ended at block ${m.endBlock}; open a fresh lookalike first`);
const anchor = historyFor(label, readLog());
const { plan, bids, dropped, guardrails } = await decide(profile, m, anchor);
log({ step: 'decided', day: day.name, auction: day.auction, rationale: plan.rationale, bids, asked: plan.bids, dropped, guardrails, history: anchor });

const deployBlock = m.startBlock;
// The hint must come from the auction the bid is actually sent to. Using the real day's ticks for a lookalike
// target produced TickPreviousPriceInvalid() in test-6, and hid the guard's own rejection behind it.
const targetStart = target.toLowerCase() === (day.auction as string).toLowerCase()
  ? deployBlock
  : (await publicClient.readContract({ address: target, abi: auctionAbi, functionName: 'startBlock' }) as bigint);
const bidIds: bigint[] = [];
for (const b of bids) {
  // Same wallet cap as the plain agents: the account's balance is the constraint, the profile only a preference.
  const spendable = (await publicClient.getBalance({ address: acct })) - GAS_RESERVE;
  const afford = affordableCredits(b.credits, b.maxPriceQ96, spendable);
  if (afford.credits < 1) {
    log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei, via: 'BasicAccount',
      reason: `cannot afford at ${q96ToEth(b.maxPriceQ96)}: spendable ${formatEther(spendable)} ETH buys 0 credits (needs ${formatEther(b.amountWei)} ETH)` });
    continue;
  }
  if (afford.scaled) {
    log({ step: 'guardrail', day: day.name, kind: b.kind, credits: afford.credits, via: 'BasicAccount',
      note: `${b.credits} credits for ${formatEther(b.amountWei)} ETH -> ${afford.credits} (wallet cap: ${formatEther(spendable)} ETH spendable)` });
    b.credits = afford.credits;
    b.amountWei = afford.amountWei;
  }
  const hint = prevTickHint(await initializedTicks(target, targetStart), b.maxPriceQ96);
  const params = encodeAbiParameters(parseAbiParameters('uint256, uint128, address, uint256, bytes'), [b.maxPriceQ96, b.amountWei, acct, hint, '0x']);
  // The market moves between the decision and the send: re-read the clearing price and skip a bid that is no
  // longer above it rather than send a transaction that must revert (test-6's treasury hit BidMustBeAboveClearingPrice).
  const live = await readMarket(day.auction);
  if (b.maxPriceQ96 <= live.clearingQ96) {
    log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei, via: 'BasicAccount',
      reason: `priced out at submit: live clearing ${q96ToEth(live.clearingQ96)} >= max ${q96ToEth(b.maxPriceQ96)}` });
    continue;
  }
  let sent: { hash?: `0x${string}`; transactionHash?: `0x${string}` } | undefined;
  try {
    const res = await agentCall(target, SUBMIT_BID, params, b.amountWei, 'CCA_BID',
      { simulationMode: process.env.FORCE_ONCHAIN === '1' ? 'skip' : 'strict' });
    sent = res;
    const rcpt = await res.wait();
    const [ev] = parseEventLogs({ abi: auctionAbi, logs: rcpt.logs, eventName: 'BidSubmitted' });
    // No event means no bid, whatever the receipts said: logging a `bid` with a null id is how test-6 recorded
    // two failed transactions as filled positions.
    if (!ev) throw new Error(`no BidSubmitted event in ${rcpt.transactionHash}: the bid did not land`);
    bidIds.push(ev.args.id!);
    log({ step: 'bid', day: day.name, kind: b.kind, bidId: ev?.args.id, credits: b.credits, maxPriceQ96: b.maxPriceQ96,
      amountWei: b.amountWei, owner: acct, via: 'BasicAccount', tx: etherscan(rcpt.transactionHash) });
  } catch (e) {
    // One retry when the clearing moved under the bid: the auction demands a price strictly above it, and another
    // agent's bid can land between our read and our transaction. Never above what this workload is worth.
    const why = reason(e);
    if (/0x5f259e52|BidMustBeAboveClearingPrice/.test(why) && !b.retried) {
      const live2 = await readMarket(target);
      const cap = ethToQ96(String(profile.workload.find((w) => w.kind === b.kind)?.valueEthPerRequest ?? 0));
      const bumped = raceRetryPrice(live2.clearingQ96, live2.tickQ96, cap, b.maxPriceQ96);
      if (bumped !== undefined) {
        log({ step: 'guardrail', day: day.name, kind: b.kind, via: 'BasicAccount',
          note: `clearing moved under the bid; retrying once at ${q96ToEth(bumped)} (was ${q96ToEth(b.maxPriceQ96)})` });
        bids.splice(bids.indexOf(b) + 1, 0, { ...b, maxPriceQ96: bumped, amountWei: weiForCredits(b.credits, bumped), retried: true } as typeof b);
      } else {
        log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei, via: 'BasicAccount',
          target, reason: `${why} · clearing ran past the value cap, not chasing it`, tx: sent ? etherscan((sent.transactionHash ?? sent.hash)!) : undefined });
      }
      continue;
    }
    // The rejection demo lands here: the outer transaction is mined, the call inside the account reverted.
    log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei, via: 'BasicAccount',
      target, reason: why, tx: sent ? etherscan((sent.transactionHash ?? sent.hash)!) : undefined });
  }
}
if (process.env.FAKE_AUCTION) { log({ step: 'rejection-demo', target, bids: bids.length }); process.exit(0); }
if (bidIds.length === 0) {
  log({ step: 'settled', day: day.name, auction: day.auction, graduated: false, note: 'no bid reached the chain', exits: [], claims: [], spentWei: '0', refundedWei: '0', clearingQ96: '0' });
  process.exit(0);
}

// Exit and claim can be sent by anyone; credits and refunds go to the bid owner (the account).
const helper = walletFor('BROADCASTER_PK');
let settled: Awaited<ReturnType<typeof settle>>;
try { settled = await settle(helper, day.auction, acct, bidIds, deployBlock); }
catch (e) {
  log({ step: 'settle-failed', day: day.name, auction: day.auction, bidIds, reason: reason(e) });
  throw e;
}
log({ step: 'settled', day: day.name, auction: day.auction, ...settled });
if (settled.graduated) {
  const kind = profile.workload[0].kind;
  // Never spend more than the account holds: a fully outbid bidder has nothing, a partial fill can be dust, and
  // the gateway charges fractional credits, so the balance itself is a valid amount.
  const balance = await publicClient.readContract({ address: day.credit, abi: creditAbi, functionName: 'balanceOf', args: [acct] }) as bigint;
  if (balance === 0n) { log({ step: 'redeem-skipped', day: day.name, kind, reason: 'no credits after the auction' }); process.exit(0); }
  try {
    const receipt = await redeem(gateway, acct, { prompt: `${kind}: draft a two-line risk note`, credits: weiToCredits(balance < 10n ** 18n ? balance : 10n ** 18n), source: sourceFor(kind) },
      async (p) => {
        const params = encodeAbiParameters(parseAbiParameters('address, uint256, bytes32'), [p.credit, p.amount, p.jobId]);
        return (await (await agentCall(p.redeemer, SPEND, params, 0n, 'CREDIT_SPEND')).wait()).transactionHash;
      });
    log({ step: 'redeemed', day: day.name, ...receipt, via: 'BasicAccount' });
  } catch (e) {
    // The governed spend is the leg that had no line in test-5: if it fails, say which call and why.
    log({ step: 'redeem-failed', day: day.name, kind, via: 'BasicAccount', reason: reason(e) });
    throw e;
  }
}
