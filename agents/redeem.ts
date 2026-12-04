// agents/redeem.ts: spend credits at the Redeemer and collect the completion from the gateway.
import type { Address, Hex } from 'viem';
import { send, type Wallet } from '../shared/config';
import { redeemerAbi } from '../shared/abis';

export async function redeem(
  gateway: string, owner: Address, prompt: string,
  pay: (p: { redeemer: Address; credit: Address; amount: bigint; jobId: Hex }) => Promise<Hex>,
) {
  const r1 = await fetch(`${gateway}/v1/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: owner, prompt }) });
  if (r1.status !== 402) throw new Error(`expected 402, got ${r1.status}`);
  const { jobId, pay: p } = await r1.json();
  const txHash = await pay({ redeemer: p.redeemer, credit: p.credit, amount: BigInt(p.amount), jobId });
  const r2 = await fetch(`${gateway}/v1/jobs/${jobId}/complete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ txHash }) });
  if (!r2.ok) throw new Error(`gateway ${r2.status}: ${await r2.text()}`);
  return (await r2.json()) as { output: string; txHash: Hex };
}

/** Payment for a plain-wallet agent. The governed agent passes a Bloxchain-backed payer instead. */
export const payFromWallet = (wallet: Wallet) =>
  async (p: { redeemer: Address; credit: Address; amount: bigint; jobId: Hex }) =>
    (await send(wallet.writeContract({ address: p.redeemer, abi: redeemerAbi, functionName: 'spend', args: [p.credit, p.amount, p.jobId] }))).transactionHash;
