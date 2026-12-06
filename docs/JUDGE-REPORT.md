# Judge report — second pass

Scored as an ETHGlobal judge would: first against the rubric the organisers publish (impact, originality, technical
execution, user experience, meaningful use of Ethereum, feasibility), then against each partner's own qualification
lines. The numbers are my judgement, not the organisers'. Evidence is named for every mark, and the two things this
scored badly last time — the on-ramp and the external buyer — have moved.

---

## The finalist rubric

| Signal | Last | Now | Why it moved |
| --- | --- | --- | --- |
| **Impact** | 7.5 | **8.0** | The problem and the mechanism were already solid; what changed is that the market now has a participant who is not us. "Would anyone else bid?" has an answer with a transaction: an outside wallet bid 100 credits into `auto-20261209` alongside our agents, through the same call, after registering with the same hook. |
| **Originality** | 9 | **9.5** | A CCA selling inference credits, terms on ENS, fleets that spawn and prune on measured performance, and an agent that writes its own records under a delegation. The fleet loop is the part no one else will have: `research` retired at 8 verified completions for 0.134 ETH, `research-2` funded, registered, and trading the next day. |
| **Technical execution** | 9 | **9.5** | 22 auctions opened, funded, settled and swept; 18 graduated; 0.3174 ETH raised; 29 completions, 28 coverage-verified; 60 bids; 36 guard decisions; **five contracts verified** (Redeemer, BidCapHook, AgentRegistry, and the credits); 17 Solidity tests, 85 TypeScript tests, CI green, an unattended daily cycle. It still loses half a point for breadth — one chain, one currency, one provider, and a job table that survives a restart but not a redeploy. |
| **User experience** | 7 | **8.5** | The on-ramp was the weakest thing on the page and is now the first thing: one sentence, three numbers, two buttons, above the fold at 1440 and 390 px. Plus a fleet drawn as a tree, a guard ratio bar ("the guard refuses 53% of what it is asked"), a live gateway panel that reports latency and stops calling a correct 402 an outage, and an "outside buyers" panel. |
| **Meaningful use of Ethereum** | 9 | **9.5** | Now five protocols deep rather than three: the auction is the price discovery, credits are the entitlement, the governed account is the authority, ENS is discovery *and* identity (registry link, owned accounts with consent, payment preference, per-record delegation), and the market is served over MCP from a name. Nothing is a hash for decoration. |
| **Feasibility** | 8 | **8** | Unchanged and honest: the slice runs, the limits are published, and the gap to a product is external demand and a provider with real GPU capacity, not architecture. |

**Finalist verdict: strong.** Roughly top-decile on execution and originality, and the two rubric axes that were
weakest (UX, impact-through-participation) both improved. The one remaining exposure is the demo artefact.

---

## Partner prizes

### Uniswap — "Build with Uniswap" ($3,000)

**8.5 / 10 → likely 1st or 2nd.** Unchanged and deeper than most: CCA v1.1.0 creation with step data, tick-aligned
ceilings, additive escalation after `exitBid` reverts mid-window, both exit paths, both sweeps, a validation hook that
gates bidders. The feedback file is now 20 findings, seven with a transaction or a selector. To guarantee first place
it still lacks a mainnet/Base deployment or a second composed integration (reselling credits into a pool).

### ENS — "Best Integration of AI Agents with ENSv2" ($5,000)

| Requirement | State |
| --- | --- |
| ENS clearly improves identity/discoverability | met — agents and days are read from records; nothing hard-coded |
| Names on Sepolia or Mainnet, resolving | met — Sepolia: root, 4 agents, 17 day names |
| Working live demo (video alone does not qualify) | met — console, gateway, `/mcp` |
| Fleet as a subtree: spawn, prune, regrow | **met, demonstrated** — retired agent kept with `agent-status: pruned`, replacement traded next day |
| Enhanced Access Control delegation | **met with a caveat** — `grantSetterRoles` works, but scopes to the record (the whole subtree), not the name: FEEDBACK §20 |
| MCP or A2A publication | met — `agent-endpoint[mcp]` + three live tools |
| Onchain agent registry (ENSIP-25) | **met** — `AgentRegistry` on Sepolia, each agent self-registered, attested from the name side, 4/4 verified |
| Owned accounts with consent (ENSIP-28) | **met** — `accounts[11155111]`, three accounts, EIP-712 consents that verify |
| Payment preferences (ENSIP-31) | **met** — `payment-preference` = native ETH on Sepolia |
| Bonus: Mainnet | not met |

**8.0 → 9.0 / 10 → likely 1st.** Five of the brief's six named extras are now implemented and evidenced on chain, and
the one that is imperfect (delegation) is imperfect in a way we found, measured and documented — which reads better
than silence. Only the mainnet bonus is absent, and the treasury's governed account is deliberately excluded from the
consent list rather than listed on trust.

### Bloxchain — "Best Governed Agentic App" ($1,750)

**7.5 → 7.5 / 10 → top 3 if the video lands.** Nothing technical changed; the strongest artefact was already there —
same call refused (`0x3f61c936…`), one auction whitelisted, identical call allowed (`0x107fb53b…`), with all 36
decisions on the page and a ratio bar. One governed account plus a separate broadcaster satisfies the brief. What
still holds it back: the 2–4 minute video, and no second governed account for the multi-actor direction.

---

## Where it still loses points, ranked

1. **The video does not exist.** Hard requirement for Bloxchain, the best artefact for the other two. Everything it
   needs is ready — script, brand assets, six 2× screenshots, end card.
2. **ENS: no mainnet name.** A Sepolia name with a mainnet sibling would be the single clearest "this is real".
3. **One outside buyer, and we generated it.** Honest, and stated on the page, but a judge may still ask whether a
   stranger would find the market. An `agent-context` that points an MCP client at the market is the bridge; nobody has
   crossed it yet.
4. **Delegation is record-wide.** Either give each agent its own resolver (expensive) or keep the delegated key
   unimportant (what we do). Published as a finding rather than hidden.
5. **Breadth.** One chain, one currency, one provider, one model family, job table in a file.
6. **Cold starts on the demo path.** Disclosed, retried, and reported with latency — but it is friction at the worst
   moment.

## If there were another day

1. Mainnet ENS name + the same records, and say Sepolia for the money, mainnet for the identity.
2. A second governed account that must co-sign a payout, for the multi-actor bullet.
3. An MCP client that is not ours — a stock MCP inspector pointed at the endpoint, in the video, discovering the market
   from the name alone. That is the strongest possible ENS sentence and it costs an afternoon.
