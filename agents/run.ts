// agents/run.ts: one plain-wallet agent, end to end.  npx tsx --env-file=.env agents/run.ts research
import { readFileSync } from 'node:fs';
import { formatEther, parseEther } from 'viem';
import { publicClient, walletFor, env, etherscan } from '../shared/config';
import { discover } from '../shared/ens';
import { readMarket } from './market';
import { decide, affordableCredits, raceRetryPrice, weiForCredits, type Profile } from './strategy';
import { ethToQ96, q96ToEth } from '../shared/cca';
import { historyFor } from '../shared/history';

// Kept back for the rest of the day's transactions: bid, exit, claim, redeem, each a few hundred thousand gas.
const GAS_RESERVE = parseEther('0.0025');
import { submitBid } from './bid';
import { settle } from './settle';
import { redeem, payFromWallet } from './redeem';
import { sourceFor } from './source';
import { creditAbi } from '../shared/abis';
import { weiToCredits } from '../shared/credits';
import { logEvent, reason, readLog } from './eventlog';

const label = process.argv[2] ?? 'research';
const profile: Profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
const wallet = walletFor(`AGENT_${label.toUpperCase()}_PK`);
const me = wallet.account.address;
const log = (e: Record<string, unknown>) => logEvent(label, e);

// 1. Discover tomorrow's auction from the provider's name, and nothing else.
const { day, gateway } = await discover(publicClient, env('PROVIDER_ENS'));
log({ step: 'discovered', day: day.name, auction: day.auction });

// 2. Wait for the auction to open, then decide and bid.
let m = await readMarket(day.auction);
while (m.head < m.startBlock) { await new Promise((r) => setTimeout(r, 12_000)); m = await readMarket(day.auction); }
if (m.head >= m.endBlock) throw new Error(`${day.name} ended at block ${m.endBlock}; open a new day first`);
// The LLM can return malformed JSON; zod rejects it. Retry up to 3 times with a fresh market read.
let decision: Awaited<ReturnType<typeof decide>> | undefined;
// The price anchor: what previous days cleared at, and how often this agent's bids were filled. Named `anchor`
// rather than `history`, which is a DOM global the typechecker used to accept for it (see tsconfig lib).
const anchor = historyFor(label, readLog());
for (let i = 0; i < 3 && !decision; i++) {
  try { decision = await decide(profile, m, anchor); } catch (e) { log({ step: 'decide-failed', reason: reason(e) }); m = await readMarket(day.auction); }
}
if (!decision) throw new Error('no valid plan after 3 tries');
const { plan, bids, dropped, guardrails } = decision;
log({ step: 'decided', day: day.name, auction: day.auction, rationale: plan.rationale, bids, asked: plan.bids, dropped, guardrails, history: anchor });

