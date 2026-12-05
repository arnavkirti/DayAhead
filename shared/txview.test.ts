// shared/txview.test.ts: the gateway's decoding, asserted against logs built from the real ABIs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters, encodeEventTopics, parseAbi, type Log } from 'viem';
import { decodeLogs, liveDayView } from './txview';
import { auctionAbi, ethToQ96 } from './cca';
import { redeemerAbi } from './abis';

const AUCTION = '0x68bEaD4239492d21ffb4E5682aF116D021f579Ba';
const REDEEMER = '0xeb2120ae2BF34ae49aF52452FAe8989f015627eb';
const ABIS = [{ label: 'auction', abi: auctionAbi }, { label: 'redeemer', abi: redeemerAbi }];

/** Build a log the way the chain would: signature in topic 0, indexed args next, the rest in data. */
function log(address: string, topics: unknown[], data: `0x${string}`): Log {
  return { address: address as `0x${string}`, topics: topics as `0x${string}`[], data, blockHash: `0x${'00'.repeat(32)}`,
    blockNumber: 1n, transactionHash: `0x${'11'.repeat(32)}`, transactionIndex: 0, logIndex: 0, removed: false } as Log;
}

test('decodeLogs: a bid reads as a sentence with its price and deposit', () => {
  const topics = encodeEventTopics({
    abi: auctionAbi, eventName: 'BidSubmitted',
    args: { id: 7n, owner: '0xbE73855F65DaD63F4306aAA824bA25bd7E2B0417' },
  });
  const data = encodeAbiParameters([{ type: 'uint256' }, { type: 'uint128' }],
    [ethToQ96('0.000015'), 12_000_000_000_000_000n]);
  const out = decodeLogs([log(AUCTION, topics, data)], ABIS);
  assert.equal(out.events.length, 1);
  assert.equal(out.events[0].name, 'auction.BidSubmitted');
  assert.equal(out.events[0].args.id, '7');
  assert.match(out.summary[0], /bid #7 placed by 0xbE73855F…/);
  assert.match(out.summary[0], /1\.50e-5 ETH\/credit/);
  assert.match(out.summary[0], /depositing 0\.012000 ETH/);
});

test('decodeLogs: a credit spend reports the exact wei amount, dust included', () => {
  const jobId = `0x${'ab'.repeat(32)}` as `0x${string}`;
  const topics = encodeEventTopics({
    abi: redeemerAbi, eventName: 'Spent',
    args: { credit: '0xdb3bec542d1a2efea7b9fcf7b2d145420d8f692c', spender: '0x1f9A7E57A2EE739cE3cD27Ed579005EA705bE8fB', jobId },
  });
  const data = encodeAbiParameters([{ type: 'uint256' }], [393_634_840_871_022_613n]);
  const out = decodeLogs([log(REDEEMER, topics, data)], ABIS);
  assert.equal(out.events[0].name, 'redeemer.Spent');
  assert.match(out.summary[0], /0\.393635 credits burned/);      // six decimals in the sentence
  assert.equal(out.events[0].args.amount, '393634840871022613'); // the exact value survives in the payload
});

test('decodeLogs: an exit says how much filled and how much came back', () => {
  const topics = encodeEventTopics({
    abi: auctionAbi, eventName: 'BidExited',
    args: { bidId: 3n, owner: '0xbE73855F65DaD63F4306aAA824bA25bd7E2B0417' },
  });
  const data = encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }],
    [393_634_840_871_022_613n, 9_595_276_381_909_545n]);
  const out = decodeLogs([log(AUCTION, topics, data)], ABIS);
  assert.match(out.summary[0], /bid #3 exited: 0\.393635 credits filled, 0\.009595 ETH refunded/);
});

test('decodeLogs: an unrelated event is kept but gets no sentence, and an empty receipt is empty', () => {
  const empty = decodeLogs([], ABIS);
  assert.deepEqual(empty, { events: [], summary: [] });
  const transfer = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)']);
  const topics = encodeEventTopics({ abi: transfer, eventName: 'Transfer',
    args: { from: '0xbE73855F65DaD63F4306aAA824bA25bd7E2B0417', to: '0x1f9A7E57A2EE739cE3cD27Ed579005EA705bE8fB' } });
  const data = encodeAbiParameters([{ type: 'uint256' }], [1_000_000_000_000_000_000n]);
  const out = decodeLogs([log(AUCTION, topics, data)], [{ label: 'credit', abi: transfer }]);
  assert.equal(out.events[0].name, 'credit.Transfer');
  assert.deepEqual(out.summary, []);
});

test('liveDayView: a day that has not opened reports no clearing price', () => {
  const m = { head: 100n, startBlock: 110n, endBlock: 230n, clearingQ96: ethToQ96('0.00001'),
    soldPct: 0, supply: 1_000n * 10n ** 18n, raisedWei: 0n, graduated: false, floorQ96: 1n };
  const view = liveDayView(m, []);
  assert.equal(view.phase, 'before');
  assert.equal(view.clearingEth, 0);           // the floor is not a price when the door is shut
  assert.equal(view.soldCredits, 0);
});

test('liveDayView: mid-auction reports the schedule released so far and every bid seen', () => {
  const m = { head: 170n, startBlock: 110n, endBlock: 230n, clearingQ96: ethToQ96('0.000015'),
    soldPct: 50, supply: 1_000n * 10n ** 18n, raisedWei: 7_500_000_000_000_000n, graduated: false, floorQ96: 1n };
  const view = liveDayView(m, [{ owner: '0xbE73', credits: 800, maxPriceEth: 0.000015, block: 120 }]);
  assert.equal(view.phase, 'bidding');
  assert.equal(view.clearingEth, 0.000015);
  assert.equal(view.soldCredits, 500);
  assert.equal(view.raisedEth, 0.0075);
  assert.equal(view.bids.length, 1);
});

test('liveDayView: past the end block the day is settled, whatever the clearing says', () => {
  const m = { head: 231n, startBlock: 110n, endBlock: 230n, clearingQ96: ethToQ96('0.00002'),
    soldPct: 100, supply: 1_000n * 10n ** 18n, raisedWei: 19_000_000_000_000_000n, graduated: true, floorQ96: ethToQ96('0.00001') };
  const view = liveDayView(m, []);
  assert.equal(view.phase, 'settled');
  assert.equal(view.graduated, true);
  assert.equal(view.soldCredits, 1000);
});
