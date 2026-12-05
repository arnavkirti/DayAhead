// provider/open-day.ts: open one delivery day.  npx tsx --env-file=.env provider/open-day.ts dec-05
// LOOKALIKE=1 ... open-day.ts fake-05 deploys an auction without publishing it (rejection demo).
// Deploys the day's CapacityCredit, creates the CCA through Uniswap's factory, funds it,
// registers the credit with the Redeemer and publishes the day under the provider's ENS name.
import { readFileSync, writeFileSync } from 'node:fs';
import { encodeAbiParameters, parseAbiParameters, keccak256, stringToHex, parseEther, formatEther, formatUnits, zeroAddress, type Address, type Hex } from 'viem';
import { publicClient, walletFor, env, addr, send, etherscan } from '../shared/config';
import { CCA_FACTORY, Q96, factoryAbi, auctionAbi, encodeSteps, checkSteps, q96ToEth } from '../shared/cca';
import { creditAbi, redeemerAbi, hookAbi } from '../shared/abis';
import { writeRecords, KEYS } from '../shared/ens';

const DAY = process.argv[2] ?? 'dec-05';            // ENS label for the delivery day
const ROOT = env('PROVIDER_ENS');                   // e.g. dayahead.eth (the name you registered)
const SUPPLY = 1_000n * 10n ** 18n;                 // 1,000 credits; 1 credit = 1 request of up to 1,000 output tokens
const TICK = Q96 / 10_000_000n;                     // 1e-7 ETH per credit
const FLOOR = TICK * 100n;                          // 1e-5 ETH per credit (must be a multiple of TICK)
// 60% over 120 blocks, 40% in the last block (~24 min). FAST=1: 60% over 20 blocks, 40% in the last (~4 min) for dry runs.
// DEMO_BLOCKS exists because the offline demo spends real seconds on setup (deploying, approving) while its fork
// keeps mining, so a 21-block window can close before the agents arrive. It sets the window length explicitly.
const DEMO_BLOCKS = Number(process.env.DEMO_BLOCKS ?? 0);
// The steps must sum to MPS exactly, so a custom window is computed rather than guessed: 60% spread over the
// window and the remaining 40% released in the last block.
const stepsFor = (n: number) => {
  const first = Math.max(1, Math.floor(6_000_000 / (n - 1)));
  return [{ mps: first, blocks: n - 1 }, { mps: 10_000_000 - first * (n - 1), blocks: 1 }];
};
const STEPS = DEMO_BLOCKS > 1
  ? stepsFor(DEMO_BLOCKS)
  : process.env.FAST === '1'
    ? [{ mps: 300_000, blocks: 20 }, { mps: 4_000_000, blocks: 1 }]
    : [{ mps: 50_000, blocks: 120 }, { mps: 4_000_000, blocks: 1 }];
// Graduation threshold: half the supply at the floor by default. REQUIRED_RAISE overrides it, which is how a
// non-graduating day is opened on purpose: set it above what the agents can raise and the day must fail to
// graduate, so every bid takes the full-refund exit path.
const REQUIRED = parseEther(process.env.REQUIRED_RAISE ?? '0.005');
const LEAD_BLOCKS = 25n;                            // ~5 min on Sepolia to finish setup before bidding opens

// The offline demo runs this script against a fork. If a child process resolved the real .env instead of the demo's
// environment, the write would land on Sepolia and publish a day that exists nowhere — which is how `dayahead.next`
// came to point at "demo". Cheap, loud, and only when the demo asked for it.
if (process.env.DEMO === '1' && !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(env('SEPOLIA_RPC_URL'))) {
  throw new Error(`DEMO=1 but the RPC is ${new URL(env('SEPOLIA_RPC_URL')).host} — refusing to publish a fork day to the real chain`);
}

const provider = walletFor('PROVIDER_PK');
const me = provider.account.address;
const redeemer = addr('REDEEMER');
const hook = (process.env.BID_CAP_HOOK || zeroAddress) as Address;

// Delivery window. DEMO_WINDOW=1 opens it now so you can redeem straight after the auction.
const now = BigInt(Math.floor(Date.now() / 1000));
const tomorrow = (now / 86_400n + 1n) * 86_400n;
const windowStart = process.env.DEMO_WINDOW === '1' ? now : tomorrow;
const windowEnd = windowStart + 86_400n;

// 1. Deploy the day's credit (whole supply minted to the provider).
const art = JSON.parse(readFileSync('contracts/out/CapacityCredit.sol/CapacityCredit.json', 'utf8'));
const deployRcpt = await send(provider.deployContract({
  abi: art.abi, bytecode: art.bytecode.object as Hex,
  args: [`DayAhead ${DAY}`, `DA-${DAY.toUpperCase()}`, me, redeemer, SUPPLY, windowStart, windowEnd, 1000],
}));
const credit = deployRcpt.contractAddress!;
console.log('credit', credit, etherscan(deployRcpt.transactionHash));

