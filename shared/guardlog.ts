// shared/guardlog.ts: the governed account's audit trail, computed from the log rather than asserted.
//
// A policy is only a policy if you can see what it decided. Every call the Bloxchain account was asked to make —
// allowed, refused, or a whitelist change by the treasurer — is in the agent log, and this turns those lines into a
// list a reader can follow in order.
import type { LogEntry } from './panel';

/** One call the account was asked to make, and what the guard did with it. */
export type GuardDecision = {
  t: number;
  agent: string;
  step: string;
  verdict: 'allowed' | 'refused' | 'policy-change' | 'unclear';
  target?: string;
  tx?: string;
  note?: string;
};

/**
 * Two shapes of refusal, and they are different bugs: the outer transaction reverting (the guard refused before the
 * call ran) and the account reporting "mined successfully but the work inside it did not" (the guard allowed it and
 * the call itself failed). Both count as refused here, and the note keeps which one it was.
 */
export function guardDecisions(log: LogEntry[]): GuardDecision[] {
  const out: GuardDecision[] = [];
  for (const e of log) {
    const viaAccount = e.via === 'BasicAccount' || e.step === 'policy-probe' || e.step === 'rejection-demo';
    if (!viaAccount) continue;
    const reason = String(e.reason ?? '');
    const tx = (e.tx as string | undefined) ?? /(https?:\/\/\S+)/.exec(reason)?.[1];

    let verdict: GuardDecision['verdict'] = 'unclear';
    if (e.step === 'policy-probe') verdict = (e as { allowed?: boolean }).allowed ? 'allowed' : 'refused';
    else if (e.step === 'rejection-demo') verdict = 'refused';
    else if (/outer transaction reverted|work inside it did not/i.test(reason)) verdict = 'refused';
    else if (/whitelist/i.test(reason)) verdict = 'policy-change';
    else if (['bid', 'redeemed', 'settled'].includes(e.step)) verdict = 'allowed';
    if (verdict === 'unclear' && !tx) continue;                 // a plan, not a decision

    out.push({
      t: e.t ?? 0,
      agent: e.agent ?? 'treasury',
      step: e.step,
      verdict,
      target: e.target as string | undefined,
      tx,
      note: reason.slice(0, 160) || undefined,
    });
  }
  return out.sort((a, b) => a.t - b.t);
}
