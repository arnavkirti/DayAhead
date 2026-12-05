// provider/app.ts: the gateway's routes, with the chain and the model injected.
//
// Everything that touches Sepolia or an LLM arrives through `deps`, so the routes can be tested over real HTTP with
// neither: the tests in provider/app.test.ts start this app on port 0 and talk to it. provider/gateway.ts supplies
// the real dependencies and listens.
import express, { type Express, type Request } from 'express';
import { readFileSync, writeFileSync } from 'node:fs';
import { encodePacked, keccak256, type Address, type Hex } from 'viem';
import { creditsToWei, weiToCredits } from '../shared/credits';
import { liveDayView, type Market, type LiveBid } from '../shared/txview';
import { callerKey, createLimiter, type Limiter, type LimiterConfig } from '../shared/ratelimit';
import { handleMcp } from './mcp';

export type Profile = Record<string, any>;
export type Decision = { plan: { rationale: string; bids: { kind: string; credits: number; maxPriceEth: number }[] }; bids: { kind: string; credits: number; maxPriceEth: number; amountWei: bigint }[]; dropped: unknown[]; guardrails: unknown[] };
export type Receipt = { transactionHash: Hex; blockNumber: bigint; status: string; to: Address | null; logs: readonly { address: Address; topics: readonly Hex[]; data: Hex }[] };
export type JobDone = { output: string; txHash: Hex; verified: boolean; method: 'model' | 'extractive'; missing: number; attempts: number };
export type Job = { agent: Address; prompt: string; creditsWei: bigint; credit: Address; source?: string; done?: JobDone };

export type GatewayDeps = {
  root: string;
  redeemer: Address;
  /** Which day is currently published, and why not, when it is not. */
  day: () => { name: string; auction: Address; credit: Address } | undefined;
  dayError: () => string;
  /** The running market plus every bid seen so far (the caller owns the scan cache). */
  dayView: (auction: Address) => Promise<{ market: Market; bids: LiveBid[] }>;
  /** The four persona files, the market, and the same decide() the real agents run. Nothing is signed. */
  decideAgent: (label: string) => Promise<{ profile: Profile; market: Market; decision: Decision }>;
  receipt: (hash: Hex) => Promise<Receipt>;
  /** Spent-event match plus the model call; only reached after a payment is seen on chain. */
  completeJob: (job: Job) => Promise<Omit<JobDone, 'txHash'>>;
  /** True when a payment for this job is visible in the receipt. */
  paidFor: (job: Job, jobId: Hex, receipt: Receipt) => boolean;
  agentLog: () => unknown[];
  /** Decode a receipt into sentences. Injected so the route needs no ABIs and the tests need no chain. */
  describeTx: (receipt: Receipt) => { events: unknown[]; summary: string[] };
  log?: (msg: string) => void;
};

export const PROFILES = ['research', 'batch', 'monitor', 'treasury'] as const;

/**
 * Two limits per route class: a burst a person can use while clicking around, and a daily ceiling that a crawler
 * cannot exhaust. `jobs`/`complete` do work; `decide` spends a model key; `day` is polled by the live panel.
 */
export const DEFAULT_LIMITS: LimiterConfig = {
  perKey: {
    jobs: { burst: 5, perMinute: 6 },
    complete: { burst: 10, perMinute: 20 },
    decide: { burst: 3, perMinute: 6 },
    tx: { burst: 20, perMinute: 60 },
    day: { burst: 30, perMinute: 120 },
  },
  perDay: { jobs: 200, complete: 500, decide: 120, tx: 5_000, day: 20_000 },
};

