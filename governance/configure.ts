// governance/configure.ts: one-time wiring. Schema + whitelist (guard config), then role grants (role config).
// Safe to re-run: a batch that already landed is skipped. Each batch is dry-run inside the account before it is sent,
// and its receipt is checked for a failure inside the account (the outer transaction says "success" either way).
import { publicClient, addr } from '../shared/config';
import {
  guardBatch, roleBatch, gc, owner, GCD, RBD, SUBMIT_BID, SPEND, HANDLER, BIDDER_ROLE, BROADCASTER_ROLE, bit, agentSigner,
  encodeRegisterFunction, encodeAddTargetToWhitelist, encodeCreateRole, encodeAddWallet, encodeAddFunctionToRole,
  GuardConfigActionType, RoleConfigActionType, TxAction,
} from './blox';

const pc = publicClient as any;
const META = [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE];
const me = owner.account.address;

// 1. Guard config: register the two external functions, whitelist the Redeemer for spend().
//    Auctions are whitelisted per day by approve-day.ts, so a new day needs one owner signature.
const hasSchema = await gc(owner).getFunctionSchema(SUBMIT_BID, me).then(() => true, () => false);
if (hasSchema) console.log('guard config: already done, skipping');
else {
  const r = await guardBatch([
    { actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pc, GCD, 'submitBid(uint256,uint128,address,uint256,bytes)', 'CCA_BID', META as any) },
    { actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(pc, GCD, 'spend(address,uint256,bytes32)', 'CREDIT_SPEND', META as any) },
    { actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pc, GCD, SPEND, addr('REDEEMER')) },
  ]);
  console.log(`guard config: done (gas used ${r.gasUsed}) https://sepolia.etherscan.io/tx/${r.transactionHash}`);
}

// 2. Role config: a BIDDER_AGENT role holding only "sign request-and-approve" on bid and spend.
//    The broadcaster gets the matching "execute" half. One role may not hold both halves.
//    Runtime-registered selectors must self-reference in handlerForSelectors.
const perm = (sel: `0x${string}`, actions: number[]) => ({ functionSelector: sel, grantedActionsBitmap: bit(...actions), handlerForSelectors: [sel] });
const roles = (await gc(owner).getSupportedRoles(me)).map((r) => r.toLowerCase());
if (roles.includes(BIDDER_ROLE.toLowerCase())) console.log('role config: already done, skipping');
else {
  const r = await roleBatch([
    { actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(pc, RBD, 'BIDDER_AGENT', 2n) },
    { actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(pc, RBD, BIDDER_ROLE, agentSigner.account.address) },
    { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pc, RBD, BIDDER_ROLE, perm(SUBMIT_BID, [TxAction.SIGN_META_REQUEST_AND_APPROVE]) as any) },
    { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pc, RBD, BIDDER_ROLE, perm(SPEND, [TxAction.SIGN_META_REQUEST_AND_APPROVE]) as any) },
    { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pc, RBD, BIDDER_ROLE, perm(HANDLER, [TxAction.SIGN_META_REQUEST_AND_APPROVE]) as any) },
    { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pc, RBD, BROADCASTER_ROLE, perm(SUBMIT_BID, [TxAction.EXECUTE_META_REQUEST_AND_APPROVE]) as any) },
    { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: encodeAddFunctionToRole(pc, RBD, BROADCASTER_ROLE, perm(SPEND, [TxAction.EXECUTE_META_REQUEST_AND_APPROVE]) as any) },
  ]);
  console.log(`role config: done (gas used ${r.gasUsed}) https://sepolia.etherscan.io/tx/${r.transactionHash}`);
}
console.log('configured; now run npm run gov:check');
