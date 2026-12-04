// governance/governed-agent.ts: same agent loop, but every bid and spend goes through the BasicAccount.
//   npx tsx --env-file=.env governance/governed-agent.ts treasury          (normal run)
//   FAKE_AUCTION=0x... npx tsx --env-file=.env governance/governed-agent.ts treasury   (the rejection demo)
import { readFileSync } from 'node:fs';
import { encodeAbiParameters, parseAbiParameters, type Address } from 'viem';
import { publicClient, walletFor, env, etherscan } from '../shared/config';
import { discover } from '../shared/ens';
import { prevTickHint, auctionAbi } from '../shared/cca';
import { inChunks } from '../shared/logs';
import { readMarket } from '../agents/market';
import { decide, type Profile } from '../agents/strategy';
import { initializedTicks } from '../agents/bid';
import { settle } from '../agents/settle';
import { redeem } from '../agents/redeem';
import { agentCall, account, SUBMIT_BID, SPEND } from './blox';

const label = process.argv[2] ?? 'treasury';
const profile: Profile = JSON.parse(readFileSync(`agents/profiles/${label}.json`, 'utf8'));
const acct = account();
const { day, gateway } = await discover(publicClient, env('PROVIDER_ENS'));
const target = (process.env.FAKE_AUCTION || day.auction) as Address; // the injected address, in the demo

let m = await readMarket(day.auction);
while (m.head < m.startBlock) { await new Promise((r) => setTimeout(r, 12_000)); m = await readMarket(day.auction); }
if (m.head >= m.endBlock) throw new Error(`${day.name} ended at block ${m.endBlock}; open a new day first`);
const { bids } = await decide(profile, m);
const deployBlock = m.startBlock;
for (const b of bids) {
  const hint = prevTickHint(await initializedTicks(day.auction, deployBlock), b.maxPriceQ96);
  const params = encodeAbiParameters(parseAbiParameters('uint256, uint128, address, uint256, bytes'), [b.maxPriceQ96, b.amountWei, acct, hint, '0x']);
  const res = await agentCall(target, SUBMIT_BID, params, b.amountWei, 'CCA_BID');
  const rcpt = await res.wait();
  console.log(b.kind, rcpt.status, etherscan(rcpt.transactionHash)); // FAKE_AUCTION -> reverts TargetNotWhitelisted
}
if (process.env.FAKE_AUCTION) process.exit(0);

// Exit and claim can be sent by anyone; credits and refunds go to the bid owner (the account).
const helper = walletFor('BROADCASTER_PK');
const bidIds = (await inChunks(deployBlock, await publicClient.getBlockNumber(), (f, t) =>
  publicClient.getContractEvents({ address: day.auction, abi: auctionAbi, eventName: 'BidSubmitted', args: { owner: acct }, fromBlock: f, toBlock: t })))
  .map((l) => l.args.id!);
if (await settle(helper, day.auction, acct, bidIds, deployBlock)) {
  const res = await redeem(gateway, acct, 'treasury: draft a two-line risk note on ETH staking yields', async (p) => {
    const params = encodeAbiParameters(parseAbiParameters('address, uint256, bytes32'), [p.credit, p.amount, p.jobId]);
    return (await (await agentCall(p.redeemer, SPEND, params, 0n, 'CREDIT_SPEND')).wait()).transactionHash;
  });
  console.log('redeemed', etherscan(res.txHash), res.output.slice(0, 200));
}
