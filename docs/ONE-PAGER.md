# DayAhead, on one page

**A market for tomorrow's AI inference capacity.** A provider auctions the next delivery day in a Uniswap Continuous
Clearing Auction, publishes it under an ENS name, and AI agents — each with a budget, a workload and an LLM — bid for
the credits. A credit is one request of up to 1,000 output tokens, claimable after the auction and spendable at the
provider's gateway, which serves a completion only when it sees the burn.

- **Console:** [dayahead.vercel.app](https://dayahead.vercel.app)
- **Gateway:** [dayahead-gateway.onrender.com](https://dayahead-gateway.onrender.com) (`dayahead.gateway` in ENS)
- **Code:** [github.com/arnavkirti/DayAhead](https://github.com/arnavkirti/DayAhead) · **Judge path:** `JUDGES.md`

## Why it exists

Agents are becoming the buyers of compute, and they buy it the way a person hails a taxi in the rain: at the spot
price, in a race they lose whenever someone with a bigger budget is nearby. DayAhead moves that purchase to the day
before, where the price can be discovered instead of suffered.

## What is proven, with numbers

| Claim | Evidence |
| --- | --- |
| 18 delivery days run on Sepolia, 14 graduating | 0.2528 ETH raised, 0.1248 ETH refunded, 48 bids — `docs/RUNS.md` |
| A day that does not graduate refunds every bidder | `test-7`: four refund transactions, 0.012 ETH in and out, `tokensFilled: 0` |
| A governed agent bids through a Bloxchain account | `test-5`, `test-9`, `test-12`: bid, exit, claim, spend, completion |
| The guard's refusal is a mined transaction | `0xd5cda163…` — status `0x0`, `TargetNotWhitelisted` |
| A policy change changes the verdict for an identical call | refused `0x3f61c936…` → treasurer whitelists → allowed `0x107fb53b…` |
| Credits are spendable to the wei | `0xb6de30fe…` burns `0.393634840871022613` credits |
| An outbid agent raises its ceiling and the market clears there | `test-16`: raise `0x283b5749…`, settling at exactly that price |
| Surplus capacity trades after the auction | 100 credits of `test-12` sold at a 23% discount to the clearing: `0x49e3b67e…` |
| The market runs with nobody at the keyboard | GitHub Actions `47528040232` — open, approve, four agents, settle, sweep, and a console that rebuilds and commits itself |

## The three integrations, each used for something

- **Uniswap CCA** — the market *is* the auction: tick-exact ceilings, both exit paths, currency and unsold-supply
  sweeps, a validation hook that caps a bidder per auction, and an agent that escalates by adding a bid because a
  CCA bid cannot be withdrawn mid-window.
- **ENS** — the configuration. A day is text records (`auction`, `credit`, `window`, `reserve`, `floor`, `supply`),
  the gateway URL and Redeemer are records, the treasurer's whitelist is published as records, and agents are
  discoverable by `agent-context` (ENSIP-26). `docs/ENS-SCHEMA.md` is the schema.
- **Bloxchain** — the leash. The treasury agent holds no funds of its own: it signs a meta-request, a broadcaster pays
  gas, and a `BasicAccount` with `GuardController` + `RuntimeRBAC` decides. Every decision is auditable, including
  the ones that were refused.

## What is not done

One provider, one currency (ETH), Sepolia only. Completions are checked by coverage against a source, not by a second
model, so "verified" means every promised line is present — not correct. The secondary market is a two-leg script,
not an atomic swap. Reverse/primary ENS names are not set: the classic reverse registrar reverts on this ENSv2
deployment.

## Run it

```bash
npm run demo     # a whole delivery day on a fork: no keys, about six minutes
npm test         # 85 unit tests, no network
(cd contracts && forge test)   # 8 unit + 3 fork tests
npm run doctor   # is this machine able to run the market right now?
```

The end card for the video (`docs/end-card.svg`) carries the same four numbers; regenerate it from
`web/public/snapshot.json` if a day is added.
