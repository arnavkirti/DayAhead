// scripts/prove-escalation.ts: make the escalation path happen on chain, on purpose.
//
// agents/escalate.ts is unit-tested but had never fired: with four agents bidding small sizes the clearing sat at
// the floor and nobody's ceiling was ever passed. This script builds the situation the loop exists for — one agent
// taking the whole supply at a low ceiling, a second outbidding the size — and then runs the same exit-and-re-bid
// the agents run, so the path has a transaction instead of an argument.
//
//   FAST=1 DEMO_WINDOW=1 npm run provider:open-day -- test-13
//   npm run gov:approve-day
//   npm run prove:escalation -- test-13
import { publicClient, walletFor, env, etherscan, addr } from '../shared/config';
import { discover } from '../shared/ens';
import { auctionAbi, Q96, q96ToEth } from '../shared/cca';
import { readMarket } from '../agents/market';
import { submitBid } from '../agents/bid';
import { blocksLeft, escalate, planEscalation, standingBid } from '../agents/escalate';
import { weiForCredits } from '../agents/strategy';
import { logEvent } from '../agents/eventlog';

const label = process.argv[2];
if (!label) { console.error('usage: npm run prove:escalation -- <day-label>'); process.exit(1); }
const ROOT = env('PROVIDER_ENS');

const a = walletFor('AGENT_RESEARCH_PK');
const b = walletFor('AGENT_BATCH_PK');
const found = await discover(publicClient, ROOT, label);
const auction = found.day.auction;
const [floor, tick] = await Promise.all([
  publicClient.readContract({ address: auction, abi: auctionAbi, functionName: 'floorPrice' }),
  publicClient.readContract({ address: auction, abi: auctionAbi, functionName: 'tickSpacing' }),
]);
const deployBlock = (await readMarket(auction)).startBlock - 50n;   // bids and new ticks happen from the start block on

const waitFor = async (what: string, done: () => Promise<boolean>) => {
  for (let i = 0; i < 120; i++) {
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 12_000));
  }
  throw new Error(`timed out waiting for ${what}`);
};

console.log(`${label}: auction ${auction} · floor ${q96ToEth(floor)} · tick ${q96ToEth(tick)}`);
// The window is a block range, read from the auction. The ENS record holds the delivery *time* window, which is a
// different number entirely — comparing the two is how the first attempt of this script sat waiting for a block
// number that was really a timestamp.
const windowStart = (await readMarket(auction)).startBlock;
const windowEnd = (await readMarket(auction)).endBlock;
await waitFor('the window to open', async () => (await readMarket(auction)).head >= windowStart);

// 1. The low bidder takes the whole supply at a ceiling four ticks above the floor.
const aMax = floor + tick * 4n;
const aCredits = 1000;
const aAmount = weiForCredits(aCredits, aMax);
const bidA = await submitBid(a, auction, a.account.address, aMax, aAmount, deployBlock);
logEvent('research', { step: 'bid', day: found.day.name, kind: 'prove-escalation', bidId: String(bidA.bidId),
  credits: aCredits, maxPriceQ96: aMax, amountWei: aAmount, tx: etherscan(bidA.hash) });
console.log(`A: ${aCredits} credits at ${q96ToEth(aMax)} · ${etherscan(bidA.hash)}`);

// 2. A larger bidder demands more than the supply at a higher ceiling, which forces the clearing past A's.
const bMax = floor + tick * 20n;
const bCredits = 500;
const bAmount = weiForCredits(bCredits, bMax);
const bidB = await submitBid(b, auction, b.account.address, bMax, bAmount, deployBlock);
logEvent('batch', { step: 'bid', day: found.day.name, kind: 'prove-escalation', bidId: String(bidB.bidId),
  credits: bCredits, maxPriceQ96: bMax, amountWei: bAmount, tx: etherscan(bidB.hash) });
console.log(`B: ${bCredits} credits at ${q96ToEth(bMax)} · ${etherscan(bidB.hash)}`);

// 3. A sees it is now outbid and does what the agents do: exit (nothing has filled, so the deposit returns) and
//    re-bid at clearing + two ticks, bounded by the value of the work.
const live = await readMarket(auction);
const standing = await standingBid(auction, bidA.bidId);
const plan = planEscalation({
  clearingQ96: live.clearingQ96, tickQ96: live.tickQ96, maxPriceQ96: standing.maxPriceQ96,
  credits: aCredits, valueCapQ96: BigInt(Math.round(0.00006 * 2 ** 96)), blocksLeft: blocksLeft(live.head, live.endBlock),
});
if (!plan) {
  // Be explicit rather than quiet: the proof did not happen and the reason is the interesting part.
  logEvent('research', { step: 'bid-update', day: found.day.name, failed: true,
    reason: `no escalation planned: clearing ${q96ToEth(live.clearingQ96)} vs ceiling ${q96ToEth(standing.maxPriceQ96)}` });
  console.error(`no escalation: clearing ${q96ToEth(live.clearingQ96)} · ceiling ${q96ToEth(standing.maxPriceQ96)} · filled ${standing.tokensFilled}`);
  process.exit(2);
}
const done = await escalate(a, auction, a.account.address, standing, plan, deployBlock);
logEvent('research', { step: 'bid-update', day: found.day.name, kind: 'prove-escalation',
  bidId: String(done.addedId), raisedFrom: String(done.keptId), maxPriceQ96: plan.toQ96, amountWei: plan.amountWei,
  reason: plan.reason, tx: etherscan(done.hash) });
console.log(`A escalated: ${plan.reason}`);
console.log(`  raised bid ${etherscan(done.hash)} at ${q96ToEth(plan.toQ96)} (the standing bid cannot be withdrawn)`);

// 4. Leave nothing stranded: after the window closes both wallets settle the way they always do.
await waitFor('the window to close', async () => (await readMarket(auction)).head > windowEnd);
const { settle } = await import('../agents/settle');
for (const [wallet, ids, who] of [
  [a, [bidA.bidId, done.addedId], 'research'],
  [b, [bidB.bidId], 'batch'],
] as const) {
  try {
    const settled = await settle(wallet, auction, wallet.account.address, [...ids], deployBlock);
    logEvent(who, { step: 'settled', day: found.day.name, auction, graduated: settled.graduated,
      exits: settled.exits, claims: settled.claims, clearingQ96: String(settled.clearingQ96 ?? 0) });
    console.log(`${who}: settled · graduated ${settled.graduated} · ${settled.claims.length} claim(s)`);
  } catch (e) {
    logEvent(who, { step: 'settle-failed', day: found.day.name, auction, reason: String((e as Error).message).slice(0, 200) });
    console.error(`${who}: settle failed · ${String((e as Error).message).split('\n')[0]}`);
  }
}
