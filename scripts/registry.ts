// scripts/registry.ts: register the fleet in the on-chain agent registry, then attest it from the names.
//
//   npm run registry -- register   # each live agent registers itself, with its own key
//   npm run registry -- attest     # the name owner writes agent-registration[...] = "1" per agent
//   npm run registry -- check      # read it all back the way a verifier would
//
// ENSIP-25 verification runs in both directions: the registry entry names its ENS name, and the ENS name carries a
// text record whose key contains the registry (as an ERC-7930 address) and the agent id. The name owner writes that
// record, so the attestation belongs to the name — the registry only stores the claim, it cannot make it true.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { publicClient, walletFor, walletWith, env, send, etherscan } from '../shared/config';
import { writeRecords, KEYS, erc7930, type Rec } from '../shared/ens';
import { fleetKeyFor } from '../shared/fleet';
import { logEvent } from '../agents/eventlog';

const ROOT = env('PROVIDER_ENS');
const REGISTRY = (process.env.AGENT_REGISTRY ?? '0xBDd6d6b145dcF01A473219364a1cc733fB45B12E') as `0x${string}`;
const CHAIN_ID = Number(process.env.CHAIN_ID ?? 11155111);
// The registry's ERC-7930 address: what goes inside the record key, so the key names the chain as well as the contract.
const INTEROP = erc7930(CHAIN_ID, REGISTRY);

const registryAbi = [
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [{ name: 'agentURI', type: 'string' }, { name: 'ensName', type: 'string' }], outputs: [{ name: 'agentId', type: 'uint256' }] },
  { type: 'function', name: 'getAgent', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'tuple', components: [{ name: 'owner', type: 'address' }, { name: 'agentURI', type: 'string' }, { name: 'ensName', type: 'string' }, { name: 'registeredAt', type: 'uint64' }] }] },
  { type: 'function', name: 'nextAgentId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'event', name: 'AgentRegistered', inputs: [{ name: 'agentId', type: 'uint256', indexed: true }, { name: 'owner', type: 'address', indexed: true }, { name: 'agentURI', type: 'string', indexed: false }] },
] as const;

const mode = process.argv[2] ?? 'check';
const live = ((await publicClient.getEnsText({ name: ROOT, key: KEYS.agents }).catch(() => null)) ?? '')
  .split(',').map((s) => s.trim()).filter(Boolean);

/** A live agent's own signer: .env for the originals, the git-ignored fleet file for spawned ones. */
// The treasury signs through the governed account, so its key is stored under that name rather than one derived from
// its label. `treasury` bids from the account, and the account's owner is this key.
const KEY_ALIAS: Record<string, string> = { treasury: 'AGENT_GOVERNED_PK' };
function signerFor(label: string) {
  const envName = KEY_ALIAS[label] ?? `AGENT_${label.toUpperCase()}_PK`;
  if (process.env[envName]) return walletFor(envName);
  const pk = fleetKeyFor(label);
  return pk ? walletWith(pk) : undefined;
}

/**
 * Ids are assigned in order, so an entry is found by reading the registry's own getter rather than by decoding events:
 * a verifier starting from a registry entry already has the id; this side only has the name.
 */
async function findIdFor(label: string): Promise<number | undefined> {
  const name = `${label}.${ROOT}`;
  const next = Number(await publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: 'nextAgentId' }));
  for (let id = 1; id < next; id++) {
    const a = await publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: 'getAgent', args: [BigInt(id)] });
    if (a.agentURI === name) {
      writeJson({ ...readJson(), [label]: { agentId: id, name } });
      return id;
    }
  }
  return undefined;
}

const readJson = (): Record<string, any> => (existsSync('registry.json') ? JSON.parse(readFileSync('registry.json', 'utf8')) : {});
const writeJson = (v: unknown) => writeFileSync('registry.json', JSON.stringify(v, null, 1) + '\n');

if (mode === 'register') {
  for (const label of live) {
    const id0 = await findIdFor(label);
    if (id0) { console.log(`${label}: already agent ${id0}`); continue; }
    const w = signerFor(label);
    if (!w) { console.log(`${label}: no signer available, skipped`); continue; }
    const name = `${label}.${ROOT}`;
    const tx = await send(w.writeContract({
      address: REGISTRY, abi: registryAbi, functionName: 'register',
      args: [name, name], account: w.account!, chain: w.chain,
    }));
    const id = await findIdFor(label);
    console.log(`${label} → agent ${id} · owner ${w.account.address} · ${etherscan(tx.transactionHash)}`);
    logEvent(label, { step: 'registry-register', agentId: id, registry: REGISTRY, registryErc7930: INTEROP, txHash: tx.transactionHash });
  }
} else if (mode === 'attest') {
  const recs: Rec[] = [{ name: ROOT, key: KEYS.registry, value: `${REGISTRY} on chain ${CHAIN_ID} · ${INTEROP}` }];
  for (const label of live) {
    const id = await findIdFor(label);
    if (!id) { console.log(`${label}: not registered, no attestation`); continue; }
    recs.push({ name: `${label}.${ROOT}`, key: KEYS.agentRegistration(INTEROP, id), value: '1' });
  }
  const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, ROOT, recs));
  console.log(`${recs.length} attestation record(s) · ${etherscan(r.transactionHash)}`);
  for (const label of live) {
    const id = await findIdFor(label);
    if (id) logEvent(label, { step: 'registry-attest', agentId: id, registry: REGISTRY, registryErc7930: INTEROP, txHash: r.transactionHash });
  }
} else {
  console.log(`registry ${REGISTRY}\n  ${INTEROP}\n  next agent id ${await publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: 'nextAgentId' })}`);
  for (const label of live) {
    const name = `${label}.${ROOT}`;
    const id = await findIdFor(label);
    if (!id) { console.log(`  ${label}: no registry entry`); continue; }
    const a = await publicClient.readContract({ address: REGISTRY, abi: registryAbi, functionName: 'getAgent', args: [id] });
    const attested = await publicClient.getEnsText({ name, key: KEYS.agentRegistration(INTEROP, id) }).catch(() => null);
    console.log(`  ${label}: agent ${id} · owner ${a.owner} · claims ${a.ensName} · ${attested ? `record "${attested}" ✓` : 'record MISSING'}`);
  }
}
