# DayAhead — live judging handbook

Everything you need to run the demo and answer the room, checked against the repository as it stands at
`v1.0.0`. Nothing here is aspirational: every number is either on chain, in `web/public/snapshot.json`, or a
test in this repo. Where something is *not* proven, this document says so in the same breath.

**How to use it**

| Time you have | Read |
| --- | --- |
| 10 minutes before the call | §10 pre-flight + §13 the twelve facts |
| The night before | §1, §2, §3, §4, §10, §11 |
| A full hour | the whole thing, then run §10 twice out loud |

**Contents**

§1 the story at three lengths · §2 what the system is · §3 a day top to bottom · §4 one credit's life ·
§5 the guard · §6 ENS · §7 the fleet · §8 architecture file by file · §9 numbers to know cold ·
§10 the live demo and its fallbacks · §11 the Q&A bank · §12 landmines · §13 the twelve facts ·
§14 closing statement · §15 short slots · §16 appendix · §17 what this cannot promise

### Read this first: three things the repo says about itself that are wrong today

I ran `npm run doctor` and the model config against this checkout while writing this. Three findings, in
priority order, all fixable before you go on air:

1. ~~**The console footer names the wrong model.**~~ **Fixed in `79ed73d`**, deployed and verified in the live
   bundle: the footer now reads `Groq (openai/gpt-oss-120b)`, matching `LLM_MODEL`, `GATEWAY_MODEL`, `render.yaml`
   and `npm run doctor`. If the model is switched again, this line goes stale again — the durable fix is to render
   it from the snapshot rather than a string in the component.
2. **There is no live day.** `doctor` says `✗ current day — ended; agents will refuse to bid; open a new day`.
   Before any demo that runs an agent, open a day (`npm run provider:open-day`) and approve it
   (`npm run gov:approve-day`), or plan to demo only the history, governance and fleet panels.
3. **`dayahead.next` points at a fork day.** The resolver returns `demo.dayahead.eth → auction 0xf33a0A5d…` — a
   label the console deliberately filters out of the table. Repoint it (`npm run ens:next`) before you say
   "an agent reads tomorrow's day from the name", or the agent you demo will target the fork day.

Nothing else in this document depends on those three.

---

## 1. The story at three lengths

**15 seconds (if they say "tell us what it is")**

> "AI agents buy inference the way you buy a coffee — at the moment of use, at the spot price, and if they lose
> the race they get nothing. DayAhead sells tomorrow's capacity today, in a Uniswap Continuous Clearing Auction
> published under an ENS name, so an agent can plan tomorrow's budget instead of reacting to a rate limit at 2am."

**60 seconds (the default)**

> "A provider — me, in this demo — holds tomorrow's inference capacity. At 06:17 UTC each day a scheduled job
> opens a 121-block Uniswap continuous clearing auction for that capacity and publishes the terms as text
> records under `auto-YYYYMMDD.dayahead.eth`: the auction address, the credit token, the delivery window, the
> graduation reserve, the floor, the gateway.
>
> Four AI agents discover that day from the name alone — no config file, no hardcoded addresses — read the live
> market, ask an LLM what to pay, and then pass the answer through deterministic guardrails: a value cap, a price
> cap, a wallet budget. What survives becomes a bid. When they win they claim credits and spend them at a
> Redeemer contract against a job id, and my gateway answers with a real completion it then checks against the
> source text.
>
> One of those agents is special: the treasury agent holds no funds. It signs a request, a broadcaster pays the
> gas, and a Bloxchain account with per-function, per-target whitelists decides whether the call is allowed. I
> have the same account, the same function, mined twice — allowed once and rejected once."

**3 minutes (if you get the floor)**

Use §3 and §4 as the spine and keep the two memorable numbers in the front half: **0.2964 ETH raised across 21
delivery days** and **one account, one function, two opposite verdicts, both mined**.

---

## 2. What the system is, in one page

### Actors

| Actor | Who | Holds money? | What it does |
| --- | --- | --- | --- |
| Provider (you) | `0x1D714518c498246BA2e4f37805a3b4d8b98d9007` | yes | Opens the day, publishes the name, settles, sweeps proceeds, serves completions |
| Buyers | 4 fleet agents + 1 outside wallet | only their own bid deposits | Read the day from ENS, bid, claim, spend |
| Treasury agent | `0xd79f78Dff53094293ad0c9D738E799A81E86073C` | **no** | Signs a meta-request; cannot move anything itself |
| Bloxchain account | same address, `BasicAccount` + `GuardController` + `RuntimeRBAC` | holds the treasury's ETH | Approves or refuses the call before it is mined |
| Broadcaster | `0x1431Ce71De07eb01158b0881F6198618bBA2239b` | gas only | Relays the treasury's signed request so the agent needs no hot key |
| Gateway | `dayahead-gateway.onrender.com` | no | Prices days, decides for agents, serves completions, exposes MCP |

### Where the money goes

```
agent wallet ──deposit──▶ auction (CCA) ──cleared──▶ credits (ERC-20) + proceeds ──sweep──▶ provider
     ▲                        │
     └──refund (outbid)───────┘
                                  credits ──spend(credit, amount, jobId)──▶ Redeemer ──burn──▶ completion from gateway
```

The important asymmetry: **a bid is a real deposit**, and an outbid deposit comes back to the bidder's wallet,
down to the last wei. There is no credit line and no mock balance.

### The four transactions of a day

1. `openDay` — the provider creates the auction, funds it with the day's credit supply, mints the credit token,
   and writes the terms to ENS (auction, credit, window, reserve, floor, supply).
