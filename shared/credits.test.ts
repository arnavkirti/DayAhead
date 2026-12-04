// shared/credits.test.ts: fractional credits, which is how an outbid bidder spends its dust.  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CREDIT, creditsToWei, maxTokensFor, maxWordsFor, weiToCredits } from './credits';

test('a whole credit is 1e18 base units', () => {
  assert.equal(creditsToWei(1), CREDIT);
  assert.equal(creditsToWei('1'), CREDIT);
});

test('a fraction of a credit is charged exactly', () => {
  assert.equal(creditsToWei(0.39), 39n * 10n ** 16n);
  assert.equal(creditsToWei('0.39'), 39n * 10n ** 16n);
});

test('dust round-trips through its decimal string without losing a wei', () => {
  const dust = 393634840871022613n;            // test-5's batch, after being outbid
  assert.equal(creditsToWei(weiToCredits(dust)), dust);
  assert.equal(weiToCredits(dust), '0.393634840871022613');
});

test('one base unit is spendable', () => {
  assert.equal(creditsToWei(weiToCredits(1n)), 1n);
});

test('zero, negative and junk are rejected', () => {
  for (const bad of [0, '0', '-1', 'abc', '', '1e18'])
    assert.throws(() => creditsToWei(bad), /credits/);
});

test('more than 18 decimals is rejected rather than rounded', () => {
  assert.throws(() => creditsToWei('0.0000000000000000001'), /credits|decimal|exceeds/i);
});

test('output budget scales with the fraction and never hits zero', () => {
  assert.equal(maxTokensFor(CREDIT), 1000);
  assert.equal(maxTokensFor(39n * 10n ** 16n), 390);
  assert.equal(maxTokensFor(1n), 1);           // one base unit still allows one token
  assert.equal(maxWordsFor(CREDIT), 80);
  assert.equal(maxWordsFor(1n), 20);
});
