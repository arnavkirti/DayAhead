// scripts/publish-day-rules.ts: put each day's terms on its own ENS record, so a reader with only the name can see
// what the auction had to raise, its floor and its size — no factory event, no indexer, no dashboard.
//
// Days opened after this change publish their rule as they open (provider/open-day.ts). This script backfills the
// ones that ran before it, and is safe to run again: a day that already carries a reserve record is left alone.
import { readFileSync } from 'node:fs';
import { publicClient, walletFor, env, send } from '../shared/config';
import { writeRecords, KEYS } from '../shared/ens';

const ROOT = env('PROVIDER_ENS');
const snap = JSON.parse(readFileSync('web/public/snapshot.json', 'utf8')) as {
  days: { label: string; chain: { requiredEth?: number; floorEth?: number; supplyCredits?: number } }[];
};

const recs: { name: string; key: string; value: string }[] = [];
let skipped = 0;
for (const d of snap.days) {
  const name = `${d.label}.${ROOT}`;
  const { requiredEth, floorEth, supplyCredits } = d.chain;
  if (requiredEth === undefined || floorEth === undefined || supplyCredits === undefined) { skipped++; continue; }
  const already = await publicClient.getEnsText({ name, key: KEYS.reserve }).catch(() => null);
  if (already) { skipped++; continue; }
  recs.push(
    { name, key: KEYS.reserve, value: String(requiredEth) },
    { name, key: KEYS.floor, value: String(floorEth) },
    { name, key: KEYS.supply, value: String(supplyCredits) },
  );
  console.log(`${name}: reserve ${requiredEth} ETH · floor ${floorEth} · ${supplyCredits} credits`);
}

if (recs.length === 0) {
  console.log(`nothing to publish (${skipped} day(s) already carry a rule or lack one on chain)`);
  process.exit(0);
}
const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, ROOT, recs));
console.log(`${recs.length} record(s) in one multicall · block ${r.blockNumber} · ${r.transactionHash}`);
