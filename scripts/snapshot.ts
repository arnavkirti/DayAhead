// scripts/snapshot.ts: build web/public/snapshot.json from the agent log and the chain.
//   npm run web:snapshot            -> writes the snapshot the console renders
// Every number on the page comes from here: the log for what our agents did, Sepolia for what the contracts say.
// A day whose ENS record or auction cannot be read keeps its log rows and is marked `partial`, never dropped.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeAbiParameters, parseAbiParameters, type Address, type Hex } from 'viem';
import { publicClient, env, addr } from '../shared/config';
import { discover, KEYS } from '../shared/ens';
import { auctionAbi, CCA_FACTORY, factoryAbi, Q96, q96ToEth } from '../shared/cca';
import { accountAbi } from '../shared/abis';
import { inChunks } from '../shared/logs';
import { agentView, feed, lastRejection, q96ToEthNum, rejections, runs, totals, type LogEntry } from '../shared/panel';
import { guardDecisions } from '../shared/guardlog';
import { erc20Abi } from 'viem';
import { scoreAgents } from '../shared/fleet';
import { gc, owner, account, SUBMIT_BID, SPEND } from '../governance/blox';
import { readPublishedPolicy } from '../governance/policy';

const ROOT = env('PROVIDER_ENS');
const LOG = 'agents/log.jsonl';
const OUT = 'web/public/snapshot.json';

const log: LogEntry[] = existsSync(LOG)
  ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
  : [];
// `npm run demo` writes to the same log, on a fork that is not Sepolia. Those days are excluded here rather than
// rendered: the console's whole claim is that every row is a real auction, and a fork row would quietly break it.
// (They stay in the log because the log is a record of what ran, not of what counts.)
// Fork runs are labelled `demo` or `demo-<stamp>`; both must go, or a mock day appears in a table whose whole claim is
// that every row is a real auction. (One such row reached the page and inflated the totals by a day.)
const rs = runs(log).filter((r) => !/^demo/.test(r.label));

const read = <T>(address: Address, functionName: string, args?: any[]) =>
  publicClient.readContract({ address, abi: auctionAbi, functionName, args } as any) as Promise<T>;

type DayFacts = {
  requiredEth?: number; floorEth?: number; raisedEth?: number; clearingEth?: number; soldCredits?: number;
  supplyCredits?: number; startBlock?: number; endBlock?: number; sweepCurrencyBlock?: number;
  sweepUnsoldBlock?: number; graduated?: boolean; credit?: Address; partial?: string;
  curve?: { block: number; clearingEth: number }[];
};

/** requiredCurrencyRaised is not a getter: it only exists in the AuctionCreated config blob, so it is decoded.
 *  open-day deploys the auction ~25 blocks before startBlock, and the public RPC caps eth_getLogs at a 10-block
 *  range, so the scan is a narrow window read in chunks rather than a scan from genesis. */
async function requiredFromFactory(auction: Address, near: bigint): Promise<{ requiredEth: number; floorEth: number } | undefined> {
  const fromBlock = near > 40n ? near - 40n : 0n;
  const logs = await inChunks(fromBlock, near, (f, t) =>
    publicClient.getContractEvents({ address: CCA_FACTORY, abi: factoryAbi, eventName: 'AuctionCreated',
      args: { auction }, fromBlock: f, toBlock: t })).catch(() => []);
  const configData = (logs[0] as any)?.args?.configData as Hex | undefined;
  if (!configData) return undefined;
  const [p] = decodeAbiParameters(
    parseAbiParameters('(address currency, address tokensRecipient, address fundsRecipient, uint64 startBlock, uint64 endBlock, uint64 claimBlock, uint256 tickSpacing, address validationHook, uint256 floorPrice, uint128 requiredCurrencyRaised, bytes auctionStepsData)'),
    configData,
  ) as any[];
  return { requiredEth: Number(p.requiredCurrencyRaised) / 1e18, floorEth: q96ToEthNum(p.floorPrice) };
}

