// shared/history.ts: what happened on previous days, in the shape an agent can use to forecast.
// A day-ahead market is only interesting if bidders bring a view; a bid with no memory of yesterday's clearing is
// a guess with a ceiling on it. This turns the append-only log into (a) a price anchor per workload and (b) a line
// of context short enough to sit in a prompt.
import type { LogEntry } from './panel';

export type DayOutcome = {
  day: string;
  clearingEth: number;
  graduated: boolean;
  /** Per bid: what the agent asked for and what the auction actually gave it. */
  bids: { agent: string; kind: string; credits: number; maxPriceEth: number; filled: number; filledWei: string; refundedEth: number }[];
};

const eth = (wei?: string) => (wei ? Number(BigInt(wei)) / 1e18 : 0);

/** One entry per day in the log, oldest first: clearing, fate, and what each bid actually got. */
export function outcomes(log: LogEntry[]): DayOutcome[] {
  const byDay = new Map<string, DayOutcome>();
  const get = (day: string) => {
    let d = byDay.get(day);
    if (!d) { d = { day, clearingEth: 0, graduated: false, bids: [] }; byDay.set(day, d); }
    return d;
  };
  for (const e of log) {
    if (!e.day) continue;
    if (e.step === 'bid') {
      get(e.day).bids.push({ agent: e.agent, kind: e.kind ?? '?', credits: Number(e.credits ?? 0),
        maxPriceEth: 0, filled: 0, filledWei: '0', refundedEth: 0 });
    } else if (e.step === 'settled') {
      const d = get(e.day);
      d.graduated = Boolean(e.graduated);
      d.clearingEth = e.clearingQ96 ? Number((BigInt(e.clearingQ96) * 10n ** 18n) / 2n ** 96n) / 1e18 : d.clearingEth;
      // The exit receipt is the only place a fill survives: claiming zeroes it on the auction.
      for (const x of e.exits ?? []) {
        const slot = d.bids.find((b) => b.filled === 0 && b.agent === e.agent);
        const filled = Number(BigInt(x.tokensFilled)) / 1e18;
        const refundedEth = eth(x.currencyRefunded);
        if (slot) { slot.filled = filled; slot.filledWei = x.tokensFilled; slot.refundedEth = refundedEth; }
        else d.bids.push({ agent: e.agent, kind: '?', credits: filled, maxPriceEth: 0, filled, filledWei: x.tokensFilled, refundedEth });
      }
    }
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

export type Anchor = { days: number; clearingEth: number; wonRatio: number; trend?: 'up' | 'down' | 'flat' };

/**
 * The anchor an agent should price against: the mean clearing of recent days it actually saw, and how often its
 * own bids were filled. `kind` narrows to the workload when there is enough data, which there rarely is at first.
 */
export function anchorFor(outs: DayOutcome[], agent: string, minDays = 1): Anchor | undefined {
  const withClearing = outs.filter((d) => d.clearingEth > 0);
  if (withClearing.length < minDays) return undefined;
  const recent = withClearing.slice(-5);
  const clearingEth = recent.reduce((t, d) => t + d.clearingEth, 0) / recent.length;
  const mine = recent.flatMap((d) => d.bids.filter((b) => b.agent === agent));
  const won = mine.filter((b) => b.filled > 0).length;
  const first = recent[0].clearingEth;
  const last = recent[recent.length - 1].clearingEth;
  const trend = recent.length < 2 ? undefined
    : last > first * 1.1 ? 'up' as const : last < first * 0.9 ? 'down' as const : 'flat' as const;
  return { days: recent.length, clearingEth, wonRatio: mine.length ? won / mine.length : 0, trend };
}

/** Two lines, plain text: what to put in the prompt and what to show a reader. */
export function anchorLine(a: Anchor | undefined): string {
  if (!a) return 'no previous days to learn from: this is the first delivery day for this market';
  const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
  return `clearing averaged ${a.clearingEth.toExponential(2)} ETH/credit over the last ${a.days} day(s)` +
    (a.trend ? `, trend ${a.trend}` : '') + `; your bids were filled ${pct(a.wonRatio)} of the time`;
}

/** The exact string an agent puts in its prompt, and the one the log keeps for the record. */
export function historyFor(agent: string, log: LogEntry[]): string {
  return anchorLine(anchorFor(outcomes(log), agent));
}
