// provider/app.test.ts: the three endpoints the console and the judges call, over real HTTP, with no chain.
//
// The decoders are tested in shared/txview.test.ts; what is tested here is the part a stranger meets — status codes,
// the 503 while ENS is still resolving, the 429 when a burst runs past the limit, CORS on the preflight, and the rule
// that a completion is never served without a matching payment.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Address, Hex } from 'viem';
import { createApp, DEFAULT_LIMITS, type GatewayDeps, type Job } from './app';
import { createLimiter } from '../shared/ratelimit';
import type { Market } from '../shared/txview';

const AUCTION = '0x49e0C35b2Cd9CEAa4b9359c67Bc946763D493618' as Address;
const CREDIT = '0xf47af8a889f48ed797ae5baf4992e32c81ae7288' as Address;
const REDEEMER = '0xeb2120ae2BF34ae49aF52452FAe8989f015627eb' as Address;
const AGENT = '0x1f9A7E57A2EE739cE3cD27Ed579005EA705bE8fB' as Address;
const TX = `0x${'ab'.repeat(32)}` as Hex;

const market: Market = {
  head: 12269800n, startBlock: 12269709n, endBlock: 12269830n, clearingQ96: BigInt(Math.round(1.5e-5 * 2 ** 96)),
  soldPct: 40, supply: 1000n * 10n ** 18n, raisedWei: 6_000_000_000_000_000n, graduated: false, floorQ96: BigInt(1e-5 * 2 ** 96),
};

/** Deps with no chain and no model; each test overrides the one thing it is about. */
function deps(over: Partial<GatewayDeps> = {}): GatewayDeps {
  return {
    root: 'dayahead.eth',
    redeemer: REDEEMER,
    day: () => ({ name: 'test-6.dayahead.eth', auction: AUCTION, credit: CREDIT }),
    dayError: () => '',
    dayView: async () => ({ market, bids: [{ owner: AGENT, credits: 800, maxPriceEth: 1.5e-5, block: 12269712 }] }),
    decideAgent: async (label) => ({
      profile: { persona: `the ${label} agent`, walletCapEth: 0.015 },
      market,
      decision: {
        plan: { rationale: 'bid at the floor', bids: [{ kind: 'summarise', credits: 100, maxPriceEth: 1.4e-5 }] },
        bids: [{ kind: 'summarise', credits: 100, maxPriceEth: 1.4e-5, amountWei: 1_400_000_000_000n }],
        dropped: [], guardrails: [],
      } as any,
    }),
    receipt: async () => ({ transactionHash: TX, blockNumber: 12269712n, status: 'success', to: AUCTION, logs: [] }),
    paidFor: () => true,
    completeJob: async () => ({ output: 'a summary', verified: true, method: 'model', missing: 0, attempts: 1 }),
    agentLog: () => [{ step: 'bid', agent: 'research' }],
    describeTx: () => ({ events: [{ name: 'BidSubmitted' }], summary: ['bid: 800 credits at 1.50e-5'] }),
    ...over,
  };
}

/** Start the app on an ephemeral port, run the callback against it, close it. */
async function withServer<T>(d: GatewayDeps, fn: (base: string) => Promise<T>, limiter = createLimiter(DEFAULT_LIMITS)): Promise<T> {
  const app = createApp(d, { limiter });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const port = (server.address() as { port: number }).port;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

const get = (url: string, init?: RequestInit) => fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });

test('GET /v1/day serves the live market, and refuses honestly before ENS resolves', async () => {
  await withServer(deps(), async (base) => {
    const r = await get(`${base}/v1/day`);
    assert.equal(r.status, 200);
    const body: any = await r.json();
    assert.equal(body.phase, 'bidding');
    assert.equal(body.day, 'test-6.dayahead.eth');
    assert.equal(body.soldCredits, 400);
    assert.equal(body.bids.length, 1);
    assert.equal(body.bids[0].credits, 800);
  });

  // not resolved: a 503 that says why, not a 500 that looks like a bug
  await withServer(deps({ day: () => undefined, dayError: () => 'ENSNextNotFound' }), async (base) => {
    const r = await get(`${base}/v1/day`);
    assert.equal(r.status, 503);
    assert.match((await r.json() as any).detail, /ENSNextNotFound/);
  });
});