2. `submitBid` — each agent (and the outside wallet) bids a budget and a max price per credit. Two of them can
   also `exitBid` / `exitPartiallyFilledBid` while the auction is open.
3. `settle` — when the 121 blocks end, the auction is settled: `graduated` is true if the reserve was met, and
   the clearing price is fixed.
4. `sweep` — the provider sweeps raised currency and (if any) unsold credits. Both sweeps are idempotent;
   a second call is a no-op, not a revert.

---

## 3. A day, from top to bottom

| Moment | What happens | Where to look |
| --- | --- | --- |
| 06:17 UTC | `daily.yml` runs `scripts/day-cycle.ts`: opens the day, approves it in the guard, runs four agents, settles, sweeps | `.github/workflows/daily.yml` |
| +0 blocks | `provider:open-day` creates the CCA auction, mints supply, writes 6+ ENS records under the new label | `provider/open-day.ts` |
| +1 block | `gov:approve-day` whitelists that auction on the Bloxchain account — **idempotent**: it reads the whitelist first | `governance/approve-day.ts` |
| blocks 1–121 | Agents bid. `ladderBids` may place up to 3 rungs per agent; `escalate` may raise a rung that the clearing passed | `agents/bid.ts`, `agents/escalate.ts` |
| block 121 | Auction settles; `graduated` and the clearing price are final | console **market** panel |
| after | Agents claim credits, spend at the Redeemer with a job id, gateway serves a completion, coverage check verifies it | console **agents** panel |
| after | Provider sweeps: raised ETH out, unsold credits back | `provider/sweep.ts` |
| next morning | The console rebuilds `snapshot.json` from the log plus a chain read of every auction; the daily workflow commits it | `scripts/snapshot.ts` |

**A day that does not graduate is a first-class outcome, not an error.** On test-7, 0.01485 ETH was raised against
a 0.03 reserve: four bids, four refund transactions, 0.02395 ETH returned, unsold supply swept back. That row is
on the page with the word *refunded* beside it, because a market that only shows its wins is a brochure.

---

## 4. One credit's life

The demo's most concrete sentence. Five steps, five transactions:

1. **Bid** — 150 credits at 1.2e-5 with a 0.0018 ETH deposit (`submitBid`).
2. **Filled** — the auction clears under the max price; the bid is filled, partially or fully.
3. **Claim** — credits move from the auction to the agent's wallet (`CapacityCredit`, fractional to 18 dp).
4. **Spend** — `Redeemer.spend(credit, amount, jobId)` burns the credits and records `jobUsed(spender, jobId)`,
   so the same job id cannot be paid for twice.
5. **Completion** — the gateway answers using its model, then checks the answer against the source text
   (coverage check). Verified completions are reported as verified; the ones that fail are reported as
   **unverified**, and one of them is `""` on purpose in the ledger.

Why this matters to a judge: a credit is not a token that exists for its own sake. It is a **claim on work**, and
the console can show you where each one went — job id, amount, transaction, completion, verdict.

---

## 5. The guard: how the treasury agent is governed

This is the leg that wins or loses the Bloxchain track, so know it cold.

**The posture.** The treasury agent holds no ETH and no credits of its own. It produces an EIP-712 signature over
a meta-request. The broadcaster (`BROADCASTER_ROLE`) pays the gas. The call lands on the Bloxchain account,
whose `GuardController` checks a per-function, per-target whitelist before executing.

**Roles.** `BIDDER_AGENT` signs · `BROADCASTER_ROLE` relays · owner administers. Nobody holds two of those.

**The whitelist is the authority.** `dayahead.policy.*` records on the ENS name publish a readable copy of it
(`dayahead.policy.account`, `.bid`, `.spend`, `.updated`), refreshed by the treasurer's daily approval — but the
account's own state is what decides. If the two disagree, the account is right, and the page says so.

**The two verdicts, both mined:**

| Verdict | Target | Result |
| --- | --- | --- |
| ALLOWED | `auto-20261205`, an auction the treasurer approved | mined, status 1 — a governed bid that then went on to claim, spend and receive a completion |
| REJECTED | `0xa4abb830…bF4D`, never whitelisted | mined, status 0 — `TargetNotWhitelisted(0x1fe7e0ac)` |

That pair is the whole argument of the track: **the policy is not a document, it is a transaction that either
executes or reverts.** And the rejection was not staged for the camera — it happened because the account refused
a spend during a real run, and the run recorded the selector.

**The honest limit.** When the flow was first wired, `flowReadiness` reported *both flows open* while the
whitelist held a stale redeemer address. The readiness check was answering a different question from the one the
guard asks. That cost a reverted spend. The fix was to read the account directly instead of trusting readiness,
and that story is on the page under limits, in `FEEDBACK.md` §13, and in the video.

---

## 6. ENS: the name is the configuration

If a judge asks one thing about ENS, it is "is this a record dump or does it actually drive the system". Answer
with the run order, not the schema.

**What an agent needs to participate: a name and an RPC.** `scripts/check-ens.ts` reads the day back:

```bash
npm run check-ens            # prints the root, every subname, and the records each one carries
```

**The records a day carries** (written by `provider/open-day.ts` via one `multicall` on the resolver):

| Key | Value | Why it exists |
| --- | --- | --- |
| `dayahead.auction` | auction address | so a bidder does not need a factory event or a config |
| `dayahead.credit` | credit token address | so a bidder can claim before the auction is settled |
| `dayahead.window` | `<unix start>-<unix end>` | the delivery window, so "tomorrow" is enforceable |
| `dayahead.reserve` | graduation threshold | the terms the day was opened under |
| `dayahead.floor` | floor price | ditto |
| `dayahead.supply` | credits minted | ditto |
| `dayahead.hook` | `BidCapHook` address | the anti-hoarding rule is discoverable, not folklore |
| `dayahead.status.<label>` | open / graduated / refunded | readable state without an indexer |

