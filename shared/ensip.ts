// shared/ensip.ts: the two ENS improvement proposals that need bytes rather than strings, in one place so the scripts
// that publish them stay short. Both are pure — given the same inputs they produce the same records — which is what
// lets the tests below check them against the spec's own worked examples.
import { encodeAbiParameters, type Address, type Hex } from 'viem';

/**
 * ENSIP-31: accepted assets, each an ERC-7930 interoperable address, concatenated with no delimiters. A zero-length
 * target address means "the chain's native asset", which is how ETH is listed.
 */
export function paymentPreference(entries: { chainId: number; token?: Address }[]): Hex {
  return `0x${entries
    .map(({ chainId, token }) => {
      let id = BigInt(chainId).toString(16);
      if (id.length % 2) id = `0${id}`;
      const refLen = (id.length / 2).toString(16).padStart(2, '0');
      // A zero-length target address is how ERC-7930 names a chain's native asset: the `00` is the length byte.
      const target = token ? `14${token.toLowerCase().replace(/^0x/, '')}` : '00';
      return `00010000${refLen}${id}${target}`;
    })
    .join('')}` as Hex;
}

/**
 * ENSIP-28 listing: consecutive 32-byte words, each holding an address in its low 20 bytes. Written by hand rather than
 * through abi.encode(address[]) because that would prepend an array length — the spec wants only the words.
 */
export function accountsListing(accounts: Address[]): Hex {
  return `0x${accounts.map((a) => `${'0'.repeat(24)}${a.toLowerCase().replace(/^0x/, '')}`).join('')}` as Hex;
}

/** ENSIP-28 proof: abi.encode(uint256 expiresAt, bytes signature). */
export function consentProof(expiresAt: number, signature: Hex): Hex {
  return encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [BigInt(expiresAt), signature]);
}

/**
 * ENSIP-28's EIP-712 domain. Note the missing `verifyingContract`: the spec is explicit that verification happens
 * off-contract, and leaving it out is what lets a proof survive the records moving to a new resolver.
 */
export function consentDomain(chainId: number) {
  return { name: 'ENS Name Owned Accounts', version: '1', chainId } as const;
}

export const CONSENT_TYPES = {
  Consent: [
    { name: 'node', type: 'bytes32' },
    { name: 'accountChainId', type: 'uint256' },
    { name: 'account', type: 'address' },
    { name: 'expiresAt', type: 'uint256' },
  ],
} as const;

/** The value a client parses back: decode with the same shape. Used by the check script. */
export function decodePaymentPreference(value: Hex): { chainId: number; token: Address | null }[] {
  const out: { chainId: number; token: Address | null }[] = [];
  let i = 2;
  const hex = value.toLowerCase();
  while (i < hex.length) {
    if (hex.slice(i, i + 4) !== '0001') throw new Error('bad ENSIP-31 entry version');
    const refLen = Number.parseInt(hex.slice(i + 8, i + 10), 16);
    const chainId = Number.parseInt(hex.slice(i + 10, i + 10 + refLen * 2), 16);
    i += 10 + refLen * 2;
    const addrLen = hex.slice(i, i + 2) === '' ? 0 : Number.parseInt(hex.slice(i, i + 2), 16);
    i += 2;
    const token = addrLen ? (`0x${hex.slice(i, i + addrLen * 2)}` as Address) : null;
    i += addrLen * 2;
    out.push({ chainId, token });
  }
  return out;
}
