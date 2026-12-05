// scripts/resell.ts: capacity credits change hands after the auction, which is what makes this a market.
//
// A day-ahead market that stops at "bought at the auction" is a procurement process. The interesting part is what
// happens when an agent won more capacity than it needed and another came up short: the surplus has a price, and the
// ERC-20 supply means it can move. This does that trade — credits one way, currency the other — between two agents'
// wallets, and logs both legs.
//
//   npm run resell -- <seller> <buyer> <credits> <day-label> [price-per-credit-eth]
//
// Two honest caveats, because this is a script and not a venue:
//   · the legs are not atomic. Credits move first, then payment; a party that stops halfway leaves the other exposed.
//     A real secondary market is an escrow or a swap contract, and this is neither.
//   · the price is whatever the two agree. It is logged next to the day's clearing so a reader can see the discount.
import { formatEther, parseEther, type Address } from 'viem';
import { publicClient, walletFor, etherscan, env } from '../shared/config';
import { creditAbi } from '../shared/abis';
import { discover } from '../shared/ens';
import { readMarket } from '../agents/market';
import { q96ToEth, auctionAbi } from '../shared/cca';
import { logEvent } from '../agents/eventlog';

const [sellerLabel, buyerLabel, creditsArg, dayLabel, priceArg] = process.argv.slice(2);
if (!sellerLabel || !buyerLabel || !creditsArg || !dayLabel) {
  console.error('usage: npm run resell -- <seller> <buyer> <credits> <day-label> [price-per-credit-eth]');
  process.exit(1);
}

const buyerAddress = (label: string): Address => {
  const key = label === 'treasury' ? process.env.GOVERNED_ACCOUNT : process.env[`AGENT_${label.toUpperCase()}_ADDRESS`];
  if (!key) throw new Error(`no address for ${label} (set AGENT_${label.toUpperCase()}_ADDRESS or GOVERNED_ACCOUNT)`);
  return key as Address;
};

const found = await discover(publicClient, env('PROVIDER_ENS'), dayLabel);
const credit = found.day.credit;
const clearing = await publicClient.readContract({ address: found.day.auction, abi: auctionAbi, functionName: 'clearingPrice' }) as bigint;
const priceQ96 = priceArg ? parseEther(priceArg) * 2n ** 96n / 10n ** 18n : clearing;   // default: the day's clearing
const credits = parseEther(creditsArg);
const seller = walletFor(`AGENT_${sellerLabel.toUpperCase()}_PK`);
const buyer = walletFor(`AGENT_${buyerLabel.toUpperCase()}_PK`);
const buyerAddr = buyerAddress(buyerLabel);

const balance = await publicClient.readContract({ address: credit, abi: creditAbi, functionName: 'balanceOf', args: [seller.account.address] }) as bigint;
console.log(`${sellerLabel} holds ${formatEther(balance)} credits of ${dayLabel} · clearing was ${q96ToEth(clearing)} ETH`);
if (balance < credits) { console.error(`only ${formatEther(balance)} available; cannot sell ${creditsArg}`); process.exit(2); }

// 1. the credits
const tx1 = await seller.writeContract({ address: credit, abi: creditAbi, functionName: 'transfer', args: [buyerAddr, credits], account: seller.account, chain: seller.chain });
const r1 = await publicClient.waitForTransactionReceipt({ hash: tx1 });
if (r1.status !== 'success') { console.error('the credit transfer failed; no payment sent'); process.exit(3); }
console.log(`credits → ${buyerLabel} · ${etherscan(tx1)}`);

// 2. the payment, at the agreed price in the currency the auction used
const cost = credits * priceQ96 / 2n ** 96n;
const tx2 = await buyer.sendTransaction({ to: seller.account.address, value: cost, account: buyer.account, chain: buyer.chain });
const r2 = await publicClient.waitForTransactionReceipt({ hash: tx2 });
if (r2.status !== 'success') {
  console.error(`payment failed after the credits moved — the seller has the credits and no money. ${etherscan(tx2)}`);
  process.exit(4);
}
console.log(`payment ← ${buyerLabel}: ${formatEther(cost)} ETH · ${etherscan(tx2)}`);

logEvent(sellerLabel, {
  step: 'resold', day: found.day.name, auction: found.day.auction, credit, to: buyerAddr, buyer: buyerLabel,
  credits: Number(creditsArg), priceEth: Number(formatEther(priceQ96 * 10n ** 18n / 2n ** 96n)),
  clearingEth: Number(q96ToEth(clearing)), amountWei: cost.toString(), tx: etherscan(tx1), payTx: etherscan(tx2),
  note: `surplus sold after the auction at ${formatEther(cost)} ETH; not atomic, credits moved first`,
});
console.log(`\n${creditsArg} credits of ${dayLabel} sold for ${formatEther(cost)} ETH (clearing was ${q96ToEth(clearing)}).`);
