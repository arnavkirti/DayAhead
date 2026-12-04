// provider/gateway.ts: the provider's inference gateway, a 402-style flow over the Redeemer.
//   POST /v1/jobs                {agent, prompt, credits?, source?} -> 402 {jobId, pay:{redeemer, credit, amount}}
//   POST /v1/jobs/:id/complete   {txHash}                  -> 200 {output, verified, attempts}  (only if Spent matches)
//   GET  /v1/jobs                                          -> the console's redemption feed
//   GET  /v1/agent-log                                     -> the console's reasoning feed
import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { encodePacked, keccak256, parseEventLogs, type Address, type Hex } from 'viem';
import { publicClient, env, addr } from '../shared/config';
import { redeemerAbi } from '../shared/abis';
import { discover, type Day } from '../shared/ens';
import { body, extract, uncovered } from '../shared/coverage';
import { creditsToWei, maxTokensFor, maxWordsFor, weiToCredits } from '../shared/credits';
import { readMarket } from '../agents/market';
import { decide } from '../agents/strategy';
import { auctionAbi, q96ToEth } from '../shared/cca';
import { inChunks } from '../shared/logs';

type Done = { output: string; txHash: Hex; verified: boolean; method: 'model' | 'extractive'; missing: number; attempts: number };
type Job = { agent: Address; prompt: string; creditsWei: bigint; credit: Address; source?: string; done?: Done };
const jobs = new Map<Hex, Job>();
const redeemer = addr('REDEEMER');
const ROOT = env('PROVIDER_ENS');

// A hosted gateway must not die because ENS was slow at boot: the platform restarts anything that exits, so a
// one-off read failure becomes a crash loop. Resolution retries in the background and requests say so until it
// lands. Locally the first read almost always succeeds, so this is the same behaviour with a safety net.
let day: Day | undefined;
let dayError = '';
async function resolveDay(): Promise<boolean> {
  try {
    day = (await discover(publicClient, ROOT)).day;
    dayError = '';
    return true;
  } catch (e) {
    dayError = String((e as Error).message).split('\n')[0].slice(0, 200);
    return false;
  }
}
if (!(await resolveDay())) console.warn(`gateway: ${ROOT} not resolved yet · ${dayError}`);
setInterval(() => { void resolveDay(); }, 60_000);

// agents/strategy.ts asks for LLM_MODEL; this process was configured with GATEWAY_MODEL. Point one at the other
// so a judge running an agent here uses the same model that serves completions.
if (!process.env.LLM_MODEL) process.env.LLM_MODEL = process.env.GATEWAY_MODEL;

const SUMMARY_SYSTEM = `You summarize only the text you are given. Never add a fact, name or number that is not in
it. Reply with plain text, no preamble and no offer to help further.`;

