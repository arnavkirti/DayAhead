// scripts/fleet-prune.ts: retire the weakest agent, on the evidence, and say what replaces it.
//
//   npm run fleet:prune                 # let the ranking choose
//   npm run fleet:prune -- monitor      # prune a named agent
//
// Pruning is not deletion, and pretending otherwise would be dishonest: the subname keeps its address and its history
// so anyone can audit what it did. What changes is what the name *says* — `agent-status: pruned`, a context record
// that names the successor, and removal from the root's fleet list, which is the list agents and readers actually
// consult. A pruned agent no longer appears in the fleet, and `npm run agent -- <label>` is no longer offered.
import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { writeRecords, KEYS, type Rec } from '../shared/ens';
import { pickVictim, roleOf, scoreAgents, type LogLine } from '../shared/fleet';
import { readFileSync } from 'node:fs';
import { logEvent } from '../agents/eventlog';

const ROOT = env('PROVIDER_ENS');
const named = process.argv[2];
const lines: LogLine[] = readFileSync('agents/log.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

// Agents already pruned are not candidates, and their successor is looked up for the record we write.
const isPruned = (label: string) => lines.some((l) => l.agent === label && l.step === 'fleet-spawn' === false && l.step === 'fleet-prune');
const scores = scoreAgents(lines).filter((s) => !isPruned(s.label));
const choice = named ? { label: named, score: scores.find((s) => s.label === named)?.score ?? 0, median: 0, why: 'named on the command line' } : pickVictim(scores);
if (!choice) {
  console.log('no agent is clearly the weakest — nothing pruned.');
  console.log('ranking: ' + scores.map((s) => `${s.label} ${s.score} (${s.verified} verified / ${s.spentEth.toFixed(5)} ETH / ${s.days}d)`).join(' · '));
  process.exit(0);
}

const gap = scores.find((s) => s.label === choice.label)! ;
const successor = `${roleOf(choice.label)}-<next>`;           // the cycle prints the real one; prune names the role
const recs: Rec[] = [
  { name: `${choice.label}.${ROOT}`, key: KEYS.agentStatus, value: 'pruned' },
  {
    name: `${choice.label}.${ROOT}`, key: KEYS.agentContext,
    value: `DayAhead bidder "${choice.label}": pruned. ${choice.why}. ` +
      `The name keeps its address and history for audit; it is no longer part of the fleet at ${ROOT} and will not bid again. ` +
      `Its role (${roleOf(choice.label)}) is regrown by a new generation.`,
  },
];

// The root's fleet list is the authority for "who is in the fleet" — removal from it is the prune.
const listed = (await publicClient.getEnsText({ name: ROOT, key: KEYS.agents }).catch(() => null)) ?? '';
const live = listed.split(',').map((s) => s.trim()).filter(Boolean);
recs.push({ name: ROOT, key: KEYS.agents, value: live.filter((l) => l !== choice.label).join(',') });

const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, ROOT, recs));
const fleet = live.filter((l) => l !== choice.label);
console.log(`pruned ${choice.label} · ${gap.verified} verified / ${gap.spentEth.toFixed(5)} ETH / ${gap.days} day(s) · score ${gap.score}`);
console.log(`  reason: ${choice.why}`);
console.log(`  fleet now: ${fleet.join(',')} · ${etherscan(r.transactionHash)}`);

logEvent(choice.label, { step: 'fleet-prune', role: roleOf(choice.label), score: gap.score, median: choice.median, why: choice.why, verified: gap.verified, spentEth: Number(gap.spentEth.toFixed(6)), days: gap.days, txHash: r.transactionHash, fleet });
