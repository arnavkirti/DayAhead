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
