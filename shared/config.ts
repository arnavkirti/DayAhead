// shared/config.ts: one place for env, chain and clients. Run scripts with: npx tsx --env-file=.env <file>
import { createPublicClient, createWalletClient, http, type Hex, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { loadEnvFile } from './dotenv';

// --env-file does not override an existing environment variable, so a stale export silently wins. Load .env
// ourselves first and let the file decide, which is what test-5's gateway needed after the Redeemer redeploy.
// The exception is the offline demo: it points a fork of Sepolia at this process and must not be overridden by the
// real addresses in .env, so DOTENV=ignore lets the caller's environment win.
if ((process.env.DOTENV ?? '') !== 'ignore') loadEnvFile();

export const env = (k: string): string => {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
export const addr = (k: string) => env(k) as Address;

// The client is built on first use, not at import. A missing SEPOLIA_RPC_URL should stop a run, not stop the unit
// tests from loading: `agents/strategy.ts` imports the model helper, which imports this module, and CI has no .env.
// The error is the same one, one call later, so a misconfigured run still fails loudly.
const buildClient = () => createPublicClient({ chain: sepolia, transport: http(env('SEPOLIA_RPC_URL')) });
let cached: ReturnType<typeof buildClient> | undefined;
export const publicClient = new Proxy({} as ReturnType<typeof buildClient>, {
  get(_target, prop) {
    cached ??= buildClient();
    const value = (cached as unknown as Record<string | symbol, unknown>)[prop];
    return typeof value === 'function' ? value.bind(cached) : value;
  },
});
export const walletFor = (pkEnv: string) =>
  createWalletClient({ account: privateKeyToAccount(env(pkEnv) as Hex), chain: sepolia, transport: http(env('SEPOLIA_RPC_URL')) });

/** The same client, from a key handed over directly — spawned agents keep theirs outside .env. */
export const walletWith = (pk: Hex) =>
  createWalletClient({ account: privateKeyToAccount(pk), chain: sepolia, transport: http(env('SEPOLIA_RPC_URL')) });

/**
 * A receipt, or an honest error. Sepolia's public RPC drops the wait often enough that a timeout was being reported as
 * a failed settlement while the transaction had in fact been mined (test-16 logged two `settle-failed` lines for
 * transactions that succeeded). A timeout is not a result: when the wait gives up, the receipt is looked up once more
 * before anything calls it a failure.
 */
export async function receiptFor(hash: Hex) {
  try {
    return await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
  } catch (e) {
    const mined = await publicClient.getTransactionReceipt({ hash }).catch(() => undefined);
    if (mined) return mined;
    throw e;
  }
}

export const send = async (hash: Promise<Hex>) => {
  const receipt = await receiptFor(await hash);
  if (receipt.status !== 'success') throw new Error(`tx reverted: ${receipt.transactionHash}`);
  return receipt;
};
export const etherscan = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`;
export type Wallet = ReturnType<typeof walletFor>;
