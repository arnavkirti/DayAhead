// shared/history.test.ts: the price anchor an agent prices against. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes, anchorFor, anchorLine, historyFor } from './history';
import { ethToQ96 } from './cca';
import type { LogEntry } from './panel';

const q = (eth: string) => String(ethToQ96(eth));
const log: LogEntry[] = [
  { t: 1, agent: 'research', step: 'bid', day: 'test-8.dayahead.eth', kind: 'daily-brief', credits: 185 },
  { t: 2, agent: 'research', step: 'settled', day: 'test-8.dayahead.eth', graduated: true, clearingQ96: q('0.000019196'),
    spentWei: '0', refundedWei: '0', exits: [{ bidId: '0', path: 'exitBid', tokensFilled: '185000000000000000000', currencyRefunded: '0' }] },
  { t: 3, agent: 'batch', step: 'bid', day: 'test-9.dayahead.eth', kind: 'archive-summaries', credits: 800 },
  { t: 4, agent: 'batch', step: 'settled', day: 'test-9.dayahead.eth', graduated: true, clearingQ96: q('0.000015'),
    spentWei: '0', refundedWei: '0', exits: [{ bidId: '1', path: 'exitPartiallyFilledBid', tokensFilled: '393634840871022613', currencyRefunded: '9595276381909545' }] },
];

test('outcomes: one row per day, oldest first, fills taken from the exit receipts', () => {
  const o = outcomes(log);
  assert.equal(o.length, 2);
  assert.equal(o[0].day, 'test-8.dayahead.eth');
  assert.equal(o[0].graduated, true);
  assert.ok(Math.abs(o[0].clearingEth - 0.000019196) < 1e-12);
  assert.equal(o[0].bids[0].filled, 185);
  assert.equal(o[1].bids[0].filledWei, '393634840871022613');   // dust survives exactly, as wei
  assert.ok(Math.abs(o[1].bids[0].refundedEth - 0.009595276381909545) < 1e-15);   // a double, not a ledger
});

test('anchorFor: averages recent clearings and counts how often this agent won', () => {
  const a = anchorFor(outcomes(log), 'research')!;
  assert.equal(a.days, 2);
  assert.ok(Math.abs(a.clearingEth - (0.000019196 + 0.000015) / 2) < 1e-12);
  assert.equal(a.wonRatio, 1);                               // research had one bid and it filled
});

test('anchorFor: no history means no anchor, which the prompt says out loud', () => {
  assert.equal(anchorFor(outcomes([]), 'research'), undefined);
  assert.match(anchorLine(undefined), /first delivery day/);
});

test('anchorLine: reads as a sentence with the trend and the win rate', () => {
  const line = anchorLine({ days: 3, clearingEth: 0.0000148, wonRatio: 0.667, trend: 'down' });
  assert.match(line, /averaged 1\.48e-5 ETH\/credit over the last 3 day\(s\)/);
  assert.match(line, /trend down/);
  assert.match(line, /filled 67% of the time/);
});

test('historyFor: one string, safe to log and to prompt with, even with no history', () => {
  assert.match(historyFor('research', log as never), /averaged 1\.71e-5/);
  assert.match(historyFor('batch', []), /first delivery day/);
});