**On the root name (`dayahead.eth`)** there is also `dayahead.gateway`, `dayahead.redeemer`, `dayahead.next`,
`dayahead.agents` (the live roll), `dayahead.registry`, and the `dayahead.policy.*` set. `url` and `description`
are set too, so the ENS app renders something real.

**The four ENSIPs, and what each one bought:**

| ENSIP | What you did | How to prove it live |
| --- | --- | --- |
| **25** (agent registration) | `AgentRegistry` at `0xBDd6…B12E`; each agent self-registered (ids 1–4), and its own name carries `agent-registration[<ERC-7930>][<id>] = "1"` | `npm run registry -- check` |
| **26** (agent endpoints) | `agent-endpoint[mcp]` + a richer `agent-context` on the root and all four agents | `curl -X POST https://dayahead-gateway.onrender.com/mcp -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'` |
| **28** (owned accounts) | `accounts[11155111]` with three EIP-712 consents that verify, plus `accounts-chains` | `npm run ens:accounts -- check` |
| **31** (payment preference) | `payment-preference = 0x0001000003aa36a700` — native ETH on Sepolia, ERC-7930 encoded | same command |

**Two answers you must have ready:**

- *"Why not a config file?"* — Because then the market is a repository. With the name, a client that has never
  seen this code can price a day: that is what the `/mcp` endpoint returns, and it is why the endpoint is on the
  name rather than in the docs.
- *"Is the delegation per name or per record?"* — **Per record**, and I found that by trying to overreach.
  `research-2` was granted a setter role and could write its neighbour's record. I published the finding
  (`FEEDBACK.md` §20), restored the neighbour's record, and the console states the granularity instead of
  implying finer control than exists.

---

## 7. The fleet: agents as a subtree, not a list

Four live agents, one retired one, and a rule that decided it.

| Agent | Role | Wallet cap | Registry id | Status |
| --- | --- | --- | --- | --- |
| `batch` | archive batch job | 0.012 ETH | #1 | live, gen 1 |
| `monitor` | alert watcher (in-window deadline) | 0.008 ETH | #2 | live, gen 1 |
| `research-2` | newsletter desk | 0.02 ETH | #3 | live, **gen 2** |
| `treasury` | governed treasury | 0.002 ETH | #4 | live, gen 1 |
| `research` | newsletter desk, first generation | — | — | **pruned**, name kept for audit |

**The ranking function** (`shared/fleet.ts`, pure and unit-tested): verified completions per ETH spent, with a
0.005 ETH smoothing constant so an agent that has spent almost nothing cannot top the table on one lucky day. An
agent is only pruned if it is *strictly below the median*, has run at least 2 days, and the fleet is at least 3
strong — so a small fleet cannot eat itself.

**The retirement that happened:** `research` scored 57.4 against a best of 446.5 — 8 verified completions for
0.134 ETH, with 24 frictions logged. It was pruned on evidence (`0x069c5d9f…`), its name kept and marked
`agent-status: pruned`, and `research-2` was spawned with **its own key, wallet, hook registration, registry
entry and subname**. It then bid, graduated and redeemed the next day.

**Two bugs the loop found by running:**

1. The first `fleet:cycle` **regrew the pruned name as itself** — a stale taken-list read after the prune. Fixed
   twice over: the retired label is passed into the taken-list, and `fleet-spawn` refuses any name that already
   resolves to an address.
2. A spawned agent **could not bid at all** — `NotRegisteredAgent(0x5d73cdc5)` — because it had not been
   registered with the `BidCapHook`. Spawn now registers with the hook *and* the registry before it can trade.

Say this out loud if you get the chance: the loop is not a diagram, it retired a real agent and then broke, and
the two bugs are the reason the guard rails around it exist.

---

## 8. Architecture, file by file

| Path | Responsibility | One sentence for the demo |
| --- | --- | --- |
| `provider/open-day.ts` | create the auction, mint supply, write the name | "this is a day being born" |
| `provider/sweep.ts` | settle + sweep, idempotent | "the provider takes its proceeds and nothing else" |
| `provider/app.ts` | the gateway: jobs, decide, day, tx decode, MCP, rate limits | "the part agents actually call" |
| `provider/mcp.ts` | JSON-RPC MCP over `POST /mcp`, three read-only tools | "a client that has never seen this repo can price a day" |
| `agents/run.ts` | one agent's day: read name → decide → bid → claim → spend | "no addresses are hardcoded here" |
| `agents/strategy.ts` | the LLM prompt + the guardrails that edit its answer | "the model proposes, the code decides" |
| `agents/bid.ts` | `submitBid`, ticks, exit paths | "one entry point for every bidder" |
| `agents/escalate.ts` | raise a rung when the clearing passes it | "escalation is additive; exit-and-rebid reverts mid-window" |
| `agents/redeem.ts` | claim + spend + completion check | "a credit is a claim on real work" |
| `governance/*.ts` | mint, configure, approve-day, publish-policy, govern an agent | "the leash" |
| `shared/ens.ts` | every record key + reads/writes | "the schema" |
| `shared/fleet.ts` | pure ranking/pruning logic + tests | "the loop's brain, unit-tested" |
| `shared/credits.ts` | `affordableCredits`, `GAS_RESERVE` | "never bid the gas you need to finish" |
| `contracts/src/CapacityCredit.sol` | ERC-20 credit with a delivery window | "the thing you win" |
| `contracts/src/Redeemer.sol` | `spend(credit, amount, jobId)`, `jobUsed` | "the thing you spend it on" |
| `contracts/src/BidCapHook.sol` | `validate` + `setAgent`, 0.03 ETH cap | "anti-hoarding, enforced by the auction" |
| `contracts/src/AgentRegistry.sol` | `register`, `getAgent`, `registrationKey` | "ENSIP-25 on chain" |
| `scripts/day-cycle.ts` | the whole day in one command | "this is what runs at 06:17" |
| `scripts/snapshot.ts` | build the console from the log + a chain read | "the page is generated, not written" |
| `scripts/snapshot.ts` (filter) | fork days are excluded by `/^demo/` | "every row is a real auction" |

