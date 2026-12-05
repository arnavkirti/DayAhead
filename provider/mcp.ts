// provider/mcp.ts: the market over MCP, so an agent can find it by name and use it without our code.
//
// The ENS brief asks for agents that publish "what they do and how to reach it over MCP or A2A". This is the server
// half: three tools over JSON-RPC 2.0, served by the same process that sells the credits, advertised on the name as
// `agent-endpoint[mcp]`. A client that resolves `dayahead.eth` can call the market without reading this repository.
//
// Tools are read-only on purpose. Bidding needs a wallet and a signature, and an MCP endpoint that spends money for
// whoever calls it is a bug waiting to be found.
import type { Address } from 'viem';
import { q96ToEth } from '../shared/cca';
import type { Market } from '../shared/txview';

export type McpDeps = {
  root: string;
  day: () => { name: string; auction: Address; credit: Address } | undefined;
  market: (auction: Address) => Promise<Market>;
  /// The gateway's own base URL, for the pay-instructions tool.
  self: () => string;
  redeemer: Address;
};

const tools = [
  {
    name: 'dayahead_day',
    description: 'The delivery day currently published on ENS: auction, credit, phase, clearing price and how much is left.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'dayahead_price',
    description: 'What one credit costs right now, in ETH: the clearing price, the floor, and what a bid of N credits at the clearing would deposit.',
    inputSchema: {
      type: 'object',
      properties: { credits: { type: 'number', description: 'how many credits you want to price (default 1)' } },
      additionalProperties: false,
    },
  },
  {
    name: 'dayahead_how_to_pay',
    description: 'How to spend credits for a completion: the redeemer contract, the gateway endpoint, and the call that burns a credit.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

const text = (t: string) => ({ content: [{ type: 'text', text: t }] });

export async function handleMcp(body: any, deps: McpDeps): Promise<any> {
  const id = body?.id ?? null;
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

  switch (body?.method) {
    case 'initialize':
      return reply({
        protocolVersion: body?.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'dayahead', version: '1.0.0' },
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;                                        // notifications have no response
    case 'tools/list':
      return reply({ tools });
    case 'ping':
      return reply({});
    case 'tools/call': {
      const name = body?.params?.name;
      const args = body?.params?.arguments ?? {};
      const day = deps.day();
      if (!day) return fail(503, 'no day is published on ENS right now');
      try {
        if (name === 'dayahead_day') {
          const m = await deps.market(day.auction);
          const phase = m.head < m.startBlock ? 'opens soon' : m.head > m.endBlock ? 'settled' : 'bidding';
          return reply(text(JSON.stringify({
            name: day.name, auction: day.auction, credit: day.credit, phase,
            blocksLeft: Number(m.head > m.endBlock ? 0n : m.endBlock - m.head),
            clearingEthPerCredit: Number(q96ToEth(m.clearingQ96)), floorEthPerCredit: Number(q96ToEth(m.floorQ96)),
            soldPercent: m.soldPct, raisedEth: Number(m.raisedWei) / 1e18, graduated: m.graduated,
          }, null, 2)));
        }
        if (name === 'dayahead_price') {
          const m = await deps.market(day.auction);
          const credits = Number(args.credits ?? 1);
          const price = Number(q96ToEth(m.clearingQ96));
          return reply(text(JSON.stringify({
            credits, clearingEthPerCredit: price, floorEthPerCredit: Number(q96ToEth(m.floorQ96)),
            depositEthAtClearing: credits * price,
            note: 'a bid deposits credits × your ceiling; you pay credits × the clearing. The two are only equal if you bid at the clearing.',
          }, null, 2)));
        }
        if (name === 'dayahead_how_to_pay') {
          return reply(text(JSON.stringify({
            gateway: `${deps.self()}`,
            flow: ['POST /v1/jobs {agent, prompt, credits?, source?} → 402 {jobId, pay}',
              'pay: redeemer.spend(credit, amountWei, jobId)',
              'POST /v1/jobs/{jobId}/complete {txHash} → {output, verified, attempts}'],
            redeemer: deps.redeemer, credit: day.credit,
            note: 'the gateway serves a completion only after it sees a Spent event naming that job, spender and amount',
          }, null, 2)));
        }
        return fail(-32602, `unknown tool: ${name}`);
      } catch (e) {
        return fail(500, String((e as Error).message).split('\n')[0].slice(0, 200));
      }
    }
    default:
      return fail(-32601, `unknown method: ${body?.method}`);
  }
}
