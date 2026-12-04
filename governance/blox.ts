// governance/blox.ts: shared Bloxchain wiring for the governed bidder (SDK @bloxchain/sdk 2.0.x).
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };
import {
  GuardController, RuntimeRBAC, resolveOfficialNetwork, getOfficialAddress, TxAction,
  GuardConfigActionType, RoleConfigActionType, guardConfigBatchExecutionParams, roleConfigBatchExecutionParams,
  encodeRegisterFunction, encodeAddTargetToWhitelist, encodeCreateRole, encodeAddWallet, encodeAddFunctionToRole,
  GUARD_CONTROLLER_FUNCTION_SELECTORS, GUARD_CONTROLLER_OPERATION_TYPES, RUNTIME_RBAC_FUNCTION_SELECTORS, RUNTIME_RBAC_OPERATION_TYPES,
  assertInnerSuccess, explainError,
} from '@bloxchain/sdk';
import { concat, keccak256, stringToHex, toFunctionSelector, type Address, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { publicClient, walletFor, addr, type Wallet } from '../shared/config';

export const net = resolveOfficialNetwork(official as any, 11155111);
export const GCD = getOfficialAddress(net, 'GuardControllerDefinitions') as Address;
export const RBD = getOfficialAddress(net, 'RuntimeRBACDefinitions') as Address;

export const SUBMIT_BID = toFunctionSelector('submitBid(uint256,uint128,address,uint256,bytes)'); // 0xa52c8728
export const SPEND = toFunctionSelector('spend(address,uint256,bytes32)');                         // 0xa9f05de6
export const HANDLER = GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR;
export const BIDDER_ROLE = keccak256(stringToHex('BIDDER_AGENT')); // EngineBlox: keccak256(bytes(roleName))
export const BROADCASTER_ROLE = keccak256(stringToHex('BROADCASTER_ROLE'));
export const bit = (...a: number[]) => a.reduce((m, x) => m | (1 << x), 0);

export const account = () => addr('GOVERNED_ACCOUNT');
export const owner = walletFor('OWNER_PK');            // the human treasurer
export const broadcaster = walletFor('BROADCASTER_PK'); // relayer: pays gas, cannot compose calls
export const agentSigner = walletFor('AGENT_GOVERNED_PK'); // the agent's key: may only sign bid/spend requests

export const gc = (w: Wallet) => new GuardController(publicClient as any, w as any, account(), sepolia);
export const rbac = (w: Wallet) => new RuntimeRBAC(publicClient as any, w as any, account(), sepolia);

// A mined Bloxchain transaction is not a successful one: when the call inside the account fails (including running
// out of gas), the record is marked FAILED and the outer transaction still reports "success". So the call inside is
// priced first (eth_estimateGas as the account itself, which also surfaces the real revert reason), and every
// receipt is checked afterwards.
//
// Gas on Sepolia: since the Glamsterdam upgrade, writing new storage costs several times what it does elsewhere
// (Bloxchain measured the account mint at ~76.7M gas here vs ~16.2M on other chains), and the per-transaction cap is
// 100M. Fixed limits sized for other chains run out, so limits are measured, with headroom.
const TX_GAS_CAP = 95_000_000n;
const OUTER_OVERHEAD = 30_000_000n; // storing the request record (including its calldata) before the inner call runs

/** Gas the account needs to make this call itself, plus 50% headroom. Throws the real reason if the call would fail. */
async function priceInner(to: Address, data: Hex, value: bigint, label: string): Promise<bigint> {
  let est: bigint;
  try {
    est = await publicClient.estimateGas({ account: account(), to, data, value });
  } catch (e) {
    throw new Error(`${label} would fail inside the account: ${explainError(e).message}`);
  }
  const inner = (est * 3n) / 2n;
  if (inner + OUTER_OVERHEAD > TX_GAS_CAP) throw new Error(`${label} needs ~${est} gas inside the account; too big for one transaction, split the batch`);
  console.log(`${label}: ~${est} gas inside the account, signing a cap of ${inner}`);
  return inner;
}
const outerGas = (inner: bigint) => inner + OUTER_OVERHEAD;

/** Wait for the receipt, then throw if either the outer transaction or the call inside the account failed. */
async function waitInner(res: { wait: () => Promise<any> }) {
  const receipt = await res.wait();
  // The outer status is checked first. A guard that refuses in the top-level frame reverts the whole
  // transaction (status 0x0) and leaves no FAILED record for assertInnerSuccess to find, so checking only the
  // record reported a rejected bid as a successful one in test-6.
  if (receipt.status !== 'success')
    throw new Error(`outer transaction reverted: https://sepolia.etherscan.io/tx/${receipt.transactionHash}`);
  assertInnerSuccess(receipt, { address: account() });
  return receipt;
}

/** Owner signs a guard-config batch; broadcaster submits it. */
export async function guardBatch(actions: { actionType: number; data: Hex }[]) {
  const ownerGc = gc(owner);
  const sel = GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR;
  const params = guardConfigBatchExecutionParams(publicClient as any, GCD, actions as any);
  const gas = await priceInner(account(), concat([sel, params]), 0n, 'guard config batch');
  const metaParams = await ownerGc.createMetaTxParams(account(), GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR,
    TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n, 0n, owner.account.address);
  const metaTx = await ownerGc.generateUnsignedMetaTransactionForNew(owner.account.address, account(), 0n, gas,
    GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH, sel, params, metaParams);
  const signature = await owner.account.sign({ hash: metaTx.message }); // raw EIP-712 digest, no EIP-191 prefix
  const res = await gc(broadcaster).guardConfigBatchRequestAndApprove({ ...metaTx, signature }, { from: broadcaster.account.address, gas: outerGas(gas) });
  return waitInner(res);
}

/** Owner signs a role-config batch; broadcaster submits it. */
export async function roleBatch(actions: { actionType: number; data: Hex }[]) {
  const ownerRbac = rbac(owner);
  const sel = RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR;
  const params = roleConfigBatchExecutionParams(publicClient as any, RBD, actions as any);
  const gas = await priceInner(account(), concat([sel, params]), 0n, 'role config batch');
  const metaParams = await ownerRbac.createMetaTxParams(account(), RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR,
    TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n, 0n, owner.account.address);
  const metaTx = await ownerRbac.generateUnsignedMetaTransactionForNew(owner.account.address, account(), 0n, gas,
    RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH, sel, params, metaParams);
  const signature = await owner.account.sign({ hash: metaTx.message }); // raw EIP-712 digest, no EIP-191 prefix
  const res = await rbac(broadcaster).roleConfigBatchRequestAndApprove({ ...metaTx, signature }, { from: broadcaster.account.address, gas: outerGas(gas) });
  return waitInner(res);
}

/** The agent signs one external call; the broadcaster submits it. Value is forwarded (the bid's ETH). */
export async function agentCall(
  target: Address, selector: Hex, params: Hex, value: bigint, opName: string,
  opts: { simulationMode?: 'strict' | 'warn-only' | 'skip' } = {},
) {
  const agentGc = gc(agentSigner);
  // If pricing fails (e.g. the rejection demo's unapproved auction), sign a fixed cap and let the account's guard decide on chain.
  const gas = await priceInner(target, concat([selector, params]), value, opName).catch((e) => {
    console.warn(`${String(e.message ?? e)}; sending with a fixed cap so the account itself rules on it`);
    return 10_000_000n;
  });
  const metaParams = await agentGc.createMetaTxParams(account(), HANDLER, TxAction.SIGN_META_REQUEST_AND_APPROVE, 600n, 0n, agentSigner.account.address);
  const metaTx = await agentGc.generateUnsignedMetaTransactionForNew(agentSigner.account.address, target, value, gas,
    keccak256(stringToHex(opName)), selector, params, metaParams);
  const signature = await agentSigner.account.sign({ hash: metaTx.message }); // raw EIP-712 digest, no EIP-191 prefix
  // The rejection demo sets FORCE_ONCHAIN so the guard's refusal is a mined, explorer-visible transaction instead
  // of a simulation error: a judge can click the revert, and the account records it as FAILED either way.
  const res = await gc(broadcaster).requestAndApproveExecution({ ...metaTx, signature }, {
    from: broadcaster.account.address, gas: outerGas(gas), simulationMode: opts.simulationMode ?? 'strict',
  } as any);
  return { ...res, wait: () => waitInner(res) }; // callers keep using .wait(); it now throws if the bid or spend failed inside
}

export { encodeRegisterFunction, encodeAddTargetToWhitelist, encodeCreateRole, encodeAddWallet, encodeAddFunctionToRole, GuardConfigActionType, RoleConfigActionType, TxAction };
