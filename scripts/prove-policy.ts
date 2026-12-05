// scripts/prove-policy.ts: the treasurer's whitelist is a policy, so change it and watch the same call change verdict.
//
// Everything else in this repo shows one half of governance: an allowed bid, or a rejected one. Neither shows the
// thing a policy is *for* — that the same call, from the same account, into the same contract, is refused before the
// treasurer authorises an auction and mined successfully after. This script walks that transition on chain:
//
//   npm run prove:policy -- <auction-address>
//
//   1. submitBid into an auction nobody approved → mined, status 0, TargetNotWhitelisted
//   2. the treasurer adds that auction to the whitelist (one owner signature)
//   3. the identical submitBid → mined, status 1, BidSubmitted
//
// The auction has to be live and above the clearing price, so open a lookalike first:
//   LOOKALIKE=1 DEMO_WINDOW=1 npm run provider:open-day -- lookalike-01
import { parseEventLogs, parseAbiParameters, encodeAbiParameters, type Address, type Hex } from 'viem';
import { publicClient, walletFor, etherscan } from '../shared/config';
import { auctionAbi, Q96, prevTickHint, q96ToEth } from '../shared/cca';
import { readMarket } from '../agents/market';
import { initializedTicks } from '../agents/bid';
import { account, agentCall, guardBatch, GCD, SUBMIT_BID, encodeAddTargetToWhitelist, GuardConfigActionType } from '../governance/blox';
import { logEvent } from '../agents/eventlog';

const auction = process.argv[2] as Address | undefined;
if (!auction) { console.error('usage: npm run prove:policy -- <auction-address>'); process.exit(1); }

const acct = account();
let m = await readMarket(auction);
// A lookalike opens ~25 blocks after it is created, and bidding before the window is `AuctionNotStarted` — which is a
// refusal for the wrong reason and would make this demo lie about what it is showing.
if (m.head < m.startBlock) {
  console.log(`waiting for block ${m.startBlock} (head ${m.head})…`);
  while (m.head < m.startBlock) { await new Promise((r) => setTimeout(r, 12_000)); m = await readMarket(auction); }
}
if (m.head >= m.endBlock) {
  console.error(`that auction ended at ${m.endBlock}; open a lookalike first (LOOKALIKE=1 DEMO_WINDOW=1 npm run provider:open-day -- lookalike-01)`);
  process.exit(2);
}

// A bid that is valid on its own terms: above the clearing, inside the value of a summary, small enough to afford.
const tick = await publicClient.readContract({ address: auction, abi: auctionAbi, functionName: 'tickSpacing' });
const maxPrice = m.clearingQ96 + tick * 4n;
const credits = 2;
const amount = BigInt(credits) * 10n ** 18n * maxPrice / Q96;
// submitBid(maxPriceQ96, amount, owner, prevTickPrice, hookData) — the hint is a uint256 price, which is how
// agents/bid.ts passes it. Encoding it as bytes made the guard approve a call the auction then rejected, which
// looked exactly like "the policy changed nothing".
const hint = prevTickHint(await initializedTicks(auction, m.startBlock - 50n), maxPrice);
const params = encodeAbiParameters(parseAbiParameters('uint256,uint256,address,uint256,bytes'), [maxPrice, amount, acct, hint, '0x']);

const attempt = async (label: string) => {
  try {
    const sent = await agentCall(auction!, SUBMIT_BID, params as Hex, amount, 'POLICY_PROBE', { simulationMode: 'skip' });
    const receipt = await (sent as any).wait();
    const [ev] = parseEventLogs({ abi: auctionAbi, logs: receipt.logs, eventName: 'BidSubmitted' });
    const ok = receipt.status === 'success' && !!ev;
    console.log(`${label}: ${ok ? 'mined, allowed' : 'mined, refused'} · ${etherscan(receipt.transactionHash)}`);
    logEvent('treasury', { step: 'policy-probe', auction, target: auction, allowed: ok, maxPriceQ96: maxPrice, amountWei: amount,
      tx: etherscan(receipt.transactionHash), note: ok ? 'the treasurer had whitelisted this auction' : 'the auction was not whitelisted' });
    return ok;
  } catch (e) {
    // A refusal can surface either as a reverted receipt or as an error from the SDK; both are the guard doing its job.
    console.log(`${label}: refused · ${String((e as Error).message).split('\n')[0].slice(0, 120)}`);
    logEvent('treasury', { step: 'policy-probe', auction, target: auction, allowed: false, maxPriceQ96: maxPrice, amountWei: amount,
      note: String((e as Error).message).split('\n')[0].slice(0, 160) });
    return false;
  }
};

console.log(`probe: ${credits} credits at ${q96ToEth(maxPrice)} into ${auction} from ${acct}`);
const before = await attempt('before the treasurer acts');
if (before) {
  console.log('this auction is already whitelisted — nothing to demonstrate. Pick an auction nobody approved.');
  process.exit(3);
}

console.log('· treasurer whitelists that one auction (one owner signature)');
await guardBatch([{ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
  data: encodeAddTargetToWhitelist(publicClient as any, GCD, SUBMIT_BID, auction) }]);

const after = await attempt('after the treasurer acts');
if (!after) {
  console.error('the same call was still refused after the whitelist changed — that is a finding, not a demo');
  process.exit(4);
}
console.log('\nThe policy changed the verdict for an identical call. That is the whole point of the account.');
process.exit(0);
