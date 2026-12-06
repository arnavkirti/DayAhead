import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erc7930, KEYS } from './ens';

// The example in ENSIP-25 itself: ERC-8004 on Ethereum mainnet, chainId 1.
test('erc7930 matches the ENSIP-25 worked example', () => {
  assert.equal(
    erc7930(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432'),
    '0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432',
  );
});

test('sepolia encodes as a three-byte chain reference', () => {
  assert.equal(
    erc7930(11155111, '0xBDd6d6b145dcF01A473219364a1cc733fB45B12E'),
    '0x0001000003aa36a714bdd6d6b145dcf01a473219364a1cc733fb45b12e',
  );
});

test('the record key is exactly the ENSIP-25 shape', () => {
  const reg = erc7930(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
  assert.equal(KEYS.agentRegistration(reg, 167), `agent-registration[${reg}][167]`);
});
