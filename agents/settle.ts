// agents/settle.ts: after endBlock, exit every bid on the right path, then claim credits.
// Returns what actually happened, so the caller can write a `settled` line that explains every wei.
import { parseEventLogs } from 'viem';
import { publicClient, send, etherscan, type Wallet } from '../shared/config';
import { auctionAbi, planExit, type Cp } from '../shared/cca';
import { inChunks } from '../shared/logs';

export type SettleResult = {
  graduated: boolean;
  clearingQ96: string;
  spentWei: string;
  refundedWei: string;
  exits: { bidId: string; path: string; tokensFilled: string; currencyRefunded: string; tx: string }[];
  claims: { bidId: string; tokens: string; tx: string }[];
};

export async function settle(wallet: Wallet, auction: `0x${string}`, owner: `0x${string}`, bidIds: bigint[], fromBlock: bigint): Promise<SettleResult> {
  const read = (functionName: any, args?: any) => publicClient.readContract({ address: auction, abi: auctionAbi, functionName, args } as any) as Promise<any>;
  const end: bigint = await read('endBlock');
  while ((await publicClient.getBlockNumber()) <= end) await new Promise((r) => setTimeout(r, 12_000));

  // Write the end-block checkpoint once (anyone may call), so the hints below can use it.
  await send(wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'checkpoint' }));
  const graduated: boolean = await read('isGraduated');
  const clearingQ96: bigint = await read('clearingPrice');
  const head = await publicClient.getBlockNumber();
  const cps: Cp[] = (await inChunks(fromBlock, head, (f, t) =>
    publicClient.getContractEvents({ address: auction, abi: auctionAbi, eventName: 'CheckpointUpdated', fromBlock: f, toBlock: t })))
    .map((l) => ({ block: l.args.blockNumber!, clearing: l.args.clearingPriceQ96! }));

  const exits: SettleResult['exits'] = [];
  for (const id of bidIds) {
    const bid = await read('bids', [id]);
    if (bid.exitedBlock !== 0n) continue;
    const plan = planExit({ maxPrice: bid.maxPrice, startBlock: bid.startBlock }, cps, graduated);
    const receipt = await send(plan.kind === 'exitBid'
      ? wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'exitBid', args: [id] })
      : wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'exitPartiallyFilledBid', args: [id, plan.lastFullyFilled, plan.outbid] }));
    const [ev] = parseEventLogs({ abi: auctionAbi, logs: receipt.logs, eventName: 'BidExited' });
    exits.push({
      bidId: String(id), path: plan.kind,
      tokensFilled: String(ev?.args.tokensFilled ?? 0n), currencyRefunded: String(ev?.args.currencyRefunded ?? 0n),
      tx: etherscan(receipt.transactionHash),
    });
  }

  // tokensFilled is zeroed by the claim, so the exit receipt above is the only place the fill survives.
  const claims: SettleResult['claims'] = [];
  if (graduated && bidIds.length > 0) {
    const receipt = await send(wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'claimTokensBatch', args: [owner, bidIds] }));
    for (const ev of parseEventLogs({ abi: auctionAbi, logs: receipt.logs, eventName: 'TokensClaimed' }))
      claims.push({ bidId: String(ev.args.bidId), tokens: String(ev.args.tokensFilled), tx: etherscan(receipt.transactionHash) });
  }

  const tokens = exits.reduce((t, e) => t + BigInt(e.tokensFilled), 0n);
  const refunded = exits.reduce((t, e) => t + BigInt(e.currencyRefunded), 0n);
  return {
    graduated, clearingQ96: String(clearingQ96), spentWei: String(tokens * clearingQ96 / 2n ** 96n),
    refundedWei: String(refunded), exits, claims,
  };
}
