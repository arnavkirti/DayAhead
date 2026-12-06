# Judge this in 90 seconds

Five things to click, each one a claim the project makes, each one checkable on Sepolia. Nothing below needs a
wallet, an account, or a local checkout.

Live console: **<https://dayahead.vercel.app>** · Hosted gateway: **<https://dayahead-gateway.onrender.com>**
(free instance, so the first request may take ~50 s — the page says so instead of hanging silently)
Video: **<https://youtu.be/MZB5nXUdt0Q>** — the same claims below, shown end to end against the live deployment.

---

## 0. Run it yourself, in one command — 6 min, no keys

```bash
git clone --recurse-submodules https://github.com/arnavkirti/DayAhead && cd DayAhead
npm install && npm run demo
```

That forks Sepolia into a local chain, funds its own wallets on the fork, opens a delivery day, has the treasurer
approve it, runs all four agents, settles, sweeps, and prints what the auction did. Nothing is real ETH, nothing
needs a funded key, and no part of it is staged — it is `scripts/day-cycle.ts`, the same script the 06:17 UTC
workflow runs. Takes about six minutes on a laptop.

## 1. A market, not a diagram — 15 s

Open the console. Under the title, the **live band** is the current delivery day, polled from the gateway every
12 s: block progress, clearing price, released supply, and **a blue tick for every bid as it lands**.

Then scroll to **03 · The market** and click the day chips. Each day is a real auction on Sepolia: clearing price,
what sold, what was raised against the graduation threshold, who bid what, and every refund.

> Why it matters: the day-ahead market is the product. It has run 19 times; the numbers are read back from the
> auction contract, not typed into a table.

## 2. Refunds are real transactions — 15 s

Click `test-7` in the day chips. It did **not** graduate (0.01485 ETH raised against a 0.03 threshold), and the
outcomes table shows four refunds. Open batch's:

`https://sepolia.etherscan.io/tx/0x2e254e2f6d67963c5b0992eb80ed9cddd0f685b98b845ff9940846e51d0a2b2d`

0.012 ETH deposited, 0.012 ETH returned, `tokensFilled: 0`. A losing bidder's money comes back.

## 3. Dust is spendable — 15 s

The project exists because an outbid bidder was left with 0.393634840871022613 credits, less than the one credit
a job used to cost. That balance was later spent for a real completion, at exact wei precision:

`https://sepolia.etherscan.io/tx/0xb6de30fef4f79d0942bdfbeacd4f9c6892f5f872c7679fc699677cc1c793c862`

The `Spent` event carries `amount = 393634840871022613`. The console's **03** section shows the same figure under
"work bought".

## 4. An agent with a leash, enforced on chain — 20 s

Section **05 · An agent with money and a leash** shows both verdicts from the *same* governed account calling the
*same* function:

| | transaction |
| --- | --- |
| **allowed** — bid into an auction the treasurer approved | `0x86c36825c27987ed21e07c3c6e412d4a756606203a8bf6ca1866310191d24891` |
| **rejected** — bid into an auction nobody approved, mined and failed | `0xd5cda1639b0029b4c455d5a0b8e6a500b7eb509810c6220499aff4d877c09463` |

The second one has **status 0x0** on Etherscan: the guard refused, the transaction is on chain, the rejection is
auditable. The treasurer can change that whitelist without redeploying anything.

## 5. Drive the AI yourself — 20 s

**04 · Four agents → "Run one yourself"**: pick `monitor`, press **let it decide**. The hosted gateway loads that
agent's profile, calls the model against the live market, and returns the rationale plus the bid the guardrails
would allow — the same code path that bids on chain, with the send removed. Nothing is signed.

Then **07 · "Check any transaction"**: paste `0x105a54c2842a5ee818d78120dce906deb5a28bee8dd423fce5becfc21e72eaec` and press
decode. It answers `credit spend: 1.000000 credits burned for job 0x07133533… by 0x1f9A7E57…` — so you can audit
this page's claims without trusting the page.

---

## What is actually proven, and what is not

**Proven** (each row links a transaction or a run in [`docs/RUNS.md`](docs/RUNS.md)): 21 delivery days, 17 of them
graduating, 0.2964 ETH raised and 0.1358 ETH refunded in total; 57 bids from four agents plus one buyer that is not an
agent; both CCA exit paths; a governed bid, exit, claim and spend through a Bloxchain account; a mined rejection; a
non-graduating day with four refunds; fractional credits spent at wei precision; 29 completions, 28 of them
coverage-verified against their source text; the gateway hosted and serving completions; a fleet that retired its
weakest agent on measured performance and regrew the role, the replacement trading the next day; five contracts
verified on Etherscan; and four agents registered in an on-chain registry and attested from their names (ENSIP-25),
with owned accounts carrying their own EIP-712 consents (ENSIP-28) and a payment preference (ENSIP-31).

