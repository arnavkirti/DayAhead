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
| LLM picks tiers, guardrails enforce value cap and budget | working |
| Exit, claim, spend a credit, receive a completion | working (test-4) |
| Sweep currency and unsold credits | working (test-4) |
| Governed bid through the Bloxchain account | wired and typechecked, **no recorded run yet** |
| `TargetNotWhitelisted` rejection | wired, **no recorded run yet** |
| Console: reasoning, supply sold, redemptions, governance | header, price curve and bid table only |

`forge build` clean, `forge test` 8/8, `npm run typecheck` clean with no unused locals or parameters.

Two honest caveats. Bids are **currency** bids, so a plan's `credits` is a request, not a bound — monitor
asked for 200 credits in test-4 and received 302.62 at clearing. And delivery is off-chain: the gateway
trusts the `Spent` event and returns text no contract can check. Both are next steps in the guide.

## Run order

```bash
git clone --recurse-submodules <repo> && cd dayahead
cp .env.example .env                                  # fill it in; fund every key with Sepolia ETH
npm install && npm run typecheck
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