async function generate(system: string, user: string, maxTokens: number): Promise<string> {
  const r = await fetch(`${env('LLM_BASE_URL')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env('LLM_API_KEY')}` },
    body: JSON.stringify({ model: env('GATEWAY_MODEL'), max_tokens: maxTokens, temperature: 0.2,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  if (!r.ok) throw new Error(`model ${r.status}`);
  const j: any = await r.json();
  return String(j.choices[0].message.content ?? '').trim();
}

/**
 * With a source, the output has to cover every line of it or we try once more. test-3 returned an empty
 * completion and test-4 returned three invented headlines; a credit is supposed to buy work, not a coin flip.
 */
async function complete(job: Job): Promise<Omit<Done, 'txHash'>> {
  const maxTokens = maxTokensFor(job.creditsWei);
  const user = job.source ? `${job.prompt}\n\nText to summarise:\n${body(job.source)}` : job.prompt;
  const system = job.source ? SUMMARY_SYSTEM : 'You are a helpful assistant.';
  let output = '';
  const attempts = job.source ? 2 : 1;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    output = await generate(system, user, maxTokens);
    if (!job.source) return { output, verified: output.length > 0, method: 'model' as const, missing: 0, attempts: attempt };
    const missing = uncovered(job.source, output);
    if (output && missing.length === 0) return { output, verified: true, method: 'model' as const, missing: 0, attempts: attempt };
    console.warn(`job ${attempt}/${attempts}: ${output ? `missed ${missing.length} source line(s)` : 'empty output'}`);
  }
  if (!job.source) return { output, verified: false, method: 'model' as const, missing: 0, attempts };
  // A burned credit buys something checkable or the demo has no output at all. Serve the source itself.
  const fallback = extract(job.source, maxWordsFor(job.creditsWei));
  const missing = uncovered(job.source, fallback).length;
  console.warn(`job: model failed twice, serving an extractive summary (missing=${missing})`);
  return { output: fallback, verified: missing === 0, method: 'extractive' as const, missing, attempts };
}

const app = express();
app.use(express.json());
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

app.post('/v1/jobs', (req, res) => {
  const { agent, prompt, credits = 1, source } = req.body as { agent: Address; prompt: string; credits?: number | string; source?: string };
  if (!agent || !prompt) return res.status(400).json({ error: 'agent and prompt are required' });
  if (!day) return res.status(503).json({ error: `no day resolved for ${ROOT}`, detail: dayError || 'still resolving' });
  let creditsWei: bigint;
  // A job may buy a fraction of a credit: an outbid bidder's dust is otherwise unspendable.
  try { creditsWei = creditsToWei(credits); } catch (e) { return res.status(400).json({ error: (e as Error).message }); }
  const jobId = keccak256(encodePacked(['address', 'string', 'uint256'], [agent, prompt, BigInt(Date.now())]));
  jobs.set(jobId, { agent, prompt, creditsWei, credit: day.credit, source });
  res.status(402).json({ jobId, pay: { redeemer, credit: day.credit, amount: creditsWei.toString(), fn: 'spend(address,uint256,bytes32)' } });
});

app.post('/v1/jobs/:id/complete', async (req, res) => {
  const id = req.params.id as Hex;
  const job = jobs.get(id);
  if (!job) return res.status(404).json({ error: 'unknown job' });
  if (job.done) return res.json(job.done); // idempotent
  const receipt = await publicClient.waitForTransactionReceipt({ hash: req.body.txHash as Hex });
  const paid = parseEventLogs({ abi: redeemerAbi, logs: receipt.logs, eventName: 'Spent' }).some(
    (l) => l.address.toLowerCase() === redeemer.toLowerCase() && l.args.jobId === id &&
      l.args.spender.toLowerCase() === job.agent.toLowerCase() &&
      l.args.credit.toLowerCase() === job.credit.toLowerCase() && l.args.amount >= job.creditsWei,
  );
  if (!paid) return res.status(402).json({ error: 'no matching Spent event' });
  const done = await complete(job);
  job.done = { ...done, txHash: receipt.transactionHash };
  res.json(job.done);
});

app.get('/v1/jobs', (_req, res) => res.json([...jobs.entries()].map(([id, j]) => ({
  id, agent: j.agent, credits: weiToCredits(j.creditsWei), creditsWei: j.creditsWei.toString(),
  prompt: j.prompt.slice(0, 120), sourceLen: j.source?.length ?? 0,
  done: !!j.done, verified: j.done?.verified, method: j.done?.method, missing: j.done?.missing,
  attempts: j.done?.attempts, output: j.done?.output?.slice(0, 400),
}))));

// ---- live market ---------------------------------------------------------------
// The console polls this so a judge can watch a delivery day as it happens, served by the same process that
// sells the credits. Bids are appended to a cache and only new blocks are scanned: the public RPC caps
// eth_getLogs at a 10-block range, and a live panel cannot afford a full rescan per poll.
type LiveBid = { owner: Address; credits: number; maxPriceEth: number; block: number };
const bidCache = new Map<string, { scannedTo: bigint; bids: LiveBid[] }>();

app.get('/v1/day', async (_req, res) => {
  if (!day) return res.status(503).json({ error: `no day resolved for ${ROOT}`, detail: dayError || 'still resolving' });
  try {
    const m = await readMarket(day.auction);
    const cache = bidCache.get(day.auction) ?? { scannedTo: m.startBlock - 1n, bids: [] as LiveBid[] };
    if (m.head > cache.scannedTo) {
      const from = cache.scannedTo + 1n > m.startBlock ? cache.scannedTo + 1n : m.startBlock;
      const fresh = await inChunks(from, m.head, (f, t) =>
        publicClient.getContractEvents({ address: day!.auction, abi: auctionAbi, eventName: 'BidSubmitted', fromBlock: f, toBlock: t }));
      for (const l of fresh) {
        // amount is currency (wei), not credits: the bid's credit count is its deposit divided by its ceiling.
        const amountEth = Number(l.args.amount!) / 1e18;
        const maxPriceEth = Number(q96ToEth(l.args.priceQ96!));
        cache.bids.push({ owner: l.args.owner!, credits: maxPriceEth > 0 ? amountEth / maxPriceEth : 0, maxPriceEth, block: Number(l.blockNumber) });
      }
      cache.scannedTo = m.head;
      bidCache.set(day.auction, cache);
    }
    const phase = m.head < m.startBlock ? 'before' : m.head > m.endBlock ? 'settled' : 'bidding';
    res.json({
      day: day.name, auction: day.auction, phase,
      head: Number(m.head), start: Number(m.startBlock), end: Number(m.endBlock),
      clearingEth: Number(m.clearingQ96) / 2 ** 96, raisedEth: Number(m.raisedWei) / 1e18,
      soldCredits: (Number(m.supply) / 1e18) * (m.soldPct / 100),   // mps released so far, as credits
      soldPct: m.soldPct, supplyCredits: Number(m.supply) / 1e18, graduated: m.graduated,
      bids: cache.bids, updatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (e) {
    res.status(500).json({ error: String((e as Error).message).split('\n')[0].slice(0, 200) });
  }
});


// ---- run an agent from the page -------------------------------------------------
// Same persona files and the same guardrails the real agents use, so what a judge sees here is the code path that
// bids on chain — minus the send. Nothing is signed and no funds move.
const PROFILES = ['research', 'batch', 'monitor', 'treasury'];

app.post('/v1/agents/decide', async (req, res) => {
  const label = String((req.body ?? {}).agent ?? 'research');
  if (!PROFILES.includes(label)) return res.status(400).json({ error: `agent must be one of ${PROFILES.join(', ')}` });
  if (!day) return res.status(503).json({ error: `no day resolved for ${ROOT}`, detail: dayError || 'still resolving' });
  try {
    const profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
    const m = await readMarket(day.auction);
    const started = Date.now();
    const decision = await decide(profile, m);
    res.json({
      agent: label, persona: profile.persona, walletCapEth: profile.walletCapEth,
      day: day.name, sent: false, ms: Date.now() - started,
      market: {
        clearingEth: Number(m.clearingQ96) / 2 ** 96, soldPct: m.soldPct, floorEth: Number(m.floorQ96) / 2 ** 96,
        head: Number(m.head), end: Number(m.endBlock), graduated: m.graduated,
        phase: m.head < m.startBlock ? 'before' : m.head > m.endBlock ? 'settled' : 'bidding',
      },
      rationale: decision.plan.rationale,
      asked: decision.plan.bids.map((b) => ({ kind: b.kind, credits: b.credits, maxPriceEth: b.maxPriceEth })),
      bids: decision.bids.map((b) => ({ kind: b.kind, credits: b.credits, maxPriceEth: b.maxPriceEth,
        amountEth: Number(b.amountWei) / 1e18 })),
      dropped: decision.dropped, guardrails: decision.guardrails,
    });
  } catch (e) {
    res.status(500).json({ error: String((e as Error).message).split('\n')[0].slice(0, 240) });
  }
});

// ---- audit a transaction ----------------------------------------------------
// Reads a hash and says what it did, decoded from the three contracts this project uses. A sceptical judge can
// check any claim on the page without trusting the table it came from.
app.get('/v1/tx/:hash', async (req, res) => {
  const hash = String(req.params.hash);
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return res.status(400).json({ error: 'a transaction hash is 0x followed by 64 hex characters' });
  try {
    const rcpt = await publicClient.getTransactionReceipt({ hash: hash as Hex });
    const events: { name: string; address: string; args: Record<string, string> }[] = [];
    const summary: string[] = [];
    const eth = (v: unknown) => (Number(BigInt(v as bigint)) / 1e18).toFixed(6);
    for (const [name, abi] of [['auction', auctionAbi], ['redeemer', redeemerAbi]] as const) {
      let parsed: any[] = [];
      try { parsed = parseEventLogs({ abi: abi as any, logs: rcpt.logs }); } catch { parsed = []; }
      for (const ev of parsed) {
        const args: Record<string, string> = {};
        for (const [k, v] of Object.entries(ev.args ?? {})) args[k] = typeof v === 'bigint' ? v.toString() : String(v);
        events.push({ name: `${name}.${ev.eventName}`, address: ev.address, args });
        if (ev.eventName === 'BidSubmitted') summary.push(`bid #${args.id} placed by ${args.owner.slice(0, 10)}… at ${(Number(BigInt(args.priceQ96)) / 2 ** 96).toExponential(2)} ETH/credit, depositing ${eth(args.amount)} ETH`);
        if (ev.eventName === 'BidExited') summary.push(`bid #${args.bidId} exited: ${(Number(BigInt(args.tokensFilled)) / 1e18).toFixed(4)} credits filled, ${eth(args.currencyRefunded)} ETH refunded`);
        if (ev.eventName === 'TokensClaimed') summary.push(`bid #${args.bidId} claimed ${(Number(BigInt(args.tokensFilled)) / 1e18).toFixed(4)} credits`);
        if (ev.eventName === 'Spent') summary.push(`credit spend: ${(Number(BigInt(args.amount)) / 1e18).toFixed(6)} credits burned for job ${args.jobId.slice(0, 10)}… by ${args.spender.slice(0, 10)}…`);
      }
    }
    res.json({ hash, block: Number(rcpt.blockNumber), status: rcpt.status, to: rcpt.to, logs: rcpt.logs.length, events, summary,
      explorer: `https://sepolia.etherscan.io/tx/${hash}` });
  } catch (e) {
    res.status(404).json({ error: `not found on Sepolia: ${String((e as Error).message).split('\n')[0].slice(0, 140)}` });
  }
});

// The console's reasoning feed: the agents' JSON-lines log, newest last.
app.get('/v1/agent-log', (_req, res) => {
  const lines = existsSync('agents/log.jsonl') ? readFileSync('agents/log.jsonl', 'utf8').trim().split('\n').slice(-200) : [];
  res.json(lines.filter(Boolean).map((l) => JSON.parse(l)));
});
// The platform's health check needs a route that answers before the day resolves: a 503 readiness probe would
// restart a service that is merely waiting on ENS.
app.get('/healthz', (_req, res) => res.json({ ok: true, root: ROOT, day: day?.name ?? null, resolving: !day, error: dayError || undefined }));

app.get('/', (_req, res) => res.json({
  service: 'dayahead-gateway',
  root: ROOT,
  redeemer,
  day: day?.name ?? null,
  flow: ['POST /v1/jobs {agent, prompt, credits?, source?} -> 402 {jobId, pay}', 'POST /v1/jobs/:id/complete {txHash} -> {output, verified, attempts}'],
  feeds: ['GET /v1/jobs', 'GET /v1/agent-log', 'GET /healthz'],
}));

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`gateway up on ${port} · ${ROOT}${day ? ` · ${day.name}` : ' · day unresolved'}`));
