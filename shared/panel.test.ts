// shared/panel.test.ts: the console's numbers, asserted against log fixtures. npm test
import { guardDecisions } from './guardlog';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runs, totals, feed, describe, agentView, labelOf, q96ToEthNum, rejections, lastRejection, type LogEntry } from './panel';
import { ethToQ96 } from './cca';

const D = 'test-7.dayahead.eth';
const day: LogEntry[] = [
  { t: 1, agent: 'research', step: 'discovered', day: D, auction: '0x1111111111111111111111111111111111111111' },
  { t: 2, agent: 'research', step: 'decided', day: D, rationale: 'the brief is worth more than the backfill',
    asked: [{ kind: 'daily-brief', credits: 100, maxPriceEth: 0.00006, expectedClearingEth: 0.000012 }] },
  { t: 3, agent: 'research', step: 'bid', day: D, kind: 'daily-brief', credits: 100, maxPriceQ96: String(ethToQ96('0.00006')), amountWei: '2000000000000000', bidId: '3', tx: 'https://x/tx/0xaa' },
  { t: 4, agent: 'treasury', step: 'bid-skipped', day: D, kind: 'risk-notes', credits: 150, reason: 'priced out at submit: live clearing 0.00001407 >= max 0.0000133' },
  { t: 5, agent: 'research', step: 'settled', day: D, graduated: false, clearingQ96: String(ethToQ96('0.000015')),
    spentWei: '0', refundedWei: '2000000000000000',
    exits: [{ bidId: '3', path: 'exitBid', tokensFilled: '0', currencyRefunded: '2000000000000000', tx: 'https://x/tx/0xbb' }], claims: [] },
  { t: 6, agent: 'research', step: 'redeemed', day: D, verified: true, outputLen: 358, method: 'model', missing: 0, attempts: 1,
    output: 'thirty headlines in a row', txHash: '0xcc', amountWei: '1000000000000000000' },
  { t: 7, agent: 'treasury', step: 'rejection-demo', target: '0xa4abb83052efC3920CbED66a5ec253426cD7bF4D', bids: 1 },
];

test('runs: one row per day label, with bids, skips, refunds, claims and redeems split out', () => {
  const [r] = runs(day);
  assert.equal(r.label, 'test-7');
  assert.equal(r.name, D);
  assert.equal(r.auction, '0x1111111111111111111111111111111111111111');
  assert.equal(r.bids.length, 1);
  assert.equal(r.bids[0].credits, 100);
  assert.equal(r.bids[0].maxPriceEth, 0.00006);
  assert.equal(r.bids[0].amountEth, 0.002);
  assert.equal(r.skips.length, 1);
  assert.match(r.skips[0].reason, /priced out/);
  assert.equal(r.graduated, false);
  assert.equal(r.clearingEth, 0.000015);
  assert.equal(r.refundedEth, 0.002);           // full refund: the day did not graduate
  assert.equal(r.refunds.length, 1);
  assert.equal(r.refunds[0].path, 'exitBid');
  assert.equal(r.claims.length, 0);
  assert.equal(r.redeems.length, 1);
  assert.equal(r.redeems[0].verified, true);
});

test('runs: the forecast is the mean of what the model asked, kept beside what actually cleared', () => {
  const [r] = runs(day);
  assert.equal(r.forecastEth, 0.000012);      // the model expected 1.2e-5 …
  assert.equal(r.clearingEth, 0.000015);      // … and the auction cleared at 1.5e-5
});

test('runs: a day with no log lines does not appear, so the page cannot invent a run', () => {
  assert.deepEqual(runs([{ t: 1, agent: 'research', step: 'discovered' }]), []);
});

test('totals: sums what the log holds and counts rejections separately from bids', () => {
  const rs = runs(day);
  const t = totals(rs, day);
  assert.equal(t.days, 1);
  assert.equal(t.bids, 1);
  assert.equal(t.creditsBid, 100);
  assert.equal(t.committedEth, 0.002);
  assert.equal(t.refundedEth, 0.002);
  assert.equal(t.graduatedDays, 0);
  assert.equal(t.completions, 1);
  assert.equal(t.verifiedCompletions, 1);
  assert.equal(t.skipped, 1);
  assert.equal(t.rejections, 1);                 // a mined rejection is not a bid and not a skip
});

test('totals: graduated days count only where the log says graduated=true', () => {
  const log: LogEntry[] = [
    { t: 1, agent: 'batch', step: 'settled', day: 'test-5.dayahead.eth', graduated: true, spentWei: '17880000000000000', refundedWei: '0' },
    ...day,
  ];
  const rs = runs(log);
  assert.equal(rs.length, 2);
  const t = totals(rs, log);
  assert.equal(t.graduatedDays, 1);
  assert.equal(t.raisedEth, 0.01788);
});

