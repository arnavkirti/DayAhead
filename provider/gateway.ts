// provider/gateway.ts: the provider's inference gateway, a 402-style flow over the Redeemer.
//   POST /v1/jobs                {agent, prompt, credits?} -> 402 {jobId, pay:{redeemer, credit, amount}}
//   POST /v1/jobs/:id/complete   {txHash}                  -> 200 {output}  (only if Spent matches the job)
import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { encodePacked, keccak256, parseEventLogs, type Address, type Hex } from 'viem';
import { publicClient, env, addr } from '../shared/config';
import { redeemerAbi } from '../shared/abis';
import { discover } from '../shared/ens';

type Job = { agent: Address; prompt: string; credits: bigint; credit: Address; done?: { output: string; txHash: Hex } };
const jobs = new Map<Hex, Job>();
const redeemer = addr('REDEEMER');
const ROOT = env('PROVIDER_ENS');
let day = (await discover(publicClient, ROOT)).day; // refresh when the provider opens a new day
setInterval(async () => { try { day = (await discover(publicClient, ROOT)).day; } catch {} }, 60_000);

async function complete(prompt: string, maxTokens: number): Promise<string> {
  const r = await fetch(`${env('LLM_BASE_URL')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env('LLM_API_KEY')}` },
    body: JSON.stringify({ model: env('GATEWAY_MODEL'), max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error(`model ${r.status}`);
  const j: any = await r.json();
  return j.choices[0].message.content as string;
}

const app = express();
app.use(express.json());
app.use((_req, res, next) => { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'content-type'); next(); }); // the console calls this from the browser

app.post('/v1/jobs', (req, res) => {
  const { agent, prompt, credits = 1 } = req.body as { agent: Address; prompt: string; credits?: number };
  const jobId = keccak256(encodePacked(['address', 'string', 'uint256'], [agent, prompt, BigInt(Date.now())]));
  jobs.set(jobId, { agent, prompt, credits: BigInt(credits), credit: day.credit });
  res.status(402).json({ jobId, pay: { redeemer, credit: day.credit, amount: (BigInt(credits) * 10n ** 18n).toString(), fn: 'spend(address,uint256,bytes32)' } });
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
      l.args.credit.toLowerCase() === job.credit.toLowerCase() && l.args.amount >= job.credits * 10n ** 18n,
  );
  if (!paid) return res.status(402).json({ error: 'no matching Spent event' });
  const output = await complete(job.prompt, Number(job.credits) * 1000);
  job.done = { output, txHash: receipt.transactionHash };
  res.json(job.done);
});

app.get('/v1/jobs', (_req, res) => res.json([...jobs.entries()].map(([id, j]) => ({ id, agent: j.agent, credits: j.credits.toString(), done: !!j.done }))));
// The console's reasoning feed: the agents' JSON-lines log, newest last.
app.get('/v1/agent-log', (_req, res) => {
  const lines = existsSync('agents/log.jsonl') ? readFileSync('agents/log.jsonl', 'utf8').trim().split('\n').slice(-200) : [];
  res.json(lines.filter(Boolean).map((l) => JSON.parse(l)));
});
app.listen(Number(process.env.PORT ?? 8787), () => console.log('gateway up'));
