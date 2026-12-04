// agents/redeem-only.ts: spend credits on a job for a day that is already settled, with no new auction.
//   npm run redeem -- research                 one credit, plain wallet
//   npm run redeem -- batch 2                  two credits
//   GOVERNED=1 npm run redeem -- treasury      through the BasicAccount
//   npm run redeem -- research 1 test-5        a specific day, when dayahead.next has moved past it
//
// Needed whenever a redemption fails after the auction has ended: the day is over, the credits are already
// claimed, and the agent loop refuses to start on an ended auction. test-5's treasury hit exactly this.
import { readFileSync } from 'node:fs';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { publicClient, walletFor, env } from '../shared/config';
import { discover } from '../shared/ens';
import { redeem, payFromWallet } from './redeem';
import { sourceFor } from './source';
import type { Profile } from './strategy';
import { logEvent, reason } from './eventlog';

const label = process.argv[2] ?? 'research';
const credits = Number(process.argv[3] ?? 1);
const dayLabel = process.argv[4];
const profile: Profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
const { day, gateway } = await discover(publicClient, env('PROVIDER_ENS'), dayLabel);
const kind = profile.workload[0].kind;
const job = { prompt: `${kind}: summarize these headlines in 80 words`, credits, source: sourceFor(kind) };

logEvent(label, { step: 'redeem-start', day: day.name, credit: day.credit, credits, governed: !!process.env.GOVERNED });
try {
  const receipt = process.env.GOVERNED === '1'
    ? await redeem(gateway, (await import('../governance/blox')).account(), job, async (p) => {
        const { agentCall, SPEND } = await import('../governance/blox');
        const params = encodeAbiParameters(parseAbiParameters('address, uint256, bytes32'), [p.credit, p.amount, p.jobId]);
        return (await (await agentCall(p.redeemer, SPEND, params, 0n, 'CREDIT_SPEND')).wait()).transactionHash;
      })
    : await (async () => {
        const wallet = walletFor(`AGENT_${label.toUpperCase()}_PK`);
        return redeem(gateway, wallet.account.address, job, payFromWallet(wallet));
      })();
  logEvent(label, { step: 'redeemed', day: day.name, ...receipt, via: process.env.GOVERNED === '1' ? 'BasicAccount' : 'wallet' });
  console.log(`redeemed ${receipt.amountWei} wei on ${day.name} · verified=${receipt.verified} (${receipt.method}) · ${receipt.outputLen} chars`);
  console.log(receipt.output.slice(0, 400));
} catch (e) {
  logEvent(label, { step: 'redeem-failed', day: day.name, kind, reason: reason(e) });
  throw e;
}
