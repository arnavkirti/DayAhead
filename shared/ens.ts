// shared/ens.ts: DayAhead's ENS layout. Every name is served by the root name's Permissioned Resolver
// (ENSv2 "subnames as resolver records"), so the provider writes all records with one multicall.
import { encodeFunctionData, parseAbi, toHex, type Address, type Hex, type PublicClient, type WalletClient } from 'viem';
import { normalize, packetToBytes } from 'viem/ens';

export const resolverAbi = parseAbi([
  'function setText(bytes name, string key, string value)',
  // ENSIP-24 data records: the same shape, with bytes as the value. This is where ENSIP-28 (owned accounts) and
  // ENSIP-31 (payment preferences) live.
  'function setData(bytes name, string key, bytes value)',
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function multicall(bytes[] data) returns (bytes[])',
  'function grantSetterRoles(bytes setter, address account)',
]);
export const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));

/**
 * ENSIP-25 identifies a registry by its ERC-7930 interoperable address rather than a bare contract address, so the
 * same key works across chains: version(2) | chain type(2) | chain reference(length-prefixed) | address
 * (length-prefixed). For EVM the chain type is 0x0000 and the reference is the EIP-155 chain id in as few bytes as
 * the id needs — Sepolia's 11155111 is three: 0xaa36a7.
 */
export function erc7930(chainId: number, address: Address): string {
  const hex = address.toLowerCase().replace(/^0x/, '');
  let id = BigInt(chainId).toString(16);
  if (id.length % 2) id = `0${id}`;
  const refLen = (id.length / 2).toString(16).padStart(2, '0');
  return `0x00010000${refLen}${id}14${hex}`;
}

/** Text-record keys. `agent-context` comes from ENSIP-26 (draft); the rest are DayAhead's own. */
export const KEYS = {
  description: 'description',
  agentContext: 'agent-context',
  gateway: 'dayahead.gateway',
  redeemer: 'dayahead.redeemer',
  next: 'dayahead.next', // label of the next delivery day, e.g. "dec-05"
  agents: 'dayahead.agents', // comma-separated agent labels
  auction: 'dayahead.auction',
  credit: 'dayahead.credit',
  window: 'dayahead.window', // "<unix start>-<unix end>"
  hook: 'dayahead.hook',
  status: (label: string) => `dayahead.status.${label}`,
  /** On an agent's own name: `live` or `pruned`. The root's `agents` list is the authority; this says why. */
  agentStatus: 'agent-status',
  /** Which generation of its role this agent is, and the name it was spawned under. */
  agentGeneration: 'agent-generation',
  agentParent: 'agent-parent',
  /** ENSIP-25: `agent-registration[<registry ERC-7930>][<agentId>]` = "1" attests name ↔ registry entry. */
  agentRegistration: (registry: string, agentId: number | string) => `agent-registration[${registry}][${agentId}]`,
  /** Where the registry lives, so a reader does not have to decode it out of a key. */
  registry: 'dayahead.registry',
  /** ENSIP-28: the accounts a name controls on a chain, plus the consent proof for each. */
  accounts: (chainId: number) => `accounts[${chainId}]`,
  accountsChains: 'accounts-chains',
  accountProof: (chainId: number, account: string) => `accounts[${chainId}][${account.toLowerCase()}]`,
  /** ENSIP-31: accepted assets, concatenated as ERC-7930 entries. */
  paymentPreference: 'payment-preference',
  // A readable copy of the treasurer's guard policy; the account's own whitelist is the authority.
  policyAccount: 'dayahead.policy.account',
  policyBid: 'dayahead.policy.bid',
  policySpend: 'dayahead.policy.spend',
  policyUpdated: 'dayahead.policy.updated',
  // The day's rule, on the day: what it must raise to graduate, its floor, and its size. A reader with only the
  // name can see the terms the auction was opened under, without decoding a factory event.
  reserve: 'dayahead.reserve',
  floor: 'dayahead.floor',
  supply: 'dayahead.supply',
  /** Standard ENSIP-5 keys we also set, so the ENS app has something to render for the name itself. */
  url: 'url',
  /** ENSIP-26: where to reach the agent — `agent-endpoint[mcp]`, `agent-endpoint[a2a]`. */
  agentEndpoint: (protocol: string) => `agent-endpoint[${protocol}]`,
} as const;

