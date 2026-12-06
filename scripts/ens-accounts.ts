// scripts/ens-accounts.ts: ENSIP-28 owned accounts and ENSIP-31 payment preferences, published with each account's
// own signature.
//
//   npm run ens:accounts -- publish    # each agent signs a consent, the name owner writes the listing + proofs
//   npm run ens:accounts -- check      # verify every proof the way a client would
//
// ENSIP-28 exists because a name owner can list any address it likes. The listing alone is a claim about someone
// else's account, so each listed account signs an EIP-712 Consent over (node, chain, account, expiry) and the proof is
// stored beside the listing at `accounts[<chain>][<account>]`. A contract account proves it with ERC-1271 instead —
// which is why the governed treasury account is listed only if it can answer `isValidSignature`.
import { namehash, parseEventLogs, type Address, type Hex } from 'viem';
import { publicClient, walletFor, walletWith, env, send, etherscan } from '../shared/config';
import { writeRecords, KEYS, type Rec } from '../shared/ens';
import { accountsListing, consentDomain, consentProof, CONSENT_TYPES, paymentPreference, decodePaymentPreference } from '../shared/ensip';
import { fleetKeyFor } from '../shared/fleet';
import { readFileSync } from 'node:fs';
import { logEvent } from '../agents/eventlog';

const ROOT = env('PROVIDER_ENS');
const CHAIN_ID = 11155111;
const NODE = namehash(ROOT);
const EXPIRES = Math.floor(Date.now() / 1000) + 180 * 24 * 60 * 60; // six months: the shortest window that suits us
const mode = process.argv[2] ?? 'check';

const KEY_ALIAS: Record<string, string> = { treasury: 'AGENT_GOVERNED_PK' };
function signerFor(label: string) {
  const envName = KEY_ALIAS[label] ?? `AGENT_${label.toUpperCase()}_PK`;
  if (process.env[envName]) return walletFor(envName);
  const pk = fleetKeyFor(label);
  return pk ? walletWith(pk) : undefined;
}

const live = ((await publicClient.getEnsText({ name: ROOT, key: KEYS.agents }).catch(() => null)) ?? '')
  .split(',').map((s) => s.trim()).filter(Boolean);

// The account each agent is *known by*: the governed account for the treasury, the agent's own address otherwise.
const listed: { label: string; account: Address; signer?: ReturnType<typeof signerFor> }[] = [];
for (const label of live) {
  const ensAddr = await publicClient.getEnsAddress({ name: `${label}.${ROOT}` });
  if (!ensAddr) continue;
  listed.push({ label, account: ensAddr as Address, signer: signerFor(label) });
}

