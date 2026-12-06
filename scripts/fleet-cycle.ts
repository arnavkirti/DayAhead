// scripts/fleet-cycle.ts: one turn of the evolutionary loop — score the fleet, prune the weakest, regrow its role.
//
//   npm run fleet:cycle            # prune the weakest (if any is clearly weakest) and spawn its replacement
//   npm run fleet:cycle -- --dry   # score and say what it would do
//
// This is the loop the ENS brief describes: keep the fleet a subtree of the namespace, drop the agent that earns the
// least per ETH, and grow a fresh generation of the same role in its place. Both halves are on chain and both are
// logged, so the console can show the fleet changing rather than assert that it does.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { publicClient, env } from '../shared/config';
import { KEYS } from '../shared/ens';
import { nextLabel, pickVictim, roleOf, scoreAgents, type LogLine } from '../shared/fleet';

const dry = process.argv.includes('--dry');
const ROOT = env('PROVIDER_ENS');
const lines: LogLine[] = readFileSync('agents/log.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const pruned = new Set(lines.filter((l) => l.step === 'fleet-prune').map((l) => l.agent!));
const scores = scoreAgents(lines).filter((s) => !pruned.has(s.label));

console.log('fleet ranking (verified completions per ETH spent):');
for (const s of scores) {
  console.log(`  ${s.label.padEnd(12)} ${String(s.score).padStart(8)}  ${s.verified} verified · ${s.spentEth.toFixed(5)} ETH · ${s.days} day(s) · ${s.frictions} friction`);
}

const choice = pickVictim(scores);
if (!choice) {
  console.log('\nno clear loser: every agent with evidence is at or above the fleet median. The loop does nothing.');
  process.exit(0);
}

console.log(`\nweakest: ${choice.label} — ${choice.why}`);
if (dry) { console.log('--dry: stopping before any transaction'); process.exit(0); }

const prune = spawnSync('npx', ['tsx', '--env-file-if-exists=.env', 'scripts/fleet-prune.ts', choice.label], { stdio: 'inherit' });
if (prune.status !== 0) { console.error('prune failed'); process.exit(prune.status ?? 1); }

// Regrow: a new generation of the pruned agent's role, with its own key, wallet and subname.
const listed = (await publicClient.getEnsText({ name: ROOT, key: KEYS.agents }).catch(() => null)) ?? '';
const live = listed.split(',').map((s) => s.trim()).filter(Boolean);
const role = roleOf(choice.label);
// The pruned agent's name stays taken: a generation is a new name, never the retired one. Reading `live` after the
// prune is not enough — the name we just retired has been removed from that list, and the first run of this loop
// regrew `research` as `research` and overwrote the original agent's records. A pruned name is not free.
const taken = [...live, choice.label, ...pruned];
console.log(`\nregrowing ${role} after ${choice.label} … free label: ${nextLabel(role, taken)}`);
const spawn = spawnSync('npx', ['tsx', '--env-file-if-exists=.env', 'scripts/fleet-spawn.ts', `${nextLabel(role, taken)}`], { stdio: 'inherit' });
process.exit(spawn.status ?? 0);
