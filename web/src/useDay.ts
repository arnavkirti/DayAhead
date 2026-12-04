// web/src/useDay.ts: everything the console shows, read live from ENS and the auction. No hardcoded addresses.
import { useEffect, useState } from 'react';
import { createPublicClient, http, type Address } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import { auctionAbi, q96ToEth } from '../../shared/cca';
import { discover } from '../../shared/ens';
import { inChunks } from '../../shared/logs';

const client = createPublicClient({ chain: sepolia, transport: http(import.meta.env.VITE_SEPOLIA_RPC_URL) });

export type Point = { block: number; price: number };
export type BidRow = { id: string; owner: Address; name?: string; maxPrice: number; amountEth: number; block: number };

export function useDay(root: string) {
  const [state, setState] = useState<any>({ loading: true });
  useEffect(() => {
    let stop = false;
    (async () => {
      const found = await discover(client as any, root);
      const names: Record<string, string> = {};
      for (const label of found.agentLabels) {
        const a = await client.getEnsAddress({ name: normalize(`${label}.${root}`) });
        if (a) names[a.toLowerCase()] = `${label}.${root}`;
      }
      const a = found.day.auction;
      const start = (await client.readContract({ address: a, abi: auctionAbi, functionName: 'startBlock' })) as bigint;
      // Scan logs incrementally: each poll reads only the blocks since the last one (10-block windows for Alchemy free tier).
      const curve: Point[] = [];
      const bids: BidRow[] = [];
      let next = start;
      while (!stop) {
        const head = await client.getBlockNumber();
        if (head >= next) {
          const newCps = await inChunks(next, head, (f, t) =>
            client.getContractEvents({ address: a, abi: auctionAbi, eventName: 'CheckpointUpdated', fromBlock: f, toBlock: t }));
          const newBids = await inChunks(next, head, (f, t) =>
            client.getContractEvents({ address: a, abi: auctionAbi, eventName: 'BidSubmitted', fromBlock: f, toBlock: t }));
          curve.push(...newCps.map((l) => ({ block: Number(l.args.blockNumber), price: Number(q96ToEth(l.args.clearingPriceQ96!)) })));
          bids.push(...newBids.map((l) => ({ id: String(l.args.id), owner: l.args.owner!, name: names[l.args.owner!.toLowerCase()],
            maxPrice: Number(q96ToEth(l.args.priceQ96!)), amountEth: Number(l.args.amount!) / 1e18, block: Number(l.blockNumber) })));
          next = head + 1n;
        }
        const [raised, graduated, end] = await Promise.all([
          client.readContract({ address: a, abi: auctionAbi, functionName: 'currencyRaised' }),
          client.readContract({ address: a, abi: auctionAbi, functionName: 'isGraduated' }),
          client.readContract({ address: a, abi: auctionAbi, functionName: 'endBlock' }),
        ]);
        setState({
          loading: false, ...found, names, head: Number(head), start: Number(start), end: Number(end as bigint),
          raisedEth: Number(raised as bigint) / 1e18, graduated, curve: [...curve], bids: [...bids],
        });
        await new Promise((r) => setTimeout(r, 12_000));
      }
    })().catch((e) => setState({ loading: false, error: String(e) }));
    return () => { stop = true; };
  }, [root]);
  return state;
}