test('GET /v1/tx rejects a malformed hash and decodes a real one', async () => {
  await withServer(deps(), async (base) => {
    const bad = await get(`${base}/v1/tx/not-a-hash`);
    assert.equal(bad.status, 400);
    assert.match((await bad.json() as any).error, /64 hex/);

    const ok = await get(`${base}/v1/tx/${TX}`);
    assert.equal(ok.status, 200);
    const body: any = await ok.json();
    assert.equal(body.status, 'success');
    assert.equal(body.block, 12269712);
    assert.equal(body.summary[0], 'bid: 800 credits at 1.50e-5');
    assert.equal(body.explorer, `https://sepolia.etherscan.io/tx/${TX}`);
  });

  // a hash the node does not know is a 404 with the reason, not an empty 200
  await withServer(deps({ receipt: async () => { throw new Error('TransactionReceiptNotFoundError'); } }), async (base) => {
    const r = await get(`${base}/v1/tx/${TX}`);
    assert.equal(r.status, 404);
    assert.match((await r.json() as any).error, /not found on Sepolia/);
  });
});

test('POST /v1/agents/decide refuses an unknown agent and serves the four real ones', async () => {
  await withServer(deps(), async (base) => {
    const bad = await get(`${base}/v1/agents/decide`, { method: 'POST', body: JSON.stringify({ agent: 'whale' }) });
    assert.equal(bad.status, 400);
    assert.match((await bad.json() as any).error, /agent must be one of research, batch, monitor, treasury/);

    const ok = await get(`${base}/v1/agents/decide`, { method: 'POST', body: JSON.stringify({ agent: 'monitor' }) });
    assert.equal(ok.status, 200);
    const body: any = await ok.json();
    assert.equal(body.agent, 'monitor');
    assert.equal(body.sent, false);                        // nothing is signed on this path
    assert.equal(body.asked[0].credits, 100);
    assert.equal(body.market.phase, 'bidding');
  });
});

test('a burst from one caller is rate limited with a Retry-After a client can obey', async () => {
  // 3 decisions at once, then a refusal
  let t = Date.UTC(2026, 0, 1, 12);
  const limiter = createLimiter({ ...DEFAULT_LIMITS, perKey: { ...DEFAULT_LIMITS.perKey, decide: { burst: 3, perMinute: 6 } } }, { now: () => t });
  await withServer(deps(), async (base) => {
    const call = () => get(`${base}/v1/agents/decide`, { method: 'POST', body: JSON.stringify({ agent: 'research' }), headers: { 'x-forwarded-for': '203.0.113.9' } });
    for (let i = 0; i < 3; i++) assert.equal((await call()).status, 200, `burst call ${i + 1}`);
    const limited = await call();
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '10');
    const body: any = await limited.json();
    assert.equal(body.error, 'rate limited');
    assert.match(body.reason, /too many requests from this address/);
    assert.match(body.limit, /\/min/);
    // a different caller is untouched by one noisy address
    const other = await get(`${base}/v1/agents/decide`, { method: 'POST', body: JSON.stringify({ agent: 'research' }), headers: { 'x-forwarded-for': '198.51.100.4' } });
    assert.equal(other.status, 200);
    // ten seconds later the bucket has a token again
    t += 10_000;
    assert.equal((await call()).status, 200);
  }, limiter);
});