if (mode === 'publish') {
  const recs: Rec[] = [];
  const verified: Address[] = [];
  for (const l of listed) {
    const code = await publicClient.getCode({ address: l.account });
    if (code && code !== '0x') {
      // A contract account must prove consent with ERC-1271, which needs a live signature from whatever governs it.
      // We do not have one to present here, and a listing without a proof is exactly what the ENSIP forbids, so this
      // account is left out and named in the log rather than listed on trust.
      console.log(`${l.label}: ${l.account} is a contract — needs ERC-1271 consent, not listed`);
      continue;
    }
    if (!l.signer) { console.log(`${l.label}: no signer available, not listed`); continue; }
    const signature = await l.signer.signTypedData({
      account: l.signer.account!,
      domain: consentDomain(CHAIN_ID),
      types: CONSENT_TYPES,
      primaryType: 'Consent',
      message: { node: NODE, accountChainId: BigInt(CHAIN_ID), account: l.account, expiresAt: BigInt(EXPIRES) },
    });
    recs.push({
      name: ROOT,
      dataKey: KEYS.accountProof(CHAIN_ID, l.account),
      data: consentProof(EXPIRES, signature as Hex),
    });
    verified.push(l.account);
    console.log(`${l.label}: consent signed by ${l.account} (expires ${new Date(EXPIRES * 1000).toISOString().slice(0, 10)})`);
  }

  // The listing itself, and the chain index beside it.
  recs.push({ name: ROOT, dataKey: KEYS.accounts(CHAIN_ID), data: accountsListing(verified) });
  recs.push({ name: ROOT, dataKey: KEYS.accountsChains, data: `0x${[BigInt(CHAIN_ID)].map((c) => c.toString(16).padStart(64, '0')).join('')}` as Hex });
  // ENSIP-31: the market is priced and settled in ETH on Sepolia, and that is what it says.
  recs.push({ name: ROOT, dataKey: KEYS.paymentPreference, data: paymentPreference([{ chainId: CHAIN_ID }]) });

  const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, ROOT, recs));
  console.log(`${recs.length} data record(s) · ${verified.length} consented account(s) · ${etherscan(r.transactionHash)}`);
  logEvent('dayahead', { step: 'ensip-accounts', accounts: verified.length, expiresAt: EXPIRES, paymentPreference: KEYS.paymentPreference, txHash: r.transactionHash });
} else {
  // Read back what was written. The resolver has `setData` but no `data()` getter — data records are discovered by
  // indexing `DataUpdated`, which is what ENSIP-24 specifies — so the check decodes the event log of the write itself
  // and then recomputes every consent digest from context, the step a client performs.
  const fromLog = readFileSync('agents/log.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .filter((e) => e.step === 'ensip-accounts').pop();
  const tx = process.argv[3] ?? fromLog?.txHash;
  if (!tx) { console.log('no ens:accounts transaction found — run publish first, or pass a hash'); process.exit(1); }

  const dataAbi = [
    { type: 'event', name: 'DataUpdated', inputs: [
      { name: 'recordId', type: 'uint256', indexed: true },
      { name: 'keyHash', type: 'string', indexed: true },
      { name: 'key', type: 'string', indexed: false },
      { name: 'value', type: 'bytes', indexed: false },
    ] },
  ] as const;
  const receipt = await publicClient.getTransactionReceipt({ hash: tx as Hex });
  const logs = parseEventLogs({ abi: dataAbi, logs: receipt.logs as any });
  const records = new Map<string, Hex>(logs.map((l) => [String((l.args as any).key), (l.args as any).value as Hex]));
  console.log(`${tx} · ${records.size} data record(s) in the log`);

  const listing = records.get(KEYS.accounts(CHAIN_ID));
  console.log(`accounts[${CHAIN_ID}] = ${listing ? `${(listing.length - 2) / 64} word(s)` : 'missing'}`);
  if (listing) {
    for (let i = 0; i < (listing.length - 2) / 64; i++) {
      const account = `0x${listing.slice(2 + i * 64, 2 + (i + 1) * 64).slice(24)}` as Address;
      const proof = records.get(KEYS.accountProof(CHAIN_ID, account));
      if (!proof || proof === '0x') { console.log(`  ${account}: no proof → not verified`); continue; }
      const expiresAt = BigInt(`0x${proof.slice(2, 66)}`);
      const ok = await publicClient.verifyTypedData({
        address: account, domain: consentDomain(CHAIN_ID), types: CONSENT_TYPES, primaryType: 'Consent',
        message: { node: NODE, accountChainId: BigInt(CHAIN_ID), account, expiresAt },
        // The bytes payload is ABI-padded to a word, so take exactly the 65-byte signature, not the padding.
        signature: `0x${proof.slice(2 + 192, 2 + 192 + 130)}` as Hex,
      });
      console.log(`  ${account}: expires ${new Date(Number(expiresAt) * 1000).toISOString().slice(0, 10)} · ${ok ? 'consent verifies ✓' : 'SIGNATURE FAILS'}`);
    }
  }
  const pay = records.get(KEYS.paymentPreference);
  console.log(`payment-preference = ${pay ?? 'missing'}`);
  if (pay && pay !== '0x') console.log('  accepts:', decodePaymentPreference(pay).map((e) => (e.token ? `${e.token} on ${e.chainId}` : `native ETH on ${e.chainId}`)).join(', '));
}
