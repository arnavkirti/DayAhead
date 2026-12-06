# Submission checklist — ETHGlobal Agentic Markets

Deadline: **Sunday 6 December 2026, 12:00 pm EST**. Late submissions are not accepted.
Video: **2–4 minutes, required** — it appears on the ETHGlobal Showcase, and the ENS prize says a video alone
does not qualify (a working live demo link is required too, which we have).

---

## 0 · The two feedback forms (do these first, they gate nothing but they qualify everything)

Both partners score "did this team fill in the feedback form". Both ask to be mentioned in the submission.

### Bloxchain Builder Feedback Form

- [x] Submitted (form: `forms.gle/DKkTisEkeEeh7nay7`), repo URL `https://github.com/arnavkirti/DayAhead` in the first field.
- [ ] **Then, in the ETHGlobal submission write-up, include this sentence verbatim:**
  > I have submitted the Bloxchain Builder Feedback Form.

### Uniswap Developer Feedback Form

- [x] Submitted (`developers.uniswap.org/hackathon-feedback`), with the link to our
      `FEEDBACK.md` in the "additional feedback" field.
- [ ] **Then, in the ETHGlobal submission write-up, include this sentence verbatim:**
  > I have submitted the Uniswap Developer Feedback Form and linked FEEDBACK.md in it.

