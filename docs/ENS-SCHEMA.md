# The ENS record schema

`dayahead.eth` is not a nickname for this project; it is the configuration. Everything an agent or the console needs
is a text record, and every one of them has a reader in this repo. This page is the schema, so someone else can
resolve the name and join the market without our code.

Written while building against ENSv2's permissioned resolver on Sepolia (all records for `dayahead.eth` and its
subnames are served by one resolver, written in a single multicall).

## Root name

| key | standard | example | read by |
| --- | --- | --- | --- |
| `description` | ENSIP-5 | `DayAhead: a day-ahead market for AI inference capacity` | humans, the ENS app |
| `url` | ENSIP-5 | `https://dayahead.vercel.app` | the ENS app renders it as the name's site |
| `dayahead.gateway` | ours | `https://dayahead-gateway.onrender.com` | `agents/redeem.ts`, the console's live band |
| `dayahead.redeemer` | ours | `0xeb21…27eb` | every agent, before it spends a credit |
| `dayahead.next` | ours | `test-16` | `discover()`, when no day is named |
| `dayahead.agents` | ours | `research,batch,monitor,treasury` | the console, `gov:check` |
| `dayahead.policy.account` | ours | `0xd79f…073c` | the console's governance panel |
| `dayahead.policy.bid` | ours | comma-separated auction addresses | a reader checking what the treasurer allowed |
| `dayahead.policy.spend` | ours | comma-separated redeemer addresses | same |
| `dayahead.policy.updated` | ours | ISO timestamp | same, so a stale copy is obvious |

The policy records are a **readable copy**: the account's own whitelist is the authority, and the console shows both
side by side. `gov:approve-day` republishes them on every daily approval, and `npm run gov:publish-policy` republishes
on demand.

## Agent subnames

`research.dayahead.eth`, `batch.…`, `monitor.…`, `treasury.…`

| record | standard | value |
| --- | --- | --- |
| address | ENSIP-9 (`addr`) | the account that bids — for `treasury`, the governed `BasicAccount`, not the agent key |
| `agent-context` | ENSIP-26 (draft) | a sentence describing what this agent buys, for other agents to read |
| `description` | ENSIP-5 | same, for humans |

`agent-context` is the interesting one: it is the emerging convention for "an agent a human or another agent can
discover", and it is exactly the label this project needs — these agents are addresses whose purpose is a record.

## The fleet: a subtree that changes

The agents are not a fixed list. Each one is a subname with a **status** and a **generation**, and the root publishes
the roll of the fleet. That is what makes the set of agents readable from the chain rather than from a file:

| record | on | value |
| --- | --- | --- |
| `dayahead.agents` | the root | the roll: `batch,monitor,treasury,research-2` — the authority for "who is in the fleet" |
| `agent-status` | the agent's own name | `live` or `pruned` |
| `agent-generation` | the agent's own name | which generation of its role this is (`1`, `2`, …) |
| `agent-parent` | the agent's own name | the name it was spawned under |
| `agent-endpoint[mcp]` | the agent's own name | ENSIP-26: where to reach the market it buys from |

**Spawning** (`npm run fleet:spawn -- research`) creates a new generation of a role: a fresh wallet, funded from the
provider, registered with the bid-cap hook (an unregistered address cannot bid at all — the hook enforces it), a
profile derived from the role's, and a subname carrying the records above. The new label is the next free generation,
so a spawn never reuses a retired name.

**Pruning** (`npm run fleet:prune`) retires the weakest agent on evidence: verified completions per ETH spent,
computed from the agents' own log. The name keeps its address and its history — anyone can audit what it did — and
gains `agent-status: pruned` plus a context record naming the reason and the successor. It is removed from the root's
`dayahead.agents` roll, which is what "no longer in the fleet" means.

**The loop** (`npm run fleet:cycle`) does both in one turn: rank, retire the weakest if one is clearly weakest,
regrow its role as a new generation. It refuses to act when no agent is below the fleet median, and refuses to prune
an agent with less than two days of evidence — an evolutionary loop that cannot find a loser should do nothing.

## The registry link (ENSIP-25)

An ENS name that only *claims* to be an agent is a claim. ENSIP-25 makes it verifiable from both directions: the
registry entry names its ENS name, and the ENS name carries a text record whose key contains the registry and the
agent id.

| record | on | value |
| --- | --- | --- |
| `dayahead.registry` | the root | the registry contract and its ERC-7930 interoperable address |
| `agent-registration[<registry>][<agentId>]` | each agent's name | `1` — an attestation by the name owner |

`<registry>` is the ERC-7930 address, not the bare contract address: version `0x0001`, chain type `0000` for EVM, the
EIP-155 chain id length-prefixed, then the address. Sepolia's chain id needs three bytes, so DayAhead's key is

```
agent-registration[0x0001000003aa36a714bdd6d6b145dcf01a473219364a1cc733fb45b12e][1]
```

The registry itself is `AgentRegistry` at `0xBDd6d6b145dcF01A473219364a1cc733fB45B12E` — a minimal registry with the
shape this ENSIP expects: an id per agent that never repeats, a URI, a declared ENS name, and an owner who alone can
change them. Each agent registered **itself**, so the entry's owner is the agent's own account, not the provider. It is
not the canonical ERC-8004 deployment, and the record key says which registry is meant precisely so that distinction
survives.

## Delivery-day subnames

`test-16.dayahead.eth`, `auto-20261205.dayahead.eth`, …

| record | standard | example | read by |
| --- | --- | --- | --- |
| address | ENSIP-9 | the auction | ENS-aware block explorers can link it |
| `dayahead.auction` | ours | `0xD8f7…5e7f` | `discover()` |
| `dayahead.credit` | ours | `0x8c22…79f4` | `discover()`, the gateway |
| `dayahead.window` | ours | `1764854400-1764940800` | humans (unix seconds — **not** blocks) |
| `dayahead.hook` | ours | `0x0b44…5b71` | `discover()`, when a day is hook-gated |
| `dayahead.reserve` | ours | `0.005` | the console's rule row |
| `dayahead.floor` | ours | `0.00001` | same |
| `dayahead.supply` | ours | `1000` | same |

`dayahead.reserve`, `dayahead.floor` and `dayahead.supply` exist because `requiredCurrencyRaised` is **not** a
getter on the auction — it only appears inside the factory's `AuctionCreated` config blob. Publishing the terms on
the day means a reader with only the name can see what the auction had to raise, without decoding an event.

## Resolving it yourself

```bash
npm run check-ens                 # every record discover() reads, with the values
npx tsx scripts/check-ens.ts test-16
```

or with any ENS client: `resolve(dayahead.eth)`, then read `dayahead.gateway` and `dayahead.redeemer`; read
`dayahead.next` for the current day, and that day's `dayahead.auction` for the market.

## What is deliberately not here

- **No primary names (reverse resolution).** On this ENSv2 deployment the classic reverse registrar at
  `0x084b1c3C…8148` reverts for our wallets (`execution reverted`, no data), so `treasury.dayahead.eth` will not show
  up as the account's primary name in a block explorer. The forward records are the interface; the reverse is a
  cosmetic win we could not get without guessing at an undocumented path.
- **No `contenthash`.** Pinning the console build to IPFS would let the name open the app; without a pinning service
  in this environment the record would be a promise rather than a link. The `url` record is the honest substitute.
- **No CCIP-Read / wildcard resolver.** Day records are written per day rather than resolved on demand. A wildcard
  resolver over `*.days.dayahead.eth` is the obvious upgrade — it would make a new day a namespace event rather than
  twelve writes — and it is listed as future work rather than pretended.
