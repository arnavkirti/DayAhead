// agents/eventlog.ts: one JSON line per step, for every agent, including the governed one.
// The console reads it through `GET /v1/agent-log`, so a step that never reaches the chain still has a line.
import { appendFileSync } from 'node:fs';
import { etherscan } from '../shared/config';
import { describeError } from './../shared/errors';

export const LOG_PATH = process.env.AGENT_LOG ?? 'agents/log.jsonl';

export const tx = (hash: string) => etherscan(hash);

export function logEvent(agent: string, entry: Record<string, unknown>) {
  const line = JSON.stringify({ t: Date.now(), agent, ...entry }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  appendFileSync(LOG_PATH, line + '\n');
  return entry;
}

/** Keep a revert readable in one log field: the named selector plus the first line of the message. */
export const reason = (e: unknown) => describeError(e);