// 2. Auction parameters, exactly the AuctionParameters struct in IContinuousClearingAuction.sol.
const head = await publicClient.getBlockNumber();
const startBlock = head + LEAD_BLOCKS;
const endBlock = startBlock + BigInt(STEPS.reduce((t, s) => t + s.blocks, 0));
checkSteps(STEPS, startBlock, endBlock);
const configData = encodeAbiParameters(
  parseAbiParameters('(address currency, address tokensRecipient, address fundsRecipient, uint64 startBlock, uint64 endBlock, uint64 claimBlock, uint256 tickSpacing, address validationHook, uint256 floorPrice, uint128 requiredCurrencyRaised, bytes auctionStepsData)'),
  [{
    currency: zeroAddress,            // ETH: submitBid is payable, no Permit2
    tokensRecipient: me, fundsRecipient: me,
    startBlock, endBlock, claimBlock: endBlock,
    tickSpacing: TICK, validationHook: hook, floorPrice: FLOOR,
    requiredCurrencyRaised: REQUIRED, auctionStepsData: encodeSteps(STEPS),
  }],
);
const salt = keccak256(stringToHex(`dayahead:${ROOT}:${DAY}`));
const auction = await publicClient.readContract({
  address: CCA_FACTORY, abi: factoryAbi, functionName: 'getAuctionAddress', args: [credit, SUPPLY, configData, salt, me],
});
const createRcpt = await send(provider.writeContract({ address: CCA_FACTORY, abi: factoryAbi, functionName: 'initializeDistribution', args: [credit, SUPPLY, configData, salt] }));
console.log('auction', auction, etherscan(createRcpt.transactionHash));

// 3. Fund the auction, then tell it the tokens arrived (bids revert TokensNotReceived until this runs).
await send(provider.writeContract({ address: credit, abi: creditAbi, functionName: 'transfer', args: [auction, SUPPLY] }));
await send(provider.writeContract({ address: auction, abi: auctionAbi, functionName: 'onTokensReceived' }));

// LOOKALIKE=1 stops here: an unpublished, unregistered auction for the governed agent's rejection demo.
if (process.env.LOOKALIKE === '1') { console.log('lookalike auction (not published):', auction); process.exit(0); }

// 4. Let the Redeemer accept this credit.
await send(provider.writeContract({ address: redeemer, abi: redeemerAbi, functionName: 'register', args: [credit] }));

// 5. Optional: allow the registered agents through the bid-cap hook.
if (hook !== zeroAddress) {
  for (const a of (process.env.AGENT_ADDRESSES ?? '').split(',').filter(Boolean)) {
    await send(provider.writeContract({ address: hook, abi: hookAbi, functionName: 'setAgent', args: [a as Address, true] }));
  }
}

// 6. Publish the day under the provider's name. Agents and the console read only this.
const dayName = `${DAY}.${ROOT}`;
const ensRcpt = await send(writeRecords(provider, publicClient, ROOT, [
  { name: dayName, key: KEYS.auction, value: auction },
  { name: dayName, key: KEYS.credit, value: credit },
  { name: dayName, key: KEYS.window, value: `${windowStart}-${windowEnd}` },
  { name: dayName, key: KEYS.description, value: `DayAhead capacity for ${DAY}: 1,000 requests, floor ${q96ToEth(FLOOR)} ETH` },
  ...(hook !== zeroAddress ? [{ name: dayName, key: KEYS.hook, value: hook }] : []),
  // The rule of the day travels with the day: a reader with only the name can see the terms it was opened under,
  // without decoding a factory event that has no getter.
  { name: dayName, key: KEYS.reserve, value: formatEther(REQUIRED) },
  { name: dayName, key: KEYS.floor, value: q96ToEth(FLOOR) },
  { name: dayName, key: KEYS.supply, value: formatUnits(SUPPLY, 18) },
  { name: dayName, addr: auction },
  { name: ROOT, key: KEYS.next, value: DAY },
]));
console.log('published', dayName, etherscan(ensRcpt.transactionHash));
console.log({ startBlock, endBlock, floorEthPerCredit: q96ToEth(FLOOR) });

// A sidecar of what this day is, for anything that cannot read it back from ENS — the offline demo, whose fork has
// no ENS gateway, is the reason. Written after the ENS records, so a file on disk always means a published day.
writeFileSync(`.day-${DAY}.json`, JSON.stringify({
  label: DAY, name: dayName, auction, credit, window: [Number(windowStart), Number(windowEnd)],
  startBlock: Number(startBlock), endBlock: Number(endBlock),
  reserveEth: Number(formatEther(REQUIRED)), floorEth: Number(q96ToEth(FLOOR)), supplyCredits: 1000,
}, null, 1));