---

## 9. Numbers you must know cold

| Fact | Value | Where it comes from |
| --- | --- | --- |
| Delivery days | **21** | `snapshot.json → totals.days` |
| Days that graduated | **17** | `totals.graduatedDays` |
| ETH raised / refunded | **0.29637 / 0.13580** | `totals.raisedEth` / `refundedEth` |
| Bids | **57** | `totals.bids` |
| Completions | **29, of which 28 verified** | `totals.completions` / `verifiedCompletions` |
| Guard decisions | **37: 20 allowed, 16 refused, 1 policy change** | console governance panel |
| Fleet scores | treasury 446.5 · monitor 128.9 · batch 102.6 · research-2 69.0 · research (pruned) 57.4 | console fleet panel |
| Bid cap | **0.03 ETH per bidder per auction** | `BidCapHook` |
| Auction length | **121 blocks** | CCA config |
| Tests | **85 TypeScript + 17 Solidity** | `npm test`, `forge test` |
| Contracts verified | Redeemer, BidCapHook, AgentRegistry (checked against the Etherscan V2 API) | — |
| Runtime | 3:35 video; `npm run demo` about 6 minutes | — |

**The one number to repeat:** *21 delivery days, 0.2964 ETH raised, 29 completions and 28 of them verified —
and the 29th is on the page as unverified.*

---

## 10. The live demo

Target: **8 minutes of demo, 2 minutes of buffer.** Three acts, each one ends on a number you can point at.
Never demo a thing you cannot fall back from.

### 10.1 Pre-flight

**The night before**

- [ ] `npm run doctor` — proves the wallets, the RPC, the ENS resolver and the gateway all answer.
- [ ] `npm run web:snapshot` and open `dist-web` once, so you know the page renders on this machine.
- [ ] Warm the gateway 5 minutes before you go on, and keep the tab open: `curl https://dayahead-gateway.onrender.com/healthz`.
- [ ] Run the demo once end to end out loud, with a stopwatch. Not in your head.

**T-10 minutes**

- [ ] Two browser windows, five tabs, in this order:
  1. `https://dayahead.vercel.app/#history` — the table
  2. `…/#market` — a day, already selected
  3. `…/#governance` — the two verdicts
  4. `…/#fleet` — the graph
  5. `…/#agents` — cards + run-one + buyers we do not run
- [ ] One terminal, font size **18**, dark theme, prompt short, history cleared (`clear`), in the repo root.
- [ ] Zoom the browser to **90 %** so a whole section fits without scrolling (the console is dense).
- [ ] Close Slack, mail, notifications. Do Not Disturb on. If you must have a clock, use one that is not the menu bar.

**T-0**

- Say one sentence, then click. Never open with "can you see my screen" for more than a breath.

### 10.2 Act 1 — the market is real (3 min)

**Screen: `#history`.**

> "Every row on this page is a real auction on Sepolia — not a fork, not a fixture. Twenty-one delivery days.
> What was raised, what cleared, how many bids, and how much came back to bidders who were outbid."

- Point at **0.2964 raised** and **0.1358 returned**. Then at `auto-20261207` → *refunded*.
- Click one graduated row. Say: *"this row opens the transaction that settled it"*. Let them see Etherscan.
- Click back. Land on: `test-7` — *"this one did not reach its reserve. Four bids, four refunds, 0.02395 ETH
  back to the bidders. A market that only shows its wins is a brochure."*

**Time check.** If you are past 3:00 here, skip Act 3's registry check, not Act 2.

### 10.3 Act 2 — the agents, and the leash (3 min)

**Screen: `#agents`** (cards visible)

> "Four agents. Each has a persona, a workload with a value per request, a wallet cap. An LLM proposes the bid;
> deterministic guardrails decide what is actually sent — a value cap, a price cap, a budget. This is what they
> said, in their own words."

- Read **one** card's quoted rationale aloud (pick treasury or monitor). One, not four.
- Scroll to **run one yourself**. Say: *"this is the hosted gateway. I can pick an agent and it will decide
  against the live market right now — it stops before signing, so you are watching the thinking, not a transfer."*
  If the gateway is warm, press it. If it is cold, the page says "waking the gateway — attempt 1 of 3" and you
  narrate that honestly: *"free tier; it sleeps; the page tells you instead of hanging."*
- Scroll to **buyers we do not run**.

> "Every other bid on this page comes from an agent with a profile and a model. This one does not. A wallet
> generated for the purpose, funded, registered with the same bid-cap hook, reading the day from the name: a
> hundred credits at the clearing price. It filled — and never came back for the goods. That wallet holds zero
> credits and the auction is still holding thirty-six. The market keeps them, because that is what a market does."

**Screen: `#governance`.**

