// shared/fleet.ts: the agent fleet as a subtree of the namespace — who is alive, who is worth keeping, and what a
// spawned replacement is called.
//
// The ENS brief asks for a fleet you manage as a subtree: spawn new agents under your name, and let an evolutionary
// loop prune the weak ones and regrow. That only means something if "weak" is measured rather than asserted, so the
// ranking here is computed from the agents' own log — the same file the console reads — and a spawn is a real
// subname with a real wallet that can bid the next day.
//
// Pure functions only: no I/O, no clock, no chain. The scripts pass the log in.
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';

/** The subset of a log line the ranking needs. Fields are optional because the log has many shapes. */
export type LogLine = {
  agent?: string;
  step?: string;
  day?: string;
  verified?: boolean;
  spentWei?: string;
  refundedWei?: string;
  exits?: unknown[];
  t?: number;
};

export type AgentScore = {
  label: string;
  /** Distinct delivery days this agent took part in: the sample size behind the score. */
  days: number;
  /** Days whose settlement filled at least part of one of its bids. */
  wins: number;
  filledCredits: number;
  spentEth: number;
  /** Completions the gateway verified against the agent's sources. */
  verified: number;
  /** Times the market told this agent no: skips, guardrails, failed retries. */
  frictions: number;
  score: number;
};

// Ranking: verified completions per ETH spent, with a smoothing constant. Without it an agent that won once for
// almost nothing outranks one that won twelve times, which is arithmetic, not merit. The constant is the gas reserve
// the agents keep back (0.0025 ETH) doubled, so it only matters for agents that barely traded.
const SMOOTHING_ETH = 0.005;

export function scoreAgents(lines: LogLine[]): AgentScore[] {
  const by = new Map<string, AgentScore & { daySet: Set<string>; wonDays: Set<string> }>();
  const get = (label: string) => {
    let s = by.get(label);
    if (!s) {
      s = { label, days: 0, wins: 0, filledCredits: 0, spentEth: 0, verified: 0, frictions: 0, score: 0, daySet: new Set(), wonDays: new Set() };
      by.set(label, s);
    }
    return s;
  };
  for (const l of lines) {
    if (!l.agent) continue;
    // Fork days (`npm run demo`) are the same log but not Sepolia, and the console already excludes them. Counting
    // them here made an agent look like it had run 25 of our 19 days.
    if (l.day && /^demo-/.test(l.day)) continue;
    const s = get(l.agent);
    if (l.day) s.daySet.add(l.day);
    if (l.step === 'settled') {
      const filled = (l.exits ?? []).length > 0;
      if (l.day) s.daySet.add(l.day);
      if (filled && l.day) s.wonDays.add(l.day);
      s.spentEth += Number(l.spentWei ?? 0) / 1e18;
      for (const e of (l.exits ?? []) as { tokensFilled?: string }[]) s.filledCredits += Number(e.tokensFilled ?? 0) / 1e18;
    }
    if (l.step === 'redeemed') { s.verified += l.verified ? 1 : 0; if (l.verified) s.frictions += 0; else s.frictions += 1; }
    if (l.step === 'bid-skipped' || l.step === 'guardrail' || l.step === 'bid-update-failed' || l.step === 'settle-failed') s.frictions += 1;
  }
  return [...by.values()].map(({ daySet, wonDays, ...s }) => {
    const score = s.verified / (s.spentEth + SMOOTHING_ETH);
    return { ...s, days: Math.max(daySet.size, wonDays.size), wins: wonDays.size, score: Math.round(score * 1000) / 1000 };
  }).sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
}

export type PruneChoice = { label: string; score: number; median: number; why: string };

/**
 * Which agent to prune, if any. Deliberately conservative: an agent needs at least `minDays` of evidence, and the
 * weakest score must be strictly below the fleet's median. A loop that cannot find a loser does nothing and says so —
 * pruning the best of a good fleet is how an "evolutionary" loop eats itself.
 */
export function pickVictim(scores: AgentScore[], opts: { minDays?: number; fleetFloor?: number } = {}): PruneChoice | undefined {
  const minDays = opts.minDays ?? 2;
  const fleetFloor = opts.fleetFloor ?? 3;
  const eligible = scores.filter((s) => s.days >= minDays);
  if (eligible.length <= fleetFloor) return undefined;
  const sorted = [...eligible].sort((a, b) => a.score - b.score);
  const median = medianOf(eligible.map((s) => s.score));
  const worst = sorted[0];
  if (worst.score >= median) return undefined;
  return {
    label: worst.label,
    score: worst.score,
    median,
    why: `${worst.verified} verified completion(s) for ${worst.spentEth.toFixed(5)} ETH over ${worst.days} day(s) — the lowest of ${eligible.length} agents with evidence, below the fleet median of ${median.toFixed(1)} per ETH`,
  };
}

export function medianOf(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The label for a spawn: `research` → `research-2` → `research-3`, skipping names already in the fleet. */
export function nextLabel(role: string, taken: string[]): string {
  const gens = taken
    .map((l) => (l === role ? 1 : Number(l.startsWith(`${role}-`) ? l.slice(role.length + 1) : NaN)))
    .filter((n) => Number.isFinite(n)) as number[];
  const next = gens.length ? Math.max(...gens) + 1 : 1;
  return next === 1 ? role : `${role}-${next}`;
}

/** Generation number from a label: `research` is 1, `research-2` is 2. */
export const generationOf = (label: string): number => {
  const m = /-(\d+)$/.exec(label);
  return m ? Number(m[1]) : 1;
};

/** The role behind a label: `research-3` → `research`. */
export const roleOf = (label: string): string => label.replace(/-\d+$/, '');

// ---- spawned wallets ---------------------------------------------------------------------------------------------
// A spawned agent needs a key. It is generated at spawn, written to a git-ignored file next to the repo, and looked up
// here — never printed, never committed. An existing agent still resolves through its .env key, so this is a fallback
// for labels that only exist because a spawn created them.
export const FLEET_KEYS_FILE = '.fleet-keys.json';

export function fleetKeyFor(label: string): `0x${string}` | undefined {
  if (!existsSync(FLEET_KEYS_FILE)) return undefined;
  try {
    const j = JSON.parse(readFileSync(FLEET_KEYS_FILE, 'utf8')) as Record<string, { pk: string }>;
    const pk = j[label]?.pk;
    return pk && /^0x[0-9a-fA-F]{64}$/.test(pk) ? (pk as `0x${string}`) : undefined;
  } catch {
    return undefined;
  }
}

/** Labels that the spawned-key file knows about — used to keep the fleet list complete when .env is silent. */
export function spawnedLabels(): string[] {
  if (!existsSync(FLEET_KEYS_FILE)) return [];
  try {
    return Object.keys(JSON.parse(readFileSync(FLEET_KEYS_FILE, 'utf8')) as Record<string, unknown>);
  } catch {
    return [];
  }
}