export type Rec =
  | { name: string; key: string; value: string }
  | { name: string; addr: Address }
  /** ENSIP-24 data record: bytes written with setData rather than setText. */
  | { name: string; dataKey: string; data: Hex };

export async function writeRecords(wallet: WalletClient, client: PublicClient, root: string, recs: Rec[]) {
  const resolver = await client.getEnsResolver({ name: normalize(root) }); // look it up fresh, never hardcode
  const calls = recs.map((r) =>
    'addr' in r
      ? encodeFunctionData({ abi: resolverAbi, functionName: 'setAddress', args: [dns(r.name), 60n, r.addr] })
      : 'data' in r
        ? encodeFunctionData({ abi: resolverAbi, functionName: 'setData', args: [dns(r.name), r.dataKey, r.data] })
        : encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dns(r.name), r.key, r.value] }),
  );
  return wallet.writeContract({
    address: resolver, abi: resolverAbi, functionName: 'multicall', args: [calls],
    account: wallet.account!, chain: wallet.chain,
  });
}

export type Day = {
  label: string; name: string; auction: Address; credit: Address; window: [bigint, bigint]; hook?: Address;
  /** The terms the day was opened under, when it published them: graduate above `reserveEth`, floor `floorEth`. */
  reserveEth?: number; floorEth?: number; supplyCredits?: number;
};

/** Environment that may not exist: shared/ens.ts is typechecked for the browser too, where `process` is absent. */
const envOf = () => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

/** Everything an agent or the console needs, starting from nothing but the provider's name.
 *  `dayLabel` reads a day other than `dayahead.next`, which is what sweeping an older day needs. */
export async function discover(client: PublicClient, root: string, dayLabel?: string) {
  // The offline demo runs against a fork, and a fork has no ENSv2 gateway: text records resolve through an offchain
  // service the fork cannot reach. `DEMO_DAY` carries the same facts the records would (written by open-day to
  // `.day-<label>.json`), so the demo exercises every other part of the system honestly. It is a documented stub, and
  // the one line it logs says so.
  const demoDay = envOf().DEMO_DAY;
  if (demoDay && (!dayLabel || dayLabel === JSON.parse(demoDay).label)) {
    const d = JSON.parse(demoDay) as Day & { gateway?: string };
    console.log(`· discovery stubbed for the offline demo: ${d.name} (a fork has no ENS gateway)`);
    return {
      gateway: d.gateway ?? '',
      redeemer: (envOf().REDEEMER ?? '') as Address,
      day: {
        label: d.label, name: d.name, auction: d.auction, credit: d.credit,
        window: [BigInt(d.window[0]), BigInt(d.window[1])] as [bigint, bigint],
        reserveEth: d.reserveEth, floorEth: d.floorEth, supplyCredits: d.supplyCredits,
      },
      agentLabels: ['research', 'batch', 'monitor', 'treasury'],
    };
  }
  const text = (name: string, key: string) => client.getEnsText({ name: normalize(name), key });
  const [gateway, redeemer, next, agents] = await Promise.all([
    text(root, KEYS.gateway), text(root, KEYS.redeemer), text(root, KEYS.next), text(root, KEYS.agents),
  ]);
  if (!gateway || !redeemer || !next) throw new Error(`${root} is missing DayAhead records`);
  const label = dayLabel ?? next;
  const dayName = `${label}.${root}`;
  const [auction, credit, window, hook, reserve, floor, supply] = await Promise.all([
    text(dayName, KEYS.auction), text(dayName, KEYS.credit), text(dayName, KEYS.window), text(dayName, KEYS.hook),
    text(dayName, KEYS.reserve), text(dayName, KEYS.floor), text(dayName, KEYS.supply),
  ]);
  if (!auction || !credit || !window) throw new Error(`${dayName} is missing auction records`);
  const [s, e] = window.split('-').map(BigInt);
  const day: Day = {
    label, name: dayName, auction: auction as Address, credit: credit as Address, window: [s, e],
    hook: (hook || undefined) as Address | undefined,
    // Optional: days opened before these records existed simply do not have them.
    reserveEth: reserve ? Number(reserve) : undefined,
    floorEth: floor ? Number(floor) : undefined,
    supplyCredits: supply ? Number(supply) : undefined,
  };
  return { gateway, redeemer: redeemer as Address, day, agentLabels: agents ? agents.split(',') : [] };
}
