// governance/check.ts: before sending anything, ask the SDK whether each flow is fully wired, then ask the
// account itself. flowReadiness has reported both flows OPEN with a stale whitelist target, which cost a
// reverted spend (test-5) — the on-chain whitelist is the authority, so it is read here too.
import { flowReadiness, formatFlowReadiness, TxAction } from '@bloxchain/sdk';
import type { Address } from 'viem';
import { publicClient } from '../shared/config';
import { discover } from '../shared/ens';
import { env, addr } from '../shared/config';
import { accountAbi } from '../shared/abis';
import { gc, owner, account, SUBMIT_BID, SPEND, BIDDER_ROLE, BROADCASTER_ROLE } from './blox';

const { day } = await discover(publicClient, env('PROVIDER_ENS'));
const flows: [selector: `0x${string}`, target: Address, name: string][] = [
  [SUBMIT_BID, day.auction, 'submitBid'],
  [SPEND, addr('REDEEMER'), 'spend'],
];
for (const [selector, target, name] of flows) {
  const r = await flowReadiness(gc(owner) as any, {
    selector, targets: [target],
    roles: [{ role: BIDDER_ROLE, actions: [TxAction.SIGN_META_REQUEST_AND_APPROVE] }, { role: BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] }],
  } as any);
  console.log(formatFlowReadiness(r));
  const targets = await publicClient.readContract({
    address: account(), abi: accountAbi, functionName: 'getFunctionWhitelistTargets', args: [selector],
    account: owner.account,
  }).catch((e) => { console.log(`  read failed: ${String((e as Error).message).split("\n")[0].slice(0, 160)}`); return [] as readonly Address[]; });
  const present = targets.some((t) => t.toLowerCase() === target.toLowerCase());
  console.log(`  whitelist ${name.padEnd(9)} ${present ? 'ok' : 'MISSING'} ${target} (${targets.length} target(s) on chain)\n`);
}
