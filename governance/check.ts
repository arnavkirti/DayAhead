// governance/check.ts: before sending anything, ask the SDK whether each flow is fully wired.
import { flowReadiness, formatFlowReadiness, TxAction } from '@bloxchain/sdk';
import type { Address } from 'viem';
import { publicClient } from '../shared/config';
import { discover } from '../shared/ens';
import { env, addr } from '../shared/config';
import { gc, owner, SUBMIT_BID, SPEND, BIDDER_ROLE, BROADCASTER_ROLE } from './blox';

const { day } = await discover(publicClient, env('PROVIDER_ENS'));
for (const [selector, target] of [[SUBMIT_BID, day.auction], [SPEND, addr('REDEEMER')]] as [`0x${string}`, Address][]) {
  const r = await flowReadiness(gc(owner) as any, {
    selector, targets: [target],
    roles: [{ role: BIDDER_ROLE, actions: [TxAction.SIGN_META_REQUEST_AND_APPROVE] }, { role: BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] }],
  } as any);
  console.log(formatFlowReadiness(r));
}