*(The Uniswap brief states its requirement plainly: "Submit the completed submission form to the Uniswap Developer
Feedback Form including the link to your FEEDBACK.md." Missing it can disqualify the Uniswap entry.)*

---

## 1 · Hacker Dashboard — Create Project

| Field | What to enter |
| --- | --- |
| Project name | `DayAhead` |
| Category | `AI` / `AI Agents` if offered, otherwise `DeFi` — it is a market first, and the agents are its users |
| Emoji | 🗓️ |
| Repo | `https://github.com/arnavkirti/DayAhead` (public — verify before submitting) |
| Live demo | `https://dayahead.vercel.app` (gateway: `https://dayahead-gateway.onrender.com/healthz`) |
| Video | the 2:45 recording, uploaded to ETHGlobal's own field (not only YouTube) |
| Cover | `docs/brand/cover-16x9.png` |
| Logo | `docs/brand/logo-512.png` |
| Screenshots | `docs/brand/screens/01-hero.png` … `06-history.png` |

---

## 2 · The write-up (paste-ready)

> **DayAhead** is a day-ahead market for AI inference capacity. A provider opens a Uniswap CCA auction on Sepolia
> each day that sells 1,000 `CapacityCredit` tokens — the right to one model completion on a named delivery day.
> Four LLM agents discover the day from ENS, price their own workload, and bid with tick-aligned ceilings; the
> treasury agent bids through a Bloxchain-governed account, so each bid passes a policy before it reaches the chain.
> Winners burn credits against a hosted gateway that will not answer until it sees a matching `Spent` event.
>
> 22 days have run on Sepolia: 18 graduated, 0.3174 ETH raised, 60 bids, 29 completions of which 28 were
> coverage-verified on chain — plus one buyer that is not one of our agents. Everything on the console is read from the chain or the agents' own log.
>
> **Uniswap:** a real CCA v1.1.0 integration — creation, funding, tick-aligned bidding, additive escalation, both
> exit paths, both sweeps, and a validation hook capping any bidder at 0.03 ETH. 19 findings in FEEDBACK.md, five
> of them with mined transactions.
> **ENS:** the day's terms, the gateway, the Redeemer and the guard policy are all records on `dayahead.eth`. Four
> agent subnames publish `agent-context` and `agent-endpoint[mcp]`, and the market is served over MCP at `/mcp`. The
> fleet is a subtree with spawn/prune/regrow (one agent was retired on verified-completions-per-ETH and replaced),
> each agent is registered in an on-chain `AgentRegistry` and attested from the name side (ENSIP-25), `accounts[11155111]`
> lists three accounts each with its own EIP-712 consent (ENSIP-28), `payment-preference` declares ETH on Sepolia
> (ENSIP-31), and one agent writes its own records under a delegation grant (EAC — scoped to the record, which in ENSv2 is the whole subtree; FEEDBACK §20).
> **Bloxchain:** one governed Account with a published allowlist; the same call refused, the treasurer whitelists one
> auction, the identical call mined and allowed — 36 guard decisions shown on the console.
>
> I have submitted the Bloxchain Builder Feedback Form.
> I have submitted the Uniswap Developer Feedback Form and linked FEEDBACK.md in it.
> AI tools (Claude, via the free-pi CLI agent harness) were used to write and test this code; the agent's role is
> documented in README.md.


---

## 2a · Project fields, top to bottom

Copy each block exactly. The character counts are measured, not estimated, and each one is inside the field's limit.

### a · Short description — 94 characters (limit 100)

```
Agents buy tomorrow's inference capacity today, in a Uniswap auction published on an ENS name.
```

### b · Description — 1697 characters (min 280)

```
DayAhead is a market for inference capacity that clears a day ahead of delivery. Each day a provider opens a Uniswap Continuous Clearing Auction (CCA v1.1.0) on Sepolia selling 1,000 CapacityCredit tokens; one credit is the right to one model completion on a named delivery day, and the auction decides what that hour of compute is worth.

The day's terms are published on an ENS name (dayahead.eth): auction, credit, window, floor, graduation reserve, gateway and the treasurer's guard policy are all records, so an agent that has never seen this repository can find the market, price it and pay. Four LLM agents — research, batch, monitor and treasury — read that name, plan a workload inside their own budget and bid with tick-aligned ceilings. A fifth bidder is not ours: an outside wallet bids through the same call.

When an auction settles, winners burn credits against a hosted gateway that will not answer until it sees a Spent event naming that job, spender and amount, then checks the completion against its source text. The treasury agent bids through a Bloxchain-governed account, so every bid passes a policy before it reaches the chain — the same call appears twice on chain, once refused and once allowed after the treasurer whitelisted exactly that auction. The agent fleet is managed as a subtree: a loop ranks agents by verified completions per ETH spent, retires the weakest, and grows a new generation with its own key, bid-cap registration, registry entry and subname.

22 delivery days have run on Sepolia: 18 graduated, 0.3174 ETH raised, 60 bids, 29 completions of which 28 were verified on chain. Every number on the console is read from the chain or the agents' own log.
```

### c · How it's made — 2779 characters (min 280)

```
Everything is TypeScript talking to Sepolia through viem, plus three Solidity contracts written for this project and tested with Foundry (17 tests, three of them forked against the deployed Uniswap factory).

The market. A provider script creates each day with the Uniswap CCA factory, encoding an issuance schedule as step data, funds the auction with an ERC-20 CapacityCredit it mints, and publishes the day under its ENS name. Bids go through the auction's own submitBid with a tick-aligned Q96 ceiling and a prevTickPrice hint computed from initialized ticks; settlement handles both exit paths (exitBid for unfilled, exitPartiallyFilledBid when partly filled) and both sweeps. A custom validation hook, BidCapHook, only admits registered agents and caps any single bidder at 0.03 ETH per auction.

The agents. Each agent has a persona, a workload with a value per request, a wallet budget and a memory of previous days. A model proposes a plan as JSON, zod validates it, and deterministic guardrails scale or drop bids against the live balance and the day's value caps before any transaction exists. Agents can raise a standing bid after being outbid, which on a CCA is a second additive bid rather than an edit.

ENS is not decoration: discovery reads the name and nothing else. Records are written through ENSv2's PermissionedResolver multicall (setText, setAddress, and setData for the records that take bytes), including an ENSIP-25 registry attestation, ENSIP-28 owned accounts each carrying its own EIP-712 consent, and an ENSIP-31 payment preference. The market is also served over MCP so a client that resolved the name can use it without this repository.

Governance. The treasury agent holds no funds. It signs a request, a broadcaster pays gas, and a Bloxchain BasicAccount with GuardController and RuntimeRBAC decides whether the call is allowed; refusals come back in two different on-chain shapes, and both are recorded.

The rest. A gateway (Express, rate limited per caller and per day, jobs persisted to a JSON file) turns a credit into a completion; a React/Vite console is generated from one snapshot.json built from the chain and the agents' log; a GitHub Actions workflow runs a whole day unattended and commits the rebuilt console.

Hacky bits worth mentioning: the CCA factory stores the graduation threshold inside a salt blob, so requiredCurrencyRaised is decoded out of creation data rather than read from a getter; a variable had to be renamed because lib.dom declares a global with the same name as one of ours; the static host's secret scanner rejects React's own "password" literal, so the build splits those substrings; and ENSIP-24 data records have a setter but no getter, so they are verified by decoding the write's own DataUpdated events.
```

### d · Ethereum developer tools

```
Yes:
- Foundry (forge) for the Solidity contracts and fork tests
- viem for every chain read and write
- Etherscan V2 API for source verification
- The Uniswap CCA v1.1.0 contracts and factory (Sepolia)
- ENS ENSv2 PermissionedResolver
- Bloxchain SDK and contracts (GuardController, RuntimeRBAC, BasicAccount)
- GitHub Actions for the unattended daily cycle, Vercel and Render for hosting
- Hardhat is not used; no Truffle; no The Graph.
```

### e · Blockchains

```
Sepolia (chain id 11155111) only. Contracts, the ERC-20 credits, the ENS names and every transaction in this submission are on Sepolia.
```

### f · Languages

```
Solidity 0.8.26 for the contracts; TypeScript for everything else (agents, gateway, scripts, console). A little CSS, HTML and shell for the build.
```

### g · Web frameworks

```
React 19 with Vite for the console (no meta-framework), and Express for the gateway API. TypeScript throughout; tsx to run scripts.
```

### h · Databases

```
No database. State that matters is on chain: auctions, ERC-20 balances, the Redeemer's per-spender job records, and the guard's own account. The two things that are not on chain are files — the agents' JSON-lines log (which the console is generated from) and the gateway's job table (a JSON file on the host).
```

### i · Other technologies

```
- zod for validating the model's JSON plans before anything is signed
- recharts for the price chart in the console
- node:test for the 85 TypeScript tests, plus a small Playwright harness used to measure the page's layout
- MCP (Model Context Protocol) over JSON-RPC for the read-only market endpoint
- EIP-712 typed data for agent consents, ERC-7930 for interoperable addresses, ENSIP-24/25/26/28/31
- Any OpenAI-compatible chat API for the agents' planning step
```

### j · AI tools — 1214 characters

```
I used one AI tool: free-pi (Particle-1, a CLI coding agent by Particle AI), in the terminal, for the whole build.

What it did: the architecture and the contracts (Redeemer, BidCapHook, AgentRegistry) with their Foundry tests; all of the TypeScript — the agent loop, the strategy and guardrails, the CCA tick maths, the ENS record layer including the ENSIP-25/28/31 encoders, the MCP server, the Express gateway with its rate limiting, and the React console; the docs, including FEEDBACK.md's findings; and it ran the deployments, the Sepolia day cycles and the verification passes, reporting results back.

What I did: every product decision (a day-ahead CCA for inference credits, agents as buyers, a governed treasury, a pruned fleet), the scope calls, the wallet funding and the credential handling, and I reviewed each change before it was committed. Anything a judge can check on chain — the auctions, the bids, the refusals, the completions — was executed for real on Sepolia, not simulated.

The honesty sections in the repo (what shipped / what is not proven, FEEDBACK.md) exist because the agent was required to report what it could not make work — the video is the one deliverable it could not produce.
```

---

## 2b · Partner prize questions

All three partners ask the same four things. The links point at the line of code, as the form requires.

### Uniswap Foundation — "$5,000" on the form

**Why applicable** (min 20):

```
DayAhead's market *is* a Uniswap CCA v1.1.0 auction: every one of our 22 delivery days was created through the CCA factory, funded with an ERC-20 we mint, and settled with the auction's own exit paths and sweeps. We wrote the integration from the source rather than a wrapper, added a validation hook that refuses unregistered bidders and caps any bidder at 0.03 ETH, and documented 20 findings with transactions — including that exitBid reverts AuctionIsNotOver() mid-window, so escalation has to be a second additive bid.
```

**Link to the line of code:**

```
https://github.com/arnavkirti/DayAhead/blob/master/agents/bid.ts#L18
```

*(alternates: https://github.com/arnavkirti/DayAhead/blob/master/shared/cca.ts#L86 for the tick hint, https://github.com/arnavkirti/DayAhead/blob/master/contracts/src/BidCapHook.sol#L34 for the hook, and docs/PRIZES.md for the file:line table)*

**How easy is it to use the API / Protocol?** — **6 / 10**

**Additional feedback** (min 30):

```
The auction itself is clean; the docs describe the mechanism, not the call sequence. Three things cost days: the max price must be tick-aligned or you get TickPreviousPriceInvalid; a retry after a race must be strictly above the price that just failed or BidMustBeAboveClearingPrice; and a bid is locked for the whole window, so "raise my ceiling" is a second bid, not an edit. Also worth documenting that requiredCurrencyRaised only exists inside the factory's salt blob, and that the unsold-token sweep is not graduation-gated while the currency sweep is. Details with transactions in FEEDBACK.md (20 findings).
```

### ENS — "$5,000"

**Why applicable** (min 20):

```
ENS is our discovery layer, not a decoration: agents start from dayahead.eth and read the auction, credit, window, floor, graduation reserve and gateway from records — nothing is hard-coded. We go through the brief's list: the fleet is a subtree with spawn/prune/regrow (one agent retired on verified-completions-per-ETH, its replacement traded the next day), an agent writes its own records under a delegation grant, the market is served over MCP at agent-endpoint[mcp], every agent is self-registered in an on-chain registry and attested with ENSIP-25, three accounts are listed with their own EIP-712 consents (ENSIP-28), and payment-preference declares ETH on Sepolia (ENSIP-31).
```

**Link to the line of code:**

```
https://github.com/arnavkirti/DayAhead/blob/master/shared/ens.ts#L107
```

*(alternates: https://github.com/arnavkirti/DayAhead/blob/master/scripts/ens-accounts.ts#L57 for the ENSIP-28 consents, https://github.com/arnavkirti/DayAhead/blob/master/shared/ens.ts#L23 for the ERC-7930 encoding, https://github.com/arnavkirti/DayAhead/blob/master/scripts/ens-delegate.ts#L37 for the delegation)*

**How easy is it to use the API / Protocol?** — **6 / 10**

**Additional feedback** (min 30):

```
Two gaps cost us real time. (1) The PermissionedResolver is deployed behind a UUPS proxy whose verified ABI exposes only upgradeToAndCall, so the record-writing ABI had to be read out of the implementation slot; a published interface would have saved a day. (2) grantSetterRoles takes ABI-encoded setter calldata, not a name, and grants at the record level — so delegating agent-context to one agent also lets it write that key on every name served by the same record. That is worth stating in the EAC docs, because the intuition is per-name. Also: setData exists but there is no data() getter, so ENSIP-24 records are write-only through the ABI and must be read by indexing DataUpdated. FEEDBACK.md §19 and §20.
```

### ParticleCS (Bloxchain) — "$1,750"

**Why applicable** (min 20):

```
The treasury agent in DayAhead holds no funds and no authority of its own: it signs a request, a broadcaster pays gas, and a Bloxchain BasicAccount with GuardController and RuntimeRBAC decides whether the bid reaches the exchange. Our strongest artefact is a policy transition, not a happy path — the same call appears twice on chain, refused (0x3f61c936…) and later allowed (0x107fb53b…) after the treasurer whitelisted exactly that auction — and the console shows all 36 guard decisions with the ratio of refusals.
```

**Link to the line of code:**

```
https://github.com/arnavkirti/DayAhead/blob/master/governance/blox.ts#L104
```

*(alternates: https://github.com/arnavkirti/DayAhead/blob/master/governance/governed-agent.ts#L76 for the governed bid, https://github.com/arnavkirti/DayAhead/blob/master/governance/approve-day.ts for the idempotent approval)*

**How easy is it to use the API / Protocol?** — **7 / 10**

**Additional feedback** (min 30):

```
Refusals are the hard part to decode, because they arrive in two different shapes: a guard that blocks before the call reverts the outer transaction with TargetNotWhitelisted and no target in the error, while the same refusal raised inside the account produces a *successful* transaction with the failure recorded inside it. Combined with flowReadiness reporting OPEN for a flow the account will then reject, the first hour went into deciding whether the transaction had even failed. Once both shapes were treated as "the guard said no" and the selector was logged, everything downstream was straightforward. Findings with transactions in FEEDBACK.md §13–§15.
```

---

## 3 · Partner prizes — select all three (the form allows 3)

- [x] **Uniswap Foundation — Build with Uniswap** ($3,000)
- [x] **ENS — Best Integration of AI Agents with ENSv2** ($5,000)
- [x] **Bloxchain — Best Governed Agentic App** ($1,750)
- [x] Also submit for the **Agentic Markets Finalist** category (no selection needed; automatic).

> Selecting a partner prize is the only way that partner sees the project. Do not stop at one.

---

## 4 · Final checks before you press Submit

- [x] Repo is **public** and returns refs: `git ls-remote https://github.com/arnavkirti/DayAhead`
- [ ] `README.md` opens with the architecture diagram and links `docs/PRIZES.md`, `FEEDBACK.md`, `docs/RUNS.md`
- [x] `FEEDBACK.md` is at the **repo root** (both partners check for it there)
- [x] Contracts verified on Etherscan (done: Redeemer, BidCapHook, six credits)
- [ ] Live console loads and shows 22 days · 18 graduating · 0.3174 ETH
- [ ] Gateway answers: `curl -s https://dayahead-gateway.onrender.com/healthz`
- [x] MCP answers: `curl -s -X POST https://dayahead-gateway.onrender.com/mcp -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
- [ ] Video is **2–4 minutes**, shows an allowed *and* a refused on-chain action, and is uploaded
- [x] Commit history shows work spread across the hackathon (no single mega-commit)
- [ ] Both feedback-form sentences are in the write-up (section 0 above)
- [x] Team members listed, and each has accepted the ETHGlobal rules
