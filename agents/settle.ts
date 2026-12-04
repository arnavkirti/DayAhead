// agents/settle.ts: after endBlock, exit every bid on the right path, then claim credits.
import type { Address } from 'viem';
import { publicClient, send, type Wallet } from '../shared/config';
import { auctionAbi, planExit, type Cp } from '../shared/cca';
import { inChunks } from '../shared/logs';

export async function settle(wallet: Wallet, auction: Address, owner: Address, bidIds: bigint[], fromBlock: bigint) {
  const read = (functionName: any, args?: any) => publicClient.readContract({ address: auction, abi: auctionAbi, functionName, args } as any) as Promise<any>;
  const end: bigint = await read('endBlock');
  while ((await publicClient.getBlockNumber()) <= end) await new Promise((r) => setTimeout(r, 12_000));

  // Write the end-block checkpoint once (anyone may call), so the hints below can use it.
  await send(wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'checkpoint' }));
  const graduated: boolean = await read('isGraduated');
  const head = await publicClient.getBlockNumber();
  const cps: Cp[] = (await inChunks(fromBlock, head, (f, t) =>
    publicClient.getContractEvents({ address: auction, abi: auctionAbi, eventName: 'CheckpointUpdated', fromBlock: f, toBlock: t })))
    .map((l) => ({ block: l.args.blockNumber!, clearing: l.args.clearingPriceQ96! }));

  for (const id of bidIds) {
    const bid = await read('bids', [id]);
    if (bid.exitedBlock !== 0n) continue;
    const plan = planExit({ maxPrice: bid.maxPrice, startBlock: bid.startBlock }, cps, graduated);
    await send(plan.kind === 'exitBid'
      ? wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'exitBid', args: [id] })
      : wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'exitPartiallyFilledBid', args: [id, plan.lastFullyFilled, plan.outbid] }));
  }
  if (graduated) await send(wallet.writeContract({ address: auction, abi: auctionAbi, functionName: 'claimTokensBatch', args: [owner, bidIds] }));
  return graduated;
}
