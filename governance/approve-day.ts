// governance/approve-day.ts: the treasurer's daily step. Reads tomorrow's auction from ENS, shows it,
// and whitelists exactly that address for submitBid. One owner signature per day.
import { publicClient, env } from '../shared/config';
import { discover } from '../shared/ens';
import { accountAbi } from '../shared/abis';
import { guardBatch, account, owner, GCD, SUBMIT_BID, encodeAddTargetToWhitelist, GuardConfigActionType } from './blox';

const { day } = await discover(publicClient, env('PROVIDER_ENS'));
console.log(`Approving ${day.name} -> auction ${day.auction}`);

// The treasurer's step has to be safe to repeat: a scheduler that retries a failed run would otherwise die on
// "ItemAlreadyExists", which is not a failure — it is the approval already having happened (run 47540067791 died
// exactly there, on a retry against a day it had already approved).
const already = await publicClient.readContract({
  address: account(), abi: accountAbi, functionName: 'getFunctionWhitelistTargets', args: [SUBMIT_BID],
  account: owner.account,
}).catch(() => [] as readonly `0x${string}`[]);
if (already.some((a) => a.toLowerCase() === day.auction.toLowerCase())) {
  console.log('already approved — nothing to send');
} else {
  await guardBatch([{ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(publicClient as any, GCD, SUBMIT_BID, day.auction) }]);
  console.log('approved');
}
// Keep the published copy current: a reader with only the name should see today's policy, not last week's.
const { publishPolicy } = await import('./policy');
await publishPolicy();
