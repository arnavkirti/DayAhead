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
| 0:06 | `22 days · 18 graduated · 0.3174 ETH · 28/29 verified` |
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

---

## Recording: OBS, step by step

Fifteen minutes of setup, done once. OBS is free, records locally at 60 fps, and does not watermark.

### 1. Install and first run (5 min)

1. Download **OBS Studio** from `obsproject.com` (the macOS `.dmg`, not the App Store), install, open it.
2. Skip the auto-configuration wizard if it appears — the settings below are the ones that matter.
3. On macOS, grant two permissions when asked: **Screen Recording** and — only if you narrate live — **Microphone**.
   (System Settings → Privacy & Security. If you decline screen recording, OBS shows a black screen forever.)

### 2. Settings (8 min)

**Settings → Output**, switch *Output Mode* to **Advanced**, tab **Recording**:

| Setting | Value |
| --- | --- |
| Encoder | `Apple VT H.264 Hardware Encoder` (or `x264` if the option is missing) |
| Rate Control | `CRF` / `CQP` |
| Quality / CRF | `18` (visually lossless for UI; `23` halves the file if you are short on disk) |
| Keyframe Interval | `2` |
| Profile | `high` |
| Recording Format | `mkv` — **then remux to mp4** (File → Remux Recordings). MKV survives a crash; MP4 does not. |

**Settings → Video**:

| Setting | Value |
| --- | --- |
| Base (Canvas) Resolution | `1920x1080` |
| Output (Scaled) Resolution | `1920x1080` |
| Common FPS Values | `60` |

**Settings → Audio** (only if narrating live): Sample Rate `48 kHz`, and set the mic to the **same device** you will check
with a 20-second test.

### 3. One scene, one source (2 min)

1. Right-click **Scenes** → *Add* → name it `dayahead`.
2. In **Sources**, click `+` → **Window Capture** → pick your browser window (not *Display Capture* — a window capture
   cannot accidentally show a notification or your Desktop).
3. Drag the source so it fills the canvas. If the browser window is not 16:9, **right-click the source → Transform →
   Fit to Screen**, and keep the browser window itself at 1920×1080-ish so text is not resampled twice.
4. Add a second scene `terminal` with a **Window Capture** of your terminal, for the two command shots.

### 4. Rehearse the switches (2 min)

- Bind **Settings → Hotkeys → Switch to scene `dayahead`** to `⌘1` and `terminal` to `⌘2`. Switching scene is a hotkey,
  never a mouse click in the middle of a take.
- Do a **20-second test recording** of the console, stop it, and play it back. Check three things: the text is readable at
  100% playback, the mint colour is mint (not olive — that is True Tone, turn it off in Displays), and the recording is
  actually 60 fps (right-click the file → Get Info; OBS's status bar shows the dropped-frame count live — it must stay 0).

### 5. While recording

- **Do not touch** the window size, zoom or scroll position mid-sentence; scroll between sentences.
- One take per shot. Stop, breathe, restart the shot. Do not try to edit around a mistake.
- Leave **2 seconds of stillness** at the start and end of every take — that is what makes the cut feel intentional.
- If a page needs a live day, open it *before* you press record, and check the live band is counting blocks.
- Warm the gateway first: `curl -s https://dayahead-gateway.onrender.com/healthz`. A cold start is 30–50 s of spinner on
  camera.

### 6. After recording

File → **Remux Recordings** → `.mp4`, then keep the `.mkv` until the video is uploaded. Nine takes, ~10 minutes of raw
footage, named `01-cold-open.mp4 … 09-what-runs.mp4` so the edit is assembling, not searching.

---

## Editing in Canva, step by step

Canva's video editor is enough for this, and it exports 1080p without a watermark on the free plan.

### 1. Start from the right canvas

1. **Create a design → Video (1920 × 1080)**. Do not start from a "Video" template — templates impose their own fonts.
2. Rename it `dayahead-demo`. Set **Duration** to ~2:45 later; Canva grows the timeline as you add clips.

### 2. Lay the spine

1. Upload all nine `.mp4` files plus the six screenshots from `docs/brand/screens/`, `docs/brand/cover-16x9.png` and
   `docs/end-card.svg` (Canva accepts SVG uploads).
2. Drag them onto the timeline in shot order. **Trim by dragging clip edges** — Canva's trim handles are the vertical
   bars either side of a selected clip. Aim for the nine marks: 0:12 / 0:34 / 0:52 / 1:12 / 1:34 / 1:52 / 2:10 / 2:26 /
   2:45. There is a `Split` scissors icon at the playhead; use it, not cuts and re-drags.
3. Delete every pause where you are finding a window. Canva's timeline makes this fast: select, split, delete.

### 3. Make the stills move (the part that separates a demo from a slideshow)

Canva cannot keyframe, so fake it with **"Ken Burns" presets**: click a screenshot clip → **Animate** (top right) or
right-click → **Effects → Pan & Zoom** if your account has it. Pick a slow zoom-in (`Zoom In`, intensity ~1/3 on the
slider). If your account has no such effect: duplicate the screenshot, scale the second one to 106% in **Position → Size**,
and put a **Dissolve** transition of 1.5 s between them — a slow cross-dissolve between 100% and 106% reads the same at
this length.

### 4. Transitions and text

- **Hard cuts everywhere** except the two stills above. In Canva: click the gap between clips → set **Transition** to
  `None`. Apply `Dissolve` **only** to the stills.
- Three text cards, 1.2 s each, on the site's own colours: background `#08090a`, text `#e9ecef`, the emphasised value in
  `#7ef0b0`, font **Space Mono** or *Roboto Mono*, size 44–52. Content: see "Text on screen" above.
- Lower thirds: **Text → Add a text box**, bottom-left at 120 px from each edge, 28 pt mono, on a `#08090a` box at 85%
  opacity, no animation. Duplicate the box and only change the hash — that keeps every one identical.

### 5. Audio

1. **Uploads → Audio** → pick a track tagged *ambient* or *minimal* (Canva's free music is cleared for this).
2. Click the audio clip → **Volume** → set to about **20%** (−28 dB-ish), then use **Volume keyframes** in the timeline
   to dip it 10% under each speaking section.
3. Record the voice **after** the picture is locked: Canva has a **Record yourself** option, or record in QuickTime and
   upload the audio file. One take per shot, reading to the cut.

### 6. End card and export

1. Last clip: `docs/end-card.svg` (or `cover-16x9.png`), held 3 s, no animation.
2. **Share → Download**:
   - File type **MP4 Video**
   - Resolution **1080p**
   - **Frame rate: 60 fps** (Canva defaults to 30 — change it, this is the single most common mistake)
   - Quality: the highest offered; toggle **Compress** off if it appears
3. Check the exported file: `Get Info` should say 1920×1080, ~60 fps, under ~250 MB. If Canva has added a "Made with
   Canva" frame, it does that only when you export a *template-based* design with certain elements — starting from the
   blank 1920×1080 canvas, as above, avoids it.

### 7. If Canva fights you

Two fallbacks, both free: **CapCut** (same flow, better keyframes) and **DaVinci Resolve** (proper keyframes and
transitions if you want the 106% push-ins to be exact). Whichever you use, the assembly order above is the same — the
editor is the least important decision in this video.