> "The treasury agent holds no funds of its own. It signs a request, a broadcaster pays gas, and this account
> decides whether the call is allowed. Same account, same function, twice: approved auction — allowed. Unapproved
> target — rejected, mined, reverted, with the reason recorded. Thirty-seven decisions, and the log says which."

- Point at the two verdict hashes. **This is the beat that wins or loses the Bloxchain track — give it 45 seconds
  and do not rush it.**

**Screen: `#fleet`.**

> "The agents are a subtree of the name. Each one is a subname, an address, a generation. When one underperformed
> — eight completions for 0.134 ETH — the loop retired it on evidence, kept the name for audit, crossed it out,
> and grew `research-2` with its own key, its own hook registration and its own registry entry. Four live agents,
> one retired at 69 against a best of 446."

### 10.4 Act 3 — the name, and the machine that runs it (2 min)

**Terminal.**

```bash
npm run doctor
```

> "One command, and it tells you whether the market is alive: the wallets, the RPC, the resolver, the gateway,
> the model — and this line is the one that matters: the day resolves from the name to an auction address. No
> address in this project is written in a file."

```bash
npm run check-ens
```

> "And these are the records on the root name — the gateway, the redeemer, the live agent roll, the description.
> The day's own records — auction, credit, window, reserve, floor, supply — are what the console's market panel
> is reading when I pick a day."

**Do not** try a raw `cast call … "text(bytes32,string)"` on the resolver during the demo: the ENSv2
`PermissionedResolver` does not expose that getter and it reverts for every key, including ones that exist
(`FEEDBACK.md` §19). Read through viem (`getEnsText`) or through the repo's own scripts, which is what the page
does.

Then, with the gateway warm:

```bash
curl -s -X POST https://dayahead-gateway.onrender.com/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> "The same name serves the market over MCP. Three read-only tools — price a day, read a day, learn how to pay.
> Read-only on purpose: an endpoint that spends money for whoever calls it is a bug waiting to be found."

Then, **only if there is time**:

```bash
npm run registry -- check
```

> "Four agents, four registry ids, four attestations that resolve from the name to the chain."

Close on the console's **`#history` → learnings** card, or on the video's end card if you are screen-sharing a
recording instead.

### 10.5 Fallbacks

| Failure | Do this, say this |
| --- | --- |
| Gateway cold / 500 | Narrate the wake-up ("attempt 1 of 3"), then skip to buyers panel. Never wait silently. |
| Vercel tab blank | Reload once. If still blank, switch to the recording and say "here is the same section recorded" — the video is your fallback for the whole demo. |
| RPC throttled (`eth_getLogs` range limits) | Say it: "Alchemy's free tier refuses log ranges over ten blocks; the console reads per-auction state instead, which is why it still works." |
| ENS read slow | Say: "the resolver is on Sepolia; the read retries three times rather than publishing a guess." |
| `npm run demo` hangs | Do not debug live. Say "it forks Sepolia and funds its own wallets; on this network it needs a clean RPC", and go back to the console. |
| A judge asks you to do something not in this list | Do not improvise a command. Say "that's `X`, and I'd rather show you the recorded run than type a command I haven't tested on this network." |

### 10.6 Never do this on camera

- Never type a private key, never open `.env`.
- Never claim a number you cannot click to.
- Never say "it should work" — say "it works, or it doesn't, and here is the log".
- Never apologise for the free-tier cold start twice. Once, plainly, then move.

---

## 11. The Q&A bank

Short answers first, evidence second. If you do not know, §11.11 has the script.

### 11.1 Product and market

**Q: Why day-ahead at all? Spot markets exist.**
> Because agents cannot plan against a price they see only when they need the work. A rate limit at 2am is an
> outage; a contract for tomorrow's capacity is a budget line. Day-ahead is how every commodity with a delivery
> window works, and inference now has a delivery window: the day.

**Q: Who is the buyer in the real world?**
> Any service whose cost per request is known and whose volume is predictable — an alerting agent with a
> deadline, a nightly batch summariser. Today that is me, four times over, because I am the only tenant. That is
> the honest limit of this project.

**Q: Who is the seller?**
> A provider with capacity it has already paid for and cannot store. Inference is the one commodity where unsold
> inventory disappears at midnight.

**Q: Why credits and not just prepay for tokens?**
> Because a credit is a claim on *work*, not on a meter. It carries a delivery window, it burns at the Redeemer
> against a job id, and the completion is checked against its source. A token that only measures usage would not
> need a market.

**Q: What stops this being a spreadsheet?**
> The auction is a Uniswap CCA with real deposits, the terms are published before the bids, and every figure on
> the page is a chain read. A spreadsheet cannot revert.

### 11.2 Uniswap / CCA

**Q: Why a continuous clearing auction and not a Dutch auction or a batch?**
> Continuous clearing is the right shape for a commodity with many small buyers: everyone pays the same clearing
> price, the price moves block by block, and an outbid bidder can leave with its deposit. A Dutch auction gives
> you one winner at one price; a sealed batch hides the price until it is too late to react.

**Q: What did you actually learn about CCA that is not in the docs?**
> Twenty findings in `FEEDBACK.md`, each with the call that disagreed with the documentation. The three that
> mattered: a bid cannot be withdrawn while the auction is open (`AuctionIsNotOver`, `0x00175ba8`) so escalation
> must be **additive** — a new rung rather than exit-and-rebid; `remainingSupply()` is not a getter on v1.1.0; and
> a guard refusal has two different on-chain shapes, of which the docs describe one.

**Q: How does the clearing price work in one sentence?**
> Each block, the auction finds the price at which cumulative demand meets supply; every filled bid pays that
> price, which is why a bid is a budget and a max price, not a single number.

