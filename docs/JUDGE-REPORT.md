# Judge report — written as one

I am scoring this as an ETHGlobal judge would: against the recurring rubric (impact, originality, technical execution,
user experience, meaningful use of Ethereum, feasibility) and then against each partner's own qualification lines. The
numbers are my judgement, not the organisers'. Where a claim rests on chain state, the evidence is named.

---

## The finalist rubric

| Signal | Score | Why |
| --- | --- | --- |
| **Impact** | 7.5 / 10 | The problem is real and specific: an agent that buys inference on demand pays whatever the market says at that second, cannot prove afterwards what it was allowed to do, and cannot plan a budget. Day-ahead procurement is the recognised answer in every other capacity market. The user group is narrow (agent operators buying inference) and believable, and the market is the mechanism rather than a demo of one. It loses points because the buyer side is simulated by four of our own agents — no external buyer has ever bid. |
| **Originality** | 9 / 10 | A CCA auction selling *inference credits* rather than tokens, with the day's terms published on ENS and the buyer's authority enforced by a governed account, is not a familiar product with new branding. The bid-cap hook that only admits registered agents (and refuses unregistered ones with `NotRegisteredAgent`) is the kind of composition that reads as "they understood the primitive". The evolutionary fleet — prune by verified-completions-per-ETH, regrow a generation — is unusual and, notably, actually moved money: `research` was retired for 8 completions at 0.134 ETH and `research-2` replaced it and traded. |
| **Technical execution** | 9 / 10 | 21 auctions opened, funded, settled and swept on Sepolia; 17 graduated; 0.3057 ETH raised; 28 completions of which 27 verified against source text; 36 guard decisions; 17 Solidity tests (8 unit, 3 fork, 6 registry); 85 TypeScript tests; four contracts verified on Etherscan; CI green; a documented unattended daily cycle that found seven bugs no local run could. Loses a point for breadth: one chain, one currency, one provider, and the gateway's job table still lives in memory. |
| **User experience** | 7 / 10 | The console is dense, honest and quick to read once you know what you are looking at: every number is a chain read, the fleet is drawn as a tree, the guard trail has a ratio bar, the gateway answers live from the browser with latency. What it lacks is an on-ramp: a first-time judge lands on a page with 21 rows, 36 decisions and a diagram before anything explains the 30-second version. The demo also depends on a day being open — on a settled day the live panel says "settled", which is true but inert. |
| **Meaningful use of Ethereum** | 9 / 10 | Remove Ethereum and the product is not merely worse, it is impossible: the auction is the price discovery, the credits are the entitlement, the governed account is the authority, the ENS records are the discovery and the attestation. Nothing here is a hash for decoration — the verdicts, the settlement and the identity all live on chain. |
| **Feasibility** | 8 / 10 | The working slice is focused and credible, and the honest "what is not proven" sections are exactly what a judge is told to look for. The gap to a real product is not architectural: it is external buyers, a provider with real GPU capacity, and mainnet economics. |

**Finalist verdict: competitive.** Roughly top-decile on technical execution and originality; the risk is the demo
artefact (a video that does not yet exist) and the absence of any external participant.

---

## Partner prizes

### Uniswap — "Build with Uniswap" ($3,000: 1st $1,500)

| Requirement | Verdict |
| --- | --- |
| Build on the Uniswap stack | Yes, and not shallowly: CCA v1.1.0 creation with step data, tick-aligned ceilings, additive escalation (a bid cannot be withdrawn mid-window), both exit paths, both sweeps, and a validation hook |
| Public repo + README pointing at contracts and lines | Yes — `docs/PRIZES.md` has a file:line table |
| `FEEDBACK.md` with a link from the submission form | Yes, 19 findings, five with mined transactions — **the operator must still submit the form** |

**Score: 8.5 / 10 → likely 1st or 2nd.** The differentiators are the hook plus the escalation finding (a bid locked
for the window is a real protocol property most integrators discover by being reverted) and a feedback file that reads
like it came from someone who read the source. **What would guarantee 1st:** a mainnet or Base deployment, or a second
integration of the same auction (an agent reselling credits into a live Uniswap pool), which shows the market composes.

### ENS — "Best Integration of AI Agents with ENSv2" ($5,000: 1st $2,000 ×2)

