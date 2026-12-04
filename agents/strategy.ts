// agents/strategy.ts: the LLM proposes bids, deterministic guardrails decide what is actually sent.
import { z } from 'zod';
import { parseEther } from 'viem';
import { chatJSON } from './llm';
import { describe, type Market } from './market';
import { ethToQ96, roundDownToTick, maxBidPriceQ96 } from '../shared/cca';

export type Workload = { kind: string; requests: number; deadline: 'in-window' | 'flexible'; valueEthPerRequest: number };
export type Profile = { label: string; persona: string; workload: Workload[]; walletCapEth: number };

const Plan = z.object({
  bids: z.array(z.object({
    kind: z.string(),
    credits: z.number().int().positive(),
    maxPriceEth: z.number().positive(),
    expectedClearingEth: z.number().positive(),
  })).min(1).max(3),
  rationale: z.string().max(800),
});
export type Plan = z.infer<typeof Plan>;

const SYSTEM = `You are the compute-procurement agent for one AI service. Tomorrow's inference capacity is sold in a
continuous clearing auction: each bid has a budget (ETH) and a max price per credit; every block, all active bids pay the
same clearing price; a bid stops buying once the clearing price passes its max price. One credit = one request.
Decide how many credits to buy for each workload and the most you will pay. Rules:
- Never set maxPriceEth above that workload's valueEthPerRequest.
- Work with an in-window deadline deserves a higher max price than flexible work, which can wait for a later day.
- Use at most 3 bids, one per workload kind you choose to buy for; skip work that isn't worth the price.
- expectedClearingEth is your forecast of the final price, at or above the current clearing price.
Reply with JSON only: {"bids":[{"kind","credits","maxPriceEth","expectedClearingEth"}],"rationale"}`;

export type GuardedBid = { kind: string; credits: number; maxPriceQ96: bigint; amountWei: bigint };

export async function decide(p: Profile, m: Market): Promise<{ plan: Plan; bids: GuardedBid[]; dropped: string[] }> {
  const raw = await chatJSON(SYSTEM, JSON.stringify({ agent: p.persona, workload: p.workload, walletCapEth: p.walletCapEth, market: describe(m) }));
  const plan = Plan.parse(raw);
  const dropped: string[] = [];
  let bids: GuardedBid[] = [];
  for (const b of plan.bids) {
    const w = p.workload.find((x) => x.kind === b.kind);
    if (!w) { dropped.push(`${b.kind}: unknown workload`); continue; }
    const maxEth = Math.min(b.maxPriceEth, w.valueEthPerRequest);                    // guardrail 1: value cap
    const maxPriceQ96 = roundDownToTick(ethToQ96(maxEth.toFixed(18)), m.tickQ96);
    if (maxPriceQ96 <= m.clearingQ96) { dropped.push(`${b.kind}: priced out at current clearing`); continue; }
    if (maxPriceQ96 > maxBidPriceQ96(m.supply)) { dropped.push(`${b.kind}: above max bid price`); continue; }
    const credits = Math.min(b.credits, w.requests);                                // guardrail 2: no hoarding
    const expected = Math.min(Math.max(b.expectedClearingEth, Number(describe(m).clearingEthPerCredit)), maxEth);
    bids.push({ kind: b.kind, credits, maxPriceQ96, amountWei: parseEther((credits * expected).toFixed(18)) });
  }
  const total = bids.reduce((t, b) => t + b.amountWei, 0n);
  const cap = parseEther(p.walletCapEth.toFixed(18));
  if (total > cap) bids = bids.map((b) => ({ ...b, amountWei: (b.amountWei * cap) / total }));    // guardrail 3: budget
  return { plan, bids: bids.filter((b) => b.amountWei > 0n), dropped };
}
