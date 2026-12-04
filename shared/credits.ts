// shared/credits.ts: a credit is 1e18 base units, but a job does not have to buy a whole one.
// Outbid bidders end with dust — test-5's batch kept 0.3936 credits — and a whole-credit charge makes that
// balance unspendable money. The gateway charges whatever the job asks for, down to a single base unit.
import { formatUnits, parseUnits } from 'viem';

export const CREDIT = 10n ** 18n;

/**
 * Parse a job's `credits` into base units. Accepts a number or a decimal string, because the exact amount of
 * dust is a 18-decimal bigint and formatting it through a JS number loses the last digits.
 */
export function creditsToWei(input: number | string): bigint {
  const text = typeof input === 'number' ? input.toString() : String(input).trim();
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`credits must be a positive decimal, got ${JSON.stringify(input)}`);
  const wei = parseUnits(text, 18);           // throws if there are more than 18 decimals
  if (wei <= 0n) throw new Error('credits must be greater than zero');
  return wei;
}

/** The exact decimal form of a base-unit amount, losing nothing. */
export const weiToCredits = (wei: bigint) => formatUnits(wei, 18);

/** Output tokens a job may produce: 1,000 per whole credit, and never zero. */
export const maxTokensFor = (wei: bigint) => Math.max(1, Number((wei * 1000n) / CREDIT));

/** Words the extractive fallback may take from the source: 80 per whole credit, at least 20. */
export const maxWordsFor = (wei: bigint) => Math.max(20, Number((wei * 80n) / CREDIT));
