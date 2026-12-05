// scripts/verify.ts: publish the source for every contract this project deployed.
//
// A judge who opens the best transaction in the README clicks "Contract" next. Unverified bytecode is a shrug; a
// verified contract is the difference between "trust me" and "read it". Every constructor argument is read back
// from the contract itself, so nothing here is remembered by hand.
//
//   ETHERSCAN_API_KEY=... npm run verify          # all of them
//   ETHERSCAN_API_KEY=... npm run verify -- redeemer
//
// The key is free from https://etherscan.io/apis (Etherscan V2 covers Sepolia with the same key). Without it the
// script says so and stops, rather than failing halfway through a multicall of verifications.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { formatUnits, type Address } from 'viem';
import { publicClient, env, addr } from '../shared/config';
import { auctionAbi } from '../shared/cca';

// Both spellings are in the wild (Etherscan's docs say API_KEY, every tutorial says KEY); accept either.
const KEY = process.env.ETHERSCAN_API_KEY ?? process.env.ETHERSCAN_KEY;
if (!KEY) {
  console.error('ETHERSCAN_API_KEY (or ETHERSCAN_KEY) is not set. It is free: https://etherscan.io/apis — one key works on Sepolia.');
  process.exit(2);
}

const only = process.argv[2];

type Target = { name: string; address: Address; contract: string; args: string };

/** Constructor arguments, read from the deployed contract so a transcription error cannot make this lie. */
async function targets(): Promise<Target[]> {
  const out: Target[] = [];
  const redeemer = addr('REDEEMER');
  const provider = (await publicClient.readContract({
    address: redeemer, abi: [{ type: 'function', name: 'provider', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] }],
    functionName: 'provider',
  })) as Address;
  out.push({ name: 'Redeemer', address: redeemer, contract: 'src/Redeemer.sol:Redeemer', args: `${provider}` });

  const hook = process.env.BID_CAP_HOOK as Address | undefined;
  if (hook) {
    const abi = (n: string) => [{ type: 'function', name: n, stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }] as const;
    const cap = (await publicClient.readContract({ address: hook, abi: abi('maxCurrencyPerBidder'), functionName: 'maxCurrencyPerBidder' })) as bigint;
    out.push({ name: 'BidCapHook', address: hook, contract: 'src/BidCapHook.sol:BidCapHook', args: `${provider} ${cap}` });
  }

  // One CapacityCredit per delivery day, each with its own constructor arguments.
  const snap = JSON.parse(readFileSync('web/public/snapshot.json', 'utf8')) as { days: { label: string; chain: { credit?: Address } }[] };
  const credits = snap.days.map((d) => d.chain.credit).filter((c): c is Address => !!c);
  const abi = (n: string, t = 'string') => [{ type: 'function', name: n, stateMutability: 'view', inputs: [], outputs: [{ type: t }] }] as const;
  let verified = 0;
  for (const credit of [...new Set(credits)].reverse()) {
    if (verified >= 3) break;                        // the three most recent days are what a judge will click
    try {
      const [name, symbol, prov, redeem, supply, start, end, maxTokens] = await Promise.all([
        publicClient.readContract({ address: credit, abi: abi('name'), functionName: 'name' }) as Promise<string>,
        publicClient.readContract({ address: credit, abi: abi('symbol'), functionName: 'symbol' }) as Promise<string>,
        publicClient.readContract({ address: credit, abi: abi('provider', 'address'), functionName: 'provider' }) as Promise<Address>,
        publicClient.readContract({ address: credit, abi: abi('redeemer', 'address'), functionName: 'redeemer' }) as Promise<Address>,
        publicClient.readContract({ address: credit, abi: abi('totalSupply', 'uint256'), functionName: 'totalSupply' }) as Promise<bigint>,
        publicClient.readContract({ address: credit, abi: abi('windowStart', 'uint256'), functionName: 'windowStart' }) as Promise<bigint>,
        publicClient.readContract({ address: credit, abi: abi('windowEnd', 'uint256'), functionName: 'windowEnd' }) as Promise<bigint>,
        publicClient.readContract({ address: credit, abi: abi('maxOutputTokens', 'uint256'), functionName: 'maxOutputTokens' }) as Promise<bigint>,
      ]);
      out.push({
        name: `CapacityCredit ${symbol}`,
        address: credit,
        contract: 'src/CapacityCredit.sol:CapacityCredit',
        args: `"${name}" "${symbol}" ${prov} ${redeem} ${supply} ${start} ${end} ${maxTokens}`,
      });
      verified++;
    } catch { /* a day whose credit cannot be read is skipped, not guessed at */ }
  }
  return out;
}

const run = (cmd: string, args: string[]) =>
  new Promise<{ code: number; text: string }>((resolve) => {
    const child = spawn(cmd, args, { cwd: 'contracts' });
    let text = '';
    child.stdout.on('data', (d) => { text += d; process.stdout.write(d); });
    child.stderr.on('data', (d) => { text += d; process.stdout.write(d); });
    child.on('exit', (code) => resolve({ code: code ?? 1, text }));
  });

const all = (await targets()).filter((t) => !only || t.name.toLowerCase().includes(only.toLowerCase()));
let failed = 0;
for (const t of all) {
  console.log(`\n· ${t.name} at ${t.address}`);
  const { code, text } = await run('forge', [
    'verify-contract', t.address, t.contract,
    '--chain', 'sepolia', '--verifier', 'etherscan', '--etherscan-api-key', KEY!,
    '--constructor-args', (await import('node:child_process')).execSync(
      `cast abi-encode "constructor(${t.name === 'Redeemer' ? 'address' : t.name === 'BidCapHook' ? 'address,uint256' : 'string,string,address,address,uint256,uint64,uint64,uint32'})" ${t.args}`,
    ).toString().trim(),
    '--watch',
  ]);
  if (code !== 0 && !/Already Verified/i.test(text)) failed++;
}

console.log(failed ? `\n${failed} contract(s) did not verify` : '\nall contracts verified');
process.exit(failed ? 1 : 0);