**Q: What happens to a partial fill?**
> It stays filled to the price; the unfilled remainder is claimable as currency through
> `exitPartiallyFilledBid`, and I exercise both exit paths in the runs.

**Q: Fees and gas?**
> Not counted in any figure on the page, and the page says so. Gas is paid by the broadcaster for the treasury
> leg, and by each agent for its own bids.

**Q: Why 121 blocks?**
> Short enough that a day opens and settles inside one cron window, long enough that a bidder who is one block
> late is not locked out of the outcome it can still see forming.

**Q: Could a whale grief the auction?**
> `BidCapHook` caps any single bidder at 0.03 ETH per auction and refuses unregistered bidders —
> `NotRegisteredAgent(0x5d73cdc5)`. It is a blunt instrument, and I say so: it is a cap, not Sybil resistance.

### 11.3 ENS

**Q: Why is ENS load-bearing rather than decorative?**
> Delete the name and four programs stop working: the agents, the console, the treasurer's daily approval and the
> MCP endpoint. The day's auction address is not in any file in this repository.

**Q: Which ENSIPs, and why those?**
> 25 (name ↔ registry entry), 26 (where to reach the agent), 28 (which accounts the name controls, with consent
> proofs), 31 (what it will be paid in). Each one implements a spec I had to read byte by byte; there are
> byte-exact tests against the specs' own worked examples.

**Q: Why an ENSv2 permissioned resolver?**
> Because the write path is permissioned and auditable, which is what a provider publishing auction terms wants.
> Two frictions came out of it: it needs `setData` for data records rather than `setText`, and
> `PermissionedResolver` does not expose its setter ABI — so `grantSetterRoles` takes encoded calldata, not a name.

**Q: Delegation: per name or per record?**
> Per **record**. I granted a setter role and found that `research-2` could write its neighbour's record. I
> published that (`FEEDBACK.md` §20), restored the record, and the console states the granularity rather than
> implying finer control than exists.

**Q: Is any of this on mainnet?**
> Not yet, and that is a real gap: identity on mainnet, money on Sepolia is the natural split, and I have not
> shipped the mainnet half.

**Q: What if ENS is unavailable?**
> Reads retry three times and then report *unknown* rather than publishing a guess — the attestation path can
> return `null`, and does, instead of inventing a verdict. Writes are on chain, so an outage delays a day rather
> than corrupting one.

### 11.4 Bloxchain and governance

**Q: What does the account actually enforce that a multisig would not?**
> A multisig decides *who signed*. This decides *what may be called, on which target, by which role* — per
> function. The treasury agent can call `submitBid` on an auction the treasurer whitelisted, and nothing else. The
> refusal is a revert at the account, not a policy document.

**Q: Why does the agent not just hold its own key?**
> Because then the policy is advisory. Here the agent's signature is necessary but not sufficient: it needs the
> broadcaster's gas and the account's permission.

**Q: Who can change the policy?**
> The owner sets roles and whitelists; the treasurer's daily approval adds exactly one auction and is idempotent
> — it reads the whitelist before adding. What it cannot do is grant a role it does not hold.

**Q: What is the failure mode you hit?**
> `flowReadiness` reported both flows open while the whitelist held a stale redeemer. The readiness check answers
> a different question than the guard asks. It cost a reverted spend. The fix: read the account directly, and
> publish the policy records as a readable copy, never as the authority.

**Q: Upgradeability / who holds the keys?**
> For a hackathon, I hold the owner key and I say so. In production the owner is the thing you put behind a
> timelock, and the whitelist is what makes that survivable.

### 11.5 The agents and the AI

**Q: How deterministic is the LLM part?**
> The model proposes; the code disposes. Every bid passes three guardrails that can only *reduce* exposure: value
> cap (never pay more per request than the work is worth), price cap (`price × credits ≤ budget`), wallet budget
> (`affordableCredits` with a gas reserve). A proposal that breaks one is scaled down or skipped, and the log says
> which.

**Q: What if the model hallucinates a price?**
> Then it gets clamped, or the bid is skipped. There is a test for it: `agents/strategy.test.ts` feeds impossible
> proposals and asserts the guardrail message and the scaled amount.

**Q: Prompt injection through the market data?**
> The market data is numeric and the only free text that reaches the prompt is our own profiles and source
> documents. The output is parsed with zod, so anything that is not a well-formed bid does not survive.

**Q: Which model, and why?**
> `openai/gpt-oss-120b` served by Groq, through an OpenAI-compatible endpoint — fast enough to decide inside a
> block window, cheap enough to call four times a day per agent, and swappable in one env var because the
> interface is a base URL. `GATEWAY_MODEL` and `LLM_MODEL` are the two variables; `provider/gateway.ts` points
> one at the other so a single-process demo cannot get them out of sync. **The footer names this model as of `79ed73d`.**

**Q: Did the LLM ever lose you money?**
> It lost *efficiency*, not money: `FEEDBACK.md` §4–§9 are six consecutive days of one agent contradicting itself
> about the floor, the value cap and its own affordability maths. Every one of those was clamped by a guardrail
> — which is the point of the guardrails existing.

### 11.6 Economics

**Q: Unit economics — does anyone make money?**
> At these numbers, no, and I will not pretend otherwise: 0.2964 ETH total across 21 days is a testnet scale. The
> claim is structural, not financial: the clearing price is discovered, the refunds are exact, and the provider's
> revenue is the cleared amount rather than a guess.

