// agents/redeem.ts: spend credits at the Redeemer and collect the completion from the gateway.
import type { Address, Hex } from 'viem';
import { send, type Wallet } from '../shared/config';
import { redeemerAbi } from '../shared/abis';

export type Job = {
  prompt: string;
  /** Whole or fractional: `1`, `0.39`, or the exact 18-decimal string of a dust balance. */
  credits?: number | string;
  /** Text the gateway must summarise. With a source, the gateway checks the output covers it. */
  source?: string;
};

export type Receipt = {
  output: string;
  outputLen: number;
  verified: boolean;
  /** `model` when the model's own output passed the coverage check, `extractive` when the source was served. */
  method: 'model' | 'extractive';
  /** Source lines the served output does not cover. Zero for a clean pass. */
  missing: number;
  attempts: number;
  txHash: Hex;
  jobId: Hex;
  credit: Address;
  amountWei: string;
};

export async function redeem(
  gateway: string, owner: Address, job: Job,
  pay: (p: { redeemer: Address; credit: Address; amount: bigint; jobId: Hex }) => Promise<Hex>,
): Promise<Receipt> {
  const r1 = await fetch(`${gateway}/v1/jobs`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agent: owner, prompt: job.prompt, credits: job.credits ?? 1, source: job.source }),
  });
  if (r1.status !== 402) throw new Error(`expected 402, got ${r1.status}`);
  const { jobId, pay: p } = await r1.json() as { jobId: Hex; pay: { redeemer: Address; credit: Address; amount: string } };
  const txHash = await pay({ redeemer: p.redeemer, credit: p.credit, amount: BigInt(p.amount), jobId });
  const r2 = await fetch(`${gateway}/v1/jobs/${jobId}/complete`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ txHash }),
  });
  if (!r2.ok) throw new Error(`gateway ${r2.status}: ${await r2.text()}`);
  const j = await r2.json() as { output: string; verified?: boolean; method?: 'model' | 'extractive'; missing?: number; attempts?: number };
  return {
    output: j.output, outputLen: j.output.length, verified: j.verified ?? true,
    method: j.method ?? 'model', missing: j.missing ?? 0, attempts: j.attempts ?? 1,
    txHash, jobId, credit: p.credit, amountWei: p.amount,
  };
}

/** Payment for a plain-wallet agent. The governed agent passes a Bloxchain-backed payer instead. */
export const payFromWallet = (wallet: Wallet) =>
  async (p: { redeemer: Address; credit: Address; amount: bigint; jobId: Hex }) =>
    (await send(wallet.writeContract({ address: p.redeemer, abi: redeemerAbi, functionName: 'spend', args: [p.credit, p.amount, p.jobId] }))).transactionHash;
