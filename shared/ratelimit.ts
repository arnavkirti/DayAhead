// shared/ratelimit.ts: two buckets, because there are two ways to be expensive.
//
//   1. one caller asking too often  — a token bucket per key (IP), refilled over time
//   2. everybody asking too often   — a daily budget shared by all callers
//
// Both are pure: state in, decision out, no timers and no clock of their own, so the behaviour under a burst can be
// tested by advancing `now` instead of waiting.

export type BucketLimit = { burst: number; perMinute: number; cost?: number };

export type BucketState = { tokens: number; updatedAt: number };

/** Consume `cost` tokens if they are there. Returns the same state untouched when the answer is no. */
export function takeTokens(state: BucketState | undefined, limit: BucketLimit, now: number) {
  const cost = limit.cost ?? 1;
  const refillMs = 60_000 / Math.max(limit.perMinute, 1);
  // A bucket starts full: the first request from a new caller should not be punished by the burst being "used up".
  const tokens = state
    ? Math.min(limit.burst, state.tokens + (Math.max(now - state.updatedAt, 0) / refillMs))
    : limit.burst;
  if (tokens >= cost) {
    return { ok: true as const, state: { tokens: tokens - cost, updatedAt: now }, retryAfterSec: 0, remaining: Math.floor(tokens - cost) };
  }
  const missing = cost - tokens;
  return {
    ok: false as const,
    state: state ? { tokens, updatedAt: now } : { tokens, updatedAt: now },
    retryAfterSec: Math.max(1, Math.ceil((missing * refillMs) / 1000)),
    remaining: Math.floor(tokens),
  };
}

export type BudgetState = { day: string; used: number };

/** Spend one unit of a shared daily budget, rolling over at UTC midnight. */
export function spendBudget(state: BudgetState | undefined, limit: number, today: string) {
  const used = state && state.day === today ? state.used : 0;
  if (used >= limit) return { ok: false as const, state: { day: today, used }, remaining: 0, resetInSec: secondsToUtcMidnight(Date.now()) };
  return { ok: true as const, state: { day: today, used: used + 1 }, remaining: limit - used - 1, resetInSec: secondsToUtcMidnight(Date.now()) };
}

export function secondsToUtcMidnight(now: number) {
  const d = new Date(now);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((midnight - now) / 1000));
}

export const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

export type LimiterConfig = {
  /** Per-caller limits, by route class. A missing class is not limited. */
  perKey: Record<string, BucketLimit>;
  /** Calls per UTC day across all callers, by route class. */
  perDay: Record<string, number>;
};

export type LimiterOptions = { now?: () => number; maxKeys?: number };

/**
 * Stateful wrapper around the two pure rules. Keys are caller identifiers (an IP, or "unknown"); the store is bounded
 * so a flood of distinct keys cannot grow it without limit — the oldest entry is dropped once it is full.
 */
export function createLimiter(config: LimiterConfig, options: LimiterOptions = {}) {
  const now = options.now ?? (() => Date.now());
  const maxKeys = options.maxKeys ?? 5_000;
  const buckets = new Map<string, BucketState>();
  const budget = new Map<string, BudgetState>();

  return {
    /** returns null when the call may proceed, or the refusal to send back. */
    check(routeClass: string, key: string): { retryAfterSec: number; reason: string; limit: string } | null {
      const at = now();
      const perKey = config.perKey[routeClass];
      if (perKey) {
        const id = `${routeClass}:${key}`;
        const r = takeTokens(buckets.get(id), perKey, at);
        if (buckets.size >= maxKeys && !buckets.has(id)) buckets.delete(buckets.keys().next().value as string);
        buckets.set(id, r.state);
        if (!r.ok) return { retryAfterSec: r.retryAfterSec, reason: 'too many requests from this address', limit: `${perKey.perMinute}/min` };
      }
      const daily = config.perDay[routeClass];
      if (daily !== undefined) {
        const r = spendBudget(budget.get(routeClass), daily, utcDay(at));
        budget.set(routeClass, r.state);
        if (!r.ok) return { retryAfterSec: r.resetInSec, reason: 'the daily budget for this service is spent', limit: `${daily}/day` };
      }
      return null;
    },
    /** For tests and /healthz: how much of the day's budget is left. */
    remaining(routeClass: string) {
      const daily = config.perDay[routeClass];
      if (daily === undefined) return null;
      const s = budget.get(routeClass);
      return Math.max(0, daily - (s && s.day === utcDay(now()) ? s.used : 0));
    },
  };
}

export type Limiter = ReturnType<typeof createLimiter>;

/** The caller's identity: the left-most forwarded address, because the platforms all proxy. */
export function callerKey(headers: Record<string, unknown>, socketAddress?: string) {
  const fwd = String(headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  return fwd || String(headers['cf-connecting-ip'] ?? '') || socketAddress || 'unknown';
}
