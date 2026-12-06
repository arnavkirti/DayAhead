// scripts/fleet-repair.ts: one-off. Put the retired agent's name back on its own address, then publish the regrown
// generation under a name of its own.
//
// Why this exists: the first run of fleet:cycle pruned `research` and then regrew it as `research`, because the
// "taken" list was read after the prune and no longer contained the name it had just retired. The spawn overwrote the
// old agent's records with a new wallet. The bug is fixed (a pruned name is never reusable, and fleet-spawn refuses a
// name that already has an address). This script puts the chain back the way the records claim it should be.
//
//   npm run fleet:repair
import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { writeRecords, KEYS } from '../shared/ens';
import { FLEET_KEYS_FILE } from '../shared/fleet';
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = env('PROVIDER_ENS');
const provider = walletFor('PROVIDER_PK');
const keys = JSON.parse(readFileSync(FLEET_KEYS_FILE, 'utf8'));
const regrown = keys.research;                       // the wallet the buggy spawn created and funded
if (!regrown?.address) throw new Error('no spawned wallet to rescue');

// The original research agent's address, from .env — the one that made 19 days of bids.
const original = process.env.AGENT_RESEARCH_ADDRESS!;
const oldName = `research.${ROOT}`;
const newName = `research-2.${ROOT}`;

const r1 = await send(writeRecords(provider, publicClient, ROOT, [
  { name: oldName, addr: original as `0x${string}` },
  { name: oldName, key: KEYS.agentStatus, value: 'pruned' },
  { name: oldName, key: KEYS.agentGeneration, value: '1' },
]));
console.log(`${oldName} back on ${original} · ${etherscan(r1.transactionHash)}`);

// The regrown generation gets its own name, carrying the wallet that was already funded.
const r2 = await send(writeRecords(provider, publicClient, ROOT, [
  { name: newName, addr: regrown.address },
  {
    name: newName, key: KEYS.agentContext,
    value: `DayAhead bidder "research-2" (generation 2, role research). Spawned under ${ROOT} to replace the retired ` +
      `research agent, which earned 8 verified completions for 0.13443 ETH. Buys next-day inference capacity in CCA ` +
      `auctions published at ${ROOT}; reachable over MCP at the root's agent-endpoint record.`,
  },
  { name: newName, key: KEYS.agentStatus, value: 'live' },
  { name: newName, key: KEYS.agentGeneration, value: '2' },
  { name: newName, key: KEYS.agentParent, value: ROOT },
  { name: newName, key: KEYS.agentEndpoint('mcp'), value: `${(process.env.GATEWAY_PUBLIC_URL ?? '').replace(/\/$/, '')}/mcp` },
  { name: ROOT, key: KEYS.agents, value: 'batch,monitor,treasury,research-2' },
]));
console.log(`${newName} published · ${etherscan(r2.transactionHash)}`);

// Move the spawned key to its new label, so `npm run agent -- research-2` finds it.
keys['research-2'] = { ...regrown, generation: 2, role: 'research', renamedFrom: 'research' };
delete keys.research;
writeFileSync(FLEET_KEYS_FILE, JSON.stringify(keys, null, 2), { mode: 0o600 });
console.log('fleet key relabelled research → research-2 (key never printed)');
