// scripts/demo-set-gateway.ts: point the provider's `dayahead.gateway` record at a URL.
// Used by the offline demo, which runs its own gateway against a fork; harmless to run anywhere else, and the reason
// it is a file rather than an inline `tsx -e` one-liner is that top-level await does not survive that transform.
import { publicClient, walletFor, env, send } from '../shared/config';
import { writeRecords, KEYS } from '../shared/ens';

const url = process.argv[2];
if (!url) { console.error('usage: demo-set-gateway <url>'); process.exit(1); }
const root = env('PROVIDER_ENS');
const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, root, [{ name: root, key: KEYS.gateway, value: url }]));
console.log(`· gateway record → ${url} · ${r.transactionHash}`);
