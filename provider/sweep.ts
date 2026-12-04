// provider/sweep.ts: after endBlock, collect the ETH raised and any unsold credits.
//   npm run provider:sweep              sweeps the day dayahead.next points at
//   npm run provider:sweep -- test-3    sweeps an older day, which next has already moved past
import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { discover } from '../shared/ens';
import { auctionAbi } from '../shared/cca';

const provider = walletFor('PROVIDER_PK');
const { day } = await discover(publicClient, env('PROVIDER_ENS'), process.argv[2]);
const graduated = await publicClient.readContract({ address: day.auction, abi: auctionAbi, functionName: 'isGraduated' });
if (!graduated) console.log(`${day.name} did not graduate: bidders exit their own bids, nothing to sweep`);
else console.log('currency', etherscan((await send(provider.writeContract({ address: day.auction, abi: auctionAbi, functionName: 'sweepCurrency' }))).transactionHash));
console.log('unsold', etherscan((await send(provider.writeContract({ address: day.auction, abi: auctionAbi, functionName: 'sweepUnsoldTokens' }))).transactionHash));
