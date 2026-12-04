// governance/publish-policy.ts: npx tsx --env-file=.env governance/publish-policy.ts
// Reads the account's whitelists and writes them under the provider's ENS name as a readable policy.
import { publishPolicy, readPolicy } from './policy';

const p = await readPolicy();
console.table({ account: p.account, auctions: p.bid.length, redeemers: p.spend.length });
await publishPolicy(p);
