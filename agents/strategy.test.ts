// agents/strategy.test.ts: the guardrails, without a model or a network.  npm run test:guardrails
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEther } from 'viem';
import { planEscalation } from './escalate';
import { applyGuardrails, affordableCredits, raceRetryPrice, creditsForWei, weiForCredits, type Plan, type Profile, ladderBids } from './strategy';
import type { Market } from './market';
import { Q96, ethToQ96, roundDownToTick, roundUpToTick } from '../shared/cca';

const tick = Q96 / 10_000_000n;
const market: Market = {
  head: 100n, startBlock: 90n, endBlock: 200n,
  floorQ96: tick * 100n, tickQ96: tick, clearingQ96: tick * 100n,
  supply: 1_000n * 10n ** 18n, soldPct: 10, raisedWei: 0n, graduated: false,
};
const profile: Profile = {
  label: 'research', persona: 'test', walletCapEth: 0.02,
  workload: [
    { kind: 'daily-brief', requests: 300, deadline: 'in-window', valueEthPerRequest: 0.00006 },
    { kind: 'backfill', requests: 400, deadline: 'flexible', valueEthPerRequest: 0.00002 },
  ],
};
const plan = (bids: Plan['bids']): Plan => ({ bids, rationale: '' });

test('the value cap clamps the max price and the deposit is credits x that price', () => {
  const { bids } = applyGuardrails(profile, market, plan([
    { kind: 'daily-brief', credits: 100, maxPriceEth: 0.0005, expectedClearingEth: 0.000012 },
  ]));
  assert.equal(bids.length, 1);
  assert.equal(bids[0].maxPriceQ96, roundDownToTick(ethToQ96('0.00006'), tick)); // capped at value, on a tick
  assert.equal(bids[0].amountWei, weiForCredits(100, bids[0].maxPriceQ96)); // 100 credits at any clearing <= max
  assert.equal(bids[0].credits, 100);
});

test('a forecast below the max price does not change the deposit', () => {
  const low = applyGuardrails(profile, market, plan([{ kind: 'daily-brief', credits: 100, maxPriceEth: 0.00006, expectedClearingEth: 0.000011 }]));
  const high = applyGuardrails(profile, market, plan([{ kind: 'daily-brief', credits: 100, maxPriceEth: 0.00006, expectedClearingEth: 0.000055 }]));
  assert.equal(low.bids[0].amountWei, high.bids[0].amountWei);
  assert.notEqual(low.bids[0].expectedClearingEth, high.bids[0].expectedClearingEth);
  // and the deposit is the worst case, not the forecast: at 0.000011 these credits cost a fifth of it
  assert.ok(low.bids[0].amountWei > 4n * weiForCredits(100, ethToQ96('0.000011')));
});

test('credits are capped at the workload request count', () => {
  const { bids, guardrails } = applyGuardrails(profile, market, plan([
    { kind: 'backfill', credits: 10_000, maxPriceEth: 0.00002, expectedClearingEth: 0.000012 },
  ]));
  assert.equal(bids[0].credits, 400);
  assert.ok(guardrails.some((g) => g.includes('request count')));
});

test('a bid at or below the current clearing price is dropped, not clamped', () => {
  const { bids, dropped } = applyGuardrails(profile, market, plan([
    { kind: 'backfill', credits: 100, maxPriceEth: 0.00001, expectedClearingEth: 0.000012 },   // exactly at clearing
    { kind: 'backfill', credits: 100, maxPriceEth: 0.000005, expectedClearingEth: 0.000012 },  // below it
  ]));
  assert.equal(bids.length, 0);
  assert.equal(dropped.length, 2);
  assert.ok(dropped.every((d) => d.includes('priced out')));
});

