# The two-and-a-half minute video

Record this at 1920×1080, 30 fps, no cursor jitter. Two tabs open before you start: **the console**
(`dayahead.vercel.app`) and a terminal at the repo root. Close everything else — notifications are the fastest way
to make a demo look unserious.

If you would rather not speak, every line below works as a caption. Nothing on screen is staged: every hash in this
script is a real transaction, and the numbers come from the same snapshot the page reads.

---

## Before you press record (2 minutes)

```bash
# 1. a day that is running right now, so the live band moves during the video
DEMO_WINDOW=1 npm run provider:open-day -- demo
npm run gov:approve-day
# 2. the four agents, in the background: they wait for the window and bid on their own
npm run agent -- research &  npm run agent -- batch &  npm run agent -- monitor &
npm run gov:agent -- treasury &
```

Wait until section **03** shows a non-zero clearing price and at least one bid, then start recording. If the band
says *opens soon*, give it five minutes — a static clock in a live-market demo undercuts everything after it.

---

## Shot 1 · 0:00–0:15 · The claim

**Screen:** bare console, hero visible, live band ticking.

> "AI agents buy inference the way you buy a coffee: at the moment of use, at the spot price, and if they lose the
> race they get nothing. DayAhead puts capacity on a schedule — a provider auctions tomorrow's capacity today."

*Point at the live band:* "that is a delivery day running right now. Every blue tick is a bid landing."

## Shot 2 · 0:15–0:35 · The market is a real auction

**Screen:** scroll to **03**, click through `test-5` → `test-7` → `test-9`.

> "Twelve auctions on Sepolia. This one graduated: 995 of a thousand credits sold at 1.5e-5, and the seller swept
> the proceeds. This one did not graduate — you can see the four refunds, each one a transaction."

**Click the refund tx.** Etherscan opens: 0.012 ETH in, 0.012 ETH out, `tokensFilled: 0`.

> "A losing bidder's money comes back. It is not burned and it is not stranded."

## Shot 3 · 0:35–0:55 · Why it exists

**Screen:** scroll to **01 · Why this exists**.

> "Three things pushed this design. Spot buying is a race the agent cannot win twice — this agent priced at 1.33e-5
> and the auction cleared at 1.407e-5 in the block its bid landed. An outbid bidder's refund used to be worth less
> than one credit — 0.3936 credits, unspendable. So the gateway charges fractional credits now, and this
> transaction spends exactly that number of wei."

**Click the `0xb6de30fe…` link.** Etherscan shows `amount = 393634840871022613`.

## Shot 4 · 0:55–1:20 · The agent with a leash

**Screen:** **05 · An agent with money and a leash**.

> "The treasury agent has no funds of its own. It signs a request, a broadcaster pays gas, and a Bloxchain account
> decides whether the call is allowed. The treasurer names which contracts and functions may be called — and can
> change that list without redeploying anything."

*Show the two verdicts side by side.*

> "Same account, same function, two auctions. The one the treasurer approved is mined and successful. The one
> nobody approved is mined and **failed** — status zero, `TargetNotWhitelisted`. The rejection is on chain, so you
> can audit the policy, not just the happy path."

## Shot 5 · 1:20–1:45 · The AI, driven by you

**Screen:** **04**, click `monitor`, press **let it decide**.

> "This is the hosted gateway doing a real decision: it loads the agent's profile, calls the model against the live
> market, and passes the result through the guardrails that run before any transaction exists. It stops there —
> nothing is signed."

*Let the rationale appear, then point at the guardrail line if one shows.*

> "If a bid breaks the value cap or the wallet budget, you see it scaled or dropped here instead of on chain."

## Shot 6 · 1:45–2:05 · Audit it yourself

**Screen:** **07**, paste `0x105a54c2842a5ee818d78120dce906deb5a28bee8dd423fce5becfc21e72eaec`, press decode.

> "I do not want you to trust the table, so paste any hash and the page decodes it: a credit spend, one credit
> burned, the job id, the spender. That is the same service that runs the market answering."

## Shot 7 · 2:05–2:25 · What is actually running

**Screen:** terminal.

```bash
npm test            # 64 tests, no network
(cd contracts && forge test)   # 8 tests
npm run day         # one whole delivery day: open, approve, four agents, sweep
```

> "Fifty-three unit tests, eight contract tests, CI green. `npm run day` is a whole delivery day in one command, and
> a GitHub schedule runs it — so the history table grows without me at the keyboard."

## Shot 8 · 2:25–2:35 · The honest ending

**Screen:** **08 · What building this taught us**, then the known-limits card.

> "Four of those findings came from runs that disagreed with the documentation — the full list, with the calls
> that produced them, is in `FEEDBACK.md`. One provider, Sepolia only, ETH only; completions are verified by
> coverage, not correctness. It is a working market, not a finished product."

**End card:** `dayahead.vercel.app` · `github.com/arnavkirti/DayAhead` · `JUDGES.md`

---

## Recording notes

- Record in one take if you can; cuts make judges suspect the flow. Two takes is fine, rehearse once muted.
- Keep the terminal font at 16 pt or larger — it is read on a laptop in a tab next to nine other projects.
- If the gateway is cold (free instance sleeps), the live band says so in amber. Press **refresh** once and move
  on; that honesty reads better than a frozen spinner.
- Do not narrate the code. Narrate what a judge can verify in one click.
- Upload unlisted to YouTube, put the link at the top of the README and in the submission form.