const days = [];
for (const r of rs) {
  let facts: DayFacts = { partial: 'not published: no ENS record for this label' };
  try {
    const found = await discover(publicClient, ROOT, r.label);
    const a = found.day.auction;
    // One retry with a pause: the public RPC throttles bursts, and an unattended runner that hits it once should
    // not lose the day. (Run 47540494102 rebuilt every single day as "HTTP request failed." and committed it.)
    // The public RPC throttles hard once a build reads seventeen days back to back: 3 tries with a short pause was
    // not enough, and the build refused (correctly) rather than writing a partial page. Five tries, doubling backoff.
    const readAny = async <T,>(fn: () => Promise<T>, tries = 5): Promise<T> => {
      for (let i = 1; ; i++) {
        try { return await fn(); } catch (e) {
          if (i >= tries) throw e;
          await new Promise((res) => setTimeout(res, 2_000 * i));
        }
      }
    };
    const [graduated, raised, cleared, clearing, supply, start, end, sweepC, sweepT] = await readAny(() => Promise.all([
      read<boolean>(a, 'isGraduated'), read<bigint>(a, 'currencyRaised'), read<bigint>(a, 'totalCleared'),
      read<bigint>(a, 'clearingPrice'), read<bigint>(a, 'totalSupply'), read<bigint>(a, 'startBlock'),
      read<bigint>(a, 'endBlock'), read<bigint>(a, 'sweepCurrencyBlock'), read<bigint>(a, 'sweepUnsoldTokensBlock'),
    ]));
    const req = await requiredFromFactory(a, start).catch(() => undefined);
    // The auction's own price history, so the page can draw the curve it is describing.
    const cps = await inChunks(start, end, (f, t) =>
      publicClient.getContractEvents({ address: a, abi: auctionAbi, eventName: 'CheckpointUpdated', fromBlock: f, toBlock: t })
    ).catch(() => []);
    const curve = cps.map((l) => ({ block: Number(l.args.blockNumber), clearingEth: q96ToEthNum(l.args.clearingPriceQ96) }));
    facts = {
      graduated, raisedEth: Number(raised) / 1e18, clearingEth: Number((clearing * 10n ** 18n) / Q96) / 1e18,
      soldCredits: Number(cleared) / 1e18, supplyCredits: Number(supply) / 1e18,
      startBlock: Number(start), endBlock: Number(end), sweepCurrencyBlock: Number(sweepC), sweepUnsoldBlock: Number(sweepT),
      requiredEth: req?.requiredEth, floorEth: req?.floorEth, credit: found.day.credit, curve,
      // The terms as published on the day's own ENS record. The factory decode above is the chain's word; these are
      // what a reader with only the name would find, which is the point of publishing them.
      rule: { reserveEth: found.day.reserveEth, floorEth: found.day.floorEth, supplyCredits: found.day.supplyCredits },
    };
  } catch (e) {
    facts = { partial: String((e as Error).message).split('\n')[0].slice(0, 160) };
  }
  days.push({ ...r, auction: r.auction ?? undefined, chain: facts });
  await new Promise((res) => setTimeout(res, 400));   // pace the reads; the RPC bills a burst as abuse
  // The chain is the authority on graduation and on what was raised: a day whose settle lines predate the
  // logging rewrite has no `settled` row at all, and counting only the log made four graduating days look like two.
  if (facts.graduated !== undefined) r.graduated = facts.graduated;
  if (facts.raisedEth !== undefined) r.spentEth = facts.raisedEth;
  if (facts.clearingEth !== undefined) r.clearingEth = facts.clearingEth;
}

/** The governed account's posture, read the same way governance/check.ts does: the account is the authority. */
const whitelisted = async (selector: Hex) =>
  (await publicClient.readContract({
    address: account(), abi: accountAbi, functionName: 'getFunctionWhitelistTargets', args: [selector],
    account: owner.account,
  }).catch(() => []) as readonly Address[]);

// The gateway URL comes from ENS, the same record the agents read, so the page cannot point somewhere stale.
const record = await discover(publicClient, ROOT).catch(() => undefined);
const gov = {
  account: account(),
  submitBidTargets: await whitelisted(SUBMIT_BID),
  spendTargets: await whitelisted(SPEND),
  redeemer: addr('REDEEMER'),
  root: ROOT,
  gateway: record?.gateway,
  nextDay: record?.day.name,
  // The readable copy of the guard policy, read back from ENS the way a stranger would find it. The account's own
  // whitelist (above) is the authority; this is what the name publishes.
  publishedPolicy: await readPublishedPolicy().catch(() => undefined),
};

// Exactly the records a stranger would read, so the console can show the discovery step instead of describing it.
const ensText = async (name: string, key: string) => publicClient.getEnsText({ name, key }).catch(() => null);