| Requirement | Verdict |
| --- | --- |
| ENS clearly improves identity/discoverability | Yes: discovery is `discover()` reading the name; nothing is hard-coded |
| Names registered on Sepolia or Mainnet and resolving | Yes — Sepolia, 22 names (root, 4 agents, 17 days) |
| Functional demo + working live link | Yes — console, gateway, MCP endpoint, all live |
| Fleet as a subtree: spawn, prune, regrow | Yes — and demonstrated, with the ranked table and the replacing generation's first trades |
| Enhanced Access Control: delegate record rights to an agent | **No** — `grantSetterRoles` reverts with no decodable data (FEEDBACK §19) |
| Publish behaviour over MCP or A2A | Yes — `/mcp` with three read-only tools, advertised as `agent-endpoint[mcp]` |
| Link name to an onchain agent registry (ENSIP-25) | Yes — `AgentRegistry` on Sepolia, each agent self-registered, attested from the name side |
| Owned accounts with signed consent (ENSIP-28) | **No** — needs ENSIP-24 data records; the resolver's data functions revert on the signatures we could infer |
| Declare payment preferences (ENSIP-31) | **No** — same data-record dependency |
| Bonus: Mainnet | **No** |

**Score: 8 / 10 → likely 2nd–4th.** Breadth is exceptional: five of the seven "extra" behaviours are implemented and
evidenced on chain, and the fleet loop genuinely mutated the fleet. Two technical bullets and the mainnet bonus are
missing, and the ENSIPs named explicitly in the brief (28, 31) are exactly the ones we could not do. A judge comparing
two teams at similar polish may prefer the one that did 28/31 over the one that did the fleet.

### Bloxchain — "Best Governed Agentic App" ($1,750)

| Requirement | Verdict |
| --- | --- |
| Latest contracts/SDK on a supported network with ≥1 governed Account | Yes — 2.0.0 / 2.0.2, Sepolia, `0xd79f78Dff…073c` |
| Public repo, setup, architecture, explorer links | Yes |
| **2–4 minute video showing an allowed *and* a rejected action** | **Not recorded** — the only blocked deliverable |
| Root `FEEDBACK.md` + form, with the form mentioned in the write-up | Yes, with the exact sentence prepared in `docs/SUBMIT.md` |
| Multi-actor accounts / fleets / review-before-settle | Partial — one governed account plus a separate broadcaster; no second account, no hold-for-review |

**Score: 7.5 / 10 → likely top 3 if the video lands, mid-table without it.** The policy transition — same call
refused (`0x3f61c936…`), treasurer whitelists one auction, identical call allowed (`0x107fb53b…`) — is precisely the
artefact this brief asks for, and the 36-decision guard trail with its ratio bar makes it visible without a video. But
the video is a stated requirement, and "we have the evidence, we just did not record it" scores nothing.

---

## Where the project actually loses points

1. **No video.** A hard requirement for Bloxchain, the most persuasive artefact for the other two, and the item most
   likely to decide the outcome. Everything else is ready.
2. **No external participant.** Every bidder is ours. A judge is entitled to ask "would anyone else bid?" and the
   honest answer today is "we have not shown that".
3. **The first 30 seconds of the console.** It opens on a live panel and a diagram; it needs a one-sentence version of
   what this is and why the auction exists, above the fold, in the first screen.
4. **ENSIP-28 and ENSIP-31 are named in the brief and missing.** They fail on the resolver's data-record interface, not
   on effort — but a judge sees absence, not a blocked path.
5. **Single chain, single currency, single provider, in-memory job table.** Named in the docs as limits, which helps,
   but breadth is where a finalist separates from the top prize.
6. **The treasury's registry entry is owned by its signer, not by the governed account.** Defensible (the signer owns
   the account) but a careful judge may ask who actually holds the agent's identity.
7. **Cold starts.** The gateway sleeps on a free instance; the first request of a demo can take 50 seconds. It is
   disclosed and the UI now says so, but it is friction at exactly the wrong moment.

## What I would do next, in order of points per hour

1. **Record the video** (2:45, `docs/VIDEO.md`). Largest single score movement available.
2. **Submit both feedback forms** with the prepared sentences. Disqualification risk otherwise.
3. **A 30-second on-ramp** at the top of the page: one sentence, three numbers, two buttons (watch the day / read the
   findings). Cheap, improves the UX score for every judge who bounces.
4. **One external-looking buyer**: fund a fresh EOA that is not labelled as ours, let it bid through the hook, and show
   it in the fleet as a fifth agent. Turns "our own agents" into "a participant and four agents".
5. **Retry ENSIP-28/31 through the resolver's implementation** (read the UUPS implementation slot, decode the data-record
   interface, then publish `accounts[1]` with an EIP-712 consent signature). Two brief bullets and an honest story about
   how we got past a published-ABI gap.
