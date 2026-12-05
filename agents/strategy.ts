// agents/strategy.ts: the LLM proposes bids, deterministic guardrails decide what is actually sent.
import { z } from 'zod';
import { parseEther } from 'viem';
import { chatJSON } from './llm';
import { describe, type Market } from './market';
import { ethToQ96, roundDownToTick, roundUpToTick, maxBidPriceQ96, Q96, q96ToEth } from '../shared/cca';

export type Workload = { kind: string; requests: number; deadline: 'in-window' | 'flexible'; valueEthPerRequest: number };
export type Profile = { label: string; persona: string; workload: Workload[]; walletCapEth: number;
  /** Opt-in: split each bid across ticks rather than betting on one ceiling (see ladderBids). */
  ladder?: boolean };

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
continuous clearing auction: each bid is a budget (ETH) and a max price per credit; every block, all active bids pay the
same clearing price; a bid stops buying once the clearing price passes its max price. One credit = one request.
Decide how many credits to buy for each workload and the most you will pay. Rules:
- Never set maxPriceEth above that workload's valueEthPerRequest.
- credits is how many you want to own. We deposit credits x maxPriceEth, so your credits are guaranteed at any
  clearing price up to your own maximum; you may receive slightly more if the auction clears below it.
- Work with an in-window deadline deserves a higher max price than flexible work, which can wait for a later day.
- Use at most 3 bids, one per workload kind you choose to buy for; skip work that isn't worth the price.
- expectedClearingEth is your forecast of the final price. It is logged for the record; it does not size the deposit.
- If a history line is present, it says what previous days cleared at and how often your own bids were filled. Anchor
  expectedClearingEth to it and say in the rationale how you adjusted away from it; a forecast that ignores the
  record is worse than no forecast, because the page prints both numbers side by side.