test('describe: every step the log can hold has a line, and the numbers survive formatting', () => {
  assert.match(describe({ t: 0, agent: 'a', step: 'discovered', day: D, auction: '0x1111111111111111111111111111111111111111' }), /resolved test-7\.dayahead\.eth from ENS/);
  assert.match(describe({ t: 0, agent: 'a', step: 'bid', kind: 'daily-brief', credits: 300, maxPriceQ96: String(ethToQ96('0.00006')), amountWei: '18000000000000000', bidId: '0' }), /300 credits at 6\.00e-5/);
  assert.match(describe({ t: 0, agent: 'a', step: 'settled', graduated: false, clearingQ96: String(ethToQ96('0.000015')), refundedWei: '0', spentWei: '0' }), /graduated=false/);
  assert.match(describe({ t: 0, agent: 'a', step: 'redeemed', verified: true, amountWei: '393634840871022613', outputLen: 291, attempts: 2 }), /0\.393634840871022613 credits · verified=true · 291 chars · 2 attempts/);
  assert.match(describe({ t: 0, agent: 'a', step: 'rejection-demo', target: '0xa4abb83052efC3920CbED66a5ec253426cD7bF4D' }), /0xa4abb830…bF4D/);
  assert.match(describe({ t: 0, agent: 'a', step: 'guardrail', note: '300 credits for 0.018 ETH -> 100 (wallet cap)' }), /300 credits for 0\.018 ETH -> 100/);
  assert.equal(describe({ t: 0, agent: 'a', step: 'unknown-step', reason: 'why' }), 'why');   // never blank
});

test('feed: newest first and capped, carrying the tx link through', () => {
  const f = feed(day, 3);
  assert.equal(f.length, 3);
  assert.equal(f[0].t, 7);
  assert.equal(f[0].step, 'rejection-demo');
  assert.equal(f[2].step, 'settled');
  assert.equal(f[2].tx, 'https://x/tx/0xbb');
});

test('agentView: per-agent outcomes come from the same log, not from a second source', () => {
  const [research, treasury] = agentView(runs(day), day);
  assert.equal(research.agent, 'research');
  assert.equal(research.bids.length, 1);
  assert.equal(research.redeems.length, 1);
  assert.equal(research.lastRationale, 'the brief is worth more than the backfill');
  assert.equal(treasury.agent, 'treasury');
  assert.equal(treasury.bids.length, 0);
  assert.equal(treasury.skips.length, 1);
});

test('labelOf: day labels are the ENS label, and a lookalike keeps its own', () => {
  assert.equal(labelOf('test-7.dayahead.eth'), 'test-7');
  assert.equal(labelOf('fake-07.dayahead.eth'), 'fake-07');
  assert.equal(labelOf(undefined), undefined);
});

test('q96ToEthNum: round-trips a price through Q96 without losing the magnitude', () => {
  assert.equal(q96ToEthNum(String(ethToQ96('0.00006'))), 0.00006);
  assert.equal(q96ToEthNum(undefined), 0);
});

test('rejections: a mined refusal is found from the reason that carries its explorer link', () => {
  const log: LogEntry[] = [
    { t: 1, agent: 'treasury', step: 'rejection-demo', target: '0xa4abb83052efC3920CbED66a5ec253426cD7bF4D' },
    { t: 2, agent: 'treasury', step: 'bid-skipped', target: '0xa4abb83052efC3920CbED66a5ec253426cD7bF4D',
      reason: 'outer transaction reverted: https://sepolia.etherscan.io/tx/0xd5cda1639b' },
    { t: 3, agent: 'treasury', step: 'bid-skipped', reason: 'priced out at submit: live clearing 1.407e-5 >= max 1.33e-5' },
  ];
  const r = rejections(log);
  assert.equal(r.length, 1);                       // a simulation refusal and a priced-out skip are not mined rejections
  assert.equal(r[0].tx, 'https://sepolia.etherscan.io/tx/0xd5cda1639b');
  assert.equal(r[0].target, '0xa4abb83052efC3920CbED66a5ec253426cD7bF4D');
  assert.equal(lastRejection(log)?.tx, r[0].tx);
});

test('rejections: nothing mined means nothing shown', () => {
  assert.deepEqual(rejections([{ t: 1, agent: 'treasury', step: 'rejection-demo', target: '0xabc' }]), []);
  assert.equal(lastRejection([{ t: 1, agent: 'treasury', step: 'rejection-demo' }]), undefined);
});

test('guardDecisions: the two shapes of refusal are both refusals, and the trail keeps its order', () => {
  const log = [
    { t: 1, agent: 'treasury', step: 'bid', via: 'BasicAccount', tx: 'https://a/1' },
    { t: 2, agent: 'treasury', step: 'bid-skipped', via: 'BasicAccount', target: '0xaa', reason: 'outer transaction reverted: https://a/2' },
    { t: 3, agent: 'treasury', step: 'policy-probe', allowed: false, target: '0xaa', note: 'not whitelisted' },
    { t: 4, agent: 'treasury', step: 'policy-probe', allowed: true, target: '0xaa', tx: 'https://a/4' },
    { t: 5, agent: 'treasury', step: 'decided', rationale: 'thinking' },          // not a decision
  ] as any;
  const d = guardDecisions(log);
  assert.deepEqual(d.map((x) => x.verdict), ['allowed', 'refused', 'refused', 'allowed']);
  assert.equal(d[1].target, '0xaa');
  assert.match(d[1].note!, /reverted/);
});

test('describe: a resale reads as a trade, with the discount visible', () => {
  const line = describe({ t: 1, agent: 'research', step: 'resold', day: 'test-12.dayahead.eth', credits: 100,
    buyer: 'monitor', priceEth: 1.5e-5, clearingEth: 1.96e-5 } as any);
  assert.match(line, /resold 100 credits of test-12 to monitor at 1\.50e-5/);
  assert.match(line, /clearing 1\.96e-5/);
});