// The registry assigns ids in order; the author's name is enough to recover an id, which is what a verifier coming
// from the name side needs.
const REGISTRY_ABI = [
  { type: 'function', name: 'nextAgentId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'getAgent', stateMutability: 'view', inputs: [{ name: 'agentId', type: 'uint256' }], outputs: [{ type: 'tuple', components: [{ name: 'owner', type: 'address' }, { name: 'agentURI', type: 'string' }, { name: 'ensName', type: 'string' }, { name: 'registeredAt', type: 'uint64' }] }] },
] as const;
async function readRegistryId(label: string): Promise<number | null> {
  const reg = process.env.AGENT_REGISTRY;
  if (!reg) return null;
  // A throttled RPC must not read as "this agent is unregistered": that is the difference between a missing
  // attestation and a failed lookup, and the page would state the wrong one.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const next = Number(await publicClient.readContract({ address: reg as `0x${string}`, abi: REGISTRY_ABI, functionName: 'nextAgentId' }));
      for (let id = 1; id < next; id++) {
        const a = await publicClient.readContract({ address: reg as `0x${string}`, abi: REGISTRY_ABI, functionName: 'getAgent', args: [BigInt(id)] });
        if (a.agentURI === `${label}.${ROOT}`) return id;
      }
      return null;
    } catch { await new Promise((r) => setTimeout(r, 1200 * (attempt + 1))); }
  }
  return null;
}
const ensRecords = async (name: string, keys: string[]) => {
  const values = await Promise.all(keys.map((k) => ensText(name, k)));
  return keys.map((k, i) => ({ name, key: k, value: values[i] })).filter((r) => r.value !== null);
};
const ens = {
  root: ROOT,
  rootRecords: await ensRecords(ROOT, [KEYS.description, KEYS.url, KEYS.gateway, KEYS.redeemer, KEYS.next, KEYS.agents, KEYS.registry]),
};

// The fleet: the root's list is the authority for who is in it, the agents' own records say why, and the ranking is
// computed from the same log as everything else. A spawned agent that has not bid yet appears with zero evidence,
// which is the honest thing to show for a name that exists but has not traded.
const fleetList = (await ensText(ROOT, KEYS.agents)) ?? '';
const fleetLive = fleetList.split(',').map((s) => s.trim()).filter(Boolean);
const registryRecord = (await ensText(ROOT, KEYS.registry)) ?? '';
const registryAddr = (process.env.AGENT_REGISTRY ?? '').toLowerCase();
// The record carries the plain address and the ERC-7930 form; the longer hex run is the interoperable one, and it
// is the one the attestation key is built from.
const interop = (registryRecord.match(/0x[0-9a-f]+/gi) ?? []).sort((a, b) => b.length - a.length)[0] ?? '';
const fleet = {
  root: ROOT,
  // ENSIP-25 in one object: the registry as an ERC-7930 address, and per agent the id it was given plus whether the
  // name owner's attestation is actually there. A missing tick means the claim exists in the registry but the name
  // has not agreed to it, which is exactly the distinction the ENSIP exists to make.
  registry: {
    address: registryAddr || null,
    interop,
    chainId: 11155111,
    members: await Promise.all(fleetLive.map(async (label) => {
      const id = await readRegistryId(label);
      // A throttled read must not be published as "not attested": that is an accusation against our own chain state.
      // Retry, and if the answer still will not come, say so rather than invent a false.
      let attested: boolean | null = false;
      if (interop && id) {
        attested = null;
        for (let i = 0; i < 3 && attested === null; i++) {
          try {
            attested = !!(await publicClient.getEnsText({ name: `${label}.${ROOT}`, key: KEYS.agentRegistration(interop, id) }));
          } catch {
            await new Promise((r) => setTimeout(r, 900 * (i + 1)));
          }
        }
      }
      return { label, agentId: id ?? null, attested };
    })),
  },
  members: await Promise.all(
    fleetLive.map(async (label) => ({
      label,
      name: `${label}.${ROOT}`,
      status: (await ensText(`${label}.${ROOT}`, KEYS.agentStatus)) ?? 'unknown',
      generation: Number((await ensText(`${label}.${ROOT}`, KEYS.agentGeneration)) ?? '1'),
      address: await publicClient.getEnsAddress({ name: `${label}.${ROOT}` }).catch(() => null),
    })),
  ),
  ranking: scoreAgents(log as never),
  episodes: log
    .filter((e) => e.step === 'fleet-spawn' || e.step === 'fleet-prune' || e.step === 'fleet-repair')
    .map((e) => ({ t: Number(e.t ?? 0), agent: e.agent, step: e.step as 'fleet-spawn' | 'fleet-prune' | 'fleet-repair', note: e.note as string | undefined,
      role: String(e.role ?? ''), why: e.why as string | undefined, fundedEth: e.fundedEth as number | undefined,
      txHash: e.txHash as string | undefined })),
};

