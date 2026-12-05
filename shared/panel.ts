// shared/panel.ts: the console's view of what actually happened, computed from agents/log.jsonl and nothing else.
// Pure on purpose: no network, no model, so `npm test` can assert every number the page shows against the log.
// Money is reported in ETH as numbers only for display; every wei field stays a string until formatted here.

export type Exit = { bidId: string; path: string; tokensFilled: string; currencyRefunded: string; tx?: string };

/** One JSON-lines record written by agents/eventlog.ts. Fields vary per step, which is why every one is optional. */
export type LogEntry = {
  t: number; agent: string; step: string;
  day?: string; kind?: string; credits?: number | string; bidId?: string | null;
  maxPriceQ96?: string; amountWei?: string; tx?: string | null; txHash?: string;
  reason?: string; note?: string; rationale?: string; graduated?: boolean; clearingQ96?: string;
  refundedWei?: string; spentWei?: string; exits?: Exit[]; claims?: { bidId: string; tokens: string; tx: string }[];
  verified?: boolean; outputLen?: number; method?: string; missing?: number; attempts?: number; output?: string;
  target?: string; bids?: number; auction?: string; owner?: string; via?: string;
  /** The LLM's own plan, kept so its forecast can be compared with what the auction actually cleared at. */
  asked?: { kind?: string; credits?: number; maxPriceEth?: number; expectedClearingEth?: number }[];
};

import { formatUnits } from 'viem';

// Every amount is formatted exactly, then turned into a number only for display: `Number(wei) / 1e18` lost the
// last digits of dust (0.393634840871022613 credits printed as 0.3936348408710226).
const eth = (wei: string | undefined) => (wei ? Number(formatUnits(BigInt(wei), 18)) : 0);
const Q96 = 2n ** 96n;
export const q96ToEthNum = (q96: string | bigint | undefined) =>
  q96 === undefined ? 0 : Number(formatUnits((BigInt(q96) * 10n ** 18n + Q96 / 2n) / Q96, 18));
/** The exact decimal a reader should see for a wei amount, losing nothing. */
export const wei = (v: string | undefined) => (v ? formatUnits(BigInt(v), 18) : '0');

export type RunBid = { agent: string; kind: string; credits: number; maxPriceEth: number; amountEth: number; bidId?: string; tx?: string };
export type RunSkip = { agent: string; kind: string; credits?: number; reason: string };
export type RunRefund = { agent: string; bidId: string; path: string; tokensFilled: number; currencyRefundedEth: number; tx?: string };
export type RunClaim = { agent: string; bidId: string; tokens: number; tx: string };
export type RunRedeem = {
  agent: string; credits: number; verified: boolean; outputLen: number; method: string;
  missing: number; attempts: number; output: string; tx?: string;
};

export type Run = {
  label: string; name: string; auction?: string;
  bids: RunBid[]; skips: RunSkip[]; refunds: RunRefund[]; claims: RunClaim[]; redeems: RunRedeem[];
  graduated?: boolean; clearingEth?: number; refundedEth: number; spentEth: number;
  /** What the agents forecast the clearing would be, averaged over the day's asked bids. */
  forecastEth?: number;
  /** Blocks the day ran for, when the log says: they differ (21-block dry runs vs the full 121). */
  firstSeen?: number; lastSeen?: number;
};

/** The label a log line belongs to: `test-7.dayahead.eth` -> `test-7`. Rejections carry only a target address. */
export function labelOf(day: string | undefined): string | undefined {
  if (!day) return undefined;
  const first = day.split('.')[0];
  return /^test-\d+$/.test(first) ? first : first; // lookalikes are named fake-xx and are kept, they are evidence too
}

const num = (v: number | string | undefined) => (v === undefined ? 0 : typeof v === 'number' ? v : Number(v));

