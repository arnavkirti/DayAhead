// shared/errors.ts: name the reverts we actually meet, so one log line says what happened.
// viem puts the custom-error selector on its own line of the message, so a naive first-line truncation loses
// exactly the part that identifies the error — which is how test-6 logged "reverted with the following
// signature:" and nothing else.

/** Selectors observed on Sepolia in this project, decoded from the CCA, the Redeemer and the guard. */
const KNOWN: Record<string, string> = {
  '0x1fe7e0ac': 'TargetNotWhitelisted(address,bytes4)',
  '0x5f259e52': 'BidMustBeAboveClearingPrice()',
  '0xa16c4535': 'TickPreviousPriceInvalid()',
  '0xeffaea80': 'AuctionNotStarted()',
  '0x76ae8ed7': 'CannotSweepCurrency()',
  '0x8fd6c3f9': 'CannotSweepTokens()',
};

export const nameSelector = (selector: string) => KNOWN[selector.toLowerCase()] ?? selector;

/** A single log-safe line: the named selector, and the first line of the message. */
export function describeError(e: unknown): string {
  const err = e as { signature?: string; message?: unknown; shortMessage?: string };
  const fromMessage = String(err?.message ?? '').match(/0x[0-9a-fA-F]{8}\b/)?.[0];
  const selector = typeof err?.signature === 'string' ? err.signature : fromMessage;
  const first = String(err?.shortMessage ?? err?.message ?? e).split('\n')[0].trim().slice(0, 220);
  return selector ? `${nameSelector(selector)} [${selector}] · ${first}` : first;
}
