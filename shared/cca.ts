// shared/cca.ts: everything the provider, agents and web app need to talk to a Uniswap CCA.
// Units: the auction currency is ETH (18 decimals) and CapacityCredit has 18 decimals,
// so "ETH per credit" and "wei per credit base unit" are the same number.
import { encodePacked, parseAbi, parseEther, formatEther, type Hex, type Address } from 'viem';

export const Q96 = 2n ** 96n;
export const MPS = 10_000_000; // 1e7 = 100% of supply (ConstantsLib.MPS)
export const MIN_FLOOR_PRICE_Q96 = (1n << 32n) + 1n;

// Sepolia, CCA factory v1.1.0 (Uniswap Liquidity Launchpad deployments page). Verify on Etherscan in the spike.
export const CCA_FACTORY: Address = '0xCCccCcCAE7503Cac057829BF2811De42E16e0bD5';

export const factoryAbi = parseAbi([
  'function initializeDistribution(address token, uint256 amount, bytes configData, bytes32 salt) returns (address)',
  'function getAuctionAddress(address token, uint256 amount, bytes configData, bytes32 salt, address sender) view returns (address)',
  'event AuctionCreated(address indexed auction, address indexed token, uint256 amount, bytes configData)',
]);

export const auctionAbi = parseAbi([
  'struct Checkpoint { uint256 clearingPrice; uint256 currencyRaisedAtClearingPriceQ96X7; uint256 cumulativeMpsPerPrice; uint24 cumulativeMps; uint64 prev; uint64 next; }',
  'struct Bid { uint64 startBlock; uint24 startCumulativeMps; uint64 exitedBlock; uint256 maxPrice; address owner; uint256 amountQ96; uint256 tokensFilled; }',
  'function onTokensReceived()',
  'function submitBid(uint256 maxPriceQ96, uint128 amount, address owner, uint256 prevTickPriceQ96, bytes hookData) payable returns (uint256)',
  'function checkpoint() returns (Checkpoint)',
  'function exitBid(uint256 bidId)',
  'function exitPartiallyFilledBid(uint256 bidId, uint64 lastFullyFilledCheckpointBlock, uint64 outbidBlock)',
  'function claimTokens(uint256 bidId)',
  'function claimTokensBatch(address owner, uint256[] bidIds)',
  'function sweepCurrency()',
  'function sweepUnsoldTokens()',
  'function clearingPrice() view returns (uint256)',
  'function isGraduated() view returns (bool)',
  'function currencyRaised() view returns (uint256)',
  'function totalCleared() view returns (uint256)',
  'function sweepCurrencyBlock() view returns (uint64)',
  'function sweepUnsoldTokensBlock() view returns (uint64)',
  'function floorPrice() view returns (uint256)',
  'function tickSpacing() view returns (uint256)',
  'function startBlock() view returns (uint64)',
  'function endBlock() view returns (uint64)',
  'function claimBlock() view returns (uint64)',
  'function totalSupply() view returns (uint128)',
  'function bids(uint256 bidId) view returns (Bid)',
  'function checkpoints(uint64 blockNumber) view returns (Checkpoint)',
  'event TokensReceived(uint256 totalSupply)',
  'event BidSubmitted(uint256 indexed id, address indexed owner, uint256 priceQ96, uint128 amount)',
  'event CheckpointUpdated(uint256 blockNumber, uint256 clearingPriceQ96, uint24 cumulativeMps)',
  'event ClearingPriceUpdated(uint256 blockNumber, uint256 clearingPriceQ96)',
  'event TickInitialized(uint256 priceQ96)',
  'event BidExited(uint256 indexed bidId, address indexed owner, uint256 tokensFilled, uint256 currencyRefunded)',
  'event TokensClaimed(uint256 indexed bidId, address indexed owner, uint256 tokensFilled)',
]);

