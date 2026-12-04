// shared/logs.ts: read event logs in small block windows.
// Alchemy's free tier rejects eth_getLogs over more than 10 blocks, so every log scan goes through here.
export const LOG_STEP = 10n;

export async function inChunks<T>(
  from: bigint,
  to: bigint,
  fetch: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
  step: bigint = LOG_STEP,
): Promise<T[]> {
  const out: T[] = [];
  for (let a = from; a <= to; a += step) {
    const b = a + step - 1n < to ? a + step - 1n : to;
    out.push(...(await fetch(a, b)));
  }
  return out;
}
