// shared/errors.test.ts: a revert must be identifiable from one log line.  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeError, nameSelector } from './errors';

test('the selectors we met on Sepolia are named', () => {
  assert.equal(nameSelector('0x1fe7e0ac'), 'TargetNotWhitelisted(address,bytes4)');
  assert.equal(nameSelector('0x5f259e52'), 'BidMustBeAboveClearingPrice()');
  assert.equal(nameSelector('0xa16c4535'), 'TickPreviousPriceInvalid()');
  assert.equal(nameSelector('0xeffaea80'), 'AuctionNotStarted()');
});

test('an unknown selector is left as it is', () => {
  assert.equal(nameSelector('0xdeadbeef'), '0xdeadbeef');
});

test('the selector survives viem putting it on its own line', () => {
  // this is the exact shape that produced an empty reason in test-6
  const e = {
    shortMessage: 'The contract function "requestAndApproveExecution" reverted with the following signature:\n0x1fe7e0ac',
    message: 'The contract function "requestAndApproveExecution" reverted with the following signature:\n0x1fe7e0ac\n\nUnable to decode signature …',
    signature: '0x1fe7e0ac',
  };
  const line = describeError(e);
  assert.match(line, /TargetNotWhitelisted/);
  assert.match(line, /0x1fe7e0ac/);
});

test('a selector is found in the message when the field is missing', () => {
  const line = describeError({ message: 'execution reverted\ndata: 0x5f259e52' });
  assert.match(line, /BidMustBeAboveClearingPrice/);
});

test('a plain error still gives one line', () => {
  assert.equal(describeError(new Error('insufficient funds\nmore')), 'insufficient funds');
});

test('nothing thrown is still a string', () => {
  assert.equal(typeof describeError(undefined), 'string');
});
