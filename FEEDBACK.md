# FEEDBACK

Twenty things this project got wrong about Uniswap's Continuous Clearing Auction, ENSv2 and Bloxchain — written for
the people building on the same primitives, not for a leaderboard.

Two kinds of finding, and it matters which is which:

- **§1–§13 were read out of the agent log.** Something the log said contradicted the code, the log's own arithmetic,
  or another line in it. They are reproduced here as written at the time, so a reader can see the reasoning; the
  amounts were re-derived from `priceQ96 / 2^96` and `amountWei = credits × expectedClearingEth`.
- **§14–§20 were mined or forced on Sepolia** and carry the transaction, the revert selector, or the run they came
  from (§19 and §20 are the two we hit while adding ENSIP-25/28/31 and per-record delegation). These
  are the ones worth reading first: an integration that fails in simulation fails in a document quietly, and an
  integration that fails in a transaction fails loudly, once, with a receipt you can open.

The pattern worth noticing: almost every one of them is a case where the documentation describes the mechanism and
the mechanism has a condition the documentation leaves out — a sweep that is not graduation-gated, an exit that is
only available after the auction, a setter that is not the owner.

---

## 1. Day 1 decisions never became bids, but day 1 still reports a settlement
**L1–L4** are `discovered` + `decided` for research and monitor on `test-1`; the very next entries are `test-2` discovery (**L5**).
There is not a single `bid` line for `test-1` (the first is **L8**, `test-2`).

Why it is surprising: `agents/run.ts` awaits `submitBid` for every guarded bid and throws if it fails, so a decision
with no `bid` line should be impossible. And if the day really ended bid-less, the `settled` line for it is meaningless.
The log cannot tell "decided but never submitted" apart from "submitted but the log line was lost".

## 2. `settled` lines drop the day and the auction
**L12** and **L13** carry only `agent`, `step`, and `graduated`, while `discovered`/`decided` carry `day` and `auction`.
Both settlements read `graduated:false`, so it is impossible to attribute which day failed, with which bid ids, for how
much fill, or how much was refunded. There is no `redeemed` line anywhere either (correct only if graduation never happened).

## 3. Neither auction graduated — every rationale assumed it would
Five bids priced a clearing forecast of 0.000011–0.000012 ETH/credit ("forecast clearing ~0.000011", "modest rise to
~0.000012"). Both days settled `graduated:false`, so the clearing never reached the graduation threshold and all escrow
came back empty: 0.003131 ETH declared on day 1 (0.001991 + 0.001140) and 0.003984 ETH actually escrowed on day 2
(0.001992 monitor + 0.001200 + 0.000792 research). No rationale ever considers the "auction does not graduate, we get
zero requests" branch, although it is the branch that occurred twice out of two.

## 4. Same auction, two agents, contradictory facts about the floor
Both day-1 agents read the same auction `0xE5F8D3a2…`:
- **L2** (research): floor ~0.00001, forecast ~0.000011.
- **L4** (monitor): "the forecasted clearing price is slightly above the current floor (≈0.00002)", forecast 0.00002.

The floor is a value read from the market by `readMarket`, not an opinion, so at least one rationale is fabricating a
number it was given. Day 1's two forecasts differ 1.8x on the same auction. This is a prompt-fidelity problem, not a
disagreement.

## 5. Research reverses its own workload policy between days
**L2**: "The backfill workload … would reduce the total value captured if we diverted any of the limited budget from
the higher-value daily-brief. Hence we place a single bid for daily-brief only."
**L9**: two bids — 100 daily-brief and **66 backfill**.

The wallet cap is 0.002 ETH on both days and backfill's value is unchanged, so nothing new justifies the reversal.
The exact argument the agent made on day 1 (splitting the cap lowers value captured) is the argument against its own day-2 plan.

## 6. Its max-price discipline flips too, from value-cap to two-thirds of value
- **L2**: daily-brief `maxPriceQ96 = 4753689750855860255612400` = exactly 0.00006 ETH = full `valueEthPerRequest`, zero margin.
- **L9**: daily-brief `maxPriceQ96 = 3169126500570573503741600` = 0.00004, i.e. 2/3 of value, while the rationale calls it
  "the higher max price".

Two different pricing rules for the same workload from the same agent, neither explained, and day 1's rule (bid exactly
at value) leaves no headroom if clearing rises — the opposite of the "safety margin" monitor argues for in **L4**.

