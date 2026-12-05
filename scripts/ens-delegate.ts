// scripts/ens-delegate.ts: give an agent the right to edit its own records, and prove it cannot edit anyone else's.
//
// The ENS brief asks for Enhanced Access Control: delegation of specific records to an agent. Our name is served by
// ENSv2's PermissionedResolver, which has `grantSetterRoles(bytes name, address account)` — so this delegates
// `research.dayahead.eth` to the research agent's own key, then has that agent write its own `agent-context`, then
// tries to write the batch agent's record with the same key and shows the refusal.
//
//   npm run ens:delegate -- research
import { normalize, type Address } from 'viem';
import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { dns, resolverAbi, writeRecords, KEYS } from '../shared/ens';

const label = process.argv[2] ?? 'research';
const root = env('PROVIDER_ENS');
const name = `${label}.${root}`;
const agentKey = `AGENT_${label.toUpperCase()}_PK`;
const agentAddress = (label === 'treasury' ? process.env.GOVERNED_ACCOUNT : process.env[`AGENT_${label.toUpperCase()}_ADDRESS`]) as Address | undefined;
if (!agentAddress) { console.error(`no address for ${label}`); process.exit(1); }

const resolver = await publicClient.getEnsResolver({ name });
if (!resolver) { console.error(`${name} does not resolve`); process.exit(2); }

console.log(`delegating ${name} setter rights to ${label} (${agentAddress}) on resolver ${resolver}`);
const tx = await send(walletFor('PROVIDER_PK').writeContract({
  address: resolver, abi: resolverAbi, functionName: 'grantSetterRoles',
  args: [dns(name), agentAddress], account: walletFor('PROVIDER_PK').account!, chain: walletFor('PROVIDER_PK').chain,
}));
console.log(`  granted · ${etherscan(tx.transactionHash)}`);

// 1. The agent writes its own record with its own key.
const mine = await send(writeRecords(walletFor(agentKey), publicClient, root, [
  { name, key: KEYS.agentContext, value: `DayAhead bidder "${label}". Buys next-day inference capacity in CCA auctions published at ${root}; this record was last written by the agent itself under delegated rights.` },
]));
console.log(`  ${label} wrote its own agent-context · ${etherscan(mine.transactionHash)}`);

// 2. The same key tries to write someone else's record. It must fail; if it does not, the delegation was too wide and
//    that is worth knowing loudly.
const other = label === 'research' ? 'batch' : 'research';
try {
  const crossed = await send(writeRecords(walletFor(agentKey), publicClient, root, [
    { name: `${other}.${root}`, key: KEYS.agentContext, value: 'this write should not be allowed' },
  ]));
  console.error(`  ✗ ${label} was able to write ${other}.${root} — the delegation is wider than intended (${etherscan(crossed.transactionHash)})`);
  process.exit(3);
} catch (e) {
  console.log(`  ${label} was refused ${other}.${root} · ${String((e as Error).message).split('\n')[0].slice(0, 90)}`);
}
console.log(`\n${name} is delegated: the agent edits its own identity and nothing else.`);