test('the shared daily budget stops everyone, not just the noisy caller', async () => {
  let t = Date.UTC(2026, 0, 1, 12);
  const limiter = createLimiter({ perKey: {}, perDay: { tx: 2 } }, { now: () => t });
  await withServer(deps(), async (base) => {
    assert.equal((await get(`${base}/v1/tx/${TX}`, { headers: { 'x-forwarded-for': '1.1.1.1' } })).status, 200);
    assert.equal((await get(`${base}/v1/tx/${TX}`, { headers: { 'x-forwarded-for': '2.2.2.2' } })).status, 200);
    const third = await get(`${base}/v1/tx/${TX}`, { headers: { 'x-forwarded-for': '3.3.3.3' } });
    assert.equal(third.status, 429);
    const body: any = await third.json();
    assert.match(body.reason, /daily budget/);
    assert.equal(body.limit, '2/day');
    // and /healthz says so, so the limit is visible rather than mysterious
    const health: any = await (await get(`${base}/healthz`)).json();
    assert.equal(health.budget.tx, 0);                      // the spent budget is reported, not hidden
  }, limiter);
});

test('the preflight carries the origin header, and the 402 flow names the payment', async () => {
  await withServer(deps(), async (base) => {
    const pre = await fetch(`${base}/v1/jobs`, { method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), '*');

    const job = await get(`${base}/v1/jobs`, { method: 'POST', body: JSON.stringify({ agent: AGENT, prompt: 'summarise this', credits: 0.5 }) });
    assert.equal(job.status, 402);
    const body: any = await job.json();
    assert.equal(body.pay.redeemer, REDEEMER);
    assert.equal(body.pay.credit, CREDIT);
    assert.equal(body.pay.amount, '500000000000000000');    // half a credit, in wei
    assert.match(body.jobId, /^0x[0-9a-f]{64}$/);

    // completing without a payment in the receipt is refused with 402, not served
    const refused = await withServer(deps({ paidFor: () => false }), async (b2) => {
      const j: any = await (await get(`${b2}/v1/jobs`, { method: 'POST', body: JSON.stringify({ agent: AGENT, prompt: 'x' }) })).json();
      return get(`${b2}/v1/jobs/${j.jobId}/complete`, { method: 'POST', body: JSON.stringify({ txHash: TX }) });
    });
    assert.equal(refused.status, 402);
    assert.match((await refused.json() as any).error, /no matching Spent event/);
  });
});

test('a paid job completes once, and asking again returns the same answer', async () => {
  let completions = 0;
  const seen: Job[] = [];
  await withServer(deps({ completeJob: async (job) => { completions++; seen.push(job); return { output: `summary for ${job.prompt}`, verified: true, method: 'model', missing: 0, attempts: 1 }; } }), async (base) => {
    const job: any = await (await get(`${base}/v1/jobs`, { method: 'POST', body: JSON.stringify({ agent: AGENT, prompt: 'three bullet points' }) })).json();
    const first: any = await (await get(`${base}/v1/jobs/${job.jobId}/complete`, { method: 'POST', body: JSON.stringify({ txHash: TX }) })).json();
    assert.equal(first.output, 'summary for three bullet points');
    assert.equal(first.verified, true);
    const again: any = await (await get(`${base}/v1/jobs/${job.jobId}/complete`, { method: 'POST', body: JSON.stringify({ txHash: TX }) })).json();
    assert.equal(again.output, first.output);
    assert.equal(completions, 1, 'a second ask must not pay the model twice');
    assert.equal(String(seen[0].creditsWei), '1000000000000000000');
  });
});

test('GET /v1/day serves the last good view, marked stale, rather than a 500 when the RPC fails', async () => {
  let fail = false;
  const base = deps({ dayView: async () => {
    if (fail) throw new Error('HTTP request failed.');
    return { market, bids: [] };
  } });
  await withServer(base, async (url) => {
    const first: any = await (await get(`${url}/v1/day`)).json();
    assert.equal(first.stale, undefined);
    fail = true;
    const r = await get(`${url}/v1/day`);
    assert.equal(r.status, 200);                       // not a 500 on a page someone is watching
    const body: any = await r.json();
    assert.equal(body.stale, true);
    assert.match(body.error, /HTTP request failed/);
    assert.equal(body.phase, first.phase);
  });
});
