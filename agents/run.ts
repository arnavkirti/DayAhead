// agents/run.ts: one plain-wallet agent, end to end.  npx tsx --env-file=.env agents/run.ts research
import { readFileSync } from 'node:fs';
import { formatEther, parseEther } from 'viem';
import { publicClient, walletFor, walletWith, env, etherscan } from '../shared/config';
import { fleetKeyFor } from '../shared/fleet';
import { discover } from '../shared/ens';
import { readMarket } from './market';
import { decide, affordableCredits, raceRetryPrice, weiForCredits, type Profile } from './strategy';
import { ethToQ96, q96ToEth } from '../shared/cca';
import { historyFor } from '../shared/history';

// Kept back for the rest of the day's transactions: bid, exit, claim, redeem, each a few hundred thousand gas.
const GAS_RESERVE = parseEther('0.0025');
import { submitBid } from './bid';
import { blocksLeft, escalate, planEscalation, standingBid } from './escalate';
import { settle } from './settle';
import { redeem, payFromWallet } from './redeem';
import { sourceFor } from './source';
import { creditAbi } from '../shared/abis';
import { weiToCredits } from '../shared/credits';
import { logEvent, reason, readLog } from './eventlog';

const label = process.argv[2] ?? 'research';
const profile: Profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
// An original agent keeps its key in .env. A spawned one (fleet:spawn) has no .env entry — its key lives in the
// git-ignored fleet file, so the same command runs either kind of agent without changing how it is invoked.
const wallet = process.env[`AGENT_${label.toUpperCase()}_PK`]
  ? walletFor(`AGENT_${label.toUpperCase()}_PK`)
  : walletWith(fleetKeyFor(label) ?? (() => { throw new Error(`no key for ${label}: not in .env and not in .fleet-keys.json (spawn it first)`); })());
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
// Bids worth watching once they are on chain: an outbid one can be raised, and the log has to name the kind so the
// value cap for that workload still applies.
const watched: { id: bigint; kind: string; credits: number; maxPriceQ96: bigint }[] = [];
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
    watched.push({ id: bidId, kind: b.kind, credits: b.credits, maxPriceQ96: b.maxPriceQ96 });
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

// 2b. Watch what is left of the window and raise a ceiling that the market has passed.
//     An agent that can see it is losing and does nothing is choosing to lose; one that chases without a limit is
//     choosing to overpay. Both are bounded here: two raises, only what is spendable, and never above what the
//     workload is worth. A raise adds a bid rather than replacing one, because a CCA bid cannot be withdrawn while
//     the window is open (`exitBid` reverts `AuctionIsNotOver()`, 0x00175ba8) — so the first deposit stays locked
//     until settlement and the check on the balance is the one that keeps this honest.
const MAX_RAISES = 2;
let raises = 0;
try {
  while (raises < MAX_RAISES && watched.length > 0) {
    const live = await readMarket(day.auction);
    if (blocksLeft(live.head, live.endBlock) < 8n) break;
    let acted = false;
    for (const w of [...watched]) {
      const standing = await standingBid(day.auction, w.id);
      if (standing.exitedBlock !== 0n || standing.tokensFilled > 0n) continue;   // already out, or already filling
      const valueCapQ96 = ethToQ96(String(profile.workload.find((x) => x.kind === w.kind)?.valueEthPerRequest ?? 0));
      const plan2 = planEscalation({ clearingQ96: live.clearingQ96, tickQ96: live.tickQ96, maxPriceQ96: standing.maxPriceQ96,
        credits: w.credits, valueCapQ96, blocksLeft: blocksLeft(live.head, live.endBlock) });
      if (!plan2) continue;
      // The standing deposit is still locked: a raise has to be funded on top of it, not out of it.
      const spendableNow = (await publicClient.getBalance({ address: me })) - GAS_RESERVE;
      if (spendableNow < plan2.amountWei) {
        log({ step: 'bid-update', day: day.name, kind: w.kind, bidId: String(w.id), skipped: true,
          reason: `raising needs ${plan2.amountWei} wei on top of the standing deposit; ${spendableNow} is spendable` });
        continue;
      }
      try {
        const done = await escalate(wallet, day.auction, me, standing, plan2, deployBlock);
        // Both bids stay: the old one may still fill, so it keeps its place in the settle list.
        bidIds.push(done.addedId);
        watched.splice(watched.indexOf(w), 1, { id: done.addedId, kind: w.kind, credits: w.credits, maxPriceQ96: plan2.toQ96 });
        raises++;
        acted = true;
        log({ step: 'bid-update', day: day.name, kind: w.kind, bidId: String(done.addedId), raisedFrom: String(done.keptId),
          maxPriceQ96: plan2.toQ96, amountWei: plan2.amountWei, reason: plan2.reason, tx: etherscan(done.hash) });
      } catch (e) {
        log({ step: 'bid-update', day: day.name, kind: w.kind, bidId: String(w.id), failed: true, reason: reason(e) });
      }
    }
    if (!acted) await new Promise((r) => setTimeout(r, 36_000));   // three blocks, then look again
  }
} catch (e) {
  // Watching is an optimisation: if it fails, the standing bids still settle normally below.
  log({ step: 'bid-update', day: day.name, failed: true, reason: reason(e) });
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
