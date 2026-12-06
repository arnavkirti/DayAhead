# The demo video

**Verdict on the previous version of this file: the content was strong and the numbers were stale.** It said "twelve
auctions" when there were fourteen, "fifty-three tests" in the narration beside "64 tests" on screen, and it spent
none of its 2:35 on ENS — one of the three tracks this is submitted to. It also gave no production direction beyond
"don't jitter", which is the difference between a demo that is credible and one that looks recorded in a hurry.

This version fixes all three. Nine shots, 2:45, and every shot is either evidence or a claim you can check in one
click on the next screen.

---

## The one idea

> A judge remembers **one number and one joke**. Ours: *"995 of 1,000 credits sold to four AI agents, and the losing
> bidder got a refund you can click."* Everything else is supporting evidence. Say that sentence in the first 15
> seconds and again, in different words, in the last 15. Everything in between proves it.

## Pre-flight, 5 minutes before you record

```bash
# 1. a day running right now, so the live band actually moves on camera
DEMO_WINDOW=1 npm run provider:open-day -- demo
npm run gov:approve-day
npm run agent -- research &  npm run agent -- batch &  npm run agent -- monitor &
npm run gov:agent -- treasury &

# 2. warm the hosted gateway (it sleeps on a free instance), so no spinner appears on camera
curl -s https://dayahead-gateway.onrender.com/healthz
curl -s https://dayahead-gateway.onrender.com/v1/day
```

Then, in this order:

1. Open `dayahead.vercel.app` in Chrome. **Zoom to 110%**, hide the bookmarks bar, close every other tab, turn off
   notifications, set the window to exactly 1920×1080.
2. Open the terminal at the repo root in a second window. Font **16 pt minimum, 18 pt preferred**. Dark theme, empty
   scrollback, `clear` before every command.
3. Open on standby, to be cut in: Etherscan for the `Spent` tx, and the GitHub Actions page of the last `daily` run.
4. Check the live band is past "opens soon" and showing a clearing price. If it says the century is coming, wait five
   minutes — a frozen clock in a live-market demo poisons everything after it.

---

## The look, in one page

This is what separates "a screen recording" from "a demo".

