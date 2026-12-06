// scripts/fleet-spawn.ts: spawn a new agent under the namespace, with its own key, wallet and subname.
//
//   npm run fleet:spawn -- research          # next free generation: research-2, research-3, ...
//   npm run fleet:spawn -- monitor --fund 0.02
//
// What "spawn" means here, concretely: a fresh wallet funded from the provider, a profile derived from the role's,
// and a subname under the root with the same records an original agent carries — address, agent-context,
// agent-endpoint[mcp], plus its generation and its status. After this, `npm run agent -- research-2` bids the next
// day like any other agent; that is the difference between a spawn and a mention.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { formatEther, parseEther } from 'viem';
import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { writeRecords, KEYS, erc7930, type Rec } from '../shared/ens';
import { hookAbi } from '../shared/abis';

// The subset of the agent registry this script needs. Kept here rather than in shared/abis.ts because only a spawn
// touches it.
const registryAbi = [
  { type: 'function', name: 'nextAgentId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [{ name: 'agentURI', type: 'string' }, { name: 'ensName', type: 'string' }], outputs: [{ name: 'agentId', type: 'uint256' }] },
] as const;
import { FLEET_KEYS_FILE, generationOf, nextLabel, roleOf } from '../shared/fleet';
import { logEvent } from '../agents/eventlog';

// The argument may be a role (`research`) or an explicit generation (`research-2`). An explicit label is what the
// cycle uses, so a regrown generation cannot silently take the retired agent's name.
const target = process.argv[2] ?? 'research';
const fundArg = process.argv.indexOf('--fund');
const fundEth = fundArg > 0 ? process.argv[fundArg + 1] : '0.012';

const ROOT = env('PROVIDER_ENS');
const provider = walletFor('PROVIDER_PK');

// The live fleet, as the root name publishes it. The chain is the authority, not a local file.
const listed = (await publicClient.getEnsText({ name: ROOT, key: KEYS.agents }).catch(() => null)) ?? '';
const live = listed.split(',').map((s) => s.trim()).filter(Boolean);
const role = roleOf(target);
const label = /-\d+$/.test(target) ? target : nextLabel(role, live);
const name = `${label}.${ROOT}`;

// A name that already has an address belongs to an agent that existed. Reusing it would rewrite history: the prune
// record says the old agent keeps its name for audit, and a spawn over the top would quietly undo that.
const existing = await publicClient.getEnsAddress({ name }).catch(() => null);
if (existing) {
  console.error(`${name} already has an address (${existing}); a generation takes a new name. Nothing spawned.`);
  process.exit(1);
}

// A new key per spawn. Written to a git-ignored file, never printed, never committed, and reported only as a hash of
// what it will be able to do.
const pk = generatePrivateKey();
const account = privateKeyToAccount(pk);
const keys = existsSync(FLEET_KEYS_FILE) ? JSON.parse(readFileSync(FLEET_KEYS_FILE, 'utf8')) : {};
keys[label] = { pk, address: account.address, role, generation: generationOf(label), spawnedAt: new Date().toISOString() };
writeFileSync(FLEET_KEYS_FILE, JSON.stringify(keys, null, 2), { mode: 0o600 });
console.log(`spawned ${label} · ${account.address} · key in ${FLEET_KEYS_FILE} (git-ignored, mode 600)`);

// Fund it, so it can bid on its first day without a human topping it up.
const fundTx = await send(provider.sendTransaction({
  to: account.address, value: parseEther(fundEth), account: provider.account!, chain: provider.chain,
}));
console.log(`  funded ${fundEth} ETH from the provider · ${etherscan(fundTx.transactionHash)}`);

// The bid-cap hook only lets registered agents bid, so a spawn that cannot register is not spawnable. Registering it
// here is what makes `npm run agent -- <label>` work on its first day without a human remembering this step.
const hookAddr = process.env.BID_CAP_HOOK;
if (hookAddr && hookAddr !== '0x0000000000000000000000000000000000000000') {
  const hookTx = await send(provider.writeContract({
    address: hookAddr as `0x${string}`, abi: hookAbi, functionName: 'setAgent',
    args: [account.address, true], account: provider.account!, chain: provider.chain,
  }));
  console.log(`  registered with the bid-cap hook · ${etherscan(hookTx.transactionHash)}`);
}

// Derive a profile from the role's, so the new agent inherits the workload and its own budget.
const profilePath = `agents/profiles/${label}.json`;
if (!existsSync(profilePath)) {
  const base = JSON.parse(readFileSync(`agents/profiles/${role}.json`, 'utf8'));
  writeFileSync(profilePath, JSON.stringify({ ...base, label, parent: ROOT, generation: generationOf(label) }, null, 1) + '\n');
  console.log(`  profile agents/profiles/${label}.json derived from ${role}.json`);
}

// Register the new agent in the on-chain registry too, so ENSIP-25 attestation is part of being spawned rather than
// a step someone remembers later. The id is predictable: the registry counts up from 1 and never reuses.
let agentId: number | undefined;
const registry = process.env.AGENT_REGISTRY as `0x${string}` | undefined;
if (registry) {
  agentId = Number(await publicClient.readContract({ address: registry, abi: registryAbi, functionName: 'nextAgentId' }));
  const rx = await send(wallet.writeContract({
    address: registry, abi: registryAbi, functionName: 'register',
    args: [`${label}.${ROOT}`, `${label}.${ROOT}`], account: wallet.account!, chain: wallet.chain,
  }));
  console.log(`  registered as agent ${agentId} · ${etherscan(rx.transactionHash)}`);
}

const mcp = `${(process.env.GATEWAY_PUBLIC_URL ?? '').replace(/\/$/, '')}/mcp`;
const recs: Rec[] = [
  { name, addr: account.address },
  {
    name, key: KEYS.agentContext,
    value: `DayAhead bidder "${label}" (generation ${generationOf(label)}, role ${roleOf(label)}). ` +
      `Spawned under ${ROOT} to buy next-day inference capacity in CCA auctions published there. ` +
      `Workload and budget live in the day's records; the market is reachable over MCP at ${mcp}.`,
  },
  { name, key: KEYS.agentStatus, value: 'live' },
  { name, key: KEYS.agentGeneration, value: String(generationOf(label)) },
  { name, key: KEYS.agentParent, value: ROOT },
  { name, key: KEYS.agentEndpoint('mcp'), value: mcp },
  ...(agentId ? [{ name, key: KEYS.agentRegistration(erc7930(11155111, registry!), agentId), value: '1' } as Rec] : []),
  { name: ROOT, key: KEYS.agents, value: [...live, label].join(',') },
];
const r = await send(writeRecords(provider, publicClient, ROOT, recs));
console.log(`  ${name} published, fleet now: ${[...live, label].join(',')} · ${etherscan(r.transactionHash)}`);

logEvent(label, { step: 'fleet-spawn', agentId, role: roleOf(label), generation: generationOf(label), parent: ROOT, fundedEth: Number(fundEth), txHash: r.transactionHash, fleet: [...live, label] });
console.log(`\nnext: npm run agent -- ${label}`);
