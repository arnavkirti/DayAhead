// agents/market.ts: read the live auction the way the contract sees it.
import type { Address } from 'viem';
import { publicClient } from '../shared/config';
import { auctionAbi, q96ToEth, MPS } from '../shared/cca';

export type Market = {
  head: bigint; startBlock: bigint; endBlock: bigint; floorQ96: bigint; tickQ96: bigint;
  clearingQ96: bigint; supply: bigint; soldPct: number; raisedWei: bigint; graduated: boolean;
};

export async function readMarket(auction: Address): Promise<Market> {
  const r = <T>(functionName: any) => publicClient.readContract({ address: auction, abi: auctionAbi, functionName }) as Promise<T>;
  const [head, startBlock, endBlock, floorQ96, tickQ96, supply, raisedWei, graduated] = await Promise.all([
    publicClient.getBlockNumber(), r<bigint>('startBlock'), r<bigint>('endBlock'), r<bigint>('floorPrice'),
    r<bigint>('tickSpacing'), r<bigint>('totalSupply'), r<bigint>('currencyRaised'), r<boolean>('isGraduated'),
  ]);
  // clearingPrice() can lag; simulating checkpoint() returns the price as of this block.
  let clearingQ96 = floorQ96, soldPct = 0;
  if (head >= startBlock) {
    const { result } = await publicClient.simulateContract({ address: auction, abi: auctionAbi, functionName: 'checkpoint' });
    clearingQ96 = result.clearingPrice;
    soldPct = (Number(result.cumulativeMps) / MPS) * 100;
  }
  return { head, startBlock, endBlock, floorQ96, tickQ96, clearingQ96, supply, soldPct, raisedWei, graduated };
}

export const describe = (m: Market) => ({
  floorEthPerCredit: q96ToEth(m.floorQ96),
  clearingEthPerCredit: q96ToEth(m.clearingQ96 > m.floorQ96 ? m.clearingQ96 : m.floorQ96),
  supplyCredits: Number(m.supply / 10n ** 18n),
  soldPct: Math.round(m.soldPct),
  blocksLeft: Number(m.endBlock > m.head ? m.endBlock - m.head : 0n),
  raisedEth: Number(m.raisedWei) / 1e18,
});