**Q: Why a 0.03 ETH cap?**
> It is the anti-hoarding rule: no single bidder can take a whole day by outbidding everyone once. It also
> bounds the damage a buggy agent can do to a day, which is the less flattering half of the reason.

**Q: What did the treasury agent's tiny 0.002 ETH cap teach you?**
> That governance costs size. A governed bidder moves slowly and small; that is a feature for a treasury and a
> problem for a latency-sensitive buyer.

### 11.7 Security

**Q: What stops the same job being paid twice?**
> `jobUsed(spender, jobId)` on the Redeemer, set at spend time. One job id, one burn, per spender.

**Q: Reentrancy on the Redeemer?**
> It burns before it records and it holds no ETH; the credit token is ours and has no hooks. The contracts are
> 60–90 lines each precisely so they are reviewable in the time it takes to read them.

**Q: What does an attacker do to this?**
> The interesting attack is not on the contracts, it is on the decision: starve an agent of price information and
> let it overpay, or spam the gateway to make it slow. That is why the gateway rate-limits per spender, the
> guardrails cap what any single bid can do, and the MCP surface is read-only.

**Q: Keys in CI?**
> Hot Sepolia keys in GitHub Secrets, deliberately, so the daily cycle can run unattended. That is a demo choice
> and it is written down as one.

### 11.8 Scale and the honest gaps

**Q: What breaks at 100 providers?**
> The console's chain reads, first — it reads every auction individually because the free RPC refuses wide log
> ranges. Then the whitelist ritual: one approval per day does not survive hundreds of days; that becomes a
> policy over a range, not a list.

**Q: What is mocked or simplified?**
> One provider, Sepolia only, ETH only. Completion verification is coverage against the source text rather than a
> second model. The "outside buyer" is a wallet I generated — the panel says so in those words.

**Q: Your fleet and your buyers are all you. Does that matter?**
> It matters, and it is the first thing I would fix with more time: a second independent bidder is the difference
> between a market and a rehearsal. What I can show is that the mechanism does not care who bids — the outside
> wallet registered with the same hook and bid through the same function as the agents.

**Q: What did you cut?**
> A mainnet ENS name, a second governed account for a multi-actor policy, and an MCP demo by a client that is not
> ours. Each is a day of work, not a rewrite.

### 11.9 Curveballs

**Q: Show me the log for a decision that was refused.**
> Console `#governance` → the REJECTED card → the Etherscan hash → status 0 and `TargetNotWhitelisted(0x1fe7e0ac)`.
> Or `agents/log.jsonl`, one line per decision with the guardrail that fired.

**Q: How long did this take?**
> Answer honestly: the CCA integration and its twenty findings took the first half; the governance leg and the
> daily cycle took the second; the honesty sections are what remained after every run.

**Q: What is the most impressive thing here, in your view?**
> That a scheduled job at 06:17 opens a market, four agents price it from a name, one of them can only act with
> permission, and the page rebuilds itself from the log — with nobody at the keyboard. The second most impressive
> thing is how many times it broke, and that every break is on the page.

**Q: What would you do with a week?**
> A mainnet ENS name, a real second bidder, and a client-side MCP consumer to prove discovery. Then load: two
> providers, USDC as a second asset, and a policy that scales past a hand-curated whitelist.

### 11.10 Numbers drill

If they push on a figure, the answer shape is: **the number, then the file that produces it.**

- "0.2964 ETH — `snapshot.json`, built by `scripts/snapshot.ts` from the log plus a chain read."
- "37 guard decisions — the governance panel, from `shared/guardlog.ts`."
- "85 tests — `npm test`; 17 Solidity — `forge test`."
- "Verified contracts — checked through the Etherscan V2 API, not a page that renders 'Verified' in JavaScript."

### 11.11 When you do not know

> "I don't know that off the top of my head. What I can tell you is how I'd find out — it's either in
> `FEEDBACK.md` or it's a chain read, and I'd rather show you the read than guess."

Never invent a number, a selector or a spec detail. The credibility of this project is that the failures are
published; one invented figure undoes all of it.

---

## 12. Landmines: say the honest version

Judges at this level probe. Each of these is a place where the tempting sentence is false and the true one is
still good.

| Don't say | Say |
| --- | --- |
| "A market for AI compute." | "A day-ahead market for one provider's inference capacity, with four agents buying it." |
| "Thousands of bids." | "57 bids across 21 days, 57 on chain." |
| "Fully decentralized." | "The auction and the guard are on chain; the provider, the gateway and the model are not." |
| "Production ready." | "Proven end to end on Sepolia, with the limits written on the page." |
| "Real buyers." | "Four agents I wrote, and one outside wallet I generated to prove a stranger can participate." |
| "The AI does the trading." | "The AI proposes; deterministic guardrails decide what is sent." |
| "ENS integration." | "ENS is the discovery layer: no address in this repo is hardcoded for a day." |
| "We solved MEV." | "We capped the damage one bidder can do per auction; that is not MEV resistance." |
| "Verification proves the completion is correct." | "Coverage proves the answer is grounded in the source text; it is not a second model's judgment." |
| "The fleet optimises itself." | "The fleet is ranked by verified completions per ETH and pruned on a published rule; a human still owns the policy." |

---

## 13. The twelve facts to have in your mouth

