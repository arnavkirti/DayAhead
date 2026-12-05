// scripts/doctor.ts: one command that answers "is this machine able to run the market right now?"
//
// Every failure we have hit in an unattended run was knowable before it happened: a missing variable, an RPC pointing
// at the wrong chain, a wallet with no gas, an ENS name that does not resolve, a gateway that is asleep, a day that has
// already ended. This checks all of it and prints a list a human can act on, without sending a transaction.
//
//   npm run doctor
import { existsSync } from 'node:fs';
import { formatEther, type Address } from 'viem';
import { publicClient, env, walletFor } from '../shared/config';
import { discover } from '../shared/ens';
import { readMarket } from '../agents/market';

type Check = { name: string; ok: boolean; detail: string; fatal?: boolean };
const checks: Check[] = [];
const note = (name: string, ok: boolean, detail: string, fatal = false) => checks.push({ name, ok, detail, fatal });

// 1. environment
const required = ['SEPOLIA_RPC_URL', 'PROVIDER_ENS', 'REDEEMER', 'PROVIDER_PK', 'OWNER_PK', 'BROADCASTER_PK',
  'AGENT_GOVERNED_PK', 'AGENT_RESEARCH_PK', 'AGENT_BATCH_PK', 'AGENT_MONITOR_PK', 'GOVERNED_ACCOUNT', 'LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL'];
const missing = required.filter((k) => !process.env[k]);
note('environment', missing.length === 0, missing.length ? `missing: ${missing.join(', ')}` : `${required.length} variables set`, true);
note('.env file', existsSync('.env'), existsSync('.env') ? 'present (it wins over the ambient environment)' : 'absent — values must come from the environment');
note('snapshot', existsSync('web/public/snapshot.json'), existsSync('web/public/snapshot.json') ? 'the console can build from it' : 'run npm run web:snapshot');

// 2. chain
let chainOk = false;
try {
  const id = await publicClient.getChainId();
  const head = await publicClient.getBlockNumber();
  chainOk = id === 11155111;
  note('rpc', chainOk, `chain ${id}${chainOk ? ' (Sepolia)' : ' — not Sepolia'}, head ${head}`, true);
} catch (e) {
  note('rpc', false, `unreachable: ${String((e as Error).message).split('\n')[0].slice(0, 80)}`, true);
}

// 3. wallets: gas to act with
if (chainOk) {
  const wallets: [string, string][] = [['provider', 'PROVIDER_PK'], ['owner', 'OWNER_PK'], ['broadcaster', 'BROADCASTER_PK'],
    ['agent:research', 'AGENT_RESEARCH_PK'], ['agent:batch', 'AGENT_BATCH_PK'], ['agent:monitor', 'AGENT_MONITOR_PK']];
  for (const [name, key] of wallets) {
    if (!process.env[key]) continue;
    try {
      const address = walletFor(key).account.address;
      const balance = await publicClient.getBalance({ address });
      note(`balance ${name}`, balance > 0n, `${formatEther(balance)} ETH · ${address}`);
    } catch (e) {
      note(`balance ${name}`, false, `unreadable: ${String((e as Error).message).split('\n')[0].slice(0, 60)}`);
    }
  }
  // The governed agent's key never pays gas: the broadcaster does, and the account holds the currency a bid needs.
  if (process.env.AGENT_GOVERNED_PK) {
    try {
      const address = walletFor('AGENT_GOVERNED_PK').account.address;
      note('governed key', true, `${address} — signs meta-requests only, so a zero gas balance is correct`);
    } catch { /* covered by the environment check */ }
  }
  if (process.env.GOVERNED_ACCOUNT) {
    try {
      const balance = await publicClient.getBalance({ address: process.env.GOVERNED_ACCOUNT as Address });
      note('balance governed account', balance > 0n, `${formatEther(balance)} ETH · bids come from here, gas does not`);
    } catch { /* an unreadable balance is already covered by the rpc check */ }
  }
}

// 4. the name, and the day it points at
if (chainOk && process.env.PROVIDER_ENS) {
  try {
    const found = await discover(publicClient, env('PROVIDER_ENS'));
    note('ens', true, `${found.day.name} → auction ${found.day.auction}`);
    const m = await readMarket(found.day.auction);
    const phase = m.head < m.startBlock ? `opens in ${m.startBlock - m.head} block(s)` : m.head > m.endBlock ? 'ended' : `bidding, ${m.endBlock - m.head} block(s) left`;
    note('current day', m.head <= m.endBlock, `${phase}${m.head > m.endBlock ? ' — agents will refuse to bid; open a new day' : ''}`);
  } catch (e) {
    note('ens', false, `discover() failed: ${String((e as Error).message).split('\n')[0].slice(0, 100)}`, true);
  }
}

// 5. the gateway the agents redeem through
if (chainOk) {
  try {
    const root = env('PROVIDER_ENS');
    const url = await publicClient.getEnsText({ name: root, key: 'dayahead.gateway' }).catch(() => null);
    if (!url) throw new Error('no dayahead.gateway record');
    const started = Date.now();
    const r = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(60_000) });
    const body: any = await r.json();
    note('gateway', r.ok, `${url} · ${Date.now() - started} ms · ${body.day ?? 'no day'} · budget ${JSON.stringify(body.budget ?? {})}`);
  } catch (e) {
    note('gateway', false, `unreachable: ${String((e as Error).message).split('\n')[0].slice(0, 80)} — agents will not redeem`);
  }
}

// 6. the model
if (process.env.LLM_API_KEY) {
  try {
    const r = await fetch(`${env('LLM_BASE_URL')}/models`, { headers: { authorization: `Bearer ${env('LLM_API_KEY')}` }, signal: AbortSignal.timeout(20_000) });
    note('model endpoint', r.ok, `${new URL(env('LLM_BASE_URL')).host} · ${r.status} · model ${process.env.LLM_MODEL ?? '—'}`);
  } catch (e) {
    note('model endpoint', false, `unreachable: ${String((e as Error).message).split('\n')[0].slice(0, 70)}`);
  }
}

const width = Math.max(...checks.map((c) => c.name.length));
for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name.padEnd(width)}  ${c.detail}`);
const fatal = checks.filter((c) => !c.ok && c.fatal);
console.log(`\n${checks.filter((c) => c.ok).length}/${checks.length} checks pass${fatal.length ? ` · ${fatal.length} blocking` : ''}`);
process.exit(fatal.length ? 1 : 0);
