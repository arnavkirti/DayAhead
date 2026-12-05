// scripts/day-cycle.ts: one whole delivery day, unattended.
//   npx tsx --env-file=.env scripts/day-cycle.ts [label]
//
// Open → approve → four agents in parallel → sweep. This is the command a scheduler runs; doing it in one process
// means the daily job is one log with one exit code, and a failure names the step it died on instead of leaving
// four half-finished scripts behind.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { publicClient, env } from '../shared/config';
import { discover } from '../shared/ens';
import { readMarket } from '../agents/market';

const label = process.argv[2] ?? `auto-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
const ROOT = env('PROVIDER_ENS');

/** Run an npm script and inherit its output: the child processes load .env themselves, exactly as a human would. */
function npm(script: string, args: string[] = [], extraEnv: Record<string, string> = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    console.log(`\n$ npm run ${script}${args.length ? ` -- ${args.join(' ')}` : ''}`);
    const child = spawn('npm', ['run', script, '--', ...args], {
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${script} exited ${code}`))));
    child.on('error', reject);
  });
}

const DRY = process.env.DRY === '1';

const step = async (name: string, fn: () => Promise<void>) => {
  if (DRY) { console.log(`· would ${name}`); return; }
  const started = Date.now();
  try {
    await fn();
    console.log(`✓ ${name} (${Math.round((Date.now() - started) / 1000)}s)`);
  } catch (e) {
    console.error(`✗ ${name}: ${(e as Error).message}`);
    throw e;
  }
};

// A day that already exists is not reopened: the scheduler can retry a failed run without deploying another
// credit and another auction on top of yesterday's.
let alreadyOpen = false;
let closed = false;
try {
  const found = await discover(publicClient, ROOT, label);
  alreadyOpen = Boolean(found.day.auction);
  // A retry after the window shut must not send four agents into a finished auction. The first unattended run
  // proved this the hard way: its day succeeded and its follow-up step failed, so the obvious retry would have
  // had every agent bidding on an auction that had already settled.
  if (alreadyOpen) {
    const m = await readMarket(found.day.auction);
    closed = m.head > m.endBlock;
  }
} catch { alreadyOpen = false; }

console.log(`day ${label} · ${alreadyOpen ? `already published${closed ? ' and settled' : ''}, skipping open` : 'not published yet'}`);

if (!alreadyOpen) {
  await step('open the day', () => npm('provider:open-day', [label], { DEMO_WINDOW: '1' }));
}

// Every step after this reads the day from ENS. On the offline demo's fork there is no ENS gateway to read, so the
// sidecar open-day just wrote is used instead — the same facts, from the same run, with a log line saying so.
if (process.env.DEMO === '1') {
  try {
    const sidecar = JSON.parse(readFileSync(`.day-${label}.json`, 'utf8'));
    process.env.DEMO_DAY = JSON.stringify({ ...sidecar, gateway: process.env.GATEWAY_PUBLIC_URL ?? '' });
    console.log(`· demo mode: discovery reads .day-${label}.json instead of ENS`);
  } catch {
    console.log('· demo mode: no day sidecar — falling back to ENS');
  }
}
// The four agents run in parallel, as they do for a human: they wait for startBlock themselves, bid, wait for
// endBlock, exit or claim, and redeem a completion through the gateway named in ENS.
if (closed) {
  console.log('· approval skipped: this day has already settled, so there is nothing to authorise');
  console.log('· agents skipped: this day has already settled, so there is nothing left to bid for');
} else {
  await step('treasurer approves the auction', () => npm('gov:approve-day'));
  await step('four agents', async () => {
    await Promise.all([
      npm('agent', ['research']),
      npm('agent', ['batch']),
      npm('agent', ['monitor']),
      npm('gov:agent', ['treasury']),
    ]);
  });
}

await step('sweep', () => npm('provider:sweep', [label]));
console.log(DRY ? `\nplan for ${label}.${ROOT} — nothing was sent` : `\nday ${label} complete · ${label}.${ROOT}`);
