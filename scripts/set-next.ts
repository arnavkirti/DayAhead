// scripts/set-next.ts: point the provider's `dayahead.next` at a day label.
//
// Normally open-day does this as part of publishing. This exists for the two cases where that is not enough: repairing
// the pointer after a run wrote a day that does not exist on this chain (which the offline demo can do, by design —
// it forks Sepolia and its writes are local, but a child process that resolved the real .env would not be), and
// deliberately holding the market at last week's day while rehearsing.
import { publicClient, walletFor, env, send } from '../shared/config';
import { writeRecords, KEYS } from '../shared/ens';

const label = process.argv[2];
if (!label) { console.error('usage: npm run ens:next -- <day-label>'); process.exit(1); }
const root = env('PROVIDER_ENS');
const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, root, [{ name: root, key: KEYS.next, value: label }]));
console.log(`${root} → next = ${label} · ${r.transactionHash}`);