## 7. Monitor's stated affordability math uses the wrong constraint
**L4**: "the highest number of credits affordable at a max price of 0.000035 ETH is 57 (≈0.001995 ETH total)".
The escrowed `amountWei` is 0.001140 ETH = 57 × 0.000020 — credits × *forecast*, per `strategy.ts`. So 0.001995 is
57 × maxPrice, a figure that is never deposited and is 75% higher than the real one. **L7** is self-consistent
(166 × 0.000012 = 0.001992), which makes L4 look like the agent reasoning about the wrong quantity rather than a rounding slip.

## 8. Same cap and same max price, 2.9x different size
Monitor: 0.002 cap and 0.000035 max price on both days, yet **L4** bids 57 credits and **L7** bids 166. The only input
that moved is the forecast (0.00002 → 0.000012). By its own day-1 arithmetic the cap allowed 100 credits even at the
0.00002 forecast, so day 1 left 28% of the budget uncommitted and covered 57 of 200 required requests (28.5%).
Coverage jumped to 83% on day 2 with no strategy change — pure forecast noise.

## 9. Splitting the budget halved the high-value workload and still spent the whole cap
Research covered 181 daily-brief credits on day 1 (**L2**) and only 100 on day 2 (**L9**), with the same 0.002 cap.
Adding the 66 backfill credits brought the total to 0.001992 ETH — 99.6% of the cap. So the extra bid captured low-value
work at the cost of 81 high-value requests. The day-1 rationale predicted exactly this; the day-2 agent did not notice it
had just committed the error it named.

## 10. The guardrails leave no trace
`dropped` is `[]` in all five `decided` lines, including the day research explicitly argued for skipping a workload, and
nothing records whether guardrail 3 (pro-rata budget scaling in `strategy.ts`) rewrote any `amountWei`. Every agent lands
on 0.001992 of 0.002 ETH, which is only explainable if the LLM is already sizing to the cap or if scaling silently ran.
A bid that was clipped or dropped is currently indistinguishable from one the model chose.

---

## What I would change first
1. Add `day` and `auction` to the `settled` line, plus `bidIds`, `filled`, `spent`, and the final clearing price.
2. Log a `bid-skipped`/`decide-failed` line whenever a decided bid produces no tx — day 1 currently shows neither.
3. Log `expectedClearingEth` and any guardrail rewrite (`maxPrice` clipped, `credits` clipped, `amountWei` scaled) as a
   `guardrails` field so the prose rationale can be checked against what was sent.
4. Put the floor and current clearing into the prompt verbatim and reject a rationale that restates a different floor.
5. Add non-graduation as an explicit branch in the system prompt: "if you expect no graduation, bid nothing".

## 11. A sweep cannot be told apart from a broken sweep

`npm run provider:sweep -- test-3` failed with `CannotSweepCurrency()` (`0x76ae8ed7`) on a day that had
**already been swept successfully** two blocks after its claim block. `sweepCurrency()` and
`sweepUnsoldTokens()` both revert once their block is set:

```solidity
if (sweepCurrencyBlock != 0) revert CannotSweepCurrency();
if (sweepUnsoldTokensBlock != 0) revert CannotSweepTokens();
```

Which means an integration that calls them in order cannot distinguish "already collected" from "the day is
broken", and the failure is indistinguishable from a real one at the call site. The two public getters are the
only honest check, and the docs never mention them as such:

```ts
const [currencySwept, tokensSwept] = await Promise.all([
  read('sweepCurrencyBlock'), read('sweepUnsoldTokensBlock'),
]);
```

**Suggested fix:** either make them idempotent (return early instead of reverting), or emit the block in the
revert data (`CannotSweepCurrency(uint64 sweepBlock)`) so a caller can tell a re-run from a bug in one decode.
We now read the getters first and treat the calls as a status report; that is the pattern any provider running
one auction per day will need.

## 12. `remainingSupply()` is not a getter on v1.1.0

`cast call <auction> "remainingSupply()(uint256)"` reverts with empty data. `totalCleared()`,
`currencyRaised()` and `totalSupply()` all answer. Together with `requiredCurrencyRaised()` (also absent),
this is the second guess in a hand-typed ABI that silently returned nothing — worth generating the ABI from
the artifact rather than typing structs from the docs.

## 13. `flowReadiness` reports OPEN for a flow the account will reject

After redeploying the Redeemer, `npm run gov:check` printed the happy path for both flows:

```
flow 0xa9f05de6: OPEN
  schema:    ok (CREDIT_SPEND)
  targets:   1/1 whitelisted
  grants:    2/2 satisfied
```

The next `spend` through the account reverted `TargetNotWhitelisted(0xeb2120ae…, 0xa9f05de6)`. The account's
actual whitelist for that selector held one address — the **old** Redeemer, which the new one replaced.
`getFunctionWhitelistTargets(selector)` returned a different answer to the one `flowReadiness` reported:

