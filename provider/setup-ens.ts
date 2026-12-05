// provider/setup-ens.ts: one-time. Root records + one subname per agent, all on the root's resolver.
//   npx tsx --env-file=.env provider/setup-ens.ts
import { type Address } from 'viem';
import { publicClient, walletFor, env, addr, send, etherscan } from '../shared/config';
import { writeRecords, KEYS, type Rec } from '../shared/ens';

const ROOT = env('PROVIDER_ENS');
const provider = walletFor('PROVIDER_PK');
// label -> address that bids (the governed agent bids from its BasicAccount, not its key)
// Agents whose address isn't in .env yet are skipped; re-run this script after gov:mint to add treasury.
const candidates: Record<string, string | undefined> = {
  research: process.env.AGENT_RESEARCH_ADDRESS,
  batch: process.env.AGENT_BATCH_ADDRESS,
  monitor: process.env.AGENT_MONITOR_ADDRESS,
  treasury: process.env.GOVERNED_ACCOUNT,
};
const agents = Object.fromEntries(Object.entries(candidates).filter(([, a]) => !!a)) as Record<string, Address>;
const recs: Rec[] = [
  { name: ROOT, key: KEYS.description, value: 'DayAhead: a day-ahead market for AI inference capacity' },
  // `url` is a standard ENS key (ENSIP-5) and the ENS app renders it as the name's site, so the name is a way into
  // the market rather than only a way to find one.
  { name: ROOT, key: KEYS.url, value: 'https://dayahead.vercel.app' },
  { name: ROOT, key: KEYS.gateway, value: env('GATEWAY_PUBLIC_URL') },
  { name: ROOT, key: KEYS.redeemer, value: addr('REDEEMER') },
  { name: ROOT, key: KEYS.agents, value: Object.keys(agents).join(',') },
];
for (const [label, a] of Object.entries(agents)) {
  const name = `${label}.${ROOT}`;
  recs.push({ name, addr: a });
  recs.push({ name, key: KEYS.agentContext, value: `DayAhead bidder "${label}". Buys next-day inference capacity in CCA auctions published at ${ROOT}.` });
}
const r = await send(writeRecords(provider, publicClient, ROOT, recs));
console.log('ENS records written', etherscan(r.transactionHash));