Reply with JSON only: {"bids":[{"kind","credits","maxPriceEth","expectedClearingEth"}],"rationale"}`;

export type GuardedBid = {
  kind: string;
  /** What the deposit buys at this bid's own max price: a floor that holds at any clearing price at or below it. */
  credits: number;
  maxPriceQ96: bigint;
  maxPriceEth: number;
  /** The LLM's forecast. Logged, never used to size the deposit. */
  expectedClearingEth: number;
  amountWei: bigint;
  /** Set on the single retry after BidMustBeAboveClearingPrice, so a race cannot loop. */
  retried?: boolean;
};

export type Biased = { bids: GuardedBid[]; dropped: string[]; guardrails: string[] };

const eth = (q96: bigint) => Number(q96ToEth(q96));

/** Wei for `credits` whole credits at a Q96 price: price is currency base units per token base unit, x 2^96. */
export const weiForCredits = (credits: number, priceQ96: bigint) => BigInt(credits) * 10n ** 18n * priceQ96 / Q96;
/** The whole credits a deposit buys at that price, rounded down. */
export const creditsForWei = (amountWei: bigint, priceQ96: bigint) => Number((amountWei * Q96) / (priceQ96 * 10n ** 18n));

/**
 * The whole credits a bid may keep given what the wallet can actually spend. `walletCapEth` is a preference in
 * the profile; a balance is a fact. test-7's research decided 300 credits at 0.018 ETH while holding 0.014999,
 * and the send reverted before it left the wallet, so every bid is measured here and scaled to what fits.
 */
/**
 * A bid priced above the clearing can still lose a block: test-8's treasury reverted BidMustBeAboveClearingPrice
 * because other bids moved the clearing between our read and its transaction. One retry at clearing + two ticks,
 * and never above what the workload is worth to the agent, because overpaying to win is not winning.
 */
export function raceRetryPrice(clearingQ96: bigint, tickQ96: bigint, capQ96: bigint, atLeast = 0n): bigint | undefined {
  const bumped = roundUpToTick(clearingQ96 + tickQ96 * 2n, tickQ96);
  // Never lower the ceiling that was already chosen: test-11's retry re-priced a 1.6e-5 bid at 1.02e-5 because the
  // live clearing happened to be at the floor, which is a worse bid than the one that had just failed.
  // And never repeat it either: the unattended run on 2026-12-05 logged "retrying once at 1.2e-5 (was 1.2e-5)",
  // which is a transaction sent to fail the same way twice. A retry has to be strictly above what failed.
  const floor = atLeast > 0n ? atLeast + tickQ96 : 0n;
  const price = bumped > floor ? bumped : floor;
  return price <= capQ96 && (atLeast === 0n || price > atLeast) ? price : undefined;
}

/**
 * Split one bid into a ladder across ticks: most credits at the planned ceiling, the rest two ticks higher per rung.
 * This is the CCA's own shape — price is discovered from the book of ceilings, not from one guess — and an agent that
 * expects the clearing to land between "cheap" and "possible" is better served by two rungs than by the midpoint.
 * Every rung fills at the clearing, so the ladder only changes how much the agent will pay before it stops wanting
 * the capacity, never what it pays for what it gets.
 */
export function ladderBids<T extends { kind: string; credits: number; maxPriceQ96: bigint; maxPriceEth: number; expectedClearingEth: number; amountWei: bigint }>(
  b: T, tickQ96: bigint, rungs = 2,
): T[] {
  if (rungs < 2 || b.credits < 2) return [b];
  const out: T[] = [];
  const share = Math.max(1, Math.floor(b.credits / rungs));
  let left = b.credits;
  for (let i = 0; i < rungs; i++) {
    const credits = i === rungs - 1 ? left : share;
    if (credits <= 0) continue;
    left -= credits;
    const maxPriceQ96 = b.maxPriceQ96 + tickQ96 * BigInt(i) * 2n;
    out.push({ ...b, credits, maxPriceQ96, maxPriceEth: eth(maxPriceQ96), amountWei: weiForCredits(credits, maxPriceQ96) });
  }
  return out;
}

export function affordableCredits(asked: number, maxPriceQ96: bigint, spendableWei: bigint) {
  const want = weiForCredits(asked, maxPriceQ96);
  if (want <= spendableWei) return { credits: asked, amountWei: want, scaled: false as const };
  const credits = creditsForWei(spendableWei, maxPriceQ96);
  return { credits, amountWei: weiForCredits(credits, maxPriceQ96), scaled: true as const };
}

/**
 * Every check between the LLM and the chain, and nothing else. Pure on purpose: no model, no network,
 * so `npm run test:guardrails` can assert each rule without a key.
 */
export function applyGuardrails(p: Profile, m: Market, plan: Plan): Biased {
  const dropped: string[] = [];
  const guardrails: string[] = [];
  const candidates: GuardedBid[] = [];

  for (const b of plan.bids) {
    const w = p.workload.find((x) => x.kind === b.kind);
    if (!w) { dropped.push(`${b.kind}: unknown workload`); continue; }

    const maxEth = Math.min(b.maxPriceEth, w.valueEthPerRequest);                  // guardrail 1: value cap
    const maxPriceQ96 = roundDownToTick(ethToQ96(maxEth.toFixed(18)), m.tickQ96);
    if (maxPriceQ96 <= m.clearingQ96) { dropped.push(`${b.kind}: priced out at current clearing`); continue; }
    if (maxPriceQ96 > maxBidPriceQ96(m.supply)) { dropped.push(`${b.kind}: above max bid price`); continue; }
    if (maxEth < b.maxPriceEth) guardrails.push(`${b.kind}: max price ${b.maxPriceEth} -> ${eth(maxPriceQ96)} (value cap)`);

    const credits = Math.min(b.credits, w.requests);                               // guardrail 2: no hoarding
    if (credits < b.credits) guardrails.push(`${b.kind}: credits ${b.credits} -> ${credits} (request count)`);

    // A CCA bid is a currency bid: tokens received = amount / clearing price. Depositing credits x the LLM's
    // forecast spends the same budget but buys strictly more credits than asked whenever the clearing comes in
    // below the forecast (monitor asked for 200 in test-4 and received 302.62), so the plan's credit count was
    // never a bound. Depositing credits x maxPrice makes it one, and makes the stated worst case true.
    const amountWei = weiForCredits(credits, maxPriceQ96);
    const expected = Math.min(Math.max(b.expectedClearingEth, Number(describe(m).clearingEthPerCredit)), eth(maxPriceQ96));
    candidates.push({ kind: b.kind, credits, maxPriceQ96, maxPriceEth: eth(maxPriceQ96), expectedClearingEth: expected, amountWei });
  }

  const cap = parseEther(p.walletCapEth.toFixed(18));                              // guardrail 3: budget
  const total = candidates.reduce((t, b) => t + b.amountWei, 0n);
  let bids = candidates;
  if (total > cap) {
    const pct = Number((cap * 10_000n) / total) / 100;
    guardrails.push(`worst case ${eth(total)} ETH > cap ${p.walletCapEth} ETH: every deposit scaled to ${pct}%`);
    bids = candidates.map((b) => {
      const amountWei = (b.amountWei * cap) / total;
      // Scaling the deposit without scaling the credit count would claim credits the budget cannot buy.
      return { ...b, amountWei, credits: creditsForWei(amountWei, b.maxPriceQ96) };
    });
  }

  const kept = bids.filter((b) => b.amountWei > 0n && b.credits > 0);
  for (const b of bids) if (!kept.includes(b)) dropped.push(`${b.kind}: budget scaling left nothing for it`);
  // Opt-in per profile: split each bid across ticks instead of guessing one ceiling. The CCA fills everything at the
  // clearing either way, so a ladder changes only how much the agent will pay before it stops wanting the capacity.
  if (p.ladder && kept.length) {
    const laddered = kept.flatMap((b) => ladderBids(b, m.tickQ96));
    guardrails.push(`ladder: ${kept.length} bid(s) → ${laddered.length} rungs across ticks`);
    return { bids: laddered, dropped, guardrails };
  }
  return { bids: kept, dropped, guardrails };
}

/** `history` is the anchor from shared/history.ts: what previous days cleared at and how often this agent's bids
 *  were filled. Optional, because day one of a market has nothing to remember. */
export async function decide(p: Profile, m: Market, history?: string): Promise<{ plan: Plan } & Biased> {
  const plan = Plan.parse(await chatJSON(SYSTEM, JSON.stringify({
    agent: p.persona, workload: p.workload, walletCapEth: p.walletCapEth, market: describe(m),
    ...(history ? { history } : {}),
  })));
  return { plan, ...applyGuardrails(p, m, plan) };
}
