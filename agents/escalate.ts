// agents/escalate.ts: a live bid that gets outbid can raise its ceiling, once it knows what it is losing to.
//
// The auction is continuous, so the price to beat is observable. An agent that can see it and does nothing is
// choosing to lose; an agent that chases it without a limit is choosing to overpay. This does the middle: exit the
// standing bid (nothing has filled, so the deposit comes back whole) and re-bid at clearing + a margin, never above
// what the workload is worth.
import { parseEventLogs, type Address } from 'viem';
import { publicClient, type Wallet } from '../shared/config';
import { auctionAbi, prevTickHint, roundUpToTick, type Cp } from '../shared/cca';
import { inChunks } from '../shared/logs';
import { initializedTicks } from './bid';
import { weiForCredits } from './strategy';

export type Standing = { id: bigint; credits: number; maxPriceQ96: bigint; tokensFilled: bigint; exitedBlock: bigint };

/** The bid as the auction holds it: what it asked, what it has filled, whether it has already left. */
export async function standingBid(auction: Address, id: bigint): Promise<Standing> {
  const b = await publicClient.readContract({
    address: auction, abi: auctionAbi, functionName: 'bids', args: [id],
  }) as { exitedBlock: bigint; maxPrice: bigint; tokensFilled: bigint };
  return { id, credits: 0, maxPriceQ96: b.maxPrice, tokensFilled: b.tokensFilled, exitedBlock: b.exitedBlock };
}

export type Escalation = { toQ96: bigint; amountWei: bigint; reason: string };

/**
 * What a standing bid should be raised to, if anything. Undefined means "leave it alone": the bid is still in the
 * money, it has already filled something (exiting a filled bid is a different, more expensive operation), the
 * remaining window is too short to be worth a transaction, or the price needed is above what the work is worth.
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
    reason: `outbid: clearing ${(Number(clearingQ96) / 2 ** 96).toExponential(2)} ≥ ceiling ${(Number(maxPriceQ96) / 2 ** 96).toExponential(2)}` };
}

/** Exit a bid that has filled nothing and place the raised one. Returns the new bid id and both hashes. */
export async function escalate(
  wallet: Wallet, auction: Address, owner: Address, bid: Standing, plan: Escalation, deployBlock: bigint,
) {
  const exitHash = await wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'exitBid', args: [bid.id] });
  const exitRcpt = await publicClient.waitForTransactionReceipt({ hash: exitHash });
  const [exited] = parseEventLogs({ abi: auctionAbi, logs: exitRcpt.logs, eventName: 'BidExited' });
  if (exited && exited.args.tokensFilled! > 0n)
    throw new Error(`bid ${bid.id} filled ${exited.args.tokensFilled} while exiting; not re-bidding`);

  const hint = prevTickHint(await initializedTicks(auction, deployBlock > 2n ? deployBlock : 0n), plan.toQ96);
  const { request } = await publicClient.simulateContract({
    account: wallet.account, address: auction, abi: auctionAbi, functionName: 'submitBid',
    args: [plan.toQ96, plan.amountWei, owner, hint, '0x'], value: plan.amountWei,
  });
  const hash = await wallet.writeContract(request);
  const rcpt = await publicClient.waitForTransactionReceipt({ hash });
  const [submitted] = parseEventLogs({ abi: auctionAbi, logs: rcpt.logs, eventName: 'BidSubmitted' });
  if (!submitted) throw new Error('the raised bid did not produce a BidSubmitted event');
  return {
    exited: bid.id, newId: submitted.args.id!, exitHash, hash,
    refundedWei: exited?.args.currencyRefunded ?? 0n,
  };
}

/** Checkpoint blocks, for the caller that wants to know when the window closes. */
export const blocksLeft = (head: bigint, endBlock: bigint) => (endBlock > head ? endBlock - head : 0n);
export type { Cp };
