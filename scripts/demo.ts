// scripts/demo.ts: a whole delivery day in about two minutes, on a fork of Sepolia, with no funded wallet.
//
// The problem this solves is a judge's first five minutes. Everything else in this repo needs Sepolia keys, gas and
// a 24-minute auction, so "just run it" was not true for anyone but us. Here one command:
//
//   npm run demo
//
//   1. anvil --fork-url $SEPOLIA_RPC_URL     a copy of Sepolia, so our factory, our Redeemer, our ENS name and the
//                                            guard account are all present without deploying anything
//   2. fund the wallets from nothing         anvil gives us the accounts; the ETH is not real and cannot be
//   3. open a day, approve it, four agents   the same scripts the daily workflow runs
//   4. fast blocks                           half-second blocks turn 121 blocks into a minute
//   5. settle, sweep, print the day          and the receipt of what actually happened
//
// Nothing here touches the real chain: the fork is a local process, and the keys it uses are the same ones in .env,
// which is exactly why the fork's ETH is worthless.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from '../shared/dotenv';

const PORT = Number(process.env.DEMO_PORT ?? 8546);
const GATEWAY_PORT = Number(process.env.DEMO_GATEWAY_PORT ?? 8788);
const RPC = `http://127.0.0.1:${PORT}`;
// A fresh label per run: reusing one means the fork already has that day settled, and the demo would print
// "already published and settled" instead of a day. That happened, and it looked like a broken demo.
const LABEL = process.env.DEMO_LABEL ?? `demo-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
const BLOCK_TIME = process.env.DEMO_BLOCK_TIME ?? '0.25';
// Long enough that the slow part of the setup (open + approve, about 100s on a fork) cannot eat the window.
const DEMO_BLOCKS = process.env.DEMO_BLOCKS ?? '1200';

if (!process.env.SEPOLIA_RPC_URL && existsSync('.env')) {
  process.env.SEPOLIA_RPC_URL = parseEnv(readFileSync('.env', 'utf8')).SEPOLIA_RPC_URL;
}
if (!process.env.SEPOLIA_RPC_URL) {
  console.error('SEPOLIA_RPC_URL is needed to fork from. Set it in .env — any Sepolia endpoint works.');
  process.exit(2);
}

const children: ChildProcess[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Run a command, inherit its output, and stop the demo loudly if it fails. */
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
    children.push(child);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} exited ${code}`))));
    child.on('error', reject);
  });
}

const capture = (cmd: string, args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args);
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('exit', (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`${cmd} exited ${code}`))));
    child.on('error', reject);
  });

const cleanup = () => {
  for (const c of children) { try { c.kill('SIGTERM'); } catch { /* already gone */ } }
};
process.on('SIGINT', () => { cleanup(); process.exit(130); });

// ---- 1. the fork ---------------------------------------------------------------------------------------------
console.log(`\n▶ forking ${new URL(process.env.SEPOLIA_RPC_URL).host} into a local chain on ${PORT} (${BLOCK_TIME}s blocks)`);
const anvil = spawn('anvil', ['--fork-url', process.env.SEPOLIA_RPC_URL!, '--chain-id', '11155111',
  '--block-time', BLOCK_TIME, '--port', String(PORT), '--silent'], { stdio: ['ignore', 'ignore', 'pipe'] });
children.push(anvil);
anvil.stderr.on('data', (d) => { const s = String(d); if (/error|panic/i.test(s)) process.stderr.write(s); });

for (let i = 0; i < 60; i++) {
  await sleep(500);
  try { await capture('cast', ['block-number', '--rpc-url', RPC]); break; } catch { /* still booting */ }
}
// Mining is left entirely to anvil's --block-time. Both ways of pushing it from here made it stop confirming
// (automine + interval stopped mining outright; setIntervalMining alone timed a write out), which is the sort of
// thing only running it teaches.

// ---- 2. the wallets -------------------------------------------------------------------------------------------
// The same keys as .env, on a chain where their ETH costs nothing. A fork of Sepolia already has their balances,
// but topping them up means the demo cannot fail on "insufficient funds" halfway through a take.
const keys = ['PROVIDER_PK', 'OWNER_PK', 'BROADCASTER_PK', 'AGENT_GOVERNED_PK', 'AGENT_RESEARCH_PK', 'AGENT_BATCH_PK', 'AGENT_MONITOR_PK'];
const fund = ['0x1D714518c498246BA2e4f37805a3b4d8b98d9007', '0x120b41FE7B8be3e708595b837076e4819b90F9eB',
  '0x1431Ce71De07eb01158b0881F6198618bBA2239b', '0xd79f78Dff53094293ad0c9D738E799A81E86073C',
  '0x1f9A7E57A2EE739cE3cD27Ed579005EA705bE8fB', '0xbE73855F65DaD63F4306aAA824bA25bd7E2B0417',
  '0xb67D6Ae45134C8A7b2ba4d8aFe8A4e289bdCC7fD'];
for (const account of fund) {
  await capture('cast', ['rpc', 'anvil_setBalance', account, '0x56BC75E2D63100000', '--rpc-url', RPC]); // 100 ETH
}
const missing = keys.filter((k) => !process.env[k] && !(existsSync('.env') && parseEnv(readFileSync('.env', 'utf8'))[k]));
if (missing.length) console.warn(`· note: ${missing.join(', ')} not set; the demo may stop before settlement`);

