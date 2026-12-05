// scripts/cca-probe.ts: read a live auction the way our agents do, and print every number with its unit.
//
// Written for anyone integrating Uniswap's CCA, not only for this project: the same reads and the same traps (a
// clearing price in X96, a tick floor that must divide it, a start block that is not a timestamp) in one page.
//
//   npx tsx scripts/cca-probe.ts 0x1ED71D335Fb17366C7712cacd1324f58Feff56Eb
import { createPublicClient, http, formatEther, type Address } from 'viem';
import { sepolia } from 'viem/chains';
import { auctionAbi, Q96, q96ToEth } from '../shared/cca';

const address = process.argv[2] as Address | undefined;
const rpc = process.env.SEPOLIA_RPC_URL ?? 'https://ethereum-sepolia-rpc.publicnode.com';
if (!address) { console.error('usage: npx tsx scripts/cca-probe.ts <auction>'); process.exit(1); }
const client = createPublicClient({ chain: sepolia, transport: http(rpc) });
const read = <T,>(fn: string) => client.readContract({ address, abi: auctionAbi, functionName: fn as never }) as Promise<T>;

const [head, start, end, floor, tick, supply, cleared, raised, clearing, graduated] = await Promise.all([
  client.getBlockNumber(), read<bigint>('startBlock'), read<bigint>('endBlock'), read<bigint>('floorPrice'),
  read<bigint>('tickSpacing'), read<bigint>('totalSupply'), read<bigint>('totalCleared'), read<bigint>('currencyRaised'),
  read<bigint>('clearingPrice'), read<boolean>('isGraduated'),
]);
const phase = head < start ? `opens in ${start - head} block(s)` : head > end ? 'ended' : `bidding · ${end - head} block(s) left`;
console.log(`${address}`);
console.log(`  phase           ${phase}   (blocks ${start}–${end}, head ${head})`);
console.log(`  floor           ${q96ToEth(floor)} ETH/credit`);
console.log(`  tick            ${q96ToEth(tick)} ETH/credit · ${Number(Q96 / tick)} ticks per ETH`);
console.log(`  supply          ${formatEther(supply)} credits`);
console.log(`  sold            ${formatEther(cleared)} credits (${Number((cleared * 10_000n) / supply) / 100}%)`);
console.log(`  raised          ${formatEther(raised)} ETH`);
console.log(`  clearing        ${q96ToEth(clearing)} ETH/credit`);
console.log(`  graduated       ${graduated}`);
console.log(`\n  next valid ceilings above the clearing (tick-aligned, as submitBid demands):`);
for (let i = 1; i <= 3; i++) {
  const c = clearing + tick * BigInt(i);
  console.log(`    ${q96ToEth(c)} ETH/credit  → a 100-credit bid at that ceiling deposits ${formatEther(100n * 10n ** 18n * c / Q96)} ETH`);
}
console.log(`\n  the two traps: clearingPrice() is X96 (divide by 2^96 for a price), and startBlock()/endBlock() are blocks —`);
console.log(`  the delivery window in a day's ENS record is unix seconds, a different number entirely.`);
