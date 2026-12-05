// agents/escalate.ts: a live bid that gets outbid can be topped up with a higher one.
//
// The obvious design — exit the standing bid and re-bid — does not exist in this market. `exitBid` reverts with
// `AuctionIsNotOver()` (0x00175ba8) while the window is open: a CCA bid cannot be withdrawn mid-auction, only at
// settlement. So the only way an agent can raise its ceiling while bidding runs is to place a *second* bid at a
// higher price. The first deposit stays committed until the auction ends, which means a raise costs real capital and
// has to be bounded by what is actually spendable — not by a preference.
//
// Both bids then settle normally: whichever filled claims its credits, the other exits at settlement and refunds.
import { parseEventLogs, type Address } from 'viem';
import { publicClient, receiptFor, type Wallet } from '../shared/config';
import { auctionAbi, prevTickHint, roundUpToTick } from '../shared/cca';
import { initializedTicks } from './bid';
import { weiForCredits } from './strategy';

export type Standing = { id: bigint; maxPriceQ96: bigint; tokensFilled: bigint; exitedBlock: bigint };

/** The bid as the auction holds it: its ceiling, what has filled, whether it already left. */
export async function standingBid(auction: Address, id: bigint): Promise<Standing> {
  const b = await publicClient.readContract({
    address: auction, abi: auctionAbi, functionName: 'bids', args: [id],
  }) as { exitedBlock: bigint; maxPrice: bigint; tokensFilled: bigint };
  return { id, maxPriceQ96: b.maxPrice, tokensFilled: b.tokensFilled, exitedBlock: b.exitedBlock };
}

export type Escalation = { toQ96: bigint; amountWei: bigint; reason: string };

/**
 * What a standing bid should be raised to, if anything. Undefined means "leave it alone": the bid is still in the
 * money, the remaining window is too short to be worth a transaction, or the price needed is above what the work is
 * worth. `blocksLeft` is checked because a raise in the last blocks pays gas to lose anyway.
 */
export function planEscalation(args: {
  clearingQ96: bigint; tickQ96: bigint; maxPriceQ96: bigint; credits: number; valueCapQ96: bigint;
  blocksLeft: bigint; minBlocksLeft?: bigint;
}): Escalation | undefined {
  const { clearingQ96, tickQ96, maxPriceQ96, credits, valueCapQ96, blocksLeft } = args;
  const minBlocksLeft = args.minBlocksLeft ?? 6n;
  if (blocksLeft < minBlocksLeft) return undefined;
  if (clearingQ96 < maxPriceQ96) return undefined;                       // still in the money
  // Two ticks above the clearing, and never below the ceiling that just failed.
  const bumped = roundUpToTick(clearingQ96 + tickQ96 * 2n, tickQ96);
  const toQ96 = bumped > maxPriceQ96 ? bumped : maxPriceQ96;
  if (toQ96 <= maxPriceQ96) return undefined;                            // nothing to gain
  if (toQ96 > valueCapQ96) return undefined;                             // the work is not worth it
  return { toQ96, amountWei: weiForCredits(credits, toQ96),
    reason: `outbid: clearing ${eth(clearingQ96)} ≥ ceiling ${eth(maxPriceQ96)}` };
}

const eth = (q96: bigint) => (Number(q96) / 2 ** 96).toExponential(2);

/** Place the raised bid. The standing one is left alone — it cannot be withdrawn, and it may still fill. */
export async function escalate(
  wallet: Wallet, auction: Address, owner: Address, bid: Standing, plan: Escalation, deployBlock: bigint,
) {
  if (bid.exitedBlock !== 0n) throw new Error(`bid ${bid.id} has already exited; nothing to raise`);
  const hint = prevTickHint(await initializedTicks(auction, deployBlock > 2n ? deployBlock : 0n), plan.toQ96);
  const { request } = await publicClient.simulateContract({
    account: wallet.account, address: auction, abi: auctionAbi, functionName: 'submitBid',
    args: [plan.toQ96, plan.amountWei, owner, hint, '0x'], value: plan.amountWei,
  });
  const hash = await wallet.writeContract(request);
  const rcpt = await receiptFor(hash);
  const [submitted] = parseEventLogs({ abi: auctionAbi, logs: rcpt.logs, eventName: 'BidSubmitted' });
  if (!submitted) throw new Error('the raised bid did not produce a BidSubmitted event');
  return { addedId: submitted.args.id!, keptId: bid.id, hash, amountWei: plan.amountWei };
}

export const blocksLeft = (head: bigint, endBlock: bigint) => (endBlock > head ? endBlock - head : 0n);