export function runs(log: LogEntry[]): Run[] {
  const byLabel = new Map<string, Run>();
  const forecastSamples = new Map<string, { sum: number; n: number }>();
  const get = (label: string, name: string) => {
    let r = byLabel.get(label);
    if (!r) {
      r = { label, name, bids: [], skips: [], refunds: [], claims: [], redeems: [], refundedEth: 0, spentEth: 0 };
      byLabel.set(label, r);
    }
    return r;
  };
  for (const e of log) {
    const label = labelOf(e.day);
    if (!label) continue;
    const r = get(label, e.day!);
    r.firstSeen = r.firstSeen === undefined || e.t < r.firstSeen ? e.t : r.firstSeen;
    r.lastSeen = r.lastSeen === undefined || e.t > r.lastSeen ? e.t : r.lastSeen;
    if (e.auction) r.auction = e.auction;   // only the discovery step carries it
    if (e.step === 'bid') {
      r.bids.push({ agent: e.agent, kind: e.kind ?? '?', credits: num(e.credits), maxPriceEth: q96ToEthNum(e.maxPriceQ96),
        amountEth: eth(e.amountWei), bidId: e.bidId ?? undefined, tx: e.tx ?? undefined });
      if (e.auction) r.auction = e.auction;
    } else if (e.step === 'bid-skipped') {
      r.skips.push({ agent: e.agent, kind: e.kind ?? '?', credits: e.credits === undefined ? undefined : num(e.credits),
        reason: e.reason ?? '' });
    } else if (e.step === 'settled') {
      r.graduated = e.graduated;
      r.clearingEth = q96ToEthNum(e.clearingQ96);
      r.refundedEth += eth(e.refundedWei);
      r.spentEth += eth(e.spentWei);
      for (const x of e.exits ?? [])
        r.refunds.push({ agent: e.agent, bidId: x.bidId, path: x.path, tokensFilled: Number(BigInt(x.tokensFilled)) / 1e18,
          currencyRefundedEth: eth(x.currencyRefunded), tx: x.tx });
      for (const c of e.claims ?? [])
        r.claims.push({ agent: e.agent, bidId: c.bidId, tokens: Number(BigInt(c.tokens)) / 1e18, tx: c.tx });
    } else if (e.step === 'decided' && Array.isArray(e.asked)) {
      // The forecast lives on the LLM's own plan, logged as `asked` so it can be compared with what the auction
      // actually cleared at. Days before this was recorded simply have no forecast.
      const forecasts = (e.asked as unknown as { expectedClearingEth?: number }[])
        .map((b) => Number(b?.expectedClearingEth))
        .filter((n) => Number.isFinite(n) && n > 0);
      // Average across every agent that decided that day, not the last one to write a line: a market forecast is
      // the crowd's, and taking the last writer made it one agent's opinion.
      if (forecasts.length) {
        const acc = forecasts.reduce((a, b) => a + b, 0);
        const seen = (forecastSamples.get(label) ?? { sum: 0, n: 0 });
        forecastSamples.set(label, { sum: seen.sum + acc, n: seen.n + forecasts.length });
        const total = forecastSamples.get(label)!;
        r.forecastEth = total.sum / total.n;
      }
    } else if (e.step === 'redeemed') {
      r.redeems.push({ agent: e.agent, credits: eth(e.amountWei), verified: !!e.verified, outputLen: num(e.outputLen),
        method: e.method ?? '?', missing: num(e.missing), attempts: num(e.attempts) || 1, output: e.output ?? '', tx: e.txHash });
    }
  }
  return [...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
}

export type Totals = {
  days: number; bids: number; creditsBid: number; committedEth: number; raisedEth: number; refundedEth: number;
  graduatedDays: number; creditsClaimed: number; completions: number; verifiedCompletions: number; rejections: number;
  skipped: number;
};

/** Every headline number on the page comes from here, so the page cannot overstate the run. */
export function totals(rs: Run[], log: LogEntry[] = []): Totals {
  const t: Totals = { days: rs.length, bids: 0, creditsBid: 0, committedEth: 0, raisedEth: 0, refundedEth: 0,
    graduatedDays: 0, creditsClaimed: 0, completions: 0, verifiedCompletions: 0, rejections: 0, skipped: 0 };
  for (const r of rs) {
    t.bids += r.bids.length;
    t.creditsBid += r.bids.reduce((a, b) => a + b.credits, 0);
    t.committedEth += r.bids.reduce((a, b) => a + b.amountEth, 0);
    t.raisedEth += r.spentEth;
    t.refundedEth += r.refundedEth;
    if (r.graduated) t.graduatedDays++;
    t.creditsClaimed += r.claims.reduce((a, c) => a + c.tokens, 0);
    t.completions += r.redeems.length;
    t.verifiedCompletions += r.redeems.filter((x) => x.verified).length;
    t.skipped += r.skips.length;
  }
  t.rejections = log.filter((e) => e.step === 'rejection-demo').length;
  return t;
}

/** The reasoning feed, newest first: one readable line per log entry. */
export function feed(log: LogEntry[], n = 24): { t: number; agent: string; step: string; line: string; tx?: string }[] {
  const out = log.map((e) => ({ t: e.t, agent: e.agent, step: e.step, line: describe(e), tx: e.tx ?? e.txHash ?? e.exits?.[0]?.tx }));
  return out.reverse().slice(0, n);
}

/** One line a human can read, with the numbers that made the step what it was. */
export function describe(e: LogEntry): string {
  switch (e.step) {
    case 'discovered': return `resolved ${e.day} from ENS · auction ${short(e.auction)}`;
    case 'decided': return `decided ${Array.isArray(e.bids) ? '' : ''}${e.kind ? `${e.kind} ` : ''}${e.credits ? `${e.credits} credits at ${q96ToEthNum(e.maxPriceQ96).toExponential(2)}` : ''}`;
    case 'bid': return `bid ${e.bidId ?? '?'} · ${e.kind} ${e.credits} credits at ${q96ToEthNum(e.maxPriceQ96).toExponential(2)} · ${wei(e.amountWei)} ETH`;
    case 'bid-skipped': return `skipped ${e.kind ?? ''} — ${e.reason ?? ''}`;
    case 'rejection-demo': return `rejected by the guard: target ${short(e.target)} not whitelisted`;
    case 'settled': return `settled graduated=${e.graduated} · clearing ${q96ToEthNum(e.clearingQ96).toExponential(2)} · refunded ${wei(e.refundedWei)} ETH`;
    case 'redeemed': return `redeemed ${wei(e.amountWei)} credits · verified=${e.verified} · ${e.outputLen} chars${e.attempts && e.attempts > 1 ? ` · ${e.attempts} attempts` : ''}`;
    case 'redeem-failed': return `redeem failed — ${e.reason ?? ''}`;
    case 'redeem-skipped': return `redeem skipped — ${e.reason ?? ''}`;
    case 'guardrail': return `guardrail — ${e.note ?? ''}`;
    // Capacity changing hands after the auction: the part that makes this a market rather than a purchase.
    case 'resold': {
      const r = e as LogEntry & { buyer?: string; to?: string; priceEth?: number; clearingEth?: number };
      return `resold ${r.credits} credits of ${String(r.day ?? '').replace('.dayahead.eth', '')} to ${r.buyer ?? short(r.to ?? '?')} at ${Number(r.priceEth ?? 0).toExponential(2)} ETH (clearing ${Number(r.clearingEth ?? 0).toExponential(2)})`;
    }
    default: return e.reason ?? e.note ?? e.step;
  }
}

const short = (a?: string | null) => (a ? `${a.slice(0, 10)}…${a.slice(-4)}` : '—');

/** Per-agent outcomes, for the agent cards: what each one did, and whether the chain agreed. */
export function agentView(rs: Run[], log: LogEntry[]) {
  const names = [...new Set(log.map((e) => e.agent))].filter((a) => a !== 'treasury' || true);
  return names.map((agent) => {
    const mine = log.filter((e) => e.agent === agent);
    const bids = rs.flatMap((r) => r.bids.filter((b) => b.agent === agent).map((b) => ({ ...b, day: r.label })));
    const redeems = rs.flatMap((r) => r.redeems.filter((x) => x.agent === agent).map((x) => ({ ...x, day: r.label })));
    const skips = rs.flatMap((r) => r.skips.filter((s) => s.agent === agent).map((s) => ({ ...s, day: r.label })));
    const decided = mine.filter((e) => e.step === 'decided');
    return {
      agent, bids, redeems, skips,
      decisions: decided.length,
      lastRationale: [...decided].reverse().find((e) => e.rationale)?.rationale ?? '',
      viaGovernance: mine.some((e) => e.via === 'BasicAccount'),
    };
  });
}

export type Rejection = { target?: string; tx: string; reason: string; t: number };

/**
 * Governed refusals that actually landed on chain. The demo writes a `rejection-demo` line and the failed send
 * writes a `bid-skipped` line whose reason carries the explorer link, so the two are joined here instead of the
 * page reading one field and concluding nothing was captured.
 */
export function rejections(log: LogEntry[]): Rejection[] {
  const mined = log
    .filter((e) => e.step === 'bid-skipped' && /outer transaction reverted: https?:\/\/\S+/.test(e.reason ?? ''))
    .map((e) => ({ t: e.t, target: e.target, tx: /(https?:\/\/\S+)/.exec(e.reason ?? '')![1], reason: e.reason ?? '' }));
  const demos = log.filter((e) => e.step === 'rejection-demo');
  return mined.map((m) => ({ ...m, target: m.target ?? demos.find((d) => d.target === m.target)?.target }));
}

/** The attempt that produced a linkable transaction: what the page shows as "rejected on chain". */
export function lastRejection(log: LogEntry[]): Rejection | undefined {
  return [...rejections(log)].sort((a, b) => a.t - b.t).at(-1);
}
