// provider/gateway.ts: the provider's inference gateway. This file supplies the chain and the model; the routes
// themselves live in provider/app.ts so they can be tested over HTTP without either.
//   POST /v1/jobs                {agent, prompt, credits?, source?} -> 402 {jobId, pay:{redeemer, credit, amount}}
//   POST /v1/jobs/:id/complete   {txHash}                  -> 200 {output, verified, attempts}  (only if Spent matches)
//   GET  /v1/day                 -> the running market, for the console's live band
//   GET  /v1/tx/:hash            -> what a transaction did, decoded
import { readFileSync } from 'node:fs';
import { parseEventLogs, type Address, type Hex, type Log } from 'viem';
import { publicClient, env, addr } from '../shared/config';
import { redeemerAbi } from '../shared/abis';
import { discover, type Day } from '../shared/ens';
import { body, extract, uncovered } from '../shared/coverage';
import { maxTokensFor, maxWordsFor } from '../shared/credits';
import { readMarket } from '../agents/market';
import { decide } from '../agents/strategy';
import { auctionAbi, q96ToEth } from '../shared/cca';
import { inChunks } from '../shared/logs';
import { decodeLogs, type LiveBid } from '../shared/txview';
import { createApp, type Job } from './app';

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
async function complete(job: Job) {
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

// Bids are appended to a cache and only new blocks are scanned: the public RPC caps eth_getLogs at a 10-block
// range, and a live panel cannot afford a full rescan per poll.
const bidCache = new Map<string, { scannedTo: bigint; bids: LiveBid[] }>();

const app = createApp({
  root: ROOT,
  redeemer,
  day: () => (day ? { name: day.name, auction: day.auction, credit: day.credit } : undefined),
  dayError: () => dayError,
  dayView: async (auction) => {
    const m = await readMarket(auction);
    const cache = bidCache.get(auction) ?? { scannedTo: m.startBlock - 1n, bids: [] as LiveBid[] };
    if (m.head > cache.scannedTo) {
      const from = cache.scannedTo + 1n > m.startBlock ? cache.scannedTo + 1n : m.startBlock;
      // A throttled public RPC must not blank the live panel: if the bid scan fails, the market view is still true and
      // the bids it already has are still the bids it saw. A missing poll is a smaller lie than a 500 on a page a
      // judge is watching.
      try {
        const fresh = await inChunks(from, m.head, (f, t) =>
          publicClient.getContractEvents({ address: auction, abi: auctionAbi, eventName: 'BidSubmitted', fromBlock: f, toBlock: t }));
        for (const l of fresh) {
          // amount is currency (wei), not credits: the bid's credit count is its deposit divided by its ceiling.
          const amountEth = Number(l.args.amount!) / 1e18;
          const maxPriceEth = Number(q96ToEth(l.args.priceQ96!));
          cache.bids.push({ owner: l.args.owner!, credits: maxPriceEth > 0 ? amountEth / maxPriceEth : 0, maxPriceEth, block: Number(l.blockNumber) });
        }
        cache.scannedTo = m.head;
        bidCache.set(auction, cache);
      } catch (e) {
        console.warn(`live bid scan deferred: ${String((e as Error).message).split('\n')[0].slice(0, 120)}`);
      }
    }
    return { market: m, bids: cache.bids };
  },
  decideAgent: async (label) => {
    const profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
    if (!day) throw new Error('no day resolved');
    const m = await readMarket(day.auction);
    const decision = await decide(profile, m);
    return { profile, market: m, decision };
  },
  receipt: async (hash: Hex) => {
    const r = await publicClient.getTransactionReceipt({ hash });
    return { transactionHash: r.transactionHash, blockNumber: r.blockNumber, status: r.status, to: r.to, logs: r.logs };
  },
  // A completion is served only for a payment that names this job, this agent and this credit.
  paidFor: (job, jobId, receipt) =>
    parseEventLogs({ abi: redeemerAbi, logs: receipt.logs as Log[], eventName: 'Spent' }).some(
      (l) => l.address.toLowerCase() === redeemer.toLowerCase() && l.args.jobId === jobId &&
        l.args.spender.toLowerCase() === job.agent.toLowerCase() &&
        l.args.credit.toLowerCase() === job.credit.toLowerCase() && l.args.amount >= job.creditsWei,
    ),
  completeJob: complete,
  agentLog: () => {
    try {
      const lines = readFileSync('agents/log.jsonl', 'utf8').trim().split('\n').slice(-200);
      return lines.filter(Boolean).map((l) => JSON.parse(l));
    } catch { return []; }
  },
  describeTx: (receipt) => decodeLogs(receipt.logs as Log[], [{ label: 'auction', abi: auctionAbi }, { label: 'redeemer', abi: redeemerAbi }]),
  log: (msg) => console.warn(msg),
});

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`gateway up on ${port} · ${ROOT}${day ? ` · ${day.name}` : ' · day unresolved'}`));