export function createApp(deps: GatewayDeps, options: { limiter?: Limiter; limits?: LimiterConfig } = {}): Express {
  const limiter = options.limiter ?? createLimiter(options.limits ?? DEFAULT_LIMITS);
  // Jobs survive a restart. The gateway runs on a free instance that sleeps, and a job whose 402 was answered a
  // minute before the process went to sleep used to vanish — the agent had paid and there was nothing to complete.
  const JOBS_FILE = process.env.GATEWAY_JOBS_FILE ?? '.gateway-jobs.json';
  const loadJobs = (): [Hex, Job][] => {
    try {
      const raw = JSON.parse(readFileSync(JOBS_FILE, 'utf8')) as [Hex, string][];
      return raw.map(([id, j]) => [id, reviver(j)] as [Hex, Job]);
    } catch { return []; }
  };
  const saveJobs = (m: Map<Hex, Job>) => {
    try { writeFileSync(JOBS_FILE, JSON.stringify([...m].map(([id, j]) => [id, replacer(j)]))); } catch { /* read-only host */ }
  };
  // bigint does not survive JSON, so credit amounts travel as strings.
  const replacer = (j: Job) => ({ ...j, creditsWei: j.creditsWei.toString() });
  const reviver = (j: string | Job): Job => { const o = (typeof j === 'string' ? JSON.parse(j) : j) as Job & { creditsWei: string }; return { ...o, creditsWei: BigInt(o.creditsWei) }; };
  const jobs = new Map<Hex, Job>(loadJobs());
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // CORS first, and the preflight answer has to carry the origin header too: sent before this middleware, the 204
  // looked fine in curl and the browser still blocked the POST behind it. Agents never preflight; a page does.
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    next();
  });
  app.use((req, res, next) => {
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  /** Refuse a call over the limit with a status a client can act on, not a 500 that looks like a bug. */
  const guard = (routeClass: keyof typeof DEFAULT_LIMITS.perKey) =>
    (req: Request, res: any, next: () => void) => {
      const refusal = limiter.check(routeClass, callerKey(req.headers as Record<string, unknown>, req.socket?.remoteAddress));
      if (!refusal) return next();
      res.setHeader('Retry-After', String(refusal.retryAfterSec));
      deps.log?.(`rate limited ${routeClass} · ${refusal.reason}`);
      return res.status(429).json({ error: 'rate limited', reason: refusal.reason, limit: refusal.limit, retryAfterSec: refusal.retryAfterSec });
    };

  const unresolved = (res: any) =>
    res.status(503).json({ error: `no day resolved for ${deps.root}`, detail: deps.dayError() || 'still resolving' });

  // ---- the 402 flow ------------------------------------------------------------
  app.post('/v1/jobs', guard('jobs'), (req, res) => {
    const { agent, prompt, credits = 1, source } = req.body as { agent: Address; prompt: string; credits?: number | string; source?: string };
    if (!agent || !prompt) return res.status(400).json({ error: 'agent and prompt are required' });
    const day = deps.day();
    if (!day) return unresolved(res);
    let creditsWei: bigint;
    // A job may buy a fraction of a credit: an outbid bidder's dust is otherwise unspendable.
    try { creditsWei = creditsToWei(credits); } catch (e) { return res.status(400).json({ error: (e as Error).message }); }
    const jobId = keccak256(encodePacked(['address', 'string', 'uint256'], [agent, prompt, BigInt(Date.now())]));
    jobs.set(jobId, { agent, prompt, creditsWei, credit: day.credit, source });
    saveJobs(jobs);
    res.status(402).json({ jobId, pay: { redeemer: deps.redeemer, credit: day.credit, amount: creditsWei.toString(), fn: 'spend(address,uint256,bytes32)' } });
  });

  app.post('/v1/jobs/:id/complete', guard('complete'), async (req, res) => {
    const id = req.params.id as Hex;
    const job = jobs.get(id);
    if (!job) return res.status(404).json({ error: 'unknown job' });
    if (job.done) return res.json(job.done); // idempotent
    try {
      const receipt = await deps.receipt(req.body.txHash as Hex);
      if (!deps.paidFor(job, id, receipt)) return res.status(402).json({ error: 'no matching Spent event' });
      const done = await deps.completeJob(job);
      job.done = { ...done, txHash: receipt.transactionHash };
      saveJobs(jobs);
      res.json(job.done);
    } catch (e) {
      res.status(500).json({ error: String((e as Error).message).split('\n')[0].slice(0, 200) });
    }
  });

  app.get('/v1/jobs', guard('jobs'), (_req, res) => res.json([...jobs.entries()].map(([id, j]) => ({
    id, agent: j.agent, credits: weiToCredits(j.creditsWei), creditsWei: j.creditsWei.toString(),
    prompt: j.prompt.slice(0, 120), sourceLen: j.source?.length ?? 0,
    done: !!j.done, verified: j.done?.verified, method: j.done?.method, missing: j.done?.missing,
    attempts: j.done?.attempts, output: j.done?.output?.slice(0, 400),
  }))));

  // ---- live market ---------------------------------------------------------------
  // The last view that worked. A throttled RPC must not turn a panel a judge is watching into a 500: if the chain
  // cannot be read right now, the page gets the previous view marked stale, and the band says so.
  let lastDayView: { auction: Address; body: unknown } | undefined;
  app.get('/v1/day', guard('day'), async (_req, res) => {
    const day = deps.day();
    if (!day) return unresolved(res);
    try {
      const { market, bids } = await deps.dayView(day.auction);
      const body = { day: day.name, auction: day.auction, ...liveDayView(market, bids), updatedAt: Math.floor(Date.now() / 1000) };
      lastDayView = { auction: day.auction, body };
      res.json(body);
    } catch (e) {
      const why = String((e as Error).message).split('\n')[0].slice(0, 200);
      if (lastDayView && lastDayView.auction === day.auction) return res.json({ ...(lastDayView.body as object), stale: true, error: why });
      res.status(503).json({ error: 'the chain could not be read', detail: why });
    }
  });

  // ---- run an agent from the page -------------------------------------------------
  app.post('/v1/agents/decide', guard('decide'), async (req, res) => {
    const label = String((req.body ?? {}).agent ?? 'research');
    if (!PROFILES.includes(label as (typeof PROFILES)[number])) return res.status(400).json({ error: `agent must be one of ${PROFILES.join(', ')}` });
    if (!deps.day()) return unresolved(res);
    try {
      const started = Date.now();
      const { profile, market: m, decision } = await deps.decideAgent(label);
      res.json({
        agent: label, persona: profile.persona, walletCapEth: profile.walletCapEth,
        day: deps.day()!.name, sent: false, ms: Date.now() - started,
        market: {
          clearingEth: Number(m.clearingQ96) / 2 ** 96, soldPct: m.soldPct, floorEth: Number(m.floorQ96) / 2 ** 96,
          head: Number(m.head), end: Number(m.endBlock), graduated: m.graduated,
          phase: m.head < m.startBlock ? 'before' : m.head > m.endBlock ? 'settled' : 'bidding',
        },
        rationale: decision.plan.rationale,
        asked: decision.plan.bids.map((b) => ({ kind: b.kind, credits: b.credits, maxPriceEth: b.maxPriceEth })),
        bids: decision.bids.map((b) => ({ kind: b.kind, credits: b.credits, maxPriceEth: b.maxPriceEth, amountEth: Number(b.amountWei) / 1e18 })),
        dropped: decision.dropped, guardrails: decision.guardrails,
      });
    } catch (e) {
      res.status(500).json({ error: String((e as Error).message).split('\n')[0].slice(0, 240) });
    }
  });

  // ---- audit a transaction ----------------------------------------------------
  app.get('/v1/tx/:hash', guard('tx'), async (req, res) => {
    const hash = String(req.params.hash);
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return res.status(400).json({ error: 'a transaction hash is 0x followed by 64 hex characters' });
    try {
      const rcpt = await deps.receipt(hash as Hex);
      const { events, summary } = deps.describeTx(rcpt);
      res.json({ hash, block: Number(rcpt.blockNumber), status: rcpt.status, to: rcpt.to, logs: rcpt.logs.length, events, summary,
        explorer: `https://sepolia.etherscan.io/tx/${hash}` });
    } catch (e) {
      res.status(404).json({ error: `not found on Sepolia: ${String((e as Error).message).split('\n')[0].slice(0, 140)}` });
    }
  });

  // ---- MCP -------------------------------------------------------------------
  // One endpoint, three read-only tools, so a client that found the name on ENS can use the market without our code.
  // The `mcp` route class is rate limited like the rest: an unauthenticated endpoint that reads the chain is still an
  // endpoint that costs us RPC quota.
  app.post('/mcp', guard('day'), async (req, res) => {
    const day = deps.day();
    const out = await handleMcp(req.body, {
      root: deps.root,
      day: () => day,
      market: async (auction) => (await deps.dayView(auction)).market,
      self: () => process.env.GATEWAY_PUBLIC_URL ?? '',
      redeemer: deps.redeemer,
    });
    if (out === null) return res.status(202).end();
    res.json(out);
  });

  // The console's reasoning feed: the agents' JSON-lines log, newest last.
  app.get('/v1/agent-log', guard('day'), (_req, res) => res.json(deps.agentLog()));

  // The platform's health check needs a route that answers before the day resolves: a 503 readiness probe would
  // restart a service that is merely waiting on ENS. It also reports what is left of today's budgets.
  app.get('/healthz', (_req, res) => res.json({
    ok: true, root: deps.root, day: deps.day()?.name ?? null, resolving: !deps.day(), error: deps.dayError() || undefined,
    budget: { decide: limiter.remaining('decide'), jobs: limiter.remaining('jobs'), complete: limiter.remaining('complete'), tx: limiter.remaining('tx') },
  }));

  app.get('/', (_req, res) => res.json({
    service: 'dayahead-gateway',
    root: deps.root,
    redeemer: deps.redeemer,
    day: deps.day()?.name ?? null,
    flow: ['POST /v1/jobs {agent, prompt, credits?, source?} -> 402 {jobId, pay}', 'POST /v1/jobs/:id/complete {txHash} -> {output, verified, attempts}'],
    feeds: ['GET /v1/jobs', 'GET /v1/agent-log', 'GET /v1/day', 'GET /v1/tx/:hash', 'GET /healthz', 'POST /mcp (MCP: 3 read-only tools)'],
    limits: DEFAULT_LIMITS.perDay,
  }));

  return app;
}