const deployBlock = m.startBlock; // bids, new ticks and checkpoints only happen from startBlock on
const bidIds: bigint[] = [];
// walletCapEth is a preference in the profile; the balance is the constraint. `test-7`'s research decided a
// 0.018 ETH bid holding 0.015, and the send reverted before it left the wallet. Every bid is now measured
// against what is actually spendable, and scaled down to whole credits the balance can cover.
let spendable = (await publicClient.getBalance({ address: me })) - GAS_RESERVE;
for (const b of bids) {
  // The market moves between the decision and the send. Re-read the clearing price and skip a bid that is no
  // longer above it instead of sending a transaction that must revert (test-6's treasury hit exactly this).
  const live = await readMarket(day.auction);
  if (b.maxPriceQ96 <= live.clearingQ96) {
    log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei,
      reason: `priced out at submit: live clearing ${q96ToEth(live.clearingQ96)} >= max ${q96ToEth(b.maxPriceQ96)}` });
    continue;
  }
  const afford = affordableCredits(b.credits, b.maxPriceQ96, spendable);
  if (afford.credits < 1) {
    log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei,
      reason: `cannot afford at ${q96ToEth(b.maxPriceQ96)}: spendable ${formatEther(spendable)} ETH buys 0 credits (needs ${formatEther(b.amountWei)} ETH)` });
    continue;
  }
  if (afford.scaled) {
    log({ step: 'guardrail', day: day.name, kind: b.kind, credits: afford.credits,
      note: `${b.credits} credits for ${formatEther(b.amountWei)} ETH -> ${afford.credits} (wallet cap: ${formatEther(spendable)} ETH spendable)` });
    b.credits = afford.credits;
    b.amountWei = afford.amountWei;
  }
  spendable -= b.amountWei;
  try {
    const { bidId, hash } = await submitBid(wallet, day.auction, me, b.maxPriceQ96, b.amountWei, deployBlock);
    bidIds.push(bidId);
    log({ step: 'bid', day: day.name, kind: b.kind, bidId, credits: b.credits, maxPriceQ96: b.maxPriceQ96, amountWei: b.amountWei, tx: etherscan(hash) });
  } catch (e) {
    // test-1 was a whole day of decisions that never reached the chain and wrote nothing at all. Never again.
    const why = reason(e);
    // One retry when another bid moved the clearing past ours in the block between our read and the send; the
    // auction demands a price strictly above clearing. Never above what the workload is worth.
    if (/0x5f259e52|BidMustBeAboveClearingPrice/.test(why) && !b.retried) {
      const live2 = await readMarket(day.auction);
      const cap = ethToQ96(String(profile.workload.find((w) => w.kind === b.kind)?.valueEthPerRequest ?? 0));
      const bumped = raceRetryPrice(live2.clearingQ96, live2.tickQ96, cap, b.maxPriceQ96);
      if (bumped !== undefined) {
        log({ step: 'guardrail', day: day.name, kind: b.kind,
          note: `clearing moved under the bid; retrying once at ${q96ToEth(bumped)} (was ${q96ToEth(b.maxPriceQ96)})` });
        bids.splice(bids.indexOf(b) + 1, 0, { ...b, maxPriceQ96: bumped, amountWei: weiForCredits(b.credits, bumped), retried: true });
      } else {
        log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei,
          reason: `${why} · clearing ran past the value cap, not chasing it` });
      }
      continue;
    }
    log({ step: 'bid-skipped', day: day.name, kind: b.kind, credits: b.credits, amountWei: b.amountWei, reason: why });
  }
}
if (bidIds.length === 0) {
  log({ step: 'settled', day: day.name, auction: day.auction, graduated: false, note: 'no bid reached the chain', exits: [], claims: [], spentWei: '0', refundedWei: '0', clearingQ96: '0' });
  process.exit(0);
}

// 3. Settle and claim, then spend one credit on a real job.
let settled: Awaited<ReturnType<typeof settle>>;
try { settled = await settle(wallet, day.auction, me, bidIds, deployBlock); }
catch (e) {
  // A settlement that throws used to leave nothing behind but a stack trace in one terminal.
  log({ step: 'settle-failed', day: day.name, auction: day.auction, bidIds, reason: reason(e) });
  throw e;
}
log({ step: 'settled', day: day.name, auction: day.auction, ...settled });
if (settled.graduated) {
  const kind = profile.workload[0].kind;
  // Never spend more than we hold: a fully outbid bidder has nothing, and a partial fill can be dust. The
  // gateway charges fractional credits, so the balance itself is a valid amount.
  const balance = await publicClient.readContract({ address: day.credit, abi: creditAbi, functionName: 'balanceOf', args: [me] }) as bigint;
  try {
    if (balance === 0n) { log({ step: 'redeem-skipped', day: day.name, kind, reason: 'no credits after the auction' }); process.exit(0); }
    const receipt = await redeem(gateway, me,
      { prompt: `${kind}: summarize these headlines in 80 words`, credits: weiToCredits(balance < 10n ** 18n ? balance : 10n ** 18n), source: sourceFor(kind) },
      payFromWallet(wallet));
    log({ step: 'redeemed', day: day.name, ...receipt });
  } catch (e) {
    // The credit may already be burned. Say so: test-5's treasury redeem left no line at all.
    log({ step: 'redeem-failed', day: day.name, kind, reason: reason(e) });
    throw e;
  }
}
