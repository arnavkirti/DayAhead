// provider/sweep.ts: after endBlock, collect the ETH raised and any unsold credits.
//   npm run provider:sweep              sweeps the day dayahead.next points at
//   npm run provider:sweep -- test-3    sweeps an older day, which next has already moved past
//
// Safe to re-run, and that matters: sweepCurrency() and sweepUnsoldTokens() each revert once they have run
// (`CannotSweepCurrency` / `CannotSweepTokens`), so a second run of an already-swept day used to fail at the
// first call and hide the fact that everything had already been collected. The auction's own sweep blocks are
// the authority, so each step reads them before sending anything.
import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { discover } from '../shared/ens';
import { auctionAbi } from '../shared/cca';
import { creditAbi } from '../shared/abis';

const provider = walletFor('PROVIDER_PK');
const { day } = await discover(publicClient, env('PROVIDER_ENS'), process.argv[2]);
const read = (functionName: string) =>
  publicClient.readContract({ address: day.auction, abi: auctionAbi, functionName } as any) as Promise<any>;

const [graduated, end] = [await read('isGraduated'), await read('endBlock')] as [boolean, bigint];
const head = await publicClient.getBlockNumber();
console.log(`${day.name} · auction ${day.auction} · graduated=${graduated} · endBlock=${end} · head=${head}`);
if (head <= end) throw new Error(`${day.name} is still running: sweep after block ${end}`);
if (!graduated) {
  console.log('did not graduate: bidders exit their own bids for a full refund, nothing to sweep');
  process.exit(0);
}

/** One sweep step, skipped when the auction says it already ran or there is nothing left to move. */
async function step(label: string, doneAt: bigint, fn: 'sweepCurrency' | 'sweepUnsoldTokens', balance: bigint) {
  if (doneAt !== 0n) return console.log(`${label.padEnd(13)} already swept at block ${doneAt}`);
  if (balance <= 1n) return console.log(`${label.padEnd(13)} nothing to sweep (balance ${balance} wei)`);
  const rcpt = await send(provider.writeContract({ address: day.auction, abi: auctionAbi, functionName: fn }));
  console.log(`${label.padEnd(13)} swept at block ${rcpt.blockNumber} ${etherscan(rcpt.transactionHash)}`);
}

// Both functions pay their own recipient, so the caller must be the provider.
await step('currency', await read('sweepCurrencyBlock'), 'sweepCurrency',
  await publicClient.getBalance({ address: day.auction }));
await step('unsold tokens', await read('sweepUnsoldTokensBlock'), 'sweepUnsoldTokens',
  await publicClient.readContract({ address: day.credit, abi: creditAbi, functionName: 'balanceOf', args: [day.auction] }) as bigint);
