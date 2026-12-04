// scripts/day-cycle.ts: one whole delivery day, unattended.
//   npx tsx --env-file=.env scripts/day-cycle.ts [label]
//
// Open → approve → four agents in parallel → sweep. This is the command a scheduler runs; doing it in one process
// means the daily job is one log with one exit code, and a failure names the step it died on instead of leaving
// four half-finished scripts behind.
import { spawn } from 'node:child_process';
import { publicClient, env } from '../shared/config';
import { discover } from '../shared/ens';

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
try {
  const found = await discover(publicClient, ROOT, label);
  alreadyOpen = Boolean(found.day.auction);
} catch { alreadyOpen = false; }

console.log(`day ${label} · ${alreadyOpen ? 'already published, skipping open' : 'not published yet'}`);

if (!alreadyOpen) {
  await step('open the day', () => npm('provider:open-day', [label], { DEMO_WINDOW: '1' }));
}
await step('treasurer approves the auction', () => npm('gov:approve-day'));

// The four agents run in parallel, as they do for a human: they wait for startBlock themselves, bid, wait for
// endBlock, exit or claim, and redeem a completion through the gateway named in ENS.
await step('four agents', async () => {
  await Promise.all([
    npm('agent', ['research']),
    npm('agent', ['batch']),
    npm('agent', ['monitor']),
    npm('gov:agent', ['treasury']),
  ]);
});

await step('sweep', () => npm('provider:sweep', [label]));
console.log(DRY ? `\nplan for ${label}.${ROOT} — nothing was sent` : `\nday ${label} complete · ${label}.${ROOT}`);