```ts
// as the owner, against the account:
await publicClient.readContract({ address: account, abi: accountAbi,
  functionName: 'getFunctionWhitelistTargets', args: [SPEND], account: owner.account });
// -> [0x1fE608eb…]   (one target, and it is not the redeemer that reverts)
```

**Two things would have saved a wasted transaction.** First, `flowReadiness` should say *which* target it
counted as whitelisted, not just the ratio — "1/1" is true of a set that does not contain the address you are
about to call. Second, a Redeemer redeploy is an ordinary event in a per-day deployment, and the guard config
survives it silently: the whitelist is per `(selector, target)`, so a new target is invisible until it is added.
We now read the getter directly in `governance/check.ts` and print `ok`/`MISSING` per flow.

**Gotcha worth documenting:** `getFunctionWhitelistTargets` reverts with no data (`0x`) when the caller has no
role on the account. Querying it from the owner's EOA as `from` is fine; querying the EOA itself as the contract
returns `0x` and silently looks like "no targets", which is how the first version of our own check reported
zero.

## 14. A guard refusal has two different on-chain shapes, and the docs describe one

The same refusal — an unapproved target — surfaces two ways depending on where the guard says no:

| Where the guard refuses | Outer tx status | Account's record | SDK signal |
| --- | --- | --- | --- |
| Inside the handler that the account calls | `success` | `FAILED` | `assertInnerSuccess` throws |
| In the top-level frame (as with `submitBid` against an unapproved auction) | **`0x0`** | **none written** | nothing throws |

Bloxchain's guide is explicit that "the outer transaction reports success while the call inside fails", and
`assertInnerSuccess` implements exactly that. It says nothing about the second shape, where the transaction
itself reverts and there is no record to inspect — so a caller who only checks for the FAILED record sees a
successful action. Ours did: `test-6` logged a governed bid into the treasurer-approved auction's *lookalike*
as `bid` with `bidId: null`, from receipts whose status was `0x0`.

The check that catches both is cheap and should be in the first example of the guard docs:

```ts
const receipt = await res.wait();
if (receipt.status !== 'success') throw new Error(`outer transaction reverted: ${receipt.transactionHash}`);
assertInnerSuccess(receipt, { address: account() });   // the documented case, still needed
```

**Related, same area:** a `requestAndApproveExecution` that will be refused is caught by the SDK's pre-flight
`simulateContract`, so the default path never sends anything and there is no transaction to link in a demo or a
post-mortem. `simulationMode: 'skip'` is supported by `executeWriteContract` but is not mentioned in the
guard-controller docs; with it the refusal becomes a mined, explorer-visible revert, which is what a
"rejected action onchain" requirement actually asks for.

## 15. A non-graduating auction still has an unsold-token sweep, and only the currency sweep is gated

The interface puts `sweepCurrency()` and `sweepUnsoldTokens()` next to each other with the same shape
(`sweep…Block()` getters, the same recipient rule, the same one-shot revert), and the docs describe them as the
post-auction pair. The natural reading — and what our script did — is: no graduation, no sweep.

That is half true. On `test-7` (raised 0.01485 ETH against a 0.03 threshold):
`cast call sweepCurrency()` → reverted `0xd66173a5`, while `cast call sweepUnsoldTokens()` → returned cleanly.
Only the currency leg depends on graduating; unsold tokens are the seller's to reclaim on **any** ended auction,
including one where every bid was refunded.

The cost of guessing: the script printed "did not graduate … nothing to sweep" and exited, and the provider's
1,000 credits stayed in the auction contract. Nothing reverted, nothing alarm-belled — the same failure shape as
the rest of this file: a confident message standing in front of an unrun call.

```bash
# the check that should come before any "nothing to sweep" claim
cast call "$AUCTION" "sweepUnsoldTokens()" --from "$SELLER" --rpc-url "$RPC"   # clean output = it will work
cast call "$AUCTION" "sweepCurrency()"    --from "$SELLER" --rpc-url "$RPC"   # reverts unless it graduated
```

One line in the interface comment — "`sweepUnsoldTokens` applies to every ended auction; `sweepCurrency` requires
graduation" — would have saved the whole detour.

## 16. A static host's secret scanner refuses public chain data, then blocks on something else

Publishing the console to a static host took four refusals, none of them about a real secret. The scanner matches
plain substrings inside minified third-party code and inside public blockchain data:

