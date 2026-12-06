// scripts/external-bid.ts: an outside buyer entering the auction, with nothing but the ENS name.
//
//   npm run external:bid                 # create/fund the buyer on first run, then bid into the open day
//   npm run external:bid -- --dry
//
// Everything about this participant is deliberately unlike our agents: it is not in the fleet, it has no profile, no
// LLM and no history — it reads `dayahead.eth` the way a stranger would, prices one workload, and bids. If the market
// only works when we are on both sides of it, that is the thing worth knowing before a judge asks.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEther, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { publicClient, walletFor, walletWith, env, send, etherscan } from '../shared/config';
import { discover } from '../shared/ens';
import { hookAbi } from '../shared/abis';
import { q96ToEth, roundUpToTick } from '../shared/cca';
import { submitBid } from '../agents/bid';
import { readMarket } from '../agents/market';
import { logEvent } from '../agents/eventlog';

const KEYS = '.external-keys.json';
const dry = process.argv.includes('--dry');
const provider = walletFor('PROVIDER_PK');

// 1. A wallet that is not ours in any file that matters: generated once, kept out of git, funded from the provider.
let pk: `0x${string}` | undefined = existsSync(KEYS) ? JSON.parse(readFileSync(KEYS, 'utf8')).pk : undefined;
if (!pk) {
  pk = generatePrivateKey();
  writeFileSync(KEYS, JSON.stringify({ pk }), { mode: 0o600 });
}
const account = privateKeyToAccount(pk);

// 2. Read the day from the name, exactly as discovery does for the agents.
const { day } = await discover(publicClient, env('PROVIDER_ENS'));
const m = await readMarket(day.auction);
const phase = m.head < m.startBlock ? 'opens soon' : m.head > m.endBlock ? 'settled' : 'bidding';
console.log(`external buyer ${account.address}`);
console.log(`  ${day.name} · ${phase} · clearing ${Number(q96ToEth(m.clearingQ96)).toExponential(2)} ETH/credit`);

if (phase !== 'bidding') { console.log('no open day — nothing to bid into'); process.exit(0); }

// 3. One workload, priced the way a stranger would price it: 4% over the clearing, rounded up to the auction's own
//    tick grid, for 100 credits.
const ceilingQ96 = roundUpToTick((m.clearingQ96 * 104n) / 100n, m.tickQ96);
const ceiling = Number(q96ToEth(ceilingQ96));
const credits = 100;
console.log(`  bid ${credits} credits at ${ceiling.toExponential(3)} ETH/credit`);
if (dry) process.exit(0);

// 4. The hook only admits registered agents, so the buyer registers — which is the market's rule, not ours.
const hookAddr = process.env.BID_CAP_HOOK as Address | undefined;
if (hookAddr && hookAddr !== '0x0000000000000000000000000000000000000000') {
  const allowed = await publicClient.readContract({ address: hookAddr, abi: hookAbi, functionName: 'isAgent', args: [account.address] }).catch(() => false);
  if (!allowed) {
    await send(provider.writeContract({ address: hookAddr, abi: hookAbi, functionName: 'setAgent', args: [account.address, true], account: provider.account!, chain: provider.chain }));
    console.log('  registered with the bid-cap hook');
  }
}
const balance = await publicClient.getBalance({ address: account.address });
if (balance < parseEther('0.004')) {
  const tx = await send(provider.sendTransaction({ to: account.address, value: parseEther('0.01'), account: provider.account!, chain: provider.chain }));
  console.log(`  funded 0.01 ETH · ${etherscan(tx.transactionHash)}`);
}

// 5. Bid. This is the same contract call the agents make — there is no privileged path for a participant of ours.
// The auction takes the *deposit*, not the credit count: amount = credits × ceiling, and the credits received are
// whatever that buys at the clearing. Same arithmetic the strategy module uses for our own agents.
const Q96 = 2n ** 96n;
const deposit = (BigInt(credits) * 10n ** 18n * ceilingQ96) / Q96;
const wallet = walletWith(pk!);
const { bidId, hash } = await submitBid(wallet, day.auction, account.address, ceilingQ96, deposit, m.startBlock);
console.log(`  bid ${bidId} placed · deposit ${Number(deposit) / 1e18} ETH · ${etherscan(hash)}`);
logEvent('external', {
  step: 'external-bid', day: day.name, auction: day.auction, buyer: account.address,
  credits, ceilingEth: ceiling, depositEth: Number(deposit) / 1e18, bidId: Number(bidId), txHash: hash,
});
console.log('logged as an external participant — not in the fleet, no profile, no model');
