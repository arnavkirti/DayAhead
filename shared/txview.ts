// shared/txview.ts: turn a transaction's logs into sentences, without a network client.
//
// The gateway's /v1/tx endpoint used to do this inline, where the only way to test it was against a live chain. The
// decoding is pure — logs in, sentences out — so it lives here and the tests build logs from the real ABIs.
import { parseEventLogs, type Abi, type Log } from 'viem';

export type NamedAbi = { label: string; abi: Abi };
export type DecodedEvent = { name: string; address: string; args: Record<string, string> };
export type DecodedTx = { events: DecodedEvent[]; summary: string[] };

const eth = (v: unknown) => (Number(BigInt(v as bigint)) / 1e18).toFixed(6);
const credits = (v: unknown) => (Number(BigInt(v as bigint)) / 1e18).toFixed(6);
const short = (a: unknown) => `${String(a).slice(0, 10)}…`;
const price = (q96: unknown) => (Number(BigInt(q96 as bigint)) / 2 ** 96).toExponential(2);

/** Every event from every ABI the project uses, plus one readable line each. */
export function decodeLogs(logs: readonly Log[], abis: readonly NamedAbi[]): DecodedTx {
  const events: DecodedEvent[] = [];
  const summary: string[] = [];

  for (const { label, abi } of abis) {
    let parsed: any[] = [];
    try {
      parsed = parseEventLogs({ abi, logs: logs as Log[] });
    } catch {
      parsed = [];                       // an ABI that matches nothing is not an error
    }
    for (const ev of parsed) {
      const args: Record<string, string> = {};
      for (const [k, v] of Object.entries(ev.args ?? {})) args[k] = typeof v === 'bigint' ? v.toString() : String(v);
      events.push({ name: `${label}.${ev.eventName}`, address: ev.address, args });

      switch (ev.eventName) {
        case 'BidSubmitted':
          summary.push(`bid #${args.id} placed by ${short(args.owner)} at ${price(args.priceQ96)} ETH/credit, depositing ${eth(args.amount)} ETH`);
          break;
        case 'BidExited':
          summary.push(`bid #${args.bidId} exited: ${credits(args.tokensFilled)} credits filled, ${eth(args.currencyRefunded)} ETH refunded`);
          break;
        case 'TokensClaimed':
          summary.push(`bid #${args.bidId} claimed ${credits(args.tokensFilled)} credits`);
          break;
        case 'Spent':
          summary.push(`credit spend: ${credits(args.amount)} credits burned for job ${short(args.jobId)} by ${short(args.spender)}`);
          break;
        default:
          break;                           // other events are kept structurally, but do not get a sentence
      }
    }
  }
  return { events, summary };
}

/**
 * The market state a running day should report. Pure so the numbers the console prints can be asserted: the sold
 * count is derived from the release schedule, and a day that has not opened yet must not claim a clearing price.
 */
/** Just enough of a market read to render a live day: the fields agents/market.ts returns, structurally. */
export type Market = {
  head: bigint; startBlock: bigint; endBlock: bigint; clearingQ96: bigint; soldPct: number;
  supply: bigint; raisedWei: bigint; graduated: boolean; floorQ96: bigint;
};
export type LiveBid = { owner: string; credits: number; maxPriceEth: number; block: number };

export function liveDayView(m: Market, bids: LiveBid[]) {
  const phase = m.head < m.startBlock ? 'before' : m.head > m.endBlock ? 'settled' : 'bidding';
  return {
    phase,
    head: Number(m.head), start: Number(m.startBlock), end: Number(m.endBlock),
    // Before the first block nothing has cleared: reporting the floor as "clearing" would be a small lie the page
    // would repeat every morning.
    clearingEth: phase === 'before' ? 0 : Number(m.clearingQ96) / 2 ** 96,
    raisedEth: Number(m.raisedWei) / 1e18,
    soldCredits: (Number(m.supply) / 1e18) * (m.soldPct / 100),
    soldPct: m.soldPct,
    supplyCredits: Number(m.supply) / 1e18,
    graduated: m.graduated,
    bids,
  };
}
