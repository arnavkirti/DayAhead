// agents/run.ts: one plain-wallet agent, end to end.  npx tsx --env-file=.env agents/run.ts research
import { readFileSync, appendFileSync } from 'node:fs';
import { publicClient, walletFor, env, etherscan } from '../shared/config';
import { discover } from '../shared/ens';
import { readMarket } from './market';
import { decide, type Profile } from './strategy';
import { submitBid } from './bid';
import { settle } from './settle';
import { redeem, payFromWallet } from './redeem';

const label = process.argv[2];
const profile: Profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
const wallet = walletFor(`AGENT_${label.toUpperCase()}_PK`);
const me = wallet.account.address;
const log = (e: object) => appendFileSync('agents/log.jsonl', JSON.stringify({ t: Date.now(), agent: label, ...e }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) + '\n');

// 1. Discover tomorrow's auction from the provider's name, and nothing else.
const { day, gateway } = await discover(publicClient, env('PROVIDER_ENS'));
log({ step: 'discovered', day: day.name, auction: day.auction });

// 2. Wait for the auction to open, then decide and bid.
let m = await readMarket(day.auction);
while (m.head < m.startBlock) { await new Promise((r) => setTimeout(r, 12_000)); m = await readMarket(day.auction); }
if (m.head >= m.endBlock) throw new Error(`${day.name} ended at block ${m.endBlock}; open a new day first`);
// The LLM can return malformed JSON; zod rejects it. Retry up to 3 times with a fresh market read.
let decision: Awaited<ReturnType<typeof decide>> | undefined;
for (let i = 0; i < 3 && !decision; i++) {
  try { decision = await decide(profile, m); } catch (e) { log({ step: 'decide-failed', error: String(e) }); m = await readMarket(day.auction); }
}
if (!decision) throw new Error('no valid plan after 3 tries');
const { plan, bids, dropped } = decision;
log({ step: 'decided', rationale: plan.rationale, bids, dropped });
const deployBlock = m.startBlock; // bids, new ticks and checkpoints only happen from startBlock on
const bidIds: bigint[] = [];
for (const b of bids) {
  const { bidId, hash } = await submitBid(wallet, day.auction, me, b.maxPriceQ96, b.amountWei, deployBlock);
  bidIds.push(bidId);
  log({ step: 'bid', kind: b.kind, bidId, tx: etherscan(hash) });
}

// 3. Settle and claim, then spend one credit on a real job.
const graduated = await settle(wallet, day.auction, me, bidIds, deployBlock);
log({ step: 'settled', graduated });
if (graduated) {
  const res = await redeem(gateway, me, profile.workload[0].kind + ': summarize today\'s top three ETH L2 news items in 80 words', payFromWallet(wallet));
  log({ step: 'redeemed', tx: etherscan(res.txHash), output: res.output.slice(0, 400) });
}