test('budget scaling lowers the deposit and the credit count together', () => {
  // 300 x 0.00006 + 400 x 0.00002 = 0.026 ETH against a 0.02 cap.
  const { bids, guardrails } = applyGuardrails(profile, market, plan([
    { kind: 'daily-brief', credits: 300, maxPriceEth: 0.00006, expectedClearingEth: 0.000012 },
    { kind: 'backfill', credits: 400, maxPriceEth: 0.00002, expectedClearingEth: 0.000012 },
  ]));
  const cap = parseEther('0.02');
  const total = bids.reduce((t, b) => t + b.amountWei, 0n);
  assert.ok(total <= cap && total >= cap - 100n, `scaled total ${total} should be the cap ${cap}`);
  for (const b of bids) {
    // every credit the plan claims is a credit the deposit actually buys at its own max price
    assert.equal(BigInt(b.credits), BigInt(creditsForWei(b.amountWei, b.maxPriceQ96)));
  }
  assert.ok(bids[0].credits < 300);
  assert.ok(guardrails.some((g) => g.includes('scaled')));
});

test('an unknown workload is dropped with a reason', () => {
  const { bids, dropped } = applyGuardrails(profile, market, plan([
    { kind: 'haiku', credits: 10, maxPriceEth: 0.00002, expectedClearingEth: 0.000012 },
  ]));
  assert.equal(bids.length, 0);
  assert.deepEqual(dropped, ['haiku: unknown workload']);
});

test('affordableCredits: a bid above the balance is scaled to whole credits the wallet can pay for', () => {
  // test-7: research asked for 300 credits at 6e-5 ETH (0.018 ETH) holding 0.014999.
  const price = ethToQ96('0.00006');
  const afford = affordableCredits(300, price, parseEther('0.014999'));
  assert.equal(afford.scaled, true);
  assert.equal(afford.credits, 249);                                   // floor(0.014999 / 0.00006)
  assert.ok(afford.amountWei <= parseEther('0.014999'));               // never asks for more than it holds
  assert.ok(afford.amountWei > parseEther('0.0149'));                  // and does not leave money on the table
});

test('affordableCredits: a bid the balance covers is passed through untouched', () => {
  const price = ethToQ96('0.00001');
  const afford = affordableCredits(100, price, parseEther('0.01'));
  assert.equal(afford.scaled, false);
  assert.equal(afford.credits, 100);
  // the price was rounded down to a tick, so the deposit lands a wei under a clean 0.001 ETH: still exact
  assert.equal(afford.amountWei, weiForCredits(100, price));
  assert.ok(afford.amountWei <= parseEther('0.001'));
});

test('affordableCredits: dust that cannot buy a whole credit scales to zero, which the loop skips', () => {
  // Fractional credits are for redemption; a bid is still a whole credit, so dust has nothing to bid with.
  const afford = affordableCredits(10, ethToQ96('0.00006'), parseEther('0.00001'));
  assert.equal(afford.credits, 0);
  assert.equal(afford.scaled, true);
  assert.equal(afford.amountWei, 0n);
});

test('raceRetryPrice: bumps past the new clearing, and refuses to overpay', () => {
  const tick = Q96 / 10_000_000n;                       // 1e-7 ETH per credit, as the day is opened
  const clearing = ethToQ96('0.00001407');
  const bumped = raceRetryPrice(clearing, tick, ethToQ96('0.00002'));
  assert.ok(bumped !== undefined);
  assert.ok(bumped > clearing);                          // strictly above, which is what the auction demands
  assert.ok(bumped <= ethToQ96('0.00002'));              // and inside the workload's own value
});

test('raceRetryPrice: a clearing above the value cap yields no retry', () => {
  const tick = Q96 / 10_000_000n;
  assert.equal(raceRetryPrice(ethToQ96('0.000025'), tick, ethToQ96('0.00002')), undefined);
});

test('raceRetryPrice: a retry never lowers the ceiling that just failed', () => {
  const tick = Q96 / 10_000_000n;
  const chosen = ethToQ96('0.000016');          // what the agent decided
  const clearing = ethToQ96('0.000010');        // the clearing happened to sit at the floor
  const bumped = raceRetryPrice(clearing, tick, ethToQ96('0.00002'), chosen)!;
  // test-11 re-priced 1.6e-5 down to 1.02e-5 before this rule. Repeating it is no better: the unattended run
  // logged "retrying once at 1.2e-5 (was 1.2e-5)", a transaction sent to fail the same way twice.
  assert.ok(bumped > chosen, 'the retry must be strictly above the ceiling that failed');
  assert.equal(bumped, chosen + tick);
});

