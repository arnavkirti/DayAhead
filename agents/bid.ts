// agents/bid.ts: submit a bid with the cheapest valid tick hint.
import { parseEventLogs, type Address } from 'viem';
import { publicClient, type Wallet } from '../shared/config';
import { auctionAbi, prevTickHint } from '../shared/cca';
import { inChunks } from '../shared/logs';

export async function initializedTicks(auction: Address, fromBlock: bigint): Promise<bigint[]> {
  // The floor tick is initialized when the auction is created, so read it directly; later ticks come from bids.
  const [floor, head] = await Promise.all([
    publicClient.readContract({ address: auction, abi: auctionAbi, functionName: 'floorPrice' }),
    publicClient.getBlockNumber(),
  ]);
  const logs = await inChunks(fromBlock, head, (f, t) =>
    publicClient.getContractEvents({ address: auction, abi: auctionAbi, eventName: 'TickInitialized', fromBlock: f, toBlock: t }));
  return [floor, ...logs.map((l) => l.args.priceQ96!)];
}

export async function submitBid(
  wallet: Wallet,
  auction: Address, owner: Address, maxPriceQ96: bigint, amountWei: bigint, deployBlock: bigint,
) {
  const hint = prevTickHint(await initializedTicks(auction, deployBlock), maxPriceQ96);
  const { request } = await publicClient.simulateContract({
    account: wallet.account, address: auction, abi: auctionAbi, functionName: 'submitBid',
    args: [maxPriceQ96, amountWei, owner, hint, '0x'], value: amountWei,
  });
  const hash = await wallet.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const [ev] = parseEventLogs({ abi: auctionAbi, logs: receipt.logs, eventName: 'BidSubmitted' });
  return { bidId: ev.args.id, hash };
}
