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
// Only the currency sweep is graduation-gated. A day that did not graduate refunds bidders through their own
// exits, but its unsold supply still sits in the auction and only the seller can recover it: stopping here
// stranded test-7's 1,000 credits behind a message that said there was nothing to sweep.
if (!graduated) console.log('did not graduate: bidders exit their own bids for a full refund; the unsold supply is still the seller\'s');

/** One sweep step, skipped when the auction says it already ran or there is nothing left to move. */
async function step(label: string, doneAt: bigint, fn: 'sweepCurrency' | 'sweepUnsoldTokens', balance: bigint) {
  if (doneAt !== 0n) return console.log(`${label.padEnd(13)} already swept at block ${doneAt}`);
  if (balance <= 1n) return console.log(`${label.padEnd(13)} nothing to sweep (balance ${balance} wei)`);
  const rcpt = await send(provider.writeContract({ address: day.auction, abi: auctionAbi, functionName: fn }));
  console.log(`${label.padEnd(13)} swept at block ${rcpt.blockNumber} ${etherscan(rcpt.transactionHash)}`);
}

// Both functions pay their own recipient, so the caller must be the provider. sweepCurrency() reverts on a day
// that did not graduate (there is no raised currency to move), so it is only attempted when the day graduated:
// a simulation of both on test-7 confirmed the shapes, not the docs.
if (graduated)
  await step('currency', await read('sweepCurrencyBlock'), 'sweepCurrency',
    await publicClient.getBalance({ address: day.auction }));
else
  console.log('currency      not graduated: every bidder exits for a full refund, so nothing was raised');
await step('unsold tokens', await read('sweepUnsoldTokensBlock'), 'sweepUnsoldTokens',
  await publicClient.readContract({ address: day.credit, abi: creditAbi, functionName: 'balanceOf', args: [day.auction] }) as bigint);