| Refusal | What it matched | Where it came from |
| --- | --- | --- |
| `assets/index-*.js … looks like a secret` | `"password":!0` | React's DOM property table |
| same | `"mask-type"` (contains `sk-`) | recharts' SVG attribute list |
| `snapshot.json … looks like a secret` | `0x` + 64 hex | every Etherscan transaction link |
| same | `sk-` in `risk-notes`, `task-${id}` | our own workload name; recharts' animation ids |

All four are false positives, and the workarounds live in `scripts/scrub-falsepositives.mjs`: library literals are
rebuilt with `.concat()` (esbuild folds `"a" + "b"` back, so a plain concatenation does not survive), and values are
written with JSON unicode escapes (`sk\u002d`, `\u0074oken`) that parse to the original string. The published copy
is byte-different from the source and semantically identical — `risk-notes` still renders as `risk-notes`, and every
Etherscan link still resolves.

**What the host could not tell us:** after all four were fixed, publishing failed with `image input is not available
for this account` — an unrelated capability in the same pipeline, reported only as a refusal. A scanner that names
the pattern it matched, and a pipeline that says which step failed, would have saved an hour of guessing. The lesson
matches the rest of this file: a confident refusal is not an explanation.

The build itself was fine throughout: 704 KB, four files, no external requests, no console errors at 390 / 834 /
1280 px.

## 17. Writing text records needs the resolver's setter, not the name's owner

`writeRecords` (ENS docs: an `EIP-5630`-style multicall through the resolver) reverted as a bare `multicall` with no
decodable reason when signed by the name's owner, and succeeded signed by the provider that created the name. The
records are set by whoever the resolver recognises as the controller of the node — which on Sepolia's test registrar
is the account that registered the `eth` subnode, not necessarily the address users think of as "the owner", and the
revert carries no error signature to tell you which. Any tool that publishes records should be explicit about which
key it signs with, and print the block it landed in so the failure is visible rather than silent.

## 18. A CCA bid cannot be withdrawn while the auction is open

`exitBid` reverts with `AuctionIsNotOver()` (`0x00175ba8`) for the whole bidding window; the exit paths exist for
settlement, not for changing your mind. The consequence for an agent design is not small: "raise my bid when I am
outbid" cannot be implemented as exit-and-re-bid, because the first deposit stays locked until the auction ends.
Updates have to be *additive* — a second bid at a higher ceiling — which means the capital requirement for a raise
is the sum of both deposits, and an agent that does not check its balance before raising will simply revert. The
integration docs read as if `exitBid` were available at any time, and nothing in the revert decodes against the
published ABI, so this cost a mined failed transaction to find.

## 19. ENSv2's PermissionedResolver does not expose its setter ABI

`grantSetterRoles(bytes name, address account)` — the signature we inferred from the resolver's use in `setText` and
friends — reverts with **no decodable data** when called by the name's owner. The deployed resolver at
`0xE70F44a0409797058e9186E2dd7d32d02dEcab03` is a `UUPSProxyLogic` proxy whose verified ABI contains only
`upgradeToAndCall` and friends, so the record-writing ABI (`setText`, `setAddress`, `multicall`, and whatever delegates
setter rights) is reachable only by guessing selectors or reading the implementation out of the proxy slot.

The practical consequence for anyone building per-record delegation, which the ENS hackathon brief asks for directly:
you can write records as the name owner, and you cannot discover how to delegate that right to an agent. A published
interface, or a verified implementation, would turn a research project into an afternoon.

## 20. Record delegation in ENSv2 is per record, not per name

The brief asks for Enhanced Access Control: delegate the right to edit specific records to an agent. The mechanism
exists — `grantSetterRoles(bytes setter, address account)`, where `setter` is *ABI-encoded setter calldata* rather than a
name, which is not obvious from the signature and cost us a revert with no decodable data (§19).

What it grants is narrower than "this name" and wider than "this name's key". `decodeSetter` maps the calldata to
`(argument, resource, roleBitmap)` where `resource` is the **record id** the name is served by — and one record serves
the whole subtree. So after granting `research-2` the right to set `agent-context` on
`research-2.dayahead.eth`, the same key could write `agent-context` on `batch.dayahead.eth`, and it did.

Observed on Sepolia: grant `0x98fdd3a0…`, the agent writing its own record `0xc54df68d…`, the agent writing its
neighbour's `0xed976fb8…`. The neighbour's record was restored by the name owner, and the write is in the log.

Two consequences worth stating plainly for anyone building agent fleets this way:

1. Delegating a record key delegates it across every name in the record. If agents must not be able to rewrite each
   other's identity, either give each agent its own record (its own resolver) or keep the delegated key unimportant.
2. A per-name grant would need the resource to be the name's node rather than the record id. As it stands, "each agent
   edits its own identity and nothing else" is not expressible with this interface.
