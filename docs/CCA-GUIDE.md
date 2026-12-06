# Integrating a Uniswap Continuous Clearing Auction

What we learned building a bidder against CCA v1.1.0 on Sepolia, written so the next team starts an hour ahead. Every
claim here has a corresponding entry in [`FEEDBACK.md`](../FEEDBACK.md) with the call that produced it.

To read a live auction yourself, `agents/market.ts` shows exactly which getters this build calls and how the
clearing price is taken from a `checkpoint()` simulation rather than from `clearingPrice()`, which lags.

## The shape of the thing

- A **currency bid**: you deposit `amount` of the currency and name a maximum price per token (`maxPriceQ96`). Tokens
  received = `amount / clearingPrice`, so the credits you actually buy depend on where the auction clears.
- **Price is in Q96.** `clearingPrice()` returns a `uint256` in X96 form. Divide by `2^96` for ETH per token. Every
  price you send must sit **on a tick**: `price % tickSpacing == 0`.
- **Blocks, not seconds.** `startBlock()` / `endBlock()` are block heights. A human-facing "delivery window" is unix
  seconds. Comparing them is the first bug everyone writes.
- **The clearing only rises**, pushed by checkpoints. If you want to know what the market is doing you must read
  `clearingPrice()` again, not remember it.

## Bidding

```ts
// The hint must be an *initialized tick at or below* your price, as a uint256 — not bytes.
const hint = prevTickHint(await initializedTicks(auction, deployBlock), maxPriceQ96);
await auction.submitBid(maxPriceQ96, amountWei, owner, hint, '0x');
```

Three traps, in the order we hit them:

1. **The hint is a `uint256` price.** Encoding it as `bytes32` compiles, simulates, and gets rejected by the auction.
2. **The price must be strictly above the clearing at inclusion**, which is not the clearing you read a moment ago.
   Another bid in the same block moves it. Re-read immediately before sending, and expect to retry once.
3. **A bid cannot be withdrawn while the window is open.** `exitBid` reverts `AuctionIsNotOver()` (`0x00175ba8`).
   "Raise my bid when I'm outbid" is only possible as an *additional* bid at a higher ceiling, which means the first
   deposit stays locked and a raise costs the sum of both.

## Settlement

- After the end block, **exit** what did not fill and **claim** what did: `exitBid` for a bid that filled nothing,
  `exitPartiallyFilledBid` for one that filled in part. Both refund the unfilled currency; the second leaves the
  filled tokens claimable.
- `claimTokens` moves the filled credits to the owner. Exits and claims can be sent by anyone; refunds and credits go
  to the bid owner, which is what makes it safe to let a helper wallet pay gas.
- Then **sweep**: `sweepCurrency` (only after graduation) and `sweepUnsoldTokens` (always, once the auction is over).
  Neither is idempotent — calling again reverts `CannotSweepCurrency` / `CannotSweepTokens`, so check
  `sweepCurrencyBlock()` / `sweepUnsoldTokensBlock()` before you send and report "already swept" instead of failing.

## Reading a day's terms

`requiredCurrencyRaised` is **not a getter**. It exists only inside the factory's `AuctionCreated` config blob, which
you can decode with viem:

```ts
decodeAbiParameters(parseAbiParameters('(address currency, address tokensRecipient, address fundsRecipient, ' +
  'uint64 startBlock, uint64 endBlock, uint64 claimBlock, uint256 tickSpacing, address validationHook, ' +
  'uint256 floorPrice, uint128 requiredCurrencyRaised, bytes auctionStepsData)'), configData)
```

Or publish the terms next to the auction, as this project does in the ENS text records (`dayahead.reserve`,
`dayahead.floor`, `dayahead.supply`), so a reader never has to decode an event whose ABI may change.

## Validation hooks

`validationHook.validate(amount, owner, sender, hookData)` is called on every bid with the **auction as `msg.sender`**.
Key your per-bidder totals by `msg.sender` (the auction) or your cap becomes global across days. A hook that reverts
makes `submitBid` revert, which is the cheapest place to enforce policy — see `contracts/src/BidCapHook.sol`.

## What we would tell ourselves

- Write the `AuctionNotStarted` / `BidMustBeAboveClearingPrice` / `TickPreviousPriceInvalid` selectors down before you
  start. Decoding a bare 4-byte revert at 2 a.m. is how a good run gets abandoned.
- Treat every read as stale by the time you use it. Read → simulate → send, and re-read on failure.
- Log the *transaction hash* for every action, including the ones that failed. A mined failure is evidence; a
  simulation error is a rumour.
