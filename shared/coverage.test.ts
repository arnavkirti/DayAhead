// shared/coverage.test.ts: the check that stops a dropped or invented completion from being served, and the
// extractive fallback that keeps a burned credit from buying nothing.  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { body, extract, signature, uncovered } from './coverage';

const source = [
  '# Sample headlines for the demo. Not real news.',
  'Curve and Aave ship a shared liquidity vault on Arbitrum Nova, lifting TVS by 1.2B in 48 hours.',
  'Optimism opens OP Mainnet identity attestations to third-party issuers in Q1 2027.',
  'zkSync Era cuts proving costs by 45% after a prover rewrite.',
].join('\n');

test('a paraphrased summary that covers every line passes', () => {
  const output = 'Curve and Aave shipped a shared vault, lifting TVS by 1.2B. Optimism opened OP Mainnet attestations. zkSync Era cut proving costs by 45%.';
  assert.deepEqual(uncovered(source, output), []);
});

test('a summary that drops a line is caught', () => {
  const output = 'Curve and Aave shipped a shared vault. zkSync Era cut proving costs by 45%.';
  const missing = uncovered(source, output);
  assert.equal(missing.length, 1);
  assert.ok(missing[0].startsWith('Optimism opens OP Mainnet'));
});

test('an empty completion fails rather than passing quietly', () => {
  assert.equal(uncovered(source, '').length, 3);
});

test('an invented headline does not cover the source', () => {
  const output = 'Optimism announced a partnership with Apple. zkSync Era 2.0 went live with 300k wallets. Arbitrum Nova launched a DeFi hub.';
  assert.equal(uncovered(source, output).length, 3);
});

test('punctuation and case do not matter', () => {
  assert.deepEqual(uncovered(source, 'CURVE… aave ship / OPTIMISM opened OP MAINNET / ZKSYNC era cut PROVING costs'), []);
});

test('a line keeps its three most distinctive words', () => {
  assert.deepEqual(signature('Curve and Aave ship a shared liquidity vault.'), ['curve', 'aave', 'ship']);
});

test('comment lines are labels, not work to be done', () => {
  assert.equal(body(source).split('\n').length, 3);          // the `#` line is not a headline
  assert.equal(uncovered(source, 'Curve and Aave. Optimism. zkSync.').length, 2); // the other two lack a second distinctive word
  assert.ok(!extract(source).includes('#'));
  assert.ok(!extract(source).includes('Not real news'));
});

test('the extractive fallback always covers the source', () => {
  const fallback = extract(source);
  assert.deepEqual(uncovered(source, fallback), []);          // verified by construction
  assert.ok(fallback.length > 0);
});

test('the extractive fallback respects its word budget', () => {
  const long = Array.from({ length: 40 }, (_, i) => `Headline number ${i} about liquidity on a rollup today.`).join('\n');
  assert.ok(extract(long, 40).split(/\s+/).length <= 40);
  assert.ok(extract(long, 40).length > 0);
});