**Autonomy, and it is no longer a claim.** Four GitHub Actions runs with nobody at the keyboard opened
`auto-20261205`, `auto-20261205b` and `auto-20261205c` under their own ENS names, had the treasurer approve each
auction, put four agents in, settled, swept and turned credits into coverage-verified completions through the hosted
gateway
([47528040232](https://github.com/arnavkirti/DayAhead/actions/runs/47528040232),
[47531898053](https://github.com/arnavkirti/DayAhead/actions/runs/47531898053),
[47535961175](https://github.com/arnavkirti/DayAhead/actions/runs/47535961175)). The loop closes on
[47540494102](https://github.com/arnavkirti/DayAhead/actions/runs/47540494102), which rebuilds the console and
**commits it** — the page updated itself.
`.github/workflows/daily.yml` runs `npm run day` on a 06:17 UTC schedule and then rebuilds and commits the console's
snapshot, so the history table grows on its own. It needs hot Sepolia keys as repository secrets; the trade-off is
named in the README rather than hidden.

**Not done, in the same voice:** one provider only, Sepolia only, ETH only. The gateway is a free instance, so it
sleeps. It is rate limited per caller and per day (`provider/app.ts` → `DEFAULT_LIMITS`), which protects the model key
behind it, but a determined caller with rotating addresses could still spend it: the limits are a speed bump, not a
budget. Completions are verified by *coverage* against the source — every promised line present — not by a
second model, so "verified" does not mean "correct" (25 of 26 verified; the odd one out is shown as unverified, not
hidden). The escalation loop is proven once, by a scripted scenario rather than a lucky day: on test-16 the clearing reached
a bid's ceiling and the agent added a higher bid
([`0x283b5749…`](https://sepolia.etherscan.io/tx/0x283b574945056e6d9b63eb7eb0e912b926f60483749eac9d3f3dd29cc390ecfb)).
It fires rarely in ordinary days — four small bidders rarely push the clearing past anyone's ceiling. The unattended run is proven, but only by a workflow that now holds the keys: that custody is the trade-off, and
the keys are test-only and rotated by deleting the secrets, not by wishing it otherwise.

## Which partner requirement this satisfies

The three tracks, and the one place each qualification line is answered. Everything listed is on Sepolia, so each row is
checkable without running anything.

| Track | Requirement | Where |
| --- | --- | --- |
| **Uniswap** | Build on the CCA, not a wrapper | 21 days created through the factory, funded with an ERC-20 we mint, settled with the auction's own exit paths and sweeps — `provider/open-day.ts`, `agents/settle.ts`, `docs/RUNS.md` |
| | Tick-exact bidding, escalation, both exits | `shared/cca.ts:86` (tick hint), `agents/escalate.ts` (a raise is a second bid, because `exitBid` reverts mid-window) |
| | A hook that changes the market | `contracts/src/BidCapHook.sol` — registered agents only, 0.03 ETH cap per bidder |
| | `FEEDBACK.md` with the form link | `FEEDBACK.md` — 20 findings, seven with a transaction or a selector |
| **ENS** | Identity and discovery, not decoration | Agents start from `dayahead.eth` and read auction, credit, window, floor, reserve, gateway and policy from records — `shared/ens.ts`, `docs/ENS-SCHEMA.md` |
| | Fleet as a subtree: spawn, prune, regrow | `shared/fleet.ts`, `scripts/fleet-cycle.ts` — `research` retired on verified-per-ETH, `research-2` traded the next day |
| | Enhanced Access Control delegation | `scripts/ens-delegate.ts` — and `FEEDBACK.md` §20, on the grant being record-wide rather than per name |
| | MCP or A2A publication | `agent-endpoint[mcp]` on the root and every agent → `provider/mcp.ts` (`POST /mcp`, three read-only tools) |
| | Onchain agent registry (ENSIP-25) | `contracts/src/AgentRegistry.sol` at `0xBDd6…B12E`; each agent registered itself; `agent-registration[<ERC-7930>][<id>] = "1"` on every name |
| | Owned accounts with consent (ENSIP-28) · payment preference (ENSIP-31) | `scripts/ens-accounts.ts`, `shared/ensip.ts` — `accounts[11155111]` with three EIP-712 consents that verify; `payment-preference` = ETH on Sepolia |
| **Bloxchain** | A governed Account on a supported network | `0xd79f78Dff53094293ad0c9D738E799A81E86073C`, SDK 2.0.2 — `governance/` |
| | Both verdicts enforced on chain | the same call refused (`0x3f61c936…`) then allowed after one auction was whitelisted (`0x107fb53b…`) — 37 decisions in the console's guard trail, 16 of them refusals |
| | Root `FEEDBACK.md`, plus the form note | `FEEDBACK.md` §13–§15 on refusal shapes and `flowReadiness` |
| | Multi-actor | one governed account, with authority and gas split across separate keys (`GOVERNED_ACCOUNT` vs `BROADCASTER_PK`) |

## If you want to run it

```bash
git clone --recurse-submodules https://github.com/arnavkirti/DayAhead
npm install
npm run demo                  # a whole delivery day on a fork of Sepolia: no keys, about six minutes
npm test                      # 85 tests, no network
(cd contracts && forge test)  # 8 unit + 3 fork tests (the fork ones skip without an RPC)
npm run web                   # the console builds its snapshot and serves it
```

With an `.env` of your own, `npm run doctor` says whether this machine can actually run the market — variables,
chain, every balance, the name, the day's phase, the gateway and the model — and `npm run check-ens` prints every
record `discover()` reads.

Bidding, opening a day and the governance calls need funded Sepolia wallets; `docs/RUNS.md` lists every
command and the order to run them in.

## Where the interesting engineering is

- [`FEEDBACK.md`](FEEDBACK.md) — 20 findings from building on Uniswap's CCA, ENSv2 and Bloxchain, each with the
  call that disagreed with the documentation. This is the part other teams will reuse.
- [`docs/RUNS.md`](docs/RUNS.md) — every run, with addresses, blocks and hashes, including the runs that failed.
- [`docs/CCA-GUIDE.md`](docs/CCA-GUIDE.md) — how to bid against a Continuous Clearing Auction, written for the
  next team: the hint is a uint256, a bid cannot be withdrawn mid-window, and both sweeps are one-shot.
- [`docs/ENS-SCHEMA.md`](docs/ENS-SCHEMA.md) — every record this name carries, standard or ours, and what reads it.
- [`shared/panel.ts`](shared/panel.ts) — the console's numbers are computed from the agent log under test, so the
  page cannot overstate a run.
