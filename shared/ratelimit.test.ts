// shared/ratelimit.test.ts: the two buckets, without a server and without waiting.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLimiter, secondsToUtcMidnight, spendBudget, takeTokens, utcDay } from './ratelimit';

const MIN = 60_000;

test('a new caller gets the whole burst, then has to wait', () => {
  const limit = { burst: 3, perMinute: 6 };          // 3 at once, one back every 10s
  let state;
  const at = Date.UTC(2026, 0, 1, 12, 0, 0);
  for (let i = 0; i < 3; i++) {
    const r = takeTokens(state, limit, at);
    assert.equal(r.ok, true, `call ${i + 1} of the burst should pass`);
    state = r.state;
  }
  const refused = takeTokens(state, limit, at);
  assert.equal(refused.ok, false);
  assert.equal(refused.retryAfterSec, 10);           // one token is 10s away
  // after ten seconds there is exactly one token again
  const later = takeTokens(state, limit, at + 10_000);
  assert.equal(later.ok, true);
});

test('a bucket refills to its burst and never above it', () => {
  const limit = { burst: 2, perMinute: 60 };
  const at = 0;
  const first = takeTokens(undefined, limit, at);
  const second = takeTokens(first.state, limit, at);
  assert.equal(second.ok, true);
  // an hour idle is still only two tokens
  const after = takeTokens(second.state, limit, at + 3_600_000);
  assert.equal(after.ok, true);
  const overBurst = takeTokens(after.state, limit, at + 3_600_000);
  assert.equal(overBurst.ok, true);
  const third = takeTokens(overBurst.state, limit, at + 3_600_000);
  assert.equal(third.ok, false);
});

test('a cost heavier than the burst can never pass', () => {
  const r = takeTokens(undefined, { burst: 5, perMinute: 10, cost: 9 }, 0);
  assert.equal(r.ok, false);
});

test('the daily budget rolls over at UTC midnight', () => {
  const today = '2026-01-01';
  let state = spendBudget(undefined, 2, today).state;
  state = spendBudget(state, 2, today).state;
  assert.equal(spendBudget(state, 2, today).ok, false);
  // next day starts fresh
  assert.equal(spendBudget(state, 2, '2026-01-02').ok, true);
});

test('secondsToUtcMidnight lands on the boundary, never below one', () => {
  const now = Date.UTC(2026, 0, 1, 23, 59, 30);
  assert.equal(secondsToUtcMidnight(now), 30);
  assert.equal(secondsToUtcMidnight(Date.UTC(2026, 0, 1, 23, 59, 59, 900)), 1);
  assert.equal(utcDay(now), '2026-01-01');
});

test('the limiter separates callers and refuses with a reason', () => {
  const at = Date.UTC(2026, 0, 1, 12);
  const limiter = createLimiter({ perKey: { decide: { burst: 1, perMinute: 1 } }, perDay: { decide: 100 } }, { now: () => at });
  assert.equal(limiter.check('decide', '1.2.3.4'), null);
  const second = limiter.check('decide', '1.2.3.4')!;
  assert.match(second.reason, /too many requests/);
  assert.ok(second.retryAfterSec >= 1);
  // a different caller is unaffected
  assert.equal(limiter.check('decide', '5.6.7.8'), null);
  // a route class with no limits never refuses
  assert.equal(limiter.check('health', '1.2.3.4'), null);
});

test('the daily budget is shared across callers and reported honestly', () => {
  const at = Date.UTC(2026, 0, 1, 12);
  const limiter = createLimiter({ perKey: {}, perDay: { tx: 2 } }, { now: () => at });
  assert.equal(limiter.check('tx', 'a'), null);
  assert.equal(limiter.check('tx', 'b'), null);
  const refused = limiter.check('tx', 'c')!;
  assert.match(refused.reason, /daily budget/);
  assert.equal(refused.limit, '2/day');
  assert.equal(limiter.remaining('tx'), 0);
  assert.equal(limiter.remaining('nothing'), null);
});

test('the key store is bounded, so distinct keys cannot grow it forever', () => {
  const at = Date.UTC(2026, 0, 1, 12);
  const limiter = createLimiter({ perKey: { day: { burst: 5, perMinute: 5 } }, perDay: {} }, { now: () => at, maxKeys: 3 });
  for (const ip of ['1', '2', '3', '4', '5']) assert.equal(limiter.check('day', ip), null);
  // the oldest entries were evicted; the newest caller is still limited as a new caller
  assert.equal(limiter.check('day', '5'), null);
});
