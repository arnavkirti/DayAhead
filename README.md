# DayAhead

[![ci](https://github.com/arnavkirti/DayAhead/actions/workflows/ci.yml/badge.svg)](https://github.com/arnavkirti/DayAhead/actions/workflows/ci.yml)

**Live console: [dayahead.vercel.app](https://dayahead.vercel.app)** — every number on it is read from the
Sepolia auctions and the agents' own log. **Gateway: [dayahead-gateway.onrender.com](https://dayahead-gateway.onrender.com)**
(`dayahead.gateway` in ENS) — it turned two of test-8's credits into completions.

**[Judge this in 90 seconds → JUDGES.md](JUDGES.md)** — five clicks, each one a transaction on Sepolia.
**Demo video: [youtu.be/MZB5nXUdt0Q](https://youtu.be/MZB5nXUdt0Q)** — the console, the auctions, the leash and the
one buyer we do not run, recorded against the live deployment.

![DayAhead](docs/brand/cover-16x9.png)

[![Watch the demo](docs/brand/video-thumb.jpg)](https://youtu.be/MZB5nXUdt0Q)

![architecture](docs/architecture.svg)

A day-ahead market for AI compute. A provider auctions tomorrow's inference capacity in a Uniswap
Continuous Clearing Auction (CCA) on Sepolia, publishes the day under its ENS name, and AI agents bid a
budget and a max price with an LLM behind hard limits. Credits they win are spent at the Redeemer for real
completions. One agent bids from a Bloxchain-governed account that can only bid in auctions its treasurer
approved.

**Run the whole market locally in one command** — `npm run demo` forks Sepolia, opens a day, has the treasurer
approve it, runs four agents, settles and sweeps. No funded wallet, no keys, about six minutes.

What ran and what it proved: **[docs/RUNS.md](docs/RUNS.md)** · the ENS layout: **[docs/ENS-SCHEMA.md](docs/ENS-SCHEMA.md)**.
Every address, hash and number from the Sepolia runs: **[docs/RUNS.md](docs/RUNS.md)**.
Uniswap integration friction found while building: **[FEEDBACK.md](FEEDBACK.md)**; the practical version, for
anyone else writing a CCA bidder: **[docs/CCA-GUIDE.md](docs/CCA-GUIDE.md)**.
What the name carries, key by key: **[docs/ENS-SCHEMA.md](docs/ENS-SCHEMA.md)**.
Which partner requirement is met by which file or transaction: **[JUDGES.md](JUDGES.md)**.
The market over MCP (three read-only tools): `POST /mcp` on the gateway, advertised as `agent-endpoint[mcp]`.

## Status

| Leg | State |
| --- | --- |
| CCA auction created, funded, graduated | working: 17 of 22 days graduated, 0.2964 ETH raised and 0.1358 ETH refunded in total (day 22 open at the time of writing) |
| Agents discover the day from ENS, no hardcoded addresses | working |
| LLM picks tiers, guardrails enforce the value cap and budget | working; deposit sizing fixed after test-4; 85 tests over strategies, guardrails, rate limits, the panel, the gateway views and the gateway's own HTTP routes |
| Exit, claim, spend a credit, receive a completion | working: 29 completions, 28 coverage-verified, the odd one out reported as unverified |
| A completion checked against its source, with a retry and an extractive fallback | working; caught an empty output and a clean retry (test-5) |
| Sweep currency and unsold credits | working and idempotent (test-3, test-4, test-5 graduated; test-7 unsold tokens, which is not graduation-gated) |
| `BidCapHook` anti-hoarding | live since test-5 and registered on every day since; it refuses unregistered bidders (`NotRegisteredAgent`) and caps any bidder at 0.03 ETH per auction |
| Governed bid through the Bloxchain account | **whole leg proven on test-5**, repeated on test-9 and test-12: bid, exit, claim, spend, completion |
| Rejection of an unapproved auction | **captured on test-6** as a mined failed tx |
| Console | **all panels shipped**: problem, mechanism, per-day market, one credit's life, agents, governance verdicts, history, feed, limits |
| `monitor` agent | ran from test-6 onwards; on test-12 it bid 200 credits and redeemed a 560-character verified completion |
| Policy and terms published in ENS | working: `dayahead.policy.*` republished on every daily approval (22 auctions, 2 redeemers), and every day carries `reserve`/`floor`/`supply` |
| Fleet as a subtree: spawn, prune, regrow | **working**: `npm run fleet:cycle` ranked the four agents, retired the most expensive per verified completion, and published `research-2` as a new generation with its own key, wallet, hook registration and registry entry — it bid, graduated and redeemed the next day |
| On-chain agent registry (ENSIP-25) | **working**: `AgentRegistry` at `0xBDd6…B12E`, four agents self-registered, every name carries `agent-registration[<ERC-7930>][<id>] = "1"` |
| ENSIP-28 owned accounts, ENSIP-31 payment preference | **working**: `accounts[11155111]` with three EIP-712 consents that verify, `payment-preference` = ETH on Sepolia |
| An outside buyer in the same market | **working**: a wallet that is not in the fleet bid 100 credits into `auto-20261209` after registering with the same hook |
| Escalating an outbid standing bid | **proven on test-16**: the clearing reached a bid's ceiling, the agent added a higher one, and the raise is a mined transaction |
| A day that does not graduate, with real bids and logged refunds | **done on test-7**: 0.01485 ETH raised against 0.03, four bids, four refund txs, 0.02395 ETH returned, unsold supply swept back |
| Demo video | **published**: [youtu.be/MZB5nXUdt0Q](https://youtu.be/MZB5nXUdt0Q) — the live console, the auctions, the treasury's leash and the outside buyer, recorded against the deployment above |

## What this is aimed at, and the evidence for each

| Track | What we built with it | Where to check it |
| --- | --- | --- |
| **Uniswap — Continuous Clearing Auction** | The market *is* a CCA v1.1.0 auction: 22 days created and funded, 21 of them already settled; tick-exact max prices; both exit paths (`exitBid`, `exitPartiallyFilledBid`); currency and unsold-supply sweeps. `FEEDBACK.md` is the integration report: 20 findings, each with the call that disagreed with the docs | `docs/RUNS.md`, `shared/cca.ts`, `FEEDBACK.md` |
| **ENS** | Discovery is the mechanism, not decoration: each day is published as text records under `test-N.dayahead.eth` on an ENSv2 permissioned resolver (auction, credit, window, agents, gateway, redeemer). Agents and the console start from a name and nothing else; the treasurer's daily approval is read from that record, `dayahead.policy.*` on the same name publishes the guard's whitelists, and `dayahead.reserve`/`floor`/`supply` on each day publish the terms it was opened under, so both are auditable from the name alone | `shared/ens.ts`, `provider/open-day.ts`, `governance/approve-day.ts` |
| **Bloxchain — Governed agent** | A treasury agent with no funds of its own: it signs a meta-request, a broadcaster pays gas, and a `BasicAccount` with `GuardController` + `RuntimeRBAC` decides whether the call is allowed. Both verdicts are mined — an allowed bid and a rejected bid into an unapproved auction | `governance/`, `04` and `05` in the console |

## The console

`npm run web` builds a snapshot from the agent log and the chain, then serves the page. `npm run web:build` writes a
static copy to `dist-web/`. The page reads one JSON file (`web/public/snapshot.json`, committed): no RPC key in the
browser, no live polling, and every figure on it is traceable to a transaction the same page links to.

- **01 why this exists** — the three failures the market is built against, each with the run that produced it
- **02 how a day works** — four transactions, four contract calls
- **live band** — the running day, polled from the hosted gateway: block progress, clearing price, released
  supply and a tick for every bid as it lands (`GET /v1/day`)
- **03 the market** — per-day chain facts, the clearing-price curve, bids, refunds, claims and the work bought
- **04 agents** — the four personas and their last recorded reasoning
- **05 governance** — the account's whitelists, plus both verdicts on chain: an allowed bid and a mined refusal
- **06 history** — every day so far side by side, read back from the auctions
- **memory** — before deciding, each agent is given the last five days' clearing and how often its own bids
  filled (`shared/history.ts`), and the day panel prints **forecast vs actual** side by side
- **ladder** — the `batch` agent splits each bid across ticks (`ladderBids`, profile flag), first exercised on
  `auto-20261206`: 400 credits at 1.20e-5 and 400 at 1.22e-5, both filled at the clearing
- **escalation** — a plain agent watches its own standing bids and, if the clearing passes one, raises its ceiling
  by placing a second bid at clearing + two ticks (`agents/escalate.ts`). It cannot withdraw the first one: a CCA
  bid is only exitable once the auction is over (`exitBid` reverts `AuctionIsNotOver()`), so a raise is funded on
  top of the standing deposit, at most twice, never above the value of the work
- **one credit's life** — bid → fill → claim → spend → completion, five steps and five links, picked from the
  newest day where an agent both claimed and redeemed
- **policy in ENS** — `dayahead.policy.*` text records carry the treasurer's whitelists, republished on every daily
  approval; the account's own list is still the authority and the console shows both
- **the day's rule in ENS** — `dayahead.reserve`, `dayahead.floor` and `dayahead.supply` on each day record the
  terms it was opened under, so a reader with only the name can see what the auction had to raise
- **04 agents → run one yourself** — pick a persona and let it decide against the live market: real model, real
  guardrails, nothing signed (`POST /v1/agents/decide`)
- **07 feed → check any transaction** — paste a Sepolia hash and the page decodes it into plain English, so a
  sceptical judge can audit any claim here without trusting the table it came from (`GET /v1/tx/:hash`)
- **08 what building it taught us** — the six findings that changed the code, and the known limits

`forge build` clean, `forge test` 8/8, `npm run test:guardrails` 16/16, `npm test` 85/85 (no network needed), and
`npm run typecheck` clean with no unused locals or parameters.

A job may buy a fraction of a credit (`npm run redeem -- batch all test-5`), so an outbid bidder's dust is
spendable rather than stranded — verified on test-5 to the wei.

The gateway has limits, because its endpoints spend a real model key: a per-caller token bucket (3 decisions at
once, 6 a minute; 20 transaction reads a minute) and a daily budget shared by everyone (120 decisions, 200 jobs,
5,000 transaction reads). Over the limit it answers `429` with `Retry-After` and says which limit was hit, and
`GET /healthz` reports what is left of today's budget rather than leaving it a mystery. The limits are in
`provider/app.ts`, tested over HTTP in `provider/app.test.ts`, and change nothing about the flow below.

One honest caveat. Delivery is off-chain: the gateway trusts the `Spent` event and returns text no contract can
check. It is now checked against a supplied source before it is served, which is a demo-grade answer, not a
verifiable-compute one. `docs/RUNS.md` says what would replace it.

## The market runs itself

`npm run day` (or `scripts/day-cycle.ts <label>`) is one whole delivery day: open → treasurer approves → four
agents in parallel until they settle → sweep. It skips the open step if that day is already published, so a retry
cannot deploy a second auction on top of yesterday's, and `DRY=1` prints the plan without sending anything.

`.github/workflows/daily.yml` runs it on a 06:17 UTC schedule and then rebuilds `web/public/snapshot.json` and
commits it, so the console redeploys itself and the history table grows without anyone at the keyboard. That is what
turns this from a sequence of demos into a market that exists while nobody is watching — once someone accepts the
custody trade-off below and adds the keys.

**It ran unattended on 2026-12-05, three times** — `auto-20261205`, `auto-20261205b` and `auto-20261205c`, each
opened, approved, bid on by four agents, settled, swept and turned into verified completions with nobody at the
keyboard ([first run](https://github.com/arnavkirti/DayAhead/actions/runs/47528040232)). The loop now closes on its
own: the workflow rebuilds the console's snapshot and commits it, so the page a judge opens includes the day that
just ran ([the commit](https://github.com/arnavkirti/DayAhead/actions/runs/47540494102)).

**Custody, stated plainly:** that workflow needs hot Sepolia keys as repository secrets
(`PROVIDER_PK`, `OWNER_PK`, `BROADCASTER_PK`, `AGENT_*_PK`, plus the RPC and model keys), and those secrets are now
set. The wallets hold test ETH and the keys are worthless, but a provider key in CI spending unattended is the shape
of a real deployment — read it as a demo choice, not a recommendation. To revoke, delete the secrets
(`gh secret delete <NAME> --repo arnavkirti/DayAhead`); nothing else depends on them.

## Run order

```bash
git clone https://github.com/arnavkirti/DayAhead && cd DayAhead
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

Diagnostics: `npm run check-ens` prints every record `discover()` reads, and `npm run doctor` checks the whole
setting in one go — variables, chain, every balance, the name, the day's phase, the gateway and the model —
without sending a transaction.

Optional, and each one is a single command with a written-up result in `docs/RUNS.md`:
`npm run gov:publish-policy` republishes the guard policy, `npm run ens:endpoints` republishes the MCP endpoints,
`npm run prove:escalation -- <day>` builds the outbid situation and makes the escalation path happen on chain, and
`npm run day` runs a whole day unattended.

## Layout

```text
contracts/   CapacityCredit, Redeemer, BidCapHook and their Foundry tests
shared/      cca.ts (auction ABI, Q96 maths, exit planner), ens.ts (discovery), config.ts, abis.ts,
             panel.ts (the console's numbers), history.ts (the agents' memory), txview.ts (receipt decoding),
             ratelimit.ts (the gateway's two buckets), credits.ts, coverage.ts, errors.ts, logs.ts, dotenv.ts
provider/    open-day.ts, setup-ens.ts, sweep.ts, and the gateway split into app.ts (routes, testable)
             and gateway.ts (the chain and the model)
agents/      llm.ts, market.ts, strategy.ts, bid.ts, escalate.ts, settle.ts, redeem.ts, run.ts, eventlog.ts,
             source.ts, profiles/ (four personas)
governance/  blox.ts, mint-account.ts, configure.ts, check.ts, approve-day.ts, policy.ts, governed-agent.ts
scripts/     day-cycle.ts (a whole day unattended), snapshot.ts, fleet-cycle.ts, registry.ts, external-bid.ts
web/         Vite + React console, built from web/public/snapshot.json
docs/        RUNS.md (Sepolia evidence), ENS-SCHEMA.md, CCA-GUIDE.md, architecture + brand assets
```

## Licence

MIT, see [LICENSE](LICENSE). The vendored Uniswap CCA interface and OpenZeppelin contracts keep their own
licences.