test('planEscalation: raises a bid only when the clearing has passed it', () => {
  const tick = Q96 / 10_000_000n;
  const cap = ethToQ96('0.00006');
  const inMoney = planEscalation({ clearingQ96: ethToQ96('0.00001'), tickQ96: tick, maxPriceQ96: ethToQ96('0.00002'),
    credits: 100, valueCapQ96: cap, blocksLeft: 40n });
  assert.equal(inMoney, undefined);                       // still winning: leave it alone
  const outbid = planEscalation({ clearingQ96: ethToQ96('0.000025'), tickQ96: tick, maxPriceQ96: ethToQ96('0.00002'),
    credits: 100, valueCapQ96: cap, blocksLeft: 40n })!;
  assert.ok(outbid.toQ96 > ethToQ96('0.000025'));         // strictly above the clearing
  assert.ok(outbid.toQ96 > ethToQ96('0.00002'));          // and above the ceiling that failed
  assert.ok(outbid.toQ96 <= cap);
  assert.match(outbid.reason, /outbid: clearing/);
});

test('planEscalation: never chases past the value of the work, and never in the last blocks', () => {
  const tick = Q96 / 10_000_000n;
  // clearing above what the workload is worth
  assert.equal(planEscalation({ clearingQ96: ethToQ96('0.00007'), tickQ96: tick, maxPriceQ96: ethToQ96('0.00002'),
    credits: 100, valueCapQ96: ethToQ96('0.00006'), blocksLeft: 40n }), undefined);
  // window closing: a raise here would spend a transaction to lose anyway
  assert.equal(planEscalation({ clearingQ96: ethToQ96('0.000025'), tickQ96: tick, maxPriceQ96: ethToQ96('0.00002'),
    credits: 100, valueCapQ96: ethToQ96('0.00006'), blocksLeft: 3n }), undefined);
});

test('raceRetryPrice: a retry is strictly above the price that just failed, or not at all', () => {
  const tick = Q96 / 10_000_000n;
  const cap = ethToQ96('0.00006');
  // clearing is back at the floor but our ceiling was 1.2e-5: the retry must beat it, not repeat it
  const r = raceRetryPrice(ethToQ96('0.00001'), tick, cap, ethToQ96('0.000012'))!;
  assert.ok(r > ethToQ96('0.000012'), 'retry must exceed the failed ceiling');
  // no room left: clearing + two ticks would exceed the value cap, so refuse rather than send a doomed transaction
  assert.equal(raceRetryPrice(ethToQ96('0.0000599'), tick, cap, ethToQ96('0.0000599')), undefined);
  // first bid (no ceiling yet) takes the clearing + two ticks
  assert.equal(raceRetryPrice(ethToQ96('0.00002'), tick, cap, 0n), roundUpToTick(ethToQ96('0.00002') + tick * 2n, tick));
});

test('ladderBids: splits credits across ticks without lowering the planned ceiling', () => {
  const tick = Q96 / 10_000_000n;
  const bid = { kind: 'daily-brief', credits: 300, maxPriceQ96: ethToQ96('0.00002'), maxPriceEth: 2e-5,
    expectedClearingEth: 1.5e-5, amountWei: weiForCredits(300, ethToQ96('0.00002')) };
  const rungs = ladderBids(bid, tick);
  assert.equal(rungs.length, 2);
  assert.equal(rungs[0].credits + rungs[1].credits, 300);
  assert.equal(rungs[0].maxPriceQ96, bid.maxPriceQ96);
  assert.equal(rungs[1].maxPriceQ96, bid.maxPriceQ96 + tick * 2n);
  assert.equal(rungs[0].amountWei, weiForCredits(rungs[0].credits, rungs[0].maxPriceQ96));
  assert.equal(ladderBids({ ...bid, credits: 1 }, tick).length, 1);
});
