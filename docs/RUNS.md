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
| test-5 | `0x1BF0bf55078a5f5d5FBedB3d9E209A76381518CC` | 12,269,431–12,269,552 | **yes** | 1.8000e-5 | 995.00 / 1,000 | 0.017880 |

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

## Runs 47531898053 and 47535961175: the retry, and the permissions

The second dispatch (`auto-20261205b`) proved the day *and* the snapshot rebuild: graduated, and **three** credits
turned into coverage-verified completions through the hosted gateway. It then failed to push —
`Permission to arnavkirti/DayAhead.git denied to github-actions[bot]` — because the default token is read-only. The
workflow now grants `contents: write`.

It also logged something worse than a failure, which is why it is written down here:

```
guardrail  research  backfill  clearing moved under the bid; retrying once at 0.000011999999999999 (was 0.000011999999999999)
```

The retry was priced at **exactly** the ceiling that had just failed — a transaction sent to fail the same way twice.
`raceRetryPrice` now lifts the retry at least one tick above the failed price, or refuses and lets the bid be skipped;
the clamp is unit-tested in both directions. A guardrail that repeats a losing number is worse than no guardrail,
because it looks like a second attempt.

## The fleet: a spawn, a prune, and the bug that the prune found

The ENS brief asks for a fleet managed as a subtree — spawn agents under the name, prune the weak, regrow. That has
to be measurable, so the ranking is computed from the agents' own log: **verified completions per ETH spent**, with
a small smoothing constant so an agent that won once for almost nothing does not beat one that won ten times.

The first ranking (19 days of evidence) was not flattering to the agent we started with:

| agent | verified | spent | friction | score |
| --- | --- | --- | --- | --- |
| treasury | 5 | 0.00620 ETH | 9 | 446.5 |
| batch | 3 | 0.01053 ETH | 2 | 193.2 |
| monitor | 9 | 0.06456 ETH | 4 | 129.4 |
| research | 8 | 0.13443 ETH | 24 | 57.4 |

`research` bought eight completions for 0.134 ETH — twenty times what treasury paid for five — and hit friction 24
times. The loop retired it (`0x069c5d9f…`) and regrew the role.

**The bug the prune found.** The first cycle regrew the retired name *as itself*: it re-read the fleet roll after the
prune, which no longer contained `research`, so `nextLabel` considered the name free and spawned `research` over the
top — overwriting the retired agent's records with a new wallet. Two fixes, both of which stay: `fleet-spawn` now
refuses a name that already resolves to an address, and the cycle passes the retired label into the taken-list
explicitly. A one-off repair script (since removed) put the chain back: `research.dayahead.eth` on its own address with
`agent-status: pruned` (`0x253ea3a0…`), and the funded wallet republished as `research-2` generation 2
(`0x46f5b8fe…`). The log keeps the wrong `fleet-spawn` line and gains a `fleet-repair` line, because a log you edit
is not a log.

**A spawn cannot bid until it is registered.** Its first day (`auto-20261207`) both bids were refused by the bid-cap
hook with `NotRegisteredAgent` (`0x5d73cdc5`) — the hook only lets allowlisted agents bid, which is the point of the
hook and something the spawn script had not done. `fleet-spawn` now calls `setAgent` itself
(`0xdfcc4676…`), and the address is added to `AGENT_ADDRESSES` so future days keep it allowlisted.

**Then it traded.** `auto-20261208`: `research-2` bid 237 credits of `daily-brief` and 1 credit of `backfill` with
its own key, graduated, and redeemed a **verified** completion. The spawned agent is not a name with a description;
it is an account that bid, won and delivered.

Chain state after the cycle: the roll `batch,monitor,treasury,research-2`; `research` kept with `agent-status:
pruned`; generation records on all four live agents (`0x7b65c76f…`).

## auto-20261206: the ladder's first day, and the best day so far

Opened after the ENS pass, with the ladder switched on for the `batch` agent (`"ladder": true` in its profile). One
auction, and three things happened that had never happened together:

- **The ladder placed two rungs.** batch asked for 800 credits of `archive-summaries` and the strategy split them into
  **400 at 1.20e-5 and 400 at 1.22e-5** — two bids, two ticks apart, both filled at the clearing rather than at their
  ceilings. This is the CCA's own shape and it had never been exercised on chain before.
- **An escalation was attempted and refused.** After the clearing moved past batch's lower rung it tried to raise, and
  the raise hit `BidMustBeAboveClearingPrice` — logged as a `bid-update` failure with the selector, not a crash. The
  guardrail that a retry must be strictly above the failed price earned its keep that day.
- **Four of four agents redeemed verified completions** — the first time every agent got work, through the hosted
  gateway.

Outcome: **graduated, 995 credits for 0.02325 ETH at 2.35e-5**, sweeps at 12278696/12278697. The snapshot after this
day reads 19 days, 15 graduating, 0.2761 ETH raised, 26 completions of which 25 verified.

## Run 47528040232: the first day nobody ran

GitHub Actions, `daily.yml`, 2026-12-05. No human in the loop: the workflow opened `auto-20261205.dayahead.eth`,
had the treasurer approve exactly that auction, started four agents, waited for them to settle, swept, and then
tried to rebuild the console.

**The day succeeded.** Graduated, **995 of 1,000 credits for 0.021 ETH at 2.11e-5**. Research and monitor claimed and
redeemed coverage-verified completions through the *hosted* gateway (358 and 560 characters); batch and treasury
were priced out and logged `no credits after the auction` rather than pretending otherwise. Research also hit the
race-retry guardrail — the clearing moved under its bid and the retry was still too low — which is the guardrail
reporting honestly instead of the agent retrying forever.

**Two bugs that only a real run could find**, both fixed:

1. `node --env-file=.env` fails hard when the file is absent, and the repository ignores `.env`, so every npm script
   in the workflow would have died on its first line. `--env-file-if-exists` keeps the local behaviour (a stale
   `.env` still wins over an ambient export) and lets the workflow supply the environment.
2. The snapshot step imports `governance/blox.ts`, which requires `OWNER_PK`, but the env was scoped to the day step
   alone. The day succeeded and the follow-up failed on `missing env OWNER_PK`. The environment now belongs to the
   job, and `day-cycle` refuses to send agents into an auction that has already settled — which is what the obvious
   retry would have done.

Log: the run's `agents/log.jsonl` artifact was merged into the repository, so the console's fifteen days include it.

## Test-16: the escalation path, made to happen

`agents/escalate.ts` had unit tests and no transaction. Ordinary days never push the clearing past anyone's
ceiling, so the situation was built on purpose with `npm run prove:escalation -- test-16`:

- A (research) took the whole supply at a low ceiling — 1,000 credits at 1.04e-5
  ([`0x4a8af47b…`](https://sepolia.etherscan.io/tx/0x4a8af47b380df55d90a3e00b407ea1dc44ea53334c0f51d38c70582eadda85c4)).
- B (batch) demanded 500 credits at a higher one — 1.2e-5
  ([`0x459272ac…`](https://sepolia.etherscan.io/tx/0x459272ac177a4f7adf6d47635270febf841f253324e84ba8c1ac65639bacaed7)),
  which pushed the clearing to A's exact ceiling.
- A read the market, planned a raise to clearing + two ticks, and placed it: **1.06e-5**
  ([`0x283b5749…`](https://sepolia.etherscan.io/tx/0x283b574945056e6d9b63eb7eb0e912b926f60483749eac9d3f3dd29cc390ecfb)).

Outcome: **graduated, 990 credits sold for 0.010492 ETH at 1.06e-5** — the clearing is exactly the price the raised
bid set, which is the escalation doing its job rather than merely being logged. Currency and unsold supply swept at
12276250/12276251 ([`0x69ff23c0…`](https://sepolia.etherscan.io/tx/0x69ff23c03122d7f7c8e62a5c49518e04bd53b9873fd9717af5a53c596715651b),
[`0x2cebb342…`](https://sepolia.etherscan.io/tx/0x2cebb3429579196f4052d79a09a8ad59e874f58c8f6be5c3faf5041b4116f17b)).

**What this run taught, and changed.** Two things, both fixed rather than noted:

1. The first attempt tried to exit the standing bid and re-bid and reverted with `AuctionIsNotOver()` (`0x00175ba8`):
   a CCA bid cannot be withdrawn while the window is open. The agent design was wrong, not the market — a raise is
   *additive*, funded on top of the locked deposit, which is why `agents/run.ts` checks spendable balance before
   raising. See `FEEDBACK.md` §18.
2. Both settlement transactions were reported as `settle-failed` while in fact being mined: the RPC dropped the
   confirmation wait and the code treated a timeout as a result. `shared/config.ts` now looks the receipt up once
   before calling anything a failure (`receiptFor`), because "I stopped waiting" and "it failed" are different
   claims.

`test-15` is the abandoned first attempt at this run — a 21-block window opened to rehearse, where the bids landed
and the exit reverted. It is left in the history rather than deleted: 990 unsold credits swept, nothing raised,
which is the correct end for an auction whose only bidders left.

## Test-12: twelve days, the sweeps still correct

Auction `0xf55A705F…7b16`, credit `0x4c1aba27…eb1ab`, blocks 12272027–12272148. Graduated: **995 of 1,000 credits sold for 0.0195
ETH at 1.96e-5**, currency and unsold supply swept at 12272471/12272472
([`0xfa68da7a…`](https://sepolia.etherscan.io/tx/0xfa68da7a9002edf03e3ab26656dcaa0ed60d8a665eb0f241094cdc11036e60f3),
[`0x5746c073…`](https://sepolia.etherscan.io/tx/0x5746c073e987e1ec1f4bfe743111b233f23e9a8d4edcbcf71603894d5dacb9b6)).

- research, monitor and treasury all exited **fully filled** and redeemed **verified** completions (358, 560 and 330
  characters). batch was outbid near the end and left through `exitPartiallyFilledBid` with 0 filled and 0.0096 ETH
  back, then logged `redeem-skipped · no credits after the auction` — the honest outcome, not a failure.
- **The escalation loop was armed and did not fire.** The clearing sat at the 1e-5 floor until the last blocks, so no
  bid's ceiling was ever passed. `planEscalation` is unit-tested for the three cases (in the money, over the value cap,
  window closing), but the exit-then-rebid path has **no on-chain evidence yet**. It stays listed as unproven.

## Test-10 and test-11: the agents start remembering

**test-10** (`0x92bFBDcC…44C6`, a small day) did not graduate: 195 credits cleared at the 1e-5 floor against a
0.005 threshold, and the treasury took its deposit back in full. It exists here for one reason: it is the day the
memory change broke. `agents/run.ts` had named its price anchor `history`, which TypeScript accepts because
`history` is a DOM global, and Node has no such global — the batch agent died between deciding and bidding with
`ReferenceError: history is not defined`. The server tsconfig now compiles with `lib: ["ES2022"]` and no DOM, so
that class of bug is a compile error, and the anchor is computed by a tested helper (`historyFor`).

**test-11** (`0xD8f79AAd…5e7f`) is the first day with memory. All four agents logged the same anchor before
deciding:

> `clearing averaged 1.64e-5 ETH/credit over the last 5 day(s), trend down; your bids were filled 75% of the time`

and the rationales cite it. Graduated: **0.021 ETH raised, 990 credits sold at 2.1212e-5**, swept at
12,271,876/877. research filled **707.14 credits from a 300-credit ask** — a CCA deposit buys credits *at the
clearing*, so asking for 300 at a 6e-5 ceiling and clearing at 1.02e-5 buys more than was asked. The console shows
that as `237%` with a tooltip rather than hiding it.

The race retry also fired for the first time in production, and immediately earned its guard:

```
research guardrail · clearing moved under the bid; retrying once at 0.0000101999 (was 0.0000159999)
```

It re-priced a 1.6e-5 bid **down** to 1.02e-5, because the live clearing happened to be at the floor, and then
failed again. A retry may raise a ceiling, never lower one; `raceRetryPrice` now takes the price that just failed
and returns the maximum of the two.

## Test-9: a governed bid that landed, and an agent that could not pay

Auction `0xF227238F3e25A96F4Ed3eE419c546362fb278075`, credit `0xa0519b27…bd75`, blocks 12,270,802–12,270,923.
Graduated: **0.014925 ETH raised, 995 of 1,000 credits sold at 1.5e-5**. Both completions were served by the
hosted gateway — its own `/v1/jobs` feed lists them as `verified: true`, and it had restarted since test-8, so
the in-memory job map held only these two.

| Agent | Bid | Outcome |
| --- | --- | --- |
| batch | 800 credits, 0.012 ETH | filled, completion **294 chars, verified** |
| monitor | 200 → **112** credits (wallet cap), 0.0045 ETH | filled, completion **275 chars, verified** |
| treasury | 150 credits at 1.333e-5, **governed bid landed** (`0x86c36825…`) | outbid: clearing 1.5e-5 → 0 credits, `redeem-skipped` |
| research | both bids refused by the wallet cap | `settled · no bid reached the chain` |

The treasury's bid is the evidence that mattered: a governed call into an auction the treasurer approved, placed
**after** the race fix, mined successfully. It still won nothing, which is the honest shape of a bid that was
priced below the clearing — the contract does not care that the caller was governed.

Research is the counter-example worth keeping: its wallet held 0.0068 ETH spendable, both attempts were refused
by `affordableCredits` before anything was sent, and the day's entry says `no bid reached the chain` rather than
being omitted. An agent that cannot pay says so.

## Test-8: the first completion served by a hosted gateway

Auction `0x68bEaD4239492d21ffb4E5682aF116D021f579Ba`, credit `0xca945096…6ec5`, blocks 12,270,584–12,270,705,
opened after the gateway moved to Render and the `dayahead.gateway` text record was pointed at it. Graduated:
**0.0191 ETH raised, 995 of 1,000 credits sold at 1.9196e-5**.

| Agent | Bid | Outcome |
| --- | --- | --- |
| research | 300 credits → **185** (wallet cap scaled it), 0.0111 ETH | claimed, completion **358 chars, verified** |
| monitor | 200 credits, 0.008 ETH | claimed, completion **241 chars, verified** |
| batch | 800 credits, 0.012 ETH | outbid to zero credits → `redeem-skipped` |
| treasury | 150 credits | reverted `BidMustBeAboveClearingPrice` — see below |

**The hosted gateway is what produced those completions.** Both jobs appear in the Render service's own
`/v1/jobs` feed as `done: true, verified: true`, which means the loop crossed the network: an agent on this
machine resolved `dayahead.gateway` from ENS, POSTed the job to Render, signed the `Spend` against the Redeemer,
and Render verified the `Spent` event before calling the model. Nothing about that leg was simulated.

### Two failures, both fixed

1. **A bid lost a block race the pre-send check could not see.** The treasury read a clearing of 1.33e-5, priced
   above it, and another agent's bid landed in the block before its transaction: `BidMustBeAboveClearingPrice`.
   Checking immediately before the send is not the same as checking in the block the transaction lands in. Both
   loops now retry **once** at `clearing + 2 ticks`, and refuse if that would exceed the workload's own value —
   two tests cover the bump and the refusal to chase.
2. **The browser could not reach the gateway even though curl could.** The preflight answered `204` before the
   middleware that sets `Access-Control-Allow-Origin`, so a `POST` from the console failed with `Failed to fetch`
   while `GET /healthz` worked. The headers are now set first, and the console's live panel shows the gateway's
   real `402` in the browser.

## Test-7: a day that does not graduate, and four refunds on the ledger

Auction `0x661E6D97f0177f66F1bEf8A763CE15e69991B49B`, credit `0x45c0a150…5eee`, blocks 12,269,938–12,270,059,
opened with `REQUIRED_RAISE=0.03` — above anything four agents can raise, on purpose. The day **did not
graduate**: raised **0.01485 ETH** against the 0.03 threshold, 990 of 1,000 credits cleared at **1.5e-5**.

Every bid took the full-refund path, and each refund is a transaction:

| Agent | Deposited | Refunded | Exit tx |
| --- | --- | --- | --- |
| batch | 0.012000 ETH | **0.012000** | `0x2e254e2f…0a2b2d` |
| monitor | 0.008000 ETH | **0.008000** | `0xc89fea23…18378ad` |
| research | 0.002000 ETH | **0.002000** | `0x5dd81b10…ff67ae3` |
| treasury | 0.001950 ETH | **0.001950** | `0x6485882b…ae0215f` |

Total refunded **0.02395 ETH**; the auction then held **0 ETH and 0 credits**, and the seller's 1,000 unsold
credits were swept back at block 12,270,080 (`0x68b172aa…e848228b`). `tokensFilled` is 0 on every exit:
nothing was claimed because nothing graduated, which is the difference from `test-5` and `test-6`.

### The seller's sweep does not depend on graduating

`sweepCurrency()` reverts on this day — no currency was raised, every bidder took it back — so the sweep script
exited early with "did not graduate … nothing to sweep". That message was false: `sweepUnsoldTokens()` is not
graduation-gated. A `cast call` simulation succeeded while `sweepCurrency()` reverted, and the run above swept
the full supply. The script no longer stops on a non-graduating day; it skips the currency leg and still
recovers the tokens. Without that check the provider's 1,000 credits would have sat in the auction contract for
good, behind our own reassurance.

### `walletCapEth` is a preference; the balance is a fact

`research` decided 300 credits at 6e-5 ETH — 0.018 ETH deposited — while holding 0.014999, and the send
reverted `insufficient funds` before it left the wallet. The profile's `walletCapEth` (0.02) had been treated as
the budget, but the wallet was funded with less. `affordableCredits()` now measures every bid against the live
balance minus a 0.0025 ETH gas reserve and scales it down to whole credits that fit; research re-ran and bid
100 credits instead, and the log says so (`guardrail … -> 100 (wallet cap)`). Three tests cover the pass-through,
the scale-down and the dust case that scales to zero.

## Test-6: four of four agents, the full 121 blocks, and a mined rejection

Auction `0x49e0C35b2Cd9CEAa4b9359C67Bc946763D493618`, credit `0xf47af8a8…7288`, blocks 12,269,709–12,269,830
(the full 121-block day, ~24 minutes). Graduated, clearing **1.5e-5**, **995 of 1,000 credits sold for 0.01492
ETH**, swept at 12,269,854 and 12,269,855. Credit supply ended at **998**: research and monitor each burned one.

| Agent | Decision | Outcome | Completion |
| --- | --- | --- | --- |
| research | daily-brief 300 + backfill 400 | bids landed, settled, claimed | `redeemed verified=true` (358 chars) |
| monitor | alerts 200 | **first run ever**, bid landed, settled, claimed | `redeemed verified=true` (275 chars) |
| batch | archive-summaries 800 | bid landed, outbid to **0 credits** | `redeem-failed` — see below |
| treasury | risk-notes 150 | **priced out at submit** (`BidMustBeAboveClearingPrice`) | none |

All four agents discovered and decided in the same day for the first time — the 121-block window is what made
that possible: a full day gives the LLM room, and every decision in `test-5`'s 21-block day was a race.

### Four failures this run exposed, all fixed

1. **A failed transaction was recorded as a bid.** The treasury's rejection attempts produced receipts with
   `status 0x0`, but the run logged `bid` with `bidId: null` — `assertInnerSuccess` looks for a FAILED record
   inside the account, and a guard that refuses in the top-level frame reverts the whole transaction instead,
   leaving no record to find. `waitInner` now checks the outer status first, and a bid requires a
   `BidSubmitted` event or it is a failure. Without this, `test-6` "proved" a governed bid into an unapproved
   auction.
2. **`bid-skipped` lost the error identity.** viem puts the custom-error selector on the second line of the
   message, so the first-line truncation logged `reverted with the following signature:` and nothing else.
   `shared/errors.ts` now names the selectors we have met and always includes the 4-byte value.
3. **Rejection demos used the wrong auction's ticks.** The hint came from the real day, so the lookalike
   answered `TickPreviousPriceInvalid` before the guard was ever reached. The hint is now read from the target,
   and the demo gates on the *target's* block window — it previously failed with `AuctionNotStarted` and then
   refused to run once the real day had ended.
4. **The market moved between decide and send.** treasury's 1.33e-5 maximum was above the clearing at decision
   time and below it (~1.407e-5) by the time its meta-transaction executed. Both agents now re-read the clearing
   price immediately before each send and skip with `priced out at submit: live clearing … >= max …`.

Also fixed: an agent holding nothing tried to spend a whole credit (`ERC20InsufficientBalance`). Both loops now
read their balance and either spend what they hold (dust included) or log `redeem-skipped: no credits`.

### The rejection, captured

```bash
LOOKALIKE=1 DEMO_WINDOW=1 npm run provider:open-day -- fake-07
FAKE_AUCTION=<lookalike> FORCE_ONCHAIN=1 npm run gov:agent -- treasury
# bid-skipped · outer transaction reverted:
#   https://sepolia.etherscan.io/tx/0xd5cda1639b0029b4c455d5a0b8e6a500b7eb509810c6220499aff4d877c09463
```

`FORCE_ONCHAIN=1` passes `simulationMode: 'skip'` to the SDK, so the refusal is a mined transaction a judge can
open rather than a simulation error that never touched the chain. The treasurer's approval is the only difference
between this and the `test-5`/`test-6` bids that landed: same account, same function, different target.

## Test-5, three agents and both exit paths

Auction `0x1BF0bf55…18CC`, credit `0xdb3bec54…692c`, clearing **1.8e-5** (the backfill bid's own maximum),
995 of 1,000 credits sold for 0.01788 ETH, swept at blocks 12,269,566 and 12,269,567.

| Agent | Bid | Max price | Credits held after claim | Exit path | Spent |
| --- | --- | --- | --- | --- | --- |
| research | daily-brief 300 | 3.0e-5 | 501.26 | `exitBid` (fully filled) | 0.0090 |
| research | backfill 400 | **1.8e-5 = final clearing** | 381.96 | `exitPartiallyFilledBid` | 0.0069 |
| batch | archive-summaries 800 | 1.2e-5 | 0.39 | `exitPartiallyFilledBid` (outbid) | 0.0000071 |
| treasury | risk-notes 100 | 2.0e-5 | 111.39 | `exitBid` via the account | 0.0020050 |

Credit supply is 999 after one burn, and the balances add up: 882.22 + 0.39 + 111.39 + 1 burned = 995 sold.

**What this run proved for the first time**

1. **The governed bid works on chain.** treasury's bid `0x46de1be0…7e` has `owner = GOVERNED_ACCOUNT` and was
   submitted by the broadcaster through `requestAndApproveExecution`, not by the agent's key. Recorded in the
   log as `"via":"BasicAccount"`.
2. **`exitPartiallyFilledBid` works.** Two of the four bids used it: batch was outbid when the price passed
   1.2e-5, and research's backfill bid was priced **exactly at the final clearing price** — the case the guide
   listed as untested. Both refunded the unfilled balance and claimed the filled part.
3. **Batch drops out as designed.** It valued its work at 1.5e-5, bid its own maximum of 1.2e-5, and was
   priced out at 1.8e-5. It kept 0.39 credits and got 0.0096 ETH back.

**treasury's redemption: found, fixed, proven.**

The first attempt reverted `TargetNotWhitelisted(0xeb2120ae…27eb, 0xa9f05de6)`. The account's `spend`
whitelist still held the **old** Redeemer `0x1fE608eb…b019` from before the redeploy:

```
spend      getFunctionWhitelistTargets -> [0x1fE608eb3C54114230de37ce9CD370E7c9dcb019]
submitBid  getFunctionWhitelistTargets -> [0xC81d…18f8, 0xE0CE…1B21, 0x1BF0…18CC]
```

`npm run gov:allow-redeemer` whitelisted `dayahead.redeemer` for `SPEND`, and both redeems then went through:

| Attempt | Gas inside the account | Result |
| --- | --- | --- |
| treasury, 1 credit | ~165,895 (cap 248,842) | `verified=true`, `method=model`, `attempts=1`, 122 chars |
| treasury, 1 credit | ~165,895 (cap 248,842) | `verified=true`, `method=model`, **`attempts=2`** — first output failed coverage, retry passed, 328 chars |

The second one is the demo line: bid → exit → claim → spend → completion, all inside `GOVERNED_ACCOUNT`, and
the coverage retry demonstrably working. Credit supply is 997: 1 burn from research, 2 from treasury.

**`gov:check` was lying.** `flowReadiness` reported both flows `OPEN` and `targets: 1/1 whitelisted` while the
account rejected the spend. `governance/check.ts` now reads `getFunctionWhitelistTargets(selector)` on the
account directly and prints `ok`/`MISSING` per flow. Reading it from the owner's EOA returns `0x` — the getter
is permissioned, which is why the first version of this check reported zero targets: it was querying the wrong
address.

**What still has no evidence**

- **research's completion was empty.** The gateway's retry ran twice, both returned `""`, and it served an
  empty string with `verified:false`. The credit was burned for nothing. The gateway now falls back to an
  extractive summary built from the source, so a burned credit always buys a checkable answer.
- **monitor never ran.** Three of four agents produced lines.
- treasury's first governed completion was a clarification request ("share the headlines you'd like
  summarized") because `risk-notes` had no source fixture, so no coverage check applied. All four workload
  kinds now have a labelled fixture in `agents/sources/`.
- treasury's rationale also claims a 0.002 ETH cap when its profile says 0.008, and under-bid as a result — the
  same rationale-fidelity gap as the fabricated floor in `test-1`.

## Gaps with no evidence yet

- `batch` and `treasury` have never written a line to `agents/log.jsonl`.
- The governed bid through the Bloxchain account has no recorded run, and neither has the `TargetNotWhitelisted` rejection.
- A bid priced exactly at the final clearing price (the `exitPartiallyFilledBid` path) has never been exercised; both graduated days filled every bid above the clearing price.
- `BidCapHook` has unit tests but has never been deployed or used in a live auction.
- No day has run at the full 121-block schedule.
- `test-3` was never swept: it still holds 0.010191 ETH and 33.42 unsold credits.

## Fixed after test-4 (no new run yet)

Five things changed once test-4's evidence was read. None of them has an on-chain run behind it, so treat
them as scripted, not proven.

1. **Deposit sizing.** `agents/strategy.ts` now deposits `credits × maxPrice` (`weiForCredits`) instead of
   `credits × expectedClearing`, so the plan's credit count is a bound rather than a hope, and guardrail 3
   scales `credits` with the deposit. `npm run test:guardrails` covers it in six cases.
2. **Checked completions.** The gateway takes a `source`, summarises only that text, and checks the output
   covers every supplied line (two of its three longest distinctive words, so a paraphrase passes), retrying
   once. `verified` lands on the job and in the `redeemed` line. Fixtures live in `agents/sources/`.
3. **A log that survives failure.** `agents/eventlog.ts` is now the only writer and the governed agent uses
   it — `governance/governed-agent.ts` had never written a log line at all, which is the real reason treasury
   was absent from every run. `settle()` returns per-bid fills and refunds from the `BidExited` receipt,
   before `claimTokensBatch` zeroes them; `redeem()` returns the credit, amount, job id and output.
4. **`BidCapHook` deployed** at `0x0b449041E55309b2819953e2E57Ed2b1c2125b71` (provider `0x1D71…9007`, cap
   0.03 ETH per bidder per auction, cumulative across a bidder's bids). All four bidders registered and
   verified `isAgent == true`. No auction has used it yet.
5. **The Redeemer.** `jobUsed` is keyed by `(spender, jobId)`; the deployed instance is
   `0xeb2120ae2BF34ae49aF52452FAe8989f015627eb`, which is the one test-4 redeemed against.

Both graduated days are swept, and neither auction was ever holding funds:

| Day | sweepCurrencyBlock | sweepUnsoldTokensBlock | Auction left | Provider unsold credits |
| --- | --- | --- | --- | --- |
| test-3 | 12,269,175 | 12,269,176 | 1 wei ETH, 2 wei credits | 33.42 |
| test-4 | 12,269,118 | 12,269,119 | 1 wei ETH, 2 wei credits | 65.74 |

A later `npm run provider:sweep -- test-3` reverted with `CannotSweepCurrency()` (`0x76ae8ed7`) because the
sweep had already run. Nothing was stuck; the script was not idempotent. It now reads both sweep blocks
before sending, so a re-run is a status report rather than a failure.

Still open, and each needs a chain run rather than code: the `monitor` agent, the `TargetNotWhitelisted`
capture, a non-graduating day with real bids and a logged refund, and a full 121-block day. The two exit paths,
the exact-clearing bid, `BidCapHook` and the whole governed leg (bid, exit, claim, spend, completion) are now
proven by `test-5`.

## Dust: fixed, and the run that proves it

`batch` was outbid and ended with **0.393634840871022613 credits**. The gateway used to charge a whole credit
(1e18), so that balance could not buy anything — a `spend` of 1e18 reverts on insufficient balance, and the dust
was 0.0000071 ETH of unusable money.

Option 1 is implemented: **a job may buy a fraction of a credit.**

- `shared/credits.ts` — `creditsToWei()` takes a number or a decimal string and rejects zero, negative, junk and
  more than 18 decimals (rather than rounding); `weiToCredits()` returns the exact decimal; `maxTokensFor()` and
  `maxWordsFor()` scale the output budget, so 0.39 credits is 390 tokens and 31 words.
- `provider/gateway.ts` — `POST /v1/jobs` parses `credits`, charges `parseUnits(credits, 18)`, verifies the
  `Spent` amount against that exact wei value, and `GET /v1/jobs` reports `credits` (decimal string) and
  `creditsWei`.
- `agents/redeem-only.ts` — `all` reads the payer's exact base-unit balance and passes its decimal string, so no
  wei is lost between reading the balance and charging it.

The proof, on the live `test-5` credit:

```bash
npm run redeem -- batch all test-5
# redeemed 393634840871022613 wei (0.393634840871022613 credits) on test-5.dayahead.eth
#   · verified=true (model) · 291 chars
```

`balanceOf(batch)` is **0** and `totalSupply` is **996.606365159128977387** = 1,000 − 1 (research) − 2
(treasury) − 0.3936… (batch), exact to the wei. The completion covers all three archive lines.

## A stale export beat `.env`, and that is why the first fractional spend reverted

The first retry reverted `TargetNotWhitelisted` against **0x1fE608eb…**, the old Redeemer, while `.env`, ENS and
the console all said `0xeb2120ae…`. Node's `--env-file` does **not override** a variable that is already set in
the environment, so an exported `REDEEMER` from an earlier shell silently won and the gateway served an address
nobody meant to call. Only the on-chain revert caught it.

`shared/dotenv.ts` now loads `.env` itself and lets the file win; `shared/config.ts` calls it before reading
anything, so the same command gives the same answer in a clean shell and a dirty one. Four tests cover parsing,
precedence, empty placeholders and a missing file. **Restart the gateway after any `.env` change**: it caches
`REDEEMER`, `GATEWAY_PUBLIC_URL` and the day at boot.