// ---- prices ----------------------------------------------------------------
export const ethToQ96 = (eth: string): bigint => (parseEther(eth) * Q96) / 10n ** 18n;
export const q96ToEth = (q: bigint): string => formatEther((q * 10n ** 18n) / Q96);
export const roundDownToTick = (q: bigint, tick: bigint): bigint => (q / tick) * tick;
export const roundUpToTick = (q: bigint, tick: bigint): bigint => ((q + tick - 1n) / tick) * tick;

// MaxBidPriceLib.maxBidPrice, ported, so agents never send a bid that reverts InvalidBidPriceTooHigh.
export function maxBidPriceQ96(totalSupply: bigint): bigint {
  const MAX_V4_PRICE = (1n << 160n) - 1n;
  if (totalSupply <= 1n << 62n) return MAX_V4_PRICE;
  const a = ((1n << 154n) / totalSupply) ** 2n;
  const b = (1n << 222n) / totalSupply;
  return a < b ? a : b;
}

// ---- supply schedule -------------------------------------------------------
export type Step = { mps: number; blocks: number };
export function encodeSteps(steps: Step[]): Hex {
  const types = steps.flatMap(() => ['uint24', 'uint40'] as const);
  const values = steps.flatMap((s) => [s.mps, s.blocks]);
  return encodePacked(types as any, values as any);
}
export function checkSteps(steps: Step[], startBlock: bigint, endBlock: bigint) {
  const sumMps = steps.reduce((t, s) => t + s.mps * s.blocks, 0);
  const sumBlocks = steps.reduce((t, s) => t + s.blocks, 0);
  if (steps.some((s) => s.blocks === 0)) throw new Error('StepBlockDeltaCannotBeZero');
  if (sumMps !== MPS) throw new Error(`InvalidStepDataMps: ${sumMps} != ${MPS}`);
  if (startBlock + BigInt(sumBlocks) !== endBlock) throw new Error('InvalidEndBlockGivenStepData');
}

// ---- bid placement -----------------------------------------------------------
/** Highest initialized tick strictly below maxPrice: the cheapest valid prevTickPriceQ96 hint. */
export function prevTickHint(initializedTicks: bigint[], maxPriceQ96: bigint): bigint {
  const below = initializedTicks.filter((t) => t < maxPriceQ96);
  if (below.length === 0) throw new Error('no initialized tick below maxPrice (the floor is always initialized)');
  return below.reduce((m, t) => (t > m ? t : m));
}

// ---- exits -----------------------------------------------------------------
export type Cp = { block: bigint; clearing: bigint };
export type ExitPlan =
  | { kind: 'exitBid' }
  | { kind: 'exitPartiallyFilledBid'; lastFullyFilled: bigint; outbid: bigint };

/**
 * Mirrors ContinuousClearingAuction.exitBid / exitPartiallyFilledBid.
 * `cps` = every checkpoint (from CheckpointUpdated events), including the end-block one,
 * so call checkpoint() once after endBlock before planning exits.
 */
export function planExit(bid: { maxPrice: bigint; startBlock: bigint }, cps: Cp[], graduated: boolean): ExitPlan {
  if (!graduated) return { kind: 'exitBid' }; // full refund path
  const sorted = [...cps].sort((a, b) => (a.block < b.block ? -1 : 1));
  const final = sorted[sorted.length - 1].clearing;
  if (bid.maxPrice > final) return { kind: 'exitBid' };
  // last checkpoint at or after the bid's start where clearing < maxPrice (clearing never decreases)
  const lff = [...sorted].reverse().find((c) => c.block >= bid.startBlock && c.clearing < bid.maxPrice);
  if (!lff) throw new Error('no fully-filled checkpoint found: did you load every CheckpointUpdated event?');
  if (bid.maxPrice === final) return { kind: 'exitPartiallyFilledBid', lastFullyFilled: lff.block, outbid: 0n };
  const outbid = sorted.find((c) => c.clearing > bid.maxPrice)!; // its prev has clearing <= maxPrice
  return { kind: 'exitPartiallyFilledBid', lastFullyFilled: lff.block, outbid: outbid.block };
}
