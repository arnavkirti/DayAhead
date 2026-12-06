import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePaymentPreference, accountsListing, consentProof, paymentPreference } from './ensip';

// The ENSIP-31 example: USDC on Ethereum, USDC on Base, native ETH on Ethereum, in that order.
test('payment preference matches the spec example byte for byte', () => {
  const v = paymentPreference([
    { chainId: 1, token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
    { chainId: 8453, token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    { chainId: 1 },
  ]);
  assert.equal(
    v,
    '0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' +
      '0001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda02913' +
      '00010000010100',
  );
});

test('payment preference round-trips', () => {
  const entries = [{ chainId: 11155111 }, { chainId: 1, token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const }];
  const back = decodePaymentPreference(paymentPreference(entries));
  assert.deepEqual(back, [
    { chainId: 11155111, token: null },
    { chainId: 1, token: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' },
  ]);
});

// ENSIP-28: the listing is consecutive 32-byte words with the address in the low 20 bytes.
test('accounts listing is abi.encode(address[])', () => {
  const v = accountsListing(['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', '0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5']);
  assert.equal(
    v,
    '0x' +
      '000000000000000000000000' + 'd8da6bf26964af9d7eed9e03e53415d37aa96045' +
      '000000000000000000000000' + 'b8c2c29ee19d8307cb7255e1cd9cbde883a267d5',
  );
  assert.equal((v.length - 2) / 2, 64, 'two words');
});

test('consent proof encodes expiresAt then the signature', () => {
  const v = consentProof(1798761600, '0xdeadbeef');
  assert.ok(v.startsWith('0x'));
  // uint256 expiresAt, then offset 0x40, then length 4, then the payload
  assert.ok(v.includes('0000000000000000000000000000000000000000000000000000000000000040'));
  assert.ok(v.includes('deadbeef'));
});
