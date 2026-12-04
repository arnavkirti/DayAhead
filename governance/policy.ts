// governance/policy.ts: publish what the treasurer has authorised, as ENS text records.
//
// The account is the authority — these records are a readable copy, and the console shows both so nobody mistakes
// one for the other. Keeping it in ENS means the policy travels with the name: a new reader can see which auctions
// the agent is allowed to bid in without an indexer or a dashboard.
import type { Address } from 'viem';
import { publicClient, walletFor, env } from '../shared/config';
import { accountAbi } from '../shared/abis';
import { writeRecords, KEYS } from '../shared/ens';
import { owner, account, SUBMIT_BID, SPEND } from './blox';
import { send } from '../shared/config';

export type Policy = { account: Address; bid: Address[]; spend: Address[]; updated: string };

const whitelisted = async (selector: `0x${string}`) =>
  (await publicClient.readContract({
    address: account(), abi: accountAbi, functionName: 'getFunctionWhitelistTargets', args: [selector],
    account: owner.account,
  }).catch(() => [])) as readonly Address[];

/** Read the policy off the account (the authority, not the copy). */
export async function readPolicy(): Promise<Policy> {
  const [bid, spend] = await Promise.all([whitelisted(SUBMIT_BID), whitelisted(SPEND)]);
  return { account: account(), bid: [...bid], spend: [...spend], updated: new Date().toISOString() };
}

/** Write it under the provider's name: `dayahead.policy.*` text records, one multicall. */
export async function publishPolicy(given?: Policy) {
  const p = given ?? (await readPolicy());
  const root = env('PROVIDER_ENS');
  const tx = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, root, [
    { name: root, key: KEYS.policyAccount, value: p.account },
    { name: root, key: KEYS.policyBid, value: p.bid.join(',') },
    { name: root, key: KEYS.policySpend, value: p.spend.join(',') },
    { name: root, key: KEYS.policyUpdated, value: p.updated },
  ]));
  console.log(`policy published to ${root}: ${p.bid.length} auction(s), ${p.spend.length} redeemer(s) · block ${tx.blockNumber} · ${tx.transactionHash}`);
  return tx;
}

/** Read the published copy back — what a stranger with only the name would see. */
export async function readPublishedPolicy(): Promise<Omit<Policy, 'account'> & { account?: Address } | undefined> {
  const root = env('PROVIDER_ENS');
  const text = (key: string) => publicClient.getEnsText({ name: root, key }).catch(() => null);
  const [acc, bid, spend, updated] = await Promise.all([
    text(KEYS.policyAccount), text(KEYS.policyBid), text(KEYS.policySpend), text(KEYS.policyUpdated),
  ]);
  if (!acc && !bid && !spend) return undefined;
  const list = (v: string | null) => (v ? v.split(',').filter(Boolean) as Address[] : []);
  return { account: (acc ?? undefined) as Address | undefined, bid: list(bid), spend: list(spend), updated: updated ?? '' };
}
