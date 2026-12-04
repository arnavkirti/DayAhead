# DayAhead

A day-ahead market for AI compute. A provider auctions tomorrow's inference capacity in a Uniswap
Continuous Clearing Auction (CCA) on Sepolia, publishes the day under its ENS name, and AI agents bid a
budget and a max price with an LLM behind hard limits. Credits they win are spent at the Redeemer for real
completions. One agent bids from a Bloxchain-governed account that can only bid in auctions its treasurer
approved.

Full guide, parameters, roadmap and demo script: **[docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md)**.
Every address, hash and number from the Sepolia runs: **[docs/RUNS.md](docs/RUNS.md)**.
Uniswap integration friction found while building: **[FEEDBACK.md](FEEDBACK.md)**.

## Status

| Leg | State |
| --- | --- |
| CCA auction created, funded, graduated | working (test-3, test-4) |
| Agents discover the day from ENS, no hardcoded addresses | working |
| LLM picks tiers, guardrails enforce the value cap and budget | working; deposit sizing fixed after test-4, 6 guardrail tests |
| Exit, claim, spend a credit, receive a completion | working (test-4) |
| A completion checked against its source, with a retry and an extractive fallback | working; caught an empty output and a clean retry (test-5) |
| Sweep currency and unsold credits | working and idempotent (test-3, test-4, test-5 graduated; test-7 unsold tokens, which is not graduation-gated) |
| `BidCapHook` anti-hoarding | live on test-5: published as `dayahead.hook`, three bids validated |
| Governed bid through the Bloxchain account | **whole leg proven on test-5**: bid, exit, claim, spend, completion |
| Rejection of an unapproved auction | **captured on test-6** as a mined failed tx |
| Console: reasoning, supply sold, redemptions, governance | header, price curve and bid table only |
| `monitor` agent | ran in test-6, bid 200 credits, redeemed a verified completion |
| A day that does not graduate, with real bids and logged refunds | **done on test-7**: 0.01485 ETH raised against 0.03, four bids, four refund txs, 0.02395 ETH returned, unsold supply swept back |

`forge build` clean, `forge test` 8/8, `npm run test:guardrails` 9/9, `npm test` 35/35, `npm run typecheck` clean with no unused
locals or parameters.

A job may buy a fraction of a credit (`npm run redeem -- batch all test-5`), so an outbid bidder's dust is
spendable rather than stranded — verified on test-5 to the wei.

One honest caveat. Delivery is off-chain: the gateway trusts the `Spent` event and returns text no contract can
check. It is now checked against a supplied source before it is served, which is a demo-grade answer, not a
verifiable-compute one. `docs/IMPLEMENTATION.md` says what would replace it.

## Run order

```bash
git clone --recurse-submodules <repo> && cd dayahead
cp .env.example .env                                  # fill it in; fund every key with Sepolia ETH
npm install && npm run typecheck && npm run test:guardrails
npm run contracts:build && npm run contracts:test      # forge build + forge test
```

1. Deploy the Redeemer, then put its address in `.env` as `REDEEMER`:
   `forge create src/Redeemer.sol:Redeemer --rpc-url $SEPOLIA_RPC_URL --private-key $PROVIDER_PK --broadcast --constructor-args <provider address>`
2. Register `dayahead.eth` in the ENS App beta on Sepolia, then `npm run provider:setup-ens`.
3. Governed bidder: `npm run gov:mint`, put `GOVERNED_ACCOUNT` in `.env`, fund it, `npm run gov:configure`,
   `npm run provider:setup-ens` again to publish the treasury subname.
4. Each day: `npm run provider:open-day -- dec-05`, then `npm run gov:approve-day` and `npm run gov:check`.
5. `npm run gateway`, then one terminal per agent: `npm run agent -- research`, `npm run agent -- batch`,
   `npm run agent -- monitor`, `npm run gov:agent -- treasury`.
6. `npm run web`, open the console, type the provider name.
7. After the auction: `npm run provider:sweep -- <day>`.

Diagnostics: `npm run check-ens` prints every record `discover()` reads.

## Layout

```text
contracts/   CapacityCredit, Redeemer, BidCapHook and their Foundry tests
shared/      cca.ts (auction ABI, Q96 maths, exit planner), ens.ts (discovery), abis.ts, config.ts
provider/    open-day.ts, setup-ens.ts, gateway.ts, sweep.ts
agents/      llm.ts, market.ts, strategy.ts, bid.ts, settle.ts, redeem.ts, run.ts, profiles/
governance/  blox.ts, mint-account.ts, configure.ts, check.ts, approve-day.ts, governed-agent.ts
web/         Vite + React console
docs/        IMPLEMENTATION.md (the guide), RUNS.md (Sepolia evidence)
```

## Licence

MIT, see [LICENSE](LICENSE). The vendored Uniswap CCA interface and OpenZeppelin contracts keep their own
licences.