// ---- 3. the gateway, pointed at the fork ---------------------------------------------------------------------
// The agents redeem through the gateway named in ENS, so the demo rewrites that record to the local process. On a
// fork this is a local write; it is the reason the demo can show a completion at all.
// The keys come from .env and are handed to the children explicitly... except for the values the demo owns. The
// first version merged .env *after* the overrides, so PORT came from .env and the gateway bound 8787 while the
// agents asked 8788 — eight minutes into a run, as an ECONNREFUSED.
const fromFile = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
const env: NodeJS.ProcessEnv = {
  ...fromFile,
  DOTENV: 'ignore',                 // the caller's environment must win over .env, or the fork is ignored
  SEPOLIA_RPC_URL: RPC,
  PORT: String(GATEWAY_PORT),
  GATEWAY_PUBLIC_URL: `http://127.0.0.1:${GATEWAY_PORT}`,
};
for (const k of Object.keys(env)) if (env[k] === '') delete env[k];
// FAKE_AUCTION and LOOKALIKE are for the rejection demo; left set, the treasurer points at an auction that closed
// weeks ago and the demo dies with "open a fresh lookalike first" — which is exactly what happened the first time.
delete env.FAKE_AUCTION;
delete env.LOOKALIKE;

console.log('▶ starting the gateway against the fork');
const gateway = spawn('npx', ['tsx', 'provider/gateway.ts'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
children.push(gateway);
let gatewayLog = '';
gateway.stdout.on('data', (d) => { gatewayLog += d; });
gateway.stderr.on('data', (d) => { gatewayLog += d; });
let gatewayUp = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  try {
    const r = await fetch(`http://127.0.0.1:${GATEWAY_PORT}/healthz`);
    if (r.ok) { gatewayUp = true; break; }
  } catch { /* booting */ }
}
if (!gatewayUp) {
  console.error(`✗ the demo gateway never answered on ${GATEWAY_PORT}:\n${gatewayLog.split('\n').slice(-8).join('\n')}`);
  cleanup();
  process.exit(1);
}
console.log(`· gateway up on ${GATEWAY_PORT}${/up on (\d+)/.exec(gatewayLog)?.[1] !== String(GATEWAY_PORT) ? ' (warning: it logged a different port)' : ''}`);

// Publish the local gateway on the fork so the agents and the Redeemer flow agree with each other.
await run('npx', ['tsx', 'scripts/demo-set-gateway.ts', `http://127.0.0.1:${GATEWAY_PORT}`], env);

// ---- 4. the day -----------------------------------------------------------------------------------------------
console.log('\n▶ the day: open → approve → four agents → sweep (this is scripts/day-cycle.ts, unchanged)\n');
const started = Date.now();
try {
  await run('npx', ['tsx', 'scripts/day-cycle.ts', LABEL], { ...env, FAST: '1', DEMO_WINDOW: '1', DEMO: '1', DEMO_BLOCKS });
} catch (e) {
  console.error(`\n✗ the day did not finish: ${(e as Error).message}`);
  console.error(gatewayLog.split('\n').slice(-12).join('\n'));
  cleanup();
  process.exit(1);
}

// ---- 5. what happened -----------------------------------------------------------------------------------------
const day = `${LABEL}.${process.env.PROVIDER_ENS ?? 'dayahead.eth'}`;
const lines = existsSync('agents/log.jsonl')
  ? readFileSync('agents/log.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.day === day)
  : [];
const settled = lines.filter((e) => e.step === 'settled');
const redeemed = lines.filter((e) => e.step === 'redeemed');
const bids = lines.filter((e) => e.step === 'bid');
const secs = Math.round((Date.now() - started) / 1000);
// Read the result off the fork's auction rather than the log: the log says what the agents did, the contract says
// what actually happened, and a demo that reports its own success is not evidence of anything.
const auction = lines.find((e) => e.auction)?.auction as string | undefined;
const call = async (fn: string, fmt = (v: bigint) => String(v)) => {
  if (!auction) return '—';
  try {
    // `cast call` prints "990000000000000000000 [9.9e20]", so the number is the first token, not the whole line.
    const raw = (await capture('cast', ['call', auction, fn, '--rpc-url', RPC])).trim().split(/\s+/)[0];
    return fmt(BigInt(raw));
  } catch { return '—'; }
};
const sold = await call('totalCleared()(uint256)', (v) => (Number(v) / 1e18).toFixed(2));
const raised = await call('currencyRaised()(uint256)', (v) => (Number(v) / 1e18).toFixed(6));
const clearing = await call('clearingPrice()(uint256)', (v) => (Number(v) / 2 ** 96).toExponential(2));
const graduated = await call('isGraduated()(bool)', (v) => (v === 1n ? 'yes' : 'no')).catch(() => '—');
console.log(`\n✔ day ${day} in ${secs}s`);
console.log(`  auction        ${auction ?? '—'}`);
console.log(`  graduated      ${graduated} · ${sold} credits sold · ${raised} ETH raised · clearing ${clearing}`);
console.log(`  bids           ${bids.length} on chain (${lines.filter((e) => e.step === 'bid-skipped').length} refused by the guardrails and logged)`);
console.log(`  completions    ${redeemed.length} (${redeemed.filter((e) => e.verified).length} verified)`);
for (const r of redeemed.slice(0, 2)) console.log(`   · ${r.agent}: ${String(r.output ?? '').slice(0, 90)}…`);
console.log('\nNothing above touched the real chain: it is a fork, the ETH is worthless, and the log entry is real.');
cleanup();
process.exit(0);