// Outside participants: wallets that are not in the fleet, have no profile and no model. Counted apart from our agents,
// because "our agents bid" and "a stranger bid" are different claims.
const externalBids = log.filter((e) => e.step === 'external-bid');
// An outside bid needs an outcome, not just a deposit: a judge asks "so what happened to it?". The answer is on
// chain — what the auction still holds in credits, and what the buyer holds — and it is read here rather than asserted
// in a caption. `unclaimed` means the bid filled and nobody has collected the tokens; `lost` means the auction cleared
// above it and the currency is still withdrawable by that address.
// Look the day up in the built day list, which is where the credit token and auction address live. (The run objects
// carry the log, not the chain reads, and looking there produced "unknown" for every outcome.)
const dayByName = new Map(days.map((d) => [d.name, d]));
const erc20Balance = async (token: string | undefined, who: string) => {
  if (!token) return null;
  try { return Number(await publicClient.readContract({ address: token as `0x${string}`, abi: erc20Abi, functionName: 'balanceOf', args: [who as `0x${string}`] }) as bigint) / 1e18; }
  catch { return null; }
};
const external = {
  bidders: [...new Set(externalBids.map((e) => String(e.buyer)))],
  bids: await Promise.all(externalBids.map(async (e) => {
    const buyer = String(e.buyer);
    const dayName = String(e.day);
    const day = dayByName.get(dayName);
    const credit = day?.chain?.credit as string | undefined;
    const auction = day?.auction;
    const [held, unclaimed] = await Promise.all([
      erc20Balance(credit, buyer),
      erc20Balance(credit, auction ?? ''),
    ]);
    return {
      buyer, day: dayName, credits: Number(e.credits ?? 0), ceilingEth: Number(e.ceilingEth ?? 0),
      depositEth: Number(e.depositEth ?? 0), bidId: Number(e.bidId ?? 0), tx: e.txHash as string | undefined,
      credit, clearingEth: Number(day?.chain?.clearingEth ?? 0),
      buyerCredits: held, auctionUnclaimed: unclaimed,
      status: held === null || unclaimed === null ? 'unknown' : held > 0 ? 'claimed' : unclaimed > 0 ? 'unclaimed' : 'none',
    };
  })),
  totalEth: externalBids.reduce((a, e) => a + Number(e.depositEth ?? 0), 0),
};

const rejection = lastRejection(log);
const snap = {
  generatedAt: Math.floor(Date.now() / 1000),
  chainId: 11155111,
  root: ROOT,
  totals: { ...totals(rs, log), rejections: log.filter((e) => e.step === 'rejection-demo').length },
  days,
  // Agent cards are for agents in the fleet. The outside buyer and the day-level log lines are not agents with a
  // persona and a decision, and rendering them as cards produced a "No decision recorded" panel with nothing behind it.
  agents: agentView(rs, log).filter((a) => fleetLive.includes(a.agent)),
  fleet,
  external,
  feed: feed(log, 40),
  governance: { ...gov, decisions: guardDecisions(log), lastRejection: rejection, minedRejections: rejections(log).length,
    attempts: log.filter((e) => e.step === 'rejection-demo').length },
  logLines: log.length,
  ens,
};

// A snapshot built while the RPC was throttling is worse than no snapshot: it looks authoritative and is wrong.
// Run 47540494102 rebuilt all sixteen days as "HTTP request failed." and committed it, so the live page lost the
// chain facts for every auction. Writing anything less than a complete build is now an error the workflow can retry.
const partial = days.filter((d) => (d.chain as { partial?: string }).partial).length;
if (partial > 0 && process.env.ALLOW_PARTIAL !== '1') {
  const bad = days.filter((d) => (d.chain as { partial?: string }).partial).map((d) => `${d.label}: ${(d.chain as { partial?: string }).partial}`);
  console.error(`${partial} of ${days.length} day(s) could not be read from the chain; refusing to overwrite ${OUT}.`);
  console.error(bad.slice(0, 6).join('\n'));
  console.error('Retry with a better RPC, or set ALLOW_PARTIAL=1 to write the build anyway.');
  process.exit(1);
}

mkdirSync('web/public', { recursive: true });
writeFileSync(OUT, JSON.stringify(snap, null, 1));
console.log(`${OUT}: ${days.length} day(s), ${snap.totals.bids} bid(s), ${snap.totals.completions} completion(s), ${log.length} log line(s)`);
