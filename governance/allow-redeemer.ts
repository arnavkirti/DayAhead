// governance/allow-redeemer.ts: after deploying a new Redeemer, let the governed account spend at it.
// configure.ts skips its guard batch once the functions are registered, so the new target needs its own
// whitelist entry: one owner signature, same path approve-day.ts takes for each new auction.
import { publicClient, env } from '../shared/config';
import { discover } from '../shared/ens';
import { guardBatch, GCD, SPEND, encodeAddTargetToWhitelist, GuardConfigActionType } from './blox';

const { redeemer } = await discover(publicClient, env('PROVIDER_ENS'));
console.log(`Whitelisting ${redeemer} for spend()`);
await guardBatch([{ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(publicClient as any, GCD, SPEND, redeemer) }]);
console.log('allowed');