| Thing | Do this | Why |
| --- | --- | --- |
| Capture | OBS (or QuickTime) at **1920×1080, 60 fps**, H.264 ~14 Mbps, 48 kHz audio | 60 fps makes scrolling and the live band read as live. 30 fps looks like a screenshot reel. |
| Browser | 110% zoom, dark mode, no bookmarks bar, one window, no extensions | The page is designed for wide dark screens; at 100% the text is small on a laptop. |
| Terminal | 18 pt mono, dark theme, no prompt decorations, one command per line | Judges read the terminal on a laptop, in a tab, at arm's length. |
| Cursor | Move **deliberately, then stop, then click**. A click ring (Screen Studio, Cursorful, or Zoom's preference) | A hunting cursor is the single loudest signal that nobody rehearsed. |
| Zoom | 1.6–2× push-in for 1.5 s on the one number that matters per shot (clearing price, hash, guardrail line) | It tells the eye where to look, which is what a speaker's gesture does. |
| Cuts | Hard cuts only. No crossfades, no slides, no zoom-blur | Motion transitions read as filler. |
| Lower thirds | One line, mono, bottom-left, 2 s: `tx 0x283b5749… · Sepolia` | Lets you keep talking instead of reading a hash aloud. |
| Music | A quiet ambient bed at about −28 dB, ducked under the voice | Silence makes a demo feel unfinished; a loud bed makes it feel like an ad. |
| Captions | Burn in the four numbers, or fix YouTube's auto-captions by hand | Half of judging happens muted. |
| Colour | Record on the same display you designed on, no HDR, no True Tone | Dark mint UI shifts noticeably under True Tone; it will look muddy in the upload. |
| Length | 2:45. If you overrun, cut shot 7, never shot 2 or 5 | The market and the leash are the submission. |

**Record shot by shot, not in one take.** Cut between shots. Inside a shot, never cut. The previous version of this
file said "one take if you can" — that is wrong advice for a 2:45 explainer: it invites fumbles on camera in exchange
for continuity no judge can perceive across a shot boundary.

---

## The shots

### Shot 1 · 0:00–0:12 · Cold open

**Screen:** the console, hero and live band, already mid-day. Bids ticking in.

> "Four AI agents just bought tomorrow's inference capacity at auction — and if they lose, their money comes back."

*Cut to nothing; no logo, no title card. The first frame is evidence.*

### Shot 2 · 0:12–0:34 · The market is a real auction

**Screen:** **03**, click `test-16` → `test-12` → `test-7`.

> "Seventeen delivery days on Sepolia. This one graduated — 990 of a thousand credits at 1.06e-5, and the seller swept
> the proceeds. This one missed its reserve, so every bidder exited for a full refund."

**Click a refund tx.** Etherscan: value in, value out, `tokensFilled: 0`.

> "Nobody's money is burned and nobody's money is stranded."

### Shot 3 · 0:34–0:52 · ENS is the interface

**Screen:** **02**, the ENS step, then **05** and the `policy (ENS)` row. Terminal: `npm run check-ens`.

> "There is no config file. Each day is text records under its own name — auction, credit, window, agents, gateway —
> plus the terms it was opened under. This card is those records, printed by the page itself. An agent starts from a
> name and finds the market."

*Lower third:* `dayahead.eth · 13 auctions authorised · 2 redeemers`

### Shot 4 · 0:52–1:12 · One credit's life

**Screen:** **03**, the credit strip.

> "One credit, followed end to end: bid, filled at the clearing, claimed, spent, and a completion that was checked
> against its source. Five steps, five links."

**Click step 04.** Etherscan: `Spent`, amount `1000000000000000000`.

> "A credit is a real claim on real work, and you can see where it went."

### Shot 5 · 1:12–1:34 · The agent with a leash

**Screen:** **05**.

> "The treasury agent holds no funds of its own. It signs a request, a broadcaster pays gas, and a Bloxchain account
> decides whether the call is allowed. Same account, same function, two auctions:"

*Point at each line in turn.*

> "approved — mined, successful. Never approved — mined, and **failed**. And when the treasurer whitelists that one
> auction, the identical call is mined and allowed. The policy changed its mind, and the page shows every decision it
> made: allowed, refused, policy change."

### Shot 6 · 1:34–1:52 · The AI, driven by you

**Screen:** **04**, click `monitor`, press **let it decide**.

> "This is the hosted gateway making a real decision: the agent's profile, the live market, the model, then the
> guardrails that run before any transaction exists. It stops before signing — you are watching the thinking, not a
> transfer."

### Shot 7 · 1:52–2:10 · When it is losing, it says so

**Screen:** **03** → `test-16` bids, or **07** with the raise hash.

> "Here the clearing reached a bid's ceiling. The agent could not withdraw — a CCA bid is only exitable after the
> auction — so it added a higher one. The auction settled at exactly that raised price."

*Lower third:* `0x283b5749… · 1.06e-5 · the price it set`

### Shot 8 · 2:10–2:26 · Audit it yourself

**Screen:** **07**, paste the `Spent` hash, decode.

> "I don't want to be trusted, so the page decodes any hash you give it: the event, the amount, the job. Same service
> that runs the market answering."

### Shot 9 · 2:26–2:45 · What actually runs, and what doesn't

**Screen:** the GitHub Actions `daily` run, green, then **08**.

> "This ran itself: open a day, approve it, four agents, sweep — and the console rebuilt itself from the log
> afterwards, with nobody at the keyboard. One provider, Sepolia only, ETH only, and completions are checked by
> coverage rather than correctness. It is a working market, not a finished product."

**End card, 3 s:** use `docs/end-card.svg` — it already carries the links and the four numbers. Export it at 1920×1080
or drop it onto the timeline as an image; do not retype the numbers, they are the ones the page will show.

---

## Script discipline

- Narrate what a judge can **verify in one click**. Never narrate internals you cannot show.
- One number per sentence. "990 of a thousand at 1.06e-5" lands; "0.010492 ETH raised against 0.005 reserve at a
  clearing of 1.06e-5" does not.
- Say the words *auction*, *refund*, *leash*, *audit* — the four ideas. Skip "utilise", "seamless", "revolutionary".
- If something on screen fails, keep it. A live band that says "gateway waking" for two seconds is more credible than
  a perfect take.

## After the record

1. Upload **unlisted** to YouTube, 1080p, with chapters (the nine shot times above) in the description.
2. Fix the auto-captions — the hashes and "Bloxchain" will be mangled.
3. Put the link at the top of `README.md`, in `JUDGES.md`, and in the submission form.
4. Keep `docs/VIDEO.md` and the recorded video in sync: if a number changes in the repo, say so on screen.

---

## The edit, step by step

You have raw capture at the end of recording. This is the order that gets a finished 2:45 out of it in about 90 minutes.

### 1. Gather the pieces into one bin (5 min)

| Piece | Where it comes from |
| --- | --- |
| Screen capture | OBS `.mkv` → remux to `.mp4` (OBS: *File → Remux Recordings*; do not lose the last frames to a bad container) |
| Six product stills | `docs/brand/screens/01-hero.png` … `06-history.png` — already captured at 1440×950 @2× |
| Cover | `docs/brand/cover-16x9.png` |
| Logo | `docs/brand/logo-512.png` (also `docs/logo.svg` for any size) |
| End card | `docs/end-card.svg` |
| Architecture diagram | `docs/architecture.svg` |

### 2. Cut the spine first (25 min)

Put the capture on the timeline and **cut before you decorate**. In order: cold open → market → ENS → credit life →
leash → your screenshot of the fleet graph → losing bid → audit → what runs. Use **hard cuts only** (`Ctrl/Cmd+B` in
Resolve and CapCut). Delete every "okay, let me just…" pause — judges forgive a jump cut, they do not forgive 8 seconds
of you finding a window.

Target marks: **0:12, 0:34, 0:52, 1:12, 1:34, 1:52, 2:10, 2:26, 2:45**. If a section runs long, cut the losing-bid
shot, never the leash or the market.

### 3. Make the screen stills move (10 min)

Static screenshots are what makes a hackathon video look like homework. For each still:

- **Scale 100 → 106%** over the length of its stretch (Resolve: keyframe *Zoom* on the Inspector; CapCut: *Keyframe →
  Scale*). Slow enough that you cannot see it start.
- **One push-in per claim**: at the moment you say "the guard refuses", scale to 135% centred on the ratio bar for 1.2 s,
  then back. Two push-ins per still is already too many.
- **Never** scale a screenshot above 150% — the mono text turns to mush at 1080p.

### 4. Text on screen (15 min)

Three cards total, each 1.2 s, on `#08090a`, one line of mono, mint `#7ef0b0` for the emphasised value:

| When | Text |
| --- | --- |
| 0:06 | `21 auctions · 18 graduated · 0.3174 ETH` |
| 1:12 | `the same call, twice: refused, then allowed` |
| 2:26 | `nobody at the keyboard` |

Then **lower thirds** on the three hash moments (shot 5, 7, 8), bottom-left, `tx 0x283b5749… · Sepolia`, 2 s, no fade.
The page font is the system mono; use `SF Mono`/`JetBrains Mono` at 28 pt on a 1080p timeline.

### 5. Sound (10 min)

- Music: one quiet ambient bed, **−28 dB**, ducked a further 6 dB under speech. Fade in over 1 s, out over 2 s.
- Voice: record it **after** the picture is locked, reading to the cut — not live over the capture. One take per shot is
  fine; the narration is short.
- Room tone under any silence longer than half a second, or the jump cuts will click.

### 6. Export (5 min)

`1920×1080 · 60 fps · H.264 · 16–20 Mbps · AAC 192 kbps · MP4`. Nothing else. No HDR, no 4K (it triples the upload and
ETHGlobal re-encodes anyway), no vertical.

### 7. Upload (5 min)

Unlisted on YouTube, chapters in the description at the nine marks above, then **fix the captions by hand** — every hash
and the word "Bloxchain" will be mangled. Paste the link into the ETHGlobal form, `README.md` and `JUDGES.md`.

### Where each still lands

| Still | Shot | Motion |
| --- | --- | --- |
| `01-hero.png` | 1 · cold open | 100 → 104%, no push-in |
| `02-market.png` | 2 · the market | push-in to the clearing column at "sold a thousand credits" |
| `03-agents.png` | 6 · the AI, driven by you | none — you are clicking here, not showing a still |
| `04-governance.png` | 5 · the leash | push-in to the policy transition pair, then to the ratio bar |
| `05-fleet.png` | between 5 and 6 | 100 → 108% on the tree; hold 4 s so a judge can read the generations |
| `06-history.png` | 7 · losing | push-in on the row whose clearing equals the raised bid |

If you want one extra beat that no other team will have: park on `05-fleet.png`, say *"our cheapest-per-completion agent
was retired by the loop and its replacement traded the next day"*, and cut. Four seconds, and it is the most
differentiated sentence in the whole submission.
