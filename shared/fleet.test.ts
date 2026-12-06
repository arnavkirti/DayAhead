import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generationOf, medianOf, nextLabel, pickVictim, roleOf, scoreAgents, type LogLine } from './fleet';

const settled = (agent: string, day: string, spentEth: number, filled: number): LogLine => ({
  agent, step: 'settled', day, spentWei: BigInt(Math.round(spentEth * 1e18)).toString(),
  exits: filled > 0 ? [{ tokensFilled: BigInt(Math.round(filled * 1e18)).toString() }] : [],
});
const redeemed = (agent: string, day: string, verified = true): LogLine => ({ agent, step: 'redeemed', day, verified });
const skipped = (agent: string, day: string): LogLine => ({ agent, step: 'bid-skipped', day });

test('the ranking is verified completions per ETH spent, not volume', () => {
  const rows = [
    // research wins one credit cheaply and verifies it
    settled('research', 'd1', 0.001, 1), redeemed('research', 'd1'),
    settled('research', 'd2', 0.001, 1), redeemed('research', 'd2'),
    // monitor buys the same amount for ten times the price
    settled('monitor', 'd1', 0.01, 1), redeemed('monitor', 'd1'),
    settled('monitor', 'd2', 0.01, 1), redeemed('monitor', 'd2'),
  ];
  const s = scoreAgents(rows);
  assert.equal(s[0].label, 'research');
  assert.equal(s[0].verified, 2);
  assert.equal(s[0].wins, 2);
  assert.ok(s[0].score > s[1].score, 'the cheaper agent ranks higher');
});

test('an agent whose completions were not verified does not outrank one whose were', () => {
  const rows = [
    settled('batch', 'd1', 0.002, 1), redeemed('batch', 'd1', true),
    settled('research', 'd1', 0.002, 1), redeemed('research', 'd1', false),
  ];
  const s = scoreAgents(rows);
  assert.equal(s[0].label, 'batch');
  assert.equal(s.find((x) => x.label === 'research')!.frictions, 1, 'an unverified completion is friction');
});

test('an unfilled settlement counts as a day but not as a win', () => {
  const [s] = scoreAgents([settled('research', 'd1', 0.001, 0), settled('research', 'd2', 0.001, 1)]);
  assert.equal(s.days, 2);
  assert.equal(s.wins, 1);
});

test('median handles even and odd counts', () => {
  assert.equal(medianOf([1, 2, 3]), 2);
  assert.equal(medianOf([1, 2, 3, 4]), 2.5);
  assert.equal(medianOf([]), 0);
});

test('no victim under the fleet floor, however bad one agent is', () => {
  const scores = [
    { label: 'a', days: 3, wins: 0, filledCredits: 0, spentEth: 0, verified: 0, frictions: 4, score: 0 },
    { label: 'b', days: 3, wins: 3, filledCredits: 3, spentEth: 0.01, verified: 3, frictions: 0, score: 200 },
  ];
  assert.equal(pickVictim(scores, { fleetFloor: 3 }), undefined);
});

test('no victim without enough evidence', () => {
  const scores = [
    { label: 'a', days: 1, wins: 0, filledCredits: 0, spentEth: 0, verified: 0, frictions: 1, score: 0 },
    { label: 'b', days: 1, wins: 1, filledCredits: 1, spentEth: 0.01, verified: 1, frictions: 0, score: 100 },
    { label: 'c', days: 1, wins: 1, filledCredits: 1, spentEth: 0.01, verified: 1, frictions: 0, score: 100 },
    { label: 'd', days: 1, wins: 1, filledCredits: 1, spentEth: 0.01, verified: 1, frictions: 0, score: 100 },
  ];
  assert.equal(pickVictim(scores, { minDays: 2 }), undefined);
});

test('the weakest below the median is pruned, and it says why', () => {
  const mk = (label: string, score: number) => ({ label, days: 4, wins: 1, filledCredits: 1, spentEth: 0.01, verified: 1, frictions: 0, score });
  const choice = pickVictim([mk('a', 300), mk('b', 280), mk('c', 90), mk('d', 250)], { fleetFloor: 3 });
  assert.equal(choice?.label, 'c');
  assert.match(choice!.why, /lowest of 4 agents/);
});

test('a fleet with no clear loser is left alone', () => {
  const mk = (label: string) => ({ label, days: 4, wins: 1, filledCredits: 1, spentEth: 0.01, verified: 1, frictions: 0, score: 200 });
  assert.equal(pickVictim([mk('a'), mk('b'), mk('c'), mk('d')], { fleetFloor: 3 }), undefined);
});

test('spawn labels count up and skip names already taken', () => {
  assert.equal(nextLabel('research', []), 'research');
  assert.equal(nextLabel('research', ['research']), 'research-2');
  assert.equal(nextLabel('research', ['research', 'research-2']), 'research-3');
  assert.equal(nextLabel('research', ['research', 'research-2', 'research-4']), 'research-5');
  assert.equal(nextLabel('research', ['batch', 'monitor']), 'research', 'other roles do not consume the names');
});

test('label round-trips through generation and role', () => {
  assert.equal(generationOf('research'), 1);
  assert.equal(generationOf('research-3'), 3);
  assert.equal(roleOf('research-3'), 'research');
  assert.equal(roleOf('research'), 'research');
});