1. **21 delivery days, 17 graduated, 0.2964 ETH raised, 0.1358 returned.**
2. **57 bids, 29 completions, 28 verified — and the unverified one is on the page.**
3. **121-block auction, tick-exact, both exit paths exercised.**
4. **The day is a set of ENS records; no auction address is hardcoded.**
5. **Four ENSIPs: 25, 26, 28, 31 — with byte-exact tests.**
6. **`BidCapHook` caps a bidder at 0.03 ETH and refuses unregistered bidders.**
7. **The treasury agent holds no funds; a broadcaster pays gas; the account decides.**
8. **Same account, same function: one ALLOWED, one REJECTED `0x1fe7e0ac`, both mined.**
9. **37 guard decisions: 20 allowed, 16 refused, 1 policy change.**
10. **A fleet that retired an agent on evidence (8 verified for 0.134 ETH) and grew its successor with its own key and registry id.**
11. **A scheduled job at 06:17 UTC runs the whole day with nobody at the keyboard, and commits the page from the log.**
12. **85 TypeScript tests, 17 Solidity tests, three contracts verified against the Etherscan V2 API.**

---

## 14. Closing statement (20 seconds, memorise it)

> "Inference capacity is the first commodity that expires at midnight. DayAhead sells it the afternoon before, in
> an auction published under a name, to agents that have to justify every bid to a deterministic guardrail — and
> one of those agents cannot spend a wei without a treasurer's permission that is enforced in a transaction. The
> page you are looking at is built from the log of all of it, including the days it lost and the places it broke."

---

## 15. If the slot is shorter than you planned

**5 minutes:** `#history` (one graduated row, one refunded row) → `#governance` (the two verdicts) → `#fleet` (the
pruned name) → `check-ens`. Skip the gateway call and the agents cards.

**2 minutes, the killer version:** `#governance` first, then the outside buyer, then one sentence:

> "One account, one function, mined twice — allowed and refused. A stranger who bid through the same door and
> never came back for the goods. And a page that shows both, because a market that only shows its wins is a
> brochure."

---

## 16. Appendix

### Addresses (Sepolia)

| What | Address |
| --- | --- |
| Provider / auctioneer | `0x1D714518c498246BA2e4f37805a3b4d8b98d9007` |
| Owner (roles, whitelists) | `0x120b41FE7B8be3e708595b837076e4819b90F9eB` |
| Broadcaster (pays gas) | `0x1431Ce71De07eb01158b0881F6198618bBA2239b` |
| Governed account (Bloxchain) | `0xd79f78Dff53094293ad0c9D738E799A81E86073C` |
| Redeemer | `0xeb2120ae2BF34ae49aF52452FAe8989f015627eb` |
| BidCapHook (0.03 ETH) | `0x0b449041E55309b2819953e2E57Ed2b1c2125b71` |
| AgentRegistry (ENSIP-25) | `0xBDd6d6b145dcF01A473219364a1cc733fB45B12E` |
| research-2 / batch / monitor | `0x0C0c16b89874A2c7c2ef4cc585B58Ac9dA5ea0B1` / `0xbE73855F65DaD63F4306aAA824bA25bd7E2B0417` / `0xb67D6Ae45134C8A7b2ba4d8aFe8A4e289bdCC7fD` |
| Outside buyer | `0x5089d77452F33c6BCa4a404b20876ea528731A76` |
| ENS resolver (UUPS) | `0xE70F44a0409797058e9186E2dd7d32d02dEcab03` |

### Selectors worth knowing

| Revert | Selector | When it fires |
| --- | --- | --- |
| `AuctionIsNotOver` | `0x00175ba8` | exiting a bid mid-window — the reason escalation is additive |
| `TargetNotWhitelisted` | `0x1fe7e0ac` | the guard refusing an unapproved target |
| `NotRegisteredAgent` | `0x5d73cdc5` | an unregistered bidder hitting `BidCapHook` |
| `BidMustBeAboveClearingPrice` | `0x5f259e52` | a bid under the current clearing |
| `TickPreviousPriceInvalid` | `0xa16c4535` | a tick that is not the previous one |

### Commands you may be asked to run

```bash
npm run doctor                 # is everything alive: wallets, RPC, resolver, gateway
npm run check-ens              # every record, read back from the name
npm run registry -- check      # ENSIP-25 attestations
npm run ens:accounts -- check  # ENSIP-28 consents + ENSIP-31 payment preference
npm run gov:check              # the guard's whitelists, read from the account
npm run demo                   # the whole market on a fork, no keys, ~6 min
npm run fleet:cycle -- --dry   # rank, decide who to prune, print it
npm run web:snapshot           # rebuild the console from the log + a chain read
```

### If someone asks you to read a record directly

`cast call <resolver> "text(bytes32,string)(string)" $(cast namehash 2026….dayahead.eth) "dayahead.auction"`
**reverts with empty data for every key, existing or not** — the ENSv2 `PermissionedResolver` does not expose a
text getter (the repo reads through viem's `getEnsText`, which resolves the name's resolver itself). The honest
answer if a judge reaches for `cast`: "the resolver doesn't expose the classic getter — reads go through the
name's resolver lookup, which is what viem's `getEnsText` does and what the console uses. That's finding 19 in
`FEEDBACK.md`."

### The five files a judge will open

`README.md` (what it is) · `JUDGES.md` (five clicks) · `docs/RUNS.md` (what actually ran, including failures) ·
`FEEDBACK.md` (twenty integration findings with selectors) · `docs/ENS-SCHEMA.md` (every record, key by key).

---

## 17. What this document cannot promise

- **I have not seen your video.** Its state is unknown to me beyond the title and the fact that it is published;
  if the room has watched it, expect questions about what it shows rather than what the repo shows.
- **Timings in §10 are mine, not measured from your screen share.** Rehearse once and adjust the cut points.
- **Any number above can drift.** If a day has run since, re-read `web/public/snapshot.json` and use those
  figures — the console is the source of truth, this file is a snapshot of it.
