// scripts/publish-agent-endpoints.ts: publish where the agents can be reached, per ENSIP-26.
//
// ENSIP-26 defines `agent-endpoint[<protocol>]` next to `agent-context`: one place a client looks to learn what an
// agent is and how to talk to it. DayAhead's agents are purchasers, not assistants, so the endpoint they publish is
// the market's MCP server — a client that resolves the name can price and inspect the day and then pay for a
// completion, without reading this repository.
//
//   npm run ens:endpoints
import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { writeRecords, KEYS } from '../shared/ens';

const root = env('PROVIDER_ENS');
const mcp = `${(process.env.GATEWAY_PUBLIC_URL ?? '').replace(/\/$/, '')}/mcp`;
if (!mcp.startsWith('http')) { console.error('GATEWAY_PUBLIC_URL is not set; nothing to publish'); process.exit(1); }

const labels = ['research', 'batch', 'monitor', 'treasury'];
const recs = [
  { name: root, key: KEYS.agentEndpoint('mcp'), value: mcp },
  ...labels.map((l) => ({
    name: `${l}.${root}`,
    key: KEYS.agentEndpoint('mcp'),
    value: mcp,
  })),
  // The context record is the entry point: it says what this agent is, and points at the endpoint above.
  ...labels.map((l) => ({
    name: `${l}.${root}`,
    key: KEYS.agentContext,
    value: `DayAhead bidder "${l}": buys next-day inference capacity in Uniswap CCA auctions published at ${root}. ` +
      `Workload and budget live in the day's records; the market it buys from is reachable over MCP at ${mcp}.`,
  })),
];

const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, root, recs));
console.log(`${recs.length} records · agent-endpoint[mcp] = ${mcp} · ${etherscan(r.transactionHash)}`);
