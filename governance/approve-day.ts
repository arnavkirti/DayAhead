// governance/approve-day.ts: the treasurer's daily step. Reads tomorrow's auction from ENS, shows it,
// and whitelists exactly that address for submitBid. One owner signature per day.
import { publicClient, env } from '../shared/config';
import { discover } from '../shared/ens';
import { guardBatch, GCD, SUBMIT_BID, encodeAddTargetToWhitelist, GuardConfigActionType } from './blox';

const { day } = await discover(publicClient, env('PROVIDER_ENS'));
console.log(`Approving ${day.name} -> auction ${day.auction}`);
await guardBatch([{ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(publicClient as any, GCD, SUBMIT_BID, day.auction) }]);
console.log('approved');
// Keep the published copy current: a reader with only the name should see today's policy, not last week's.
const { publishPolicy } = await import('./policy');
await publishPolicy();
