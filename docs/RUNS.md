# Runs on Sepolia

Every number here was read from the chain, not from the log. Blocks, balances and prices are as of the last read.

Provider `0x1D714518c498246BA2e4f37805a3b4d8b98d9007` · ENS `dayahead.eth` (Sepolia)
Contract: CCA factory v1.1.0 `0xCCccCcCAE7503Cac057829BF2811De42E16e0bD5`

| Day | Auction | Blocks | Graduated | Clearing (ETH/credit) | Sold | Raised (ETH) |
| --- | --- | --- | --- | --- | --- | --- |
| test-1 | `0xE5F8D3a288D597fcf63A8831cB30586D8F1A6f07` | 12,266,415–12,266,436 | no | — | 0 | 0 |
| test-2 | `0xC81d20b6407620B9258243ACcb34C2F1AB1E18f8` | 12,266,574–12,266,595 | no | — | 0 | 0.003984 |
| test-3 | `0xE0CEb4Db4d15ECDe38a232931C2f4fb17E691B21` | — | **yes** | 1.0559e-5 | 966.58 / 1,000 | 0.010191 |
| test-4 | `0xd22Cb38755939BC7Ba9432138a14Fb895B9Af556` | 12,269,071–12,269,092 | **yes** | 1.3360e-5 | 934.26 / 1,000 | 0.012400 |

All four days ran `FAST=1` (a 21-block schedule). None ran at the full 121 blocks.

## Redeemers

| Redeemer | Days | Notes |
| --- | --- | --- |
| `0x1fE608eb3C54114230de37ce9CD370E7c9dcb019` | test-1 … test-3 | `jobUsed` keyed by job id alone |
| `0xeb2120ae2BF34ae49aF52452FAe8989f015627eb` | test-4 | `jobUsed` keyed by `(spender, jobId)` |

A `CapacityCredit` bakes its redeemer in the constructor, so a redeployed Redeemer needs a new delivery day. Old credits stay spendable only at their own Redeemer.

## Test-4, the full loop

| Step | Transaction |
| --- | --- |
| Credit `0x0e43233f…58dd` (1,000 credits, 998 after two burns) | deployed by `provider/open-day.ts` |
| research · daily-brief 300 @ ≤ 0.00006 | `0x5061fe8d1ec003922a2f4c52e0a91cb529a5eb5fc5e075255751c5e4493a4652` |
| monitor · alerts 200 @ ≤ 0.00004 | `0x91b50d17576da5e9bde430238612602487595c97caee850621a2b09a32ee630c` |
| research · backfill 400 @ ≤ 0.00002 | `0x50edc30247f594136f114c15bc3d61c1c8faffedc18fd4f94739a2b61835eb33` |
| exits + `claimTokensBatch` | blocks 12,269,095 and 12,269,096 |
| sweep (`sweepCurrency` + `sweepUnsoldTokens`) | auction balance 1 wei, provider holds 65.74 unsold credits |
| monitor redemption (1 credit burned) | `0x47231bec9efbda84b17a498811f294d4c116306f0471f1463ecdc8eefb2d01f7` |
| research redemption (1 credit burned) | `0x8c450179edde87f07f51fe2f1d159b635d9387848076c7d2c1e86631c047a1a9` |

Bidders: research `0x1f9A7E57A2EE739cE3cD27Ed579005EA705bE8fB` (630.64 credits left), monitor `0xb67D6Ae45134C8A7b2ba4d8aFe8A4e289bdCC7fD` (301.62 left).

## What these runs show, in the order they broke

1. **test-1 produced no bids.** Both agents logged `decided` and nothing reached the chain: `currencyRaised` is 0. The log has no line for a bid that never landed, which is why this was invisible for a whole day.
2. **test-2 was decided well and still failed.** It raised 0.003984 ETH against a `requiredCurrencyRaised` of 0.005 and did not graduate, so the redeem path never ran. Refunds arrived: the auction's balance is 0.
3. **test-3 graduated and redeemed, and one output was empty.** monitor's completion came back as `""`, research's was a refusal. A graduated auction with a credit spend is not the same as a delivered answer.
4. **Bids buy more credits than the plan asks for.** CCA bids are currency bids: monitor asked for 200 credits, deposited 0.004 ETH, and received 302.62 credits at the 1.336e-5 clearing price. `agents/strategy.ts` sizes the deposit as `credits × expectedClearing`, so the `credits` field in the log is a request, not a bound.
5. **test-4 completed the loop but the completions are unusable.** monitor returned three invented headlines (an Optimism–Apple partnership, a zkSync "Era 2.0" launch); research refused to summarise news from its own future. The product works; the demo output does not.

## Gaps with no evidence yet

- `batch` and `treasury` have never written a line to `agents/log.jsonl`.
- The governed bid through the Bloxchain account has no recorded run, and neither has the `TargetNotWhitelisted` rejection.
- A bid priced exactly at the final clearing price (the `exitPartiallyFilledBid` path) has never been exercised; both graduated days filled every bid above the clearing price.
- `BidCapHook` has unit tests but has never been deployed or used in a live auction.
- No day has run at the full 121-block schedule.
- `test-3` was never swept: it still holds 0.010191 ETH and 33.42 unsold credits.
