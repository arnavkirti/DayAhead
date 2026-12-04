// agents/redeem-only.ts: spend credits on a job for a day that is already settled, with no new auction.
//   npm run redeem -- research                 one credit, plain wallet
//   npm run redeem -- batch all                the exact balance, which is how an outbid bidder spends dust
//   npm run redeem -- research 0.39            a fraction of a credit
//   GOVERNED=1 npm run redeem -- treasury      through the BasicAccount
//   npm run redeem -- research 1 test-5        a specific day, when dayahead.next has moved past it
//
// Needed whenever a redemption fails after the auction has ended: the day is over, the credits are already
// claimed, and the agent loop refuses to start on an ended auction. test-5's treasury hit exactly this.
import { readFileSync } from 'node:fs';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { publicClient, walletFor, env } from '../shared/config';
import { discover } from '../shared/ens';
import { creditAbi } from '../shared/abis';
import { weiToCredits } from '../shared/credits';
import { redeem, payFromWallet } from './redeem';
import { sourceFor } from './source';
import type { Profile } from './strategy';
import { logEvent, reason } from './eventlog';

const label = process.argv[2] ?? 'research';
const amountArg = process.argv[3] ?? '1';
const dayLabel = process.argv[4];
const profile: Profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
const { day, gateway } = await discover(publicClient, env('PROVIDER_ENS'), dayLabel);
const governed = process.env.GOVERNED === '1';
const payer = governed ? (await import('../governance/blox')).account() : walletFor(`AGENT_${label.toUpperCase()}_PK`).account.address;

// `all` reads the exact base-unit balance and passes its decimal string, so no wei is lost on the way.
let credits: string | number = amountArg;
if (amountArg === 'all') {
  const balance = await publicClient.readContract({ address: day.credit, abi: creditAbi, functionName: 'balanceOf', args: [payer] }) as bigint;
  if (balance === 0n) throw new Error(`${payer} holds no credits on ${day.name}`);
  credits = weiToCredits(balance);
}

const kind = profile.workload[0].kind;
const job = { prompt: `${kind}: summarize these headlines in 80 words`, credits, source: sourceFor(kind) };
logEvent(label, { step: 'redeem-start', day: day.name, credit: day.credit, credits, payer, governed });
try {
  const receipt = governed
    ? await redeem(gateway, payer, job, async (p) => {
        const { agentCall, SPEND } = await import('../governance/blox');
        const params = encodeAbiParameters(parseAbiParameters('address, uint256, bytes32'), [p.credit, p.amount, p.jobId]);
        return (await (await agentCall(p.redeemer, SPEND, params, 0n, 'CREDIT_SPEND')).wait()).transactionHash;
      })
    : await (async () => {
        const wallet = walletFor(`AGENT_${label.toUpperCase()}_PK`);
        return redeem(gateway, payer, job, payFromWallet(wallet));
      })();
  logEvent(label, { step: 'redeemed', day: day.name, ...receipt, via: governed ? 'BasicAccount' : 'wallet' });
  console.log(`redeemed ${receipt.amountWei} wei (${weiToCredits(BigInt(receipt.amountWei))} credits) on ${day.name} · verified=${receipt.verified} (${receipt.method}) · ${receipt.outputLen} chars`);
  console.log(receipt.output.slice(0, 400));
} catch (e) {
  logEvent(label, { step: 'redeem-failed', day: day.name, kind, credits, payer, reason: reason(e) });
  throw e;
}
