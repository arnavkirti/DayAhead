// scripts/ens-delegate.ts: give an agent the right to edit one record of its own name, and prove it cannot edit
// anyone else's.
//
//   npm run ens:delegate -- research-2
//   npm run ens:delegate -- batch --key agent-context
//
// The first version of this script passed a DNS-encoded *name* to `grantSetterRoles` and reverted with no decodable
// data. The resolver's own ABI says why: the argument is **ABI-encoded setter calldata** — a whole call to `setText`
// or `setAddress` — and `decodeSetter` turns it into (argument, resource, role bitmap). So delegation is per record
// key, not per name: an agent can be allowed to write its `agent-context` and nothing else.
import { encodeFunctionData, type Address } from 'viem';
import { publicClient, walletFor, walletWith, env, send, etherscan } from '../shared/config';
import { dns, resolverAbi, writeRecords, KEYS } from '../shared/ens';
import { fleetKeyFor } from '../shared/fleet';
import { logEvent } from '../agents/eventlog';

const label = process.argv[2] ?? 'research-2';
const keyIdx = process.argv.indexOf('--key');
const recordKey = keyIdx > 0 ? process.argv[keyIdx + 1] : KEYS.agentContext;
const ROOT = env('PROVIDER_ENS');
const name = `${label}.${ROOT}`;

const KEY_ALIAS: Record<string, string> = { treasury: 'AGENT_GOVERNED_PK' };
const envName = KEY_ALIAS[label] ?? `AGENT_${label.replace(/-/g, '_').toUpperCase()}_PK`;
const pk = process.env[envName] ? undefined : fleetKeyFor(label);
const agent = process.env[envName] ? walletFor(envName) : pk ? walletWith(pk) : undefined;
if (!agent) { console.error(`no signer for ${label}`); process.exit(1); }

const resolver = await publicClient.getEnsResolver({ name });
if (!resolver) { console.error(`${name} does not resolve`); process.exit(2); }

// The delegation: "this account may call setText(name, key, …)". Not "may edit the name" — one record, one key.
// The value is irrelevant: `decodeSetter` reads only the name and the key out of the calldata. A placeholder keeps
// the encoding honest about the call it describes.
const setter = encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dns(name), recordKey, ''] });
const tx = await send(walletFor('PROVIDER_PK').writeContract({
  address: resolver, abi: resolverAbi, functionName: 'grantSetterRoles',
  args: [setter, agent.account.address], account: walletFor('PROVIDER_PK').account!, chain: walletFor('PROVIDER_PK').chain,
}));
console.log(`granted ${label} the right to set "${recordKey}" on ${name} · ${etherscan(tx.transactionHash)}`);

// 1. The agent writes its own record with its own key — this would revert without the grant above.
const own = await send(writeRecords(agent, publicClient, ROOT, [
  { name, key: recordKey, value: `DayAhead bidder "${label}". This record was last written by the agent itself, under a per-record grant from the name owner: ${new Date().toISOString().slice(0, 10)}.` },
]));
console.log(`  ${label} wrote its own "${recordKey}" · ${etherscan(own.transactionHash)}`);
const readBack = await publicClient.getEnsText({ name, key: recordKey }).catch(() => null);
console.log(`  read back: ${(readBack ?? '(empty)').slice(0, 80)}…`);

// 2. The same key tries someone else's record. This is the interesting half, and the answer is not the one the
//    intuition expects: on this resolver a grant is scoped to the *record* (the whole tree served by one record id)
//    and to the key — not to the name. So the write succeeds. Rather than pretend otherwise, the script states it,
//    repairs the name it just wrote to, and records the finding.
const other = label === 'batch' ? 'monitor' : 'batch';
const otherName = `${other}.${ROOT}`;
let overreach = false;
try {
  const before = (await publicClient.getEnsText({ name: otherName, key: recordKey }).catch(() => null)) ?? '';
  const crossed = await send(writeRecords(agent, publicClient, ROOT, [
    { name: otherName, key: recordKey, value: 'this write must not be allowed' },
  ]));
  overreach = true;
  console.log(`  ${label} COULD write ${otherName} (${etherscan(crossed.transactionHash)}) — the grant is per record, not per name`);
  // Put the neighbour's record back the way it was. Leave evidence in the log, not in someone else's identity.
  await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, ROOT, [{ name: otherName, key: recordKey, value: before }]));
  console.log(`  ${otherName} restored by the name owner`);
} catch (e) {
  console.log(`  ${label} refused on ${otherName} · ${String((e as Error).message).split('\n')[0].slice(0, 90)}`);
}
logEvent(label, { step: 'ens-delegate', recordKey, target: name, scope: overreach ? 'record-wide, not name-wide' : 'name-only', txHash: tx.transactionHash, agentWrite: own.transactionHash });
