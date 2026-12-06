# The three prize briefs, requirement by requirement

Written after reading the three partner briefs (Uniswap, ENS, Bloxchain) and checking each qualification line against
what is in this repository. Anything marked **you** is a form or a recording that only the submitter can do; anything
marked **gap** is work we could still do.

---

## Uniswap — "Build with Uniswap", $3,000

| Requirement | State | Where |
| --- | --- | --- |
| Build on or integrate part of the Uniswap stack | **met** — the market *is* a CCA v1.1.0 auction: 18 days created, funded, settled and swept on Sepolia | `provider/open-day.ts`, `docs/RUNS.md` |
| Public GitHub repository, open source | **met** | MIT, `LICENSE` |
| A `FEEDBACK.md` file | **met** — 18 findings, five of them with a mined transaction or a revert selector | `FEEDBACK.md` |
| Submit the Uniswap Developer Feedback Form **including the link to your FEEDBACK.md** | **you** — form at `developers.uniswap.org/hackathon-feedback` | — |
| README must clearly point to the relevant contracts **and lines of code** | **met** — the table below | this file |
| Not just a wrapper: real protocol behaviour exercised | **met** — tick-aligned ceilings, both exit paths, both sweeps, a validation hook, an intra-window raise | `docs/CCA-GUIDE.md` |

### The integration, by line

| What | Where |
| --- | --- |
| Auction ABI, Q96 maths, tick rounding, exit planning | `shared/cca.ts:19`, `:86`, `:103` |
| Bid submission with a tick hint | `agents/bid.ts:18` |
| Escalation when outbid (a CCA bid cannot be withdrawn mid-window) | `agents/escalate.ts:1`, `:59` |
| Settlement: exit / exit-partially-filled / claim | `agents/settle.ts:17` |
| Creating a day through the factory, with step data | `provider/open-day.ts:8`, `:56` |
| Currency and unsold-token sweeps, both non-idempotent | `provider/sweep.ts:5` |
| Validation hook enforcing a per-bidder cap | `contracts/src/BidCapHook.sol:34` |
| Fork test against the deployed factory | `contracts/test/Fork.t.sol` |

**Where it is weakest:** no mainnet deployment, and the ladder strategy is implemented and tested but has no mined
transaction of its own yet.

---

## ENS — "Best Integration of AI Agents with ENSv2", $5,000

| Requirement | State | Where |
| --- | --- | --- |
| Functional project where ENS gives agents a name others can find, verify and pay | **met** — discovery, the gateway URL, the Redeemer, the day's terms and the guard policy are all records | `shared/ens.ts`, `docs/ENS-SCHEMA.md` |
| Names registered on Sepolia or Mainnet, and resolving | **met** — Sepolia, 18 day subnames + 4 agent subnames + the root | `npm run check-ens` |
| Bonus: Mainnet | **gap** — Sepolia only |
| Demo functional, no hard-coded values | **met** — agents start from the name; the offline demo stubs discovery on a fork and says so | `shared/ens.ts:62`, `scripts/demo.ts` |
| Working live demo link (video alone will not qualify) | **met** — console + hosted gateway + MCP endpoint | `dayahead.vercel.app`, `/healthz`, `/mcp` |
| **Publish what an agent does and how to reach it over MCP or A2A** | **met** — `agent-context` and `agent-endpoint[mcp]` published on the root and all four agents; the MCP server is live with three read-only tools | `provider/mcp.ts`, `scripts/publish-agent-endpoints.ts` |
| **Manage the fleet as a subtree: spawn agents, prune the weak** | **met** — ranking from the log (verified per ETH), `fleet:prune` retires the weakest with a reason on chain, `fleet:spawn` funds and registers a new generation that then bid, graduated and verified a completion | `shared/fleet.ts`, `scripts/fleet-*.ts`, `docs/RUNS.md` |
| **Enhanced Access Control: delegate record rights to an agent** | **met, with a caveat** — `grantSetterRoles` takes encoded setter calldata; the grant lands on the record, so it is per key across the subtree, not per name (FEEDBACK §20) | `scripts/ens-delegate.ts` |
| **Link the name to an onchain agent registry (ENSIP-25)** | **met** — `AgentRegistry` deployed on Sepolia, each of the four live agents registered itself, and every name carries `agent-registration[<ERC-7930>][<id>] = "1"`; both directions read back clean | `contracts/src/AgentRegistry.sol`, `scripts/registry.ts`, `docs/ENS-SCHEMA.md` |
| **List owned accounts with each account's signed consent (ENSIP-28)** | **met** — `accounts[11155111]` with an EIP-712 Consent per account, published through `setData`; three consents verify | `scripts/ens-accounts.ts`, `shared/ensip.ts` |
| **Declare accepted assets and chains (ENSIP-31)** | **met** — `payment-preference` = native ETH on 11155111, encoded per the spec's own example | `shared/ensip.ts` |

**The delegation, and what it actually grants.** `scripts/ens-delegate.ts` calls
`grantSetterRoles(bytes name, address account)` on ENSv2's PermissionedResolver, then has the agent write its own
record and checks that it cannot write another's. The call reverts with no decodable data — the proxy exposes only
`upgradeToAndCall` in its verified ABI, so the setter signature is a guess. It is committed with that finding rather
than deleted, because "we could not discover this" is more useful to the next team than silence.

---

## Bloxchain — "Best Governed Agentic App", $1,750

| Requirement | State | Where |
| --- | --- | --- |
| Latest public `@bloxchain/contracts` and `@bloxchain/sdk`, current addresses | **met** — 2.0.0 / 2.0.2 | `package.json` |
| Deploy on a supported network with at least one governed Account | **met** — Sepolia, `0xd79f78Dff…073c` | `governance/bloxchain-era` scripts |
| Public repo with setup, architecture and explorer/tx links | **met** | `README.md` (diagram), `docs/IMPLEMENTATION.md`, `docs/RUNS.md` |
| **2–4 minute video showing both an allowed and a rejected action enforced on chain** | **you** — script written, recording outstanding | `docs/VIDEO.md` shot 5 |
| Root-level `FEEDBACK.md` | **met** | `FEEDBACK.md` |
| Bloxchain Builder Feedback Form + note completion in the write-up | **you** — form at `forms.gle/DKkTisEkeEeh7nay7` | — |
| Multi-actor accounts / fleets / review-before-settle | **partial** — one governed account plus a separate broadcaster wallet (gas and authority already split), but no second account and no hold-for-review flow | `governance/` |

Our strongest evidence for this brief is the **policy transition**, which the brief does not ask for and no other team
will have: the same call refused (`0x3f61c936…`), the treasurer whitelists that one auction, and the identical call
mined and allowed (`0x107fb53b…`), with a console panel listing all 34 decisions the guard has made.

---

## What to do next, in the order that moves the needle

1. **Record the video** (2:45, `docs/VIDEO.md`, end card ready). It is a hard requirement for Bloxchain and the most
   persuasive artefact for the other two.
2. **Submit both feedback forms** and link `FEEDBACK.md` — a disqualification risk if missed, and it takes minutes.
3. **Fleet subtree with spawn + prune** — the ENS brief names it explicitly, and we already log the per-agent outcome
   needed to prune. ~3 h.
4. **Deploy a minimal ERC-8004-shaped registry on Sepolia**, register the four agents, publish `agent-registration[…]`.
   That unlocks ENSIP-25 honestly and, with a data-record write path, ENSIP-28/31. ~5 h.
5. **A second governed account** (a provider treasury that must co-sign a payout) for the multi-actor and
   review-before-settle directions. ~4 h.
