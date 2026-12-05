# DayAhead: implementation guide and roadmap
## What you are building

**Done means:** on Sepolia, one provider auctions 1,000 inference credits in a Uniswap CCA. Four agents find the auction through ENS and bid with LLM-chosen budgets and maximum prices. The auction graduates, agents claim credits and spend them for real completions, and a governed agent's bid into a fake auction reverts onchain. All of this shows live in a one-screen console.

**Status (read off Sepolia, not assumed).** TypeScript typechecks against viem 2.58, zod 4, `@bloxchain/sdk` 2.0.2 and React 19 with no unused locals; `forge build` is clean, `forge test` passes 8 of 8 and `npm test` passes 85 of 85. 19 delivery days have run, 15 of them graduating; test-16 settled 990 of 1,000 credits for 0.010492 ETH, and the clearing it settled at — 1.06e-5 — is the price an escalated bid set, which is the escalation path working rather than merely being logged. `test-1` raised nothing because both agents decided and never bid. `test-2` raised 0.003984 ETH against a 0.005 threshold and did not graduate, so the redeem path never ran. `test-3` and `test-4` graduated and closed the loop. `test-5` is the widest run so far: three agents, the first governed bid through the Bloxchain account, both exit paths in one auction, one bid priced exactly at the final clearing price, 995 of 1,000 credits sold for 0.01788 ETH at 1.8e-5, and `BidCapHook` live and enforcing in a real auction.

**The gaps are now specific, and each one is a failure path rather than a missing feature.** The governed leg closed on `test-5`: bid, exit, claim, spend and completion all through `GOVERNED_ACCOUNT`. The first spend reverted `TargetNotWhitelisted` because the account's whitelist still held the old Redeemer from before the redeploy; `npm run gov:allow-redeemer` fixed it, and `governance/check.ts` now reads the whitelist on chain because `flowReadiness` reported that flow `OPEN` anyway. `research`'s paid job came back empty after two attempts in that same run, so the gateway now falls back to an extractive summary built from the source, and all four workload kinds have a fixture in `agents/sources/`. `monitor` ran for the first time in `test-6`, bid 200 credits and redeemed a verified completion; that run also captured the rejection of an unapproved auction as a mined failed transaction, and it exposed four bugs in our own tooling — a failed transaction logged as a bid, a lost error selector, tick hints from the wrong auction, and a bid priced out between decide and send, all since fixed. `test-7` closed the last chain gap: opened with `REQUIRED_RAISE=0.03` it did not graduate (0.01485 ETH raised against 0.03), all four agents bid, and each refund is a transaction — 0.02395 ETH returned in total, nothing claimed because nothing graduated. It also exposed two more of our own bugs, both fixed: the sweep script stopped on a non-graduating day and left the seller's 1,000 unsold credits in the auction behind a message saying there was nothing to sweep (only `sweepCurrency` is graduation-gated), and the agents treated the profile's `walletCapEth` as a budget when the wallet held less (`affordableCredits` now measures every bid against the live balance). The console is now complete and **live at <https://dayahead.vercel.app>**, with the gateway it calls hosted at <https://dayahead-gateway.onrender.com> and published in ENS (Vercel builds from `vercel.json`;
`npm run build` is the static build and does not touch the chain, so the deployment needs no secrets): `npm run web` renders eight numbered sections (plus the stack footer) from `web/public/snapshot.json`, a file built
by `npm run web:snapshot` out of the append-only log plus a chain read of every auction — no RPC key in the
browser and no figure typed by hand. Its numbers are covered by `shared/panel.test.ts` (13 tests), and the
layout is checked at 390 / 834 / 1280 px for horizontal overflow, clipped text and failed requests. `docs/RUNS.md` holds every address, block and hash.

**The finished demo, in order**

1. The console's only input is the provider's ENS name. It finds tomorrow's auction, the credit token, the delivery window and the four bidders from records.
2. The agents read the market, ask an LLM how many credits to buy and at what maximum price, apply hard limits, and bid.
3. The clearing price climbs block by block, and the batch agent drops out once the price passes what its work is worth.
4. The auction graduates; agents exit their bids and claim credits.
5. An agent spends one credit at the Redeemer, and the gateway returns a real completion.
6. The governed agent is told to bid into a lookalike auction, and its Bloxchain account reverts with `TargetNotWhitelisted`.

**Deliverables**

| Deliverable | Where it lives | Proves |
| --- | --- | --- |
| CapacityCredit, Redeemer, BidCapHook | `contracts/src` | Your own Solidity: fixed supply, metered redemption, anti-hoarding hook |
| One auction per delivery day | Created through Uniswap's CCA factory by `provider/open-day.ts` | Real CCA use (Uniswap prize) |
| Provider name, day subname and agent subnames | ENS on Sepolia, written by `provider/setup-ens.ts` and `open-day.ts` | Discovery with no hardcoded addresses (ENS prize) |
| Governed bidder | BasicAccount plus the `governance/` scripts | Allowed and rejected actions onchain (Bloxchain prize) |
| Inference gateway | `provider/gateway.ts` | Credits buy something real |
| Four agents | `agents/` and `governance/governed-agent.ts` | LLM decisions behind hard limits |
| Console | `web/` | Judges see it at a glance |
| README, `FEEDBACK.md`, video, forms | Repo root and submission | Qualification evidence |

## System design

Six parties take part in a delivery day. Only two of them, the provider's scripts and the agents, are code you run continuously; the rest are contracts and records.

&#91;embedded content: One delivery day as a sequence · 11 steps across 6 parties\]

Steps 1–4 happen before bidding opens, steps 5–8 during the roughly 24-minute auction, and steps 9–10 after it ends. Step 11 is the demo's attack, which you can run at any point during the auction.

| Component | Runs where | Code | Talks to |
| --- | --- | --- | --- |
| Provider scripts | Your laptop | `provider/*.ts` | CCA factory, CapacityCredit, Redeemer, ENS resolver |
| Inference gateway | Always-on host | `provider/gateway.ts` | Sepolia (reads `Spent`), ENS, the model API |
| Plain agents | Your laptop or the same host | `agents/*.ts` | ENS, the auction, the gateway, the Redeemer, the LLM |
| Governed agent | Same | `governance/governed-agent.ts` | Same, but bids and spends through the BasicAccount |
| Treasurer | Your laptop (owner key) | `governance/approve-day.ts` | ENS (read), the BasicAccount (whitelist) |
| Console | Static host (Vercel or Netlify) | `web/` | ENS, the auction (read only), the gateway's log |
| Contracts | Sepolia | `contracts/src/*.sol` plus Uniswap's CCA and Bloxchain's BasicAccount | — |

## Setup

The whole project is one TypeScript repo with a Foundry folder inside. Every script reads `.env` through Node's `--env-file`, so you need Node 22 or later.

**Tools:** Node 22+, Foundry (`forge`), git, a Sepolia RPC URL (Alchemy or Infura free tier), a browser wallet for the ENS App, and an API key for any OpenAI-compatible LLM endpoint.

**Repo layout**

```text
dayahead/
  contracts/          Foundry: CapacityCredit, Redeemer, BidCapHook, tests
  shared/             cca.ts (auction ABI, Q96 maths, steps, exit planner), ens.ts, config.ts, abis.ts
  provider/           setup-ens.ts, open-day.ts, gateway.ts, sweep.ts
  agents/             llm.ts, market.ts, strategy.ts, bid.ts, settle.ts, redeem.ts, run.ts, profiles/*.json
  governance/         blox.ts, mint-account.ts, configure.ts, check.ts, approve-day.ts, governed-agent.ts
  web/                Vite + React console
  .env.example  package.json  README.md
```

**Keys.** Use a fresh key for each role and never reuse a mainnet key.

| Key | Does | Needs Sepolia ETH for |
| --- | --- | --- |
| `PROVIDER_PK` | Deploys contracts, opens auctions, writes ENS records, sweeps | Gas, plus the ENS registration |
| `AGENT_RESEARCH_PK`, `AGENT_BATCH_PK`, `AGENT_MONITOR_PK` | Plain-wallet bidders | Bids up to their caps (0.02, 0.012, 0.008 ETH) plus gas |
| `OWNER_PK` | The human treasurer: mints and configures the BasicAccount, approves each day | The mint is the biggest single cost: Bloxchain's official file lists about 76.7M gas observed on Sepolia, sent with a 100M limit. Multiply by the current gas price before you start |
| `BROADCASTER_PK` | Submits the governed account's signed requests; also exits and claims its bids | Gas |
| `RECOVERY_ADDRESS` | Can recover the account's ownership | Nothing |
| `AGENT_GOVERNED_PK` | The governed agent's own key; it only signs | Nothing |
| `GOVERNED_ACCOUNT` | The BasicAccount itself | Its bid budget (0.008 ETH) |

Faucets rate-limit, so collect Sepolia ETH on the first hour.

**Commands, in order**

```bash
unzip dayahead-starter.zip && cd dayahead && git init
cp .env.example .env          # fill it in
npm install && npm run typecheck
cd contracts
forge install OpenZeppelin/openzeppelin-contracts foundry-rs/forge-std
forge build && forge test -vv
forge create src/Redeemer.sol:Redeemer --rpc-url $SEPOLIA_RPC_URL \
  --private-key $PROVIDER_PK --broadcast --constructor-args <provider address>
cd ..                         # put the Redeemer address in .env as REDEEMER
```

The scripts read `contracts/out/CapacityCredit.sol/CapacityCredit.json`, so always run `forge build` before `npm run provider:open-day`. The `npm run` names for every later step are in the README and in the roadmap below.

## Auction design

Each delivery day is one CCA selling 1,000 credits for ETH over 121 Sepolia blocks (about 24 minutes). The floor is 0.00001 ETH per credit, and the auction graduates once it has raised 0.005 ETH. Every value below was checked against the CCA source (`Uniswap/continuous-clearing-auction`, read for this guide), and the arithmetic was run in `shared/cca.ts`.

**Parameters** (the `AuctionParameters` struct, in order)

| Field | Value | Why |
| --- | --- | --- |
| `currency` | `address(0)` (ETH) | `submitBid` becomes payable with `msg.value == amount`; ERC-20 currency would go through Permit2 |
| `tokensRecipient`, `fundsRecipient` | Provider | Receives unsold credits and the ETH raised |
| `startBlock` | Current block + 25 | About 5 minutes to deploy, fund and publish first |
| `endBlock` | `startBlock` + 121 | Must equal start plus the sum of step lengths |
| `claimBlock` | `endBlock` | Claims open as soon as the auction ends |
| `tickSpacing` | `Q96 / 10,000,000` = `7922816251426433759354` | 0.0000001 ETH per credit, 1% of the floor |
| `validationHook` | `address(0)`, or BidCapHook | Stretch: only registered agents, at most 0.02 ETH each |
| `floorPrice` | 100 × tick = `792281625142643375935400` | 0.00001 ETH per credit. It must be a multiple of the tick and at least 2^32 + 1 |
| `requiredCurrencyRaised` | 0.005 ETH | Half the supply at the floor, so your four agents can graduate it |
| `auctionStepsData` | `0x00c35000000000783d09000000000001` | Two steps: 50,000 mps for 120 blocks, then 4,000,000 mps for 1 block |

Supply is `1000e18`, and one credit buys one request of up to 1,000 output tokens.

**Price units.** Prices are Q96 fixed point: currency base units per token base unit, multiplied by 2^96. Both ETH and the credit have 18 decimals, so the price in ETH per credit is simply `priceQ96 / 2^96`. Use `ethToQ96`, `q96ToEth` and `roundDownToTick` in `shared/cca.ts`. A bid's maximum price must be on a tick boundary, strictly above the current clearing price, and at or below the maximum bid price. For 1,000 credits that maximum is about 8.5 × 10^16 ETH per credit, so it will never bind.

**Supply schedule.** Steps are packed 8-byte words: a 3-byte `mps` followed by a 5-byte block count. `mps` counts ten-millionths of the supply, so 1e7 is the whole supply, and `mps × blocks` must sum to exactly 1e7. This schedule releases 60% over 120 blocks and 40% in the final block, the same shape as Uniswap's own example. The CCA docs warn that the final block must sell a meaningful amount, because the final price would seed a v4 pool.

**How bidding works.** A bid is a budget in ETH plus a maximum price. Every block, all active bids pay one clearing price, and a bid stops buying once the clearing price passes its maximum. A bid placed late only buys from the supply still to be released, which is why agents should bid early.

**Lifecycle, as the contract enforces it**

1. `factory.initializeDistribution(token, supply, abi.encode(params), salt)` deploys the auction. `factory.getAuctionAddress(..., sender)` predicts its address first.
2. The provider transfers the full supply to the auction and calls `onTokensReceived()`. Until then every bid reverts with `TokensNotReceived`.
3. Between `startBlock` and `endBlock - 1`, agents call `submitBid(maxPriceQ96, amount, owner, prevTickPriceQ96, hookData)` with `value = amount`. The hint is the highest initialized tick below the maximum price, read from `TickInitialized` events; the floor is always one.
4. After `endBlock`, anyone calls `checkpoint()` once to write the final checkpoint.
5. Every bid is exited on one of two paths. `exitBid(id)` handles bids whose maximum is strictly above the final price, or any bid if the auction didn't graduate (a full refund). `exitPartiallyFilledBid(id, lastFullyFilledBlock, outbidBlock)` handles bids priced at or below the final price. `planExit()` in `shared/cca.ts` computes both hints from the `CheckpointUpdated` events, using the same rules as the contract.
6. `claimTokensBatch(owner, ids)` sends credits to the bid owner; anyone may call it. The provider then calls `sweepCurrency()` and `sweepUnsoldTokens()`.

**Expected outcome with the four sample profiles.** At the floor, total demand is 1,850 requests against 1,000 credits, so the price must rise. The batch agent values its work at 0.000015 ETH per request and should drop out once the price passes that. The three agents with deadlines should be filled. This is the moment to show in the demo; the exact clearing price depends on what the LLMs bid.

## Contracts

You write three small contracts; the auction itself is Uniswap's, created through the factory. All three compile with solc 0.8.26. The Foundry tests in `contracts/test/DayAhead.t.sol` compile but haven't been run; run `forge test -vv` first thing.

**CapacityCredit**: fixed supply, minted once to the provider; only the Redeemer can burn.

```solidity
contract CapacityCredit is ERC20 {
    address public immutable provider;
    address public immutable redeemer;
    uint64 public immutable windowStart; // unix seconds, inclusive
    uint64 public immutable windowEnd;   // unix seconds, exclusive
    uint32 public immutable maxOutputTokens;

    error NotRedeemer();
    error BadWindow();

    constructor(string memory name_, string memory symbol_, address provider_, address redeemer_,
        uint256 supply_, uint64 windowStart_, uint64 windowEnd_, uint32 maxOutputTokens_) ERC20(name_, symbol_) {
        if (windowEnd_ <= windowStart_) revert BadWindow();
        provider = provider_; redeemer = redeemer_;
        windowStart = windowStart_; windowEnd = windowEnd_; maxOutputTokens = maxOutputTokens_;
        _mint(provider_, supply_);
    }

    /// The Redeemer passes its own msg.sender as `from`, so nobody can burn someone else's credits.
    function burnFrom(address from, uint256 amount) external {
        if (msg.sender != redeemer) revert NotRedeemer();
        _burn(from, amount);
    }
}
```

**Redeemer**: one contract for every day. It checks the delivery window, burns credits and emits the event the gateway serves against.

```solidity
contract Redeemer {
    address public immutable provider;
    mapping(address => bool) public isCredit;
    // Keyed by spender, not by job id alone: a job id is private to one agent, so a global set let
    // anyone watching the mempool burn 1 wei against it and make the real spend revert.
    mapping(address => mapping(bytes32 => bool)) private jobUsedBy;

    event CreditRegistered(address indexed credit);
    event Spent(address indexed credit, address indexed spender, uint256 amount, bytes32 indexed jobId);

    error NotProvider(); error UnknownCredit(address credit); error ZeroAmount();
    error JobAlreadyUsed(bytes32 jobId); error OutsideWindow(uint64 start, uint64 end, uint256 nowTs);

    constructor(address provider_) { provider = provider_; }

    function register(address credit) external {
        if (msg.sender != provider) revert NotProvider();
        isCredit[credit] = true;
        emit CreditRegistered(credit);
    }

    function spend(address credit, uint256 amount, bytes32 jobId) external {
        if (!isCredit[credit]) revert UnknownCredit(credit);
        if (amount == 0) revert ZeroAmount();
        if (jobUsedBy[msg.sender][jobId]) revert JobAlreadyUsed(jobId);
        CapacityCredit c = CapacityCredit(credit);
        uint64 start = c.windowStart(); uint64 end = c.windowEnd();
        if (block.timestamp < start || block.timestamp >= end) revert OutsideWindow(start, end, block.timestamp);
        jobUsedBy[msg.sender][jobId] = true;
        c.burnFrom(msg.sender, amount);
        emit Spent(credit, msg.sender, amount, jobId);
    }
}
```

**BidCapHook** (stretch): a CCA validation hook. The auction calls `validate()` before every bid with itself as `msg.sender`, and a revert blocks the bid (it bubbles up as `ValidationHookCallFailed`).

```solidity
contract BidCapHook is IValidationHook {
    address public immutable provider;
    uint256 public immutable maxCurrencyPerBidder;
    mapping(address => bool) public isAgent;
    mapping(address => mapping(address => uint256)) public bidTotal; // auction => owner => wei

    error NotProvider(); error NotRegisteredAgent(address owner); error OverBidderCap(address owner, uint256 total, uint256 cap);
    event AgentSet(address indexed agent, bool allowed);

    constructor(address provider_, uint256 cap_) { provider = provider_; maxCurrencyPerBidder = cap_; }

    function setAgent(address agent, bool allowed) external {
        if (msg.sender != provider) revert NotProvider();
        isAgent[agent] = allowed;
        emit AgentSet(agent, allowed);
    }

    function validate(uint256, uint128 amount, address owner, address, bytes calldata) external {
        if (!isAgent[owner]) revert NotRegisteredAgent(owner);
        uint256 total = bidTotal[msg.sender][owner] + amount;
        if (total > maxCurrencyPerBidder) revert OverBidderCap(owner, total, maxCurrencyPerBidder);
        bidTotal[msg.sender][owner] = total;
    }
}
```

**Tests** (`DayAhead.t.sol`, eight cases): spend burns and emits; a job ID can't be reused by the same spender, but two agents can spend the same one; only the Redeemer burns; spending outside the window reverts; unknown credits revert; the hook caps each agent per auction but not across auctions; the hook rejects unregistered owners.

**Deploying.** Load the env into your shell with `set -a; source .env; set +a`, then:

```bash
cd contracts
forge create src/Redeemer.sol:Redeemer --rpc-url $SEPOLIA_RPC_URL --private-key $PROVIDER_PK \
  --broadcast --constructor-args <provider address>
# stretch only: cap each bidder at 0.03 ETH per auction. It is cumulative across a bidder's bids in one
# auction, and research's two bids are 0.018 + 0.008 = 0.026 once the deposit is credits x maxPrice, so a
# 0.02 cap would revert a legitimate second bid
forge create src/BidCapHook.sol:BidCapHook --rpc-url $SEPOLIA_RPC_URL --private-key $PROVIDER_PK \
  --broadcast --constructor-args <provider address> 30000000000000000
```

CapacityCredit is deployed fresh each day by `provider/open-day.ts`. Verify all three on Etherscan (`forge verify-contract`), because judges click those links.

## Provider service and inference gateway

The provider runs four scripts and one server. `setup-ens.ts` runs once, `open-day.ts` once per delivery day, `gateway.ts` all the time, and `sweep.ts` after each auction.

| Script | Command | What it does |
| --- | --- | --- |
| `provider/setup-ens.ts` | `npm run provider:setup-ens` | Writes the root's description, gateway URL, Redeemer and agent list, plus each agent's address and `agent-context` |
| `provider/open-day.ts` | `npm run provider:open-day -- dec-05` | Deploys the day's credit, creates and funds the auction, registers the credit, publishes the day subname |
| `provider/gateway.ts` | `npm run gateway` | Sells completions for credits through a 402-style flow |
| `provider/sweep.ts` | `npm run provider:sweep` | Collects the ETH raised and any unsold credits |

**The core of `open-day.ts`**, which encodes the struct exactly as the factory decodes it:

```ts
const configData = encodeAbiParameters(
  parseAbiParameters('(address currency, address tokensRecipient, address fundsRecipient, uint64 startBlock, uint64 endBlock, uint64 claimBlock, uint256 tickSpacing, address validationHook, uint256 floorPrice, uint128 requiredCurrencyRaised, bytes auctionStepsData)'),
  [{ currency: zeroAddress, tokensRecipient: me, fundsRecipient: me, startBlock, endBlock, claimBlock: endBlock,
     tickSpacing: TICK, validationHook: hook, floorPrice: FLOOR, requiredCurrencyRaised: REQUIRED,
     auctionStepsData: encodeSteps(STEPS) }],
);
const salt = keccak256(stringToHex(`dayahead:${ROOT}:${DAY}`));
const auction = await publicClient.readContract({ address: CCA_FACTORY, abi: factoryAbi,
  functionName: 'getAuctionAddress', args: [credit, SUPPLY, configData, salt, me] });
await send(provider.writeContract({ address: CCA_FACTORY, abi: factoryAbi, functionName: 'initializeDistribution', args: [credit, SUPPLY, configData, salt] }));
await send(provider.writeContract({ address: credit, abi: creditAbi, functionName: 'transfer', args: [auction, SUPPLY] }));
await send(provider.writeContract({ address: auction, abi: auctionAbi, functionName: 'onTokensReceived' }));
await send(provider.writeContract({ address: redeemer, abi: redeemerAbi, functionName: 'register', args: [credit] }));
```

It then writes the day's records in a single ENS multicall: the auction, credit and window, the auction as the subname's address record, and `next = dec-05` on the root. Set `DEMO_WINDOW=1` so the delivery window opens immediately; otherwise it opens at the next UTC midnight. The factory is v1.1.0 at `0xCCccCcCAE7503Cac057829BF2811De42E16e0bD5` on Sepolia, per Uniswap's deployments page. Check it on Etherscan in the first spike.

**The gateway's 402-style flow.** The agent learns the price from the gateway, pays onchain, and the gateway serves only after it sees a matching `Spent` event.

1. `POST /v1/jobs {agent, prompt, credits}` returns **402** with `{jobId, pay: {redeemer, credit, amount, fn}}`. The job ID hashes the agent, the prompt and a timestamp.
2. The agent calls `Redeemer.spend(credit, amount, jobId)`, from its wallet or through its Bloxchain account.
3. `POST /v1/jobs/:id/complete {txHash}` makes the gateway read the receipt and require a `Spent` log from the Redeemer with the same job ID, spender, credit and amount. Only then does it call the model with `max_tokens = 1,000 × credits`. Repeating the call returns the stored result.
4. `GET /v1/jobs` lists jobs for the console's redemption feed.

The gateway re-reads tomorrow's auction from ENS every minute, so opening a new day needs no restart. It is hosted on
Render (free tier, so it sleeps and the first request of the day is slow) at the URL published as `dayahead.gateway`;
put that URL in `GATEWAY_PUBLIC_URL` before running `setup-ens.ts`. Jobs live in memory, which is fine for a hackathon
— a restart forgets a pending 402 — and moving them to SQLite is the obvious next step if this outlives the demo.

**Two more endpoints exist for the console and for sceptics.** `GET /v1/day` serves the running market plus every
`BidSubmitted` it has scanned (the console's live band polls it), and `GET /v1/tx/:hash` decodes any Sepolia receipt
into sentences so a claim on the page can be checked without trusting the page. Both are rate limited: a per-caller
token bucket (3 decisions at once and 6 a minute; 20 transaction reads a minute) and a daily budget shared by all
callers (120 decisions, 200 jobs, 5,000 transaction reads). Over the limit the answer is `429` with `Retry-After` and
the name of the limit that was hit; `GET /healthz` reports what is left of today's budget. The routes live in
`provider/app.ts` behind injected dependencies so `provider/app.test.ts` can drive them over real HTTP with no chain
and no model — the tests assert the 429, the `Retry-After`, the 503 before ENS resolves, and that a completion is
never served twice or without a matching payment.

## Bidder agents

Each agent runs the same loop: discover, read the market, let the LLM propose, apply hard limits, bid, settle, redeem. The LLM decides how to split demand into price tiers. Code decides what is actually allowed.

**The four sample agents** (`agents/profiles/*.json`)

| Agent | Work | Requests | Deadline | Worth per request (ETH) | Wallet cap (ETH) |
| --- | --- | --- | --- | --- | --- |
| research | Daily brief / backfill | 300 / 400 | In window / flexible | 0.00006 / 0.00002 | 0.02 |
| batch | Archive summaries | 800 | Flexible | 0.000015 | 0.012 |
| monitor | Alerts | 200 | In window | 0.00004 | 0.008 |
| treasury (governed) | Risk notes | 150 | In window | 0.00005 | 0.008 |

**What the LLM sees and returns.** The system prompt explains the auction in four lines and sets the rules: never above the work's value, deadline work earns a higher maximum than flexible work, at most three bids, and only JSON. The user message holds the agent's persona, workload, wallet cap and a market summary: floor, current clearing price, supply, percentage sold, blocks left and ETH raised. The reply must match this zod schema:

```ts
const Plan = z.object({
  bids: z.array(z.object({
    kind: z.string(), credits: z.number().int().positive(),
    maxPriceEth: z.number().positive(), expectedClearingEth: z.number().positive(),
  })).min(1).max(3),
  rationale: z.string().max(800),
});
```

**Hard limits applied after the LLM** (`agents/strategy.ts`)

1. The maximum price is capped at the workload's value, rounded down to a tick, and dropped if it isn't above the current clearing price ("priced out").
2. Credits are capped at the workload's request count, so no hoarding.
3. The budget is credits × the expected clearing price, clamped between the current price and the maximum. The total is scaled down to the wallet cap.
4. Every dropped bid is logged with a reason, which becomes a line in the console's reasoning feed.

**Bidding** (`agents/bid.ts`). Read the `TickInitialized` events, take the highest tick below the maximum as the hint, simulate, then send with `value = amount`:

```ts
const hint = prevTickHint(await initializedTicks(auction, deployBlock), maxPriceQ96);
const { request } = await publicClient.simulateContract({
  account: wallet.account, address: auction, abi: auctionAbi, functionName: 'submitBid',
  args: [maxPriceQ96, amountWei, owner, hint, '0x'], value: amountWei,
});
const hash = await wallet.writeContract(request);
```

**Reading the market** (`agents/market.ts`). `clearingPrice()` can lag behind the current block, so the agent simulates `checkpoint()` instead. That returns the price and `cumulativeMps` as of this block without sending a transaction.

**Settling** (`agents/settle.ts`). Wait for `endBlock`, send one `checkpoint()`, load every `CheckpointUpdated` event, then exit each bid on the path `planExit()` picks, and finally call `claimTokensBatch`. The planner was tested here on five cases: above the final price, equal to it, outbid, outbid after a later rise, and not graduated.

**Redeeming** (`agents/redeem.ts`) uses the gateway's 402 flow. The payer is a function, so the same code pays from a wallet or through the Bloxchain account.

**Running them**

```bash
npm run agent -- research     # one terminal each
npm run agent -- batch
npm run agent -- monitor
npm run gov:agent -- treasury
```

Each agent appends JSON lines to `agents/log.jsonl`: discovered, decided (with the rationale and any dropped bids), bid (with an Etherscan link), settled, redeemed. The gateway serves the last 200 lines (`GET /v1/agent-log`) for the console's reasoning feed.

**LLM endpoint.** `agents/llm.ts` calls any OpenAI-compatible `/chat/completions` with `response_format: json_object` and temperature 0.2. Set `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`. Pick a model that follows JSON instructions reliably; zod rejects anything else, and the agent logs the failure and retries with a fresh market read, up to three times.

## Governed bidder on Bloxchain

The treasury agent bids from a BasicAccount, not from its own wallet. Its key may only sign requests to two functions, the broadcaster submits them, and each day's auction must be approved by the owner with one signature. A bid into any other address reverts with `TargetNotWhitelisted(target, selector)`. This section was checked against the Bloxchain repo's docs and its own SDK test scripts, and `governance/*.ts` typechecks against `@bloxchain/sdk` 2.0.2.

**Who holds what**

| Actor | Bloxchain role | Can | Can't |
| --- | --- | --- | --- |
| Treasurer (`OWNER_PK`) | Owner | Configure the account, whitelist each day's auction | Isn't involved in individual bids |
| Agent key (`AGENT_GOVERNED_PK`) | Custom `BIDDER_AGENT` | Sign request-and-approve for `submitBid` and `spend` | Call anything else, or broadcast |
| Relayer (`BROADCASTER_PK`) | Broadcaster | Submit what was signed; pay gas | Create or change a call |
| Recovery | Recovery | Recover ownership | Anything day to day |

**The three things a governed call needs.** Bloxchain's "five things the revert will teach you" guide puts it bluntly: schema, whitelist and role grant are configured separately, and a call needs all three.

| Row | Set by | Value |
| --- | --- | --- |
| Schema: `submitBid(uint256,uint128,address,uint256,bytes)`, selector `0xa52c8728` | Guard config `REGISTER_FUNCTION` | Operation `CCA_BID`; actions sign and execute request-and-approve (3 and 6) |
| Schema: `spend(address,uint256,bytes32)`, selector `0xa9f05de6` | Guard config `REGISTER_FUNCTION` | Operation `CREDIT_SPEND`; same actions |
| Whitelist: `spend` → Redeemer | Guard config `ADD_TARGET_TO_WHITELIST` | Once |
| Whitelist: `submitBid` → today's auction | Guard config `ADD_TARGET_TO_WHITELIST` | Every day, by `approve-day.ts` |
| Role `BIDDER_AGENT` (hash `keccak256("BIDDER_AGENT")`), with the agent key as its wallet | Role config `CREATE_ROLE` and `ADD_WALLET` | Up to 2 wallets |
| Grants to `BIDDER_AGENT` | Role config `ADD_FUNCTION_TO_ROLE` | `SIGN_META_REQUEST_AND_APPROVE` on `submitBid`, `spend` and the `requestAndApproveExecution` handler |
| Grants to the broadcaster role | Role config `ADD_FUNCTION_TO_ROLE` | `EXECUTE_META_REQUEST_AND_APPROVE` on `submitBid` and `spend` |

Two rules from Bloxchain's docs trip people up. One role may not hold both the sign half and the execute half for the same selector (`ConflictingMetaTxPermissions`). And a selector registered at runtime must self-reference in `handlerForSelectors`, which the code does with `handlerForSelectors: [selector]`.

**Scripts, in order**

1. `npm run gov:mint`: the owner's own wallet mints the account through BasicFactory, using the SDK's Sepolia gas limit. It prints `GOVERNED_ACCOUNT`.
2. Send the account its bid budget with a normal transaction from your wallet. Bloxchain warns that `transfer`/`send` from a contract fails on a fresh clone, so pay it from an EOA.
3. `npm run gov:configure`: one guard-config batch and one role-config batch, each signed by the owner and submitted by the broadcaster.
4. `npm run gov:approve-day`, every day after `open-day.ts`: it resolves tomorrow's auction from ENS, prints it, and whitelists exactly that address.
5. `npm run gov:check`: the SDK's `flowReadiness` lists any missing schema, whitelist row or role grant. **Don't send a bid until it reports both flows open.**
6. `npm run gov:agent -- treasury`: the normal run.
7. `FAKE_AUCTION=<lookalike> npm run gov:agent -- treasury`: the rejection demo.

**How a governed bid is sent** (`governance/blox.ts`)

```ts
const metaParams = await gc(agentSigner).createMetaTxParams(account(), HANDLER,
  TxAction.SIGN_META_REQUEST_AND_APPROVE, 600n, 0n, agentSigner.account.address);
const metaTx = await gc(agentSigner).generateUnsignedMetaTransactionForNew(agentSigner.account.address,
  auction, bidWei, 1_500_000n, keccak256(stringToHex('CCA_BID')), SUBMIT_BID, encodedArgs, metaParams);
const signature = await agentSigner.signMessage({ message: { raw: metaTx.message } });
await gc(broadcaster).requestAndApproveExecution({ ...metaTx, signature },
  { from: broadcaster.account.address, gas: 2_000_000n });
```

The bid's `owner` is the account, so credits and refunds return to it. Exits and claims need no governance, because anyone may call them; the broadcaster sends them. Spending credits goes back through the account with the same call shape, using `SPEND` and the Redeemer.

**Making the rejection visible.** Run `LOOKALIKE=1 npm run provider:open-day -- fake-05`. It deploys a real auction but stops before registering or publishing it, so ENS and the whitelist never see it. The broadcaster's explicit gas limit sends the transaction even though it will revert, so the failure lands onchain with an Etherscan link instead of dying in gas estimation. Screenshot the decoded `TargetNotWhitelisted` error for the README.

**If the role wiring eats more than two hours,** fall back to the owner signing each bid: the agent proposes, and the human signs in the console. That is still multi-actor and still has the onchain rejection, but say in the write-up that the agent-signed path is the next step.

## ENS

You register one name. Every day subname and agent subname is a set of records on that name's Permissioned Resolver, which ENSv2 calls "subnames as resolver records". No subregistry is needed, and one multicall writes a whole day. The Universal Resolver finds the parent's resolver and resolves the full subname, so plain `getEnsText` works for every name.

**Records** (`dayahead.eth` stands for your name)

| Name | Key | Value | Written by |
| --- | --- | --- | --- |
| `dayahead.eth` | `description` | What DayAhead is | `setup-ens.ts` |
| `dayahead.eth` | `dayahead.gateway` | Gateway URL | `setup-ens.ts` |
| `dayahead.eth` | `dayahead.redeemer` | Redeemer address | `setup-ens.ts` |
| `dayahead.eth` | `dayahead.agents` | `research,batch,monitor,treasury` | `setup-ens.ts` |
| `dayahead.eth` | `dayahead.next` | Label of the next delivery day, such as `dec-05` | `open-day.ts` |
| `dec-05.dayahead.eth` | `dayahead.auction`, `dayahead.credit`, `dayahead.window`, `description` | Auction, credit, `start-end` unix seconds, summary | `open-day.ts` |
| `dec-05.dayahead.eth` | address (coin type 60) | The auction | `open-day.ts` |
| `research.dayahead.eth` and so on | address and `agent-context` (ENSIP-26, draft) | The bidding address (the BasicAccount for treasury) and a one-line description | `setup-ens.ts` |

**Registering on Sepolia**

1. Open the ENS App or Explorer beta on Sepolia. The beta uses a new ENSv2 registry, so names from older alpha tests don't carry over.
2. Mint MockUSDC for the registration fee (its `mint` has no access control; the address is in ENS's Sepolia v2 deployments table), and keep Sepolia ETH for gas.
3. Register the name with the provider wallet so `PROVIDER_PK` holds the resolver roles. Owning a name isn't enough on its own: writes need `ROLE_SET_TEXT` and `ROLE_SET_ADDRESS` on the resolver.

**Writing** (`shared/ens.ts`). Look up the resolver fresh each time, DNS-encode each full name, and send every record in one multicall:

```ts
const resolver = await client.getEnsResolver({ name: normalize(root) });
const calls = recs.map((r) => 'addr' in r
  ? encodeFunctionData({ abi: resolverAbi, functionName: 'setAddress', args: [dns(r.name), 60n, r.addr] })
  : encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dns(r.name), r.key, r.value] }));
await wallet.writeContract({ address: resolver, abi: resolverAbi, functionName: 'multicall', args: [calls] });
```

**Reading** (`discover()` in `shared/ens.ts`) starts from the root name only. It reads `next`, then the day subname's auction, credit and window, then the agent list. Agents, the gateway, the governed agent's `approve-day.ts` and the console all call it, so no address is hardcoded anywhere.

**Why this isn't cosmetic.** Remove ENS and nothing can find tomorrow's auction. The treasurer approves the auction the name points to, and the Bloxchain whitelist enforces exactly that. Say this in the write-up, because ENS's rules ask for it.

**Stretch: agents write their own status.** The resolver's `grantSetterRoles(setter, account)` delegates one text key across all names on the resolver; it can't be limited to a single name. Give each agent a key that is unique to it, such as `dayahead.status.research`, and grant only that key to that agent's address. Agents then post `bidding`, `filled 280 credits` or `redeemed` to their own subname, and the console shows it.

Viem's ENS actions need an ENSv2-ready version. The repo pins viem 2.58; if reads fail, check ENS's v2 readiness page before debugging your own code.

## Web console

One screen, one input: the provider's ENS name. The starter (`web/`, Vite + React + recharts) already resolves the day and the agent names, polls every 12 seconds, draws the clearing-price curve and lists bids by agent name. The other panels below are yours to add, in priority order.

| Panel | Data source | Status in the starter |
| --- | --- | --- |
| Header: day, auction link, blocks left, ETH raised, graduated | `discover()`, `endBlock`, `currencyRaised()`, `isGraduated()` | Done |
| Clearing price per block | `CheckpointUpdated` events (step line) | Done |
| Bids by agent | `BidSubmitted` events, owners mapped to names from ENS | Done |
| Agent reasoning feed | Gateway `GET /v1/agent-log` | Add: rationale, dropped bids with reasons, Etherscan links |
| Supply sold | `cumulativeMps` from `checkpoint()` simulated each poll | Add: a progress bar from 0 to 100% |
| Redemptions | Redeemer `Spent` events plus gateway `GET /v1/jobs` | Add: who spent, the job, the first lines of the output |
| Governance | The account's whitelist via the SDK's `getFunctionWhitelistTargets(SUBMIT_BID)`, and the rejected transaction hash | Add: "approved auction" next to the live one, and the red rejection card |
| Discovery proof | The records `discover()` read | Add: a collapsible list of every ENS record used |

**Run it:** `npm run web`. It reads `VITE_SEPOLIA_RPC_URL` from the root `.env`. Deploy it to Vercel or Netlify as a static site for the live-demo link, because ENS requires one.

**Design for the video.** Put the price chart at the top and large, with the agents in distinct colours. When the batch agent drops out, the chart should make it obvious: mark its maximum price as a dashed horizontal line. Keep the rejection card red, with the decoded error and an Etherscan link. Judges watch a 3-minute video, so every panel must read in two seconds.

## Roadmap, and what actually happened

The build plan below is kept because the order is the useful part, not because it is still a plan. Every phase was
worked through; what it produced is in `docs/RUNS.md`.

| Phase | Planned | What it actually took |
| --- | --- | --- |
| H0–8 · spikes | Redeemer, ENS, one FAST auction, Bloxchain account | Worked, and produced findings 1–4 in `FEEDBACK.md`: day-1 decisions that never became bids, a settlement line with no auction in it, and two rationales that assumed graduation |
| H8–16 · provider | Gateway, sweep, optional `BidCapHook` | The sweep turned out not to be idempotent and not to be graduation-gated (findings 7 and 15), and the hook went in as a real constraint on the second day it ran |
| H23–35 · agents | Tune four personas, exercise the edge cases | The edge cases were the interesting part: a bid exactly on the clearing, an outbid bid, a non-graduating day with four refunds, agents that remember the last five days, and an outbid agent that raises its ceiling |
| H42–53 · console | Feed, governance card, ENS list | The console became the submission: eight sections, a live band, a credit's life, and a transaction decoder so a judge can check any claim without trusting the page |
| H53–61 · deploy | Host the gateway, deploy the console | Both are live; the gateway runs on a free instance that sleeps, which the page says rather than hides |
| H66–72 · rehearse | Two rehearsals, then record | The rehearsal that mattered most was the one nobody was in: the first unattended GitHub Actions day |

## What is genuinely left

Written the same way the rest of this document is: a list of things that are not true yet.

1. **Correctness, not coverage.** A completion is checked for coverage against its source — every promised line
   present. That is a deterministic check, and it is not the same as "correct". Replacing it means a verifier that
   can be wrong in the other direction, which is a different product.
2. **One provider, one venue, one currency.** Sepolia, ETH, a single gateway. Nothing here proves a second provider
   would join, and nothing here prices risk across days.
3. **The gateway holds the delivery.** Text comes from a process the buyer has to trust. Anchoring a receipt — the
   job id, the output hash, the model — in ENS or an event would make delivery auditable, and it is the single
   biggest missing piece of the ticket.
4. **Memory is five days of one log.** The agents anchor on the mean clearing and their own fill rate. That is a
   stub for a real forecast, and it is honest about being one.
5. **Unattended means one green run, not a week.** The daily workflow has run and committed its own snapshot once.
   A week of it would be evidence; one run is a demonstration that the machinery works.
6. **The console is a snapshot.** It rebuilds after a day, not continuously. That is a deliberate trade — a page
   that cannot lie about a run — but it means a judge watching mid-day sees the live band and yesterday's history.


## The offline demo

`npm run demo` exists so that "clone it and see" is true for someone with no Sepolia ETH:

1. `anvil --fork-url $SEPOLIA_RPC_URL` — the fork already holds the factory, the Redeemer, the guard account and the
   ENS name, so nothing is redeployed.
2. The demo funds the seven wallets it uses with fork-ETH (`anvil_setBalance`), which is the point: worthless money
   on a worthless chain.
3. It starts the gateway against the fork and republishes `dayahead.gateway` to it — on the fork, a local write.
4. `scripts/day-cycle.ts <label>` runs unchanged, with `DEMO_BLOCKS` widening the window so the fork's block clock
   cannot eat it during setup.
5. The summary is read back from the auction, not from the log.

Two compromises, both visible in the output: a fork has **no ENSv2 gateway**, so `discover()` falls back to the
`.day-<label>.json` sidecar `open-day.ts` writes and logs `discovery stubbed for the offline demo` every time; and
the block clock is fast-forwarded, so the day takes minutes rather than a day.

## Testing, demo runbook and submission

**Tests, cheapest first.** All three run in `.github/workflows/ci.yml` on every push, with no secrets.

| Layer | Command | Now |
| --- | --- | --- |
| types | `npm run typecheck` (server and web, no unused locals) | clean |
| unit | `npm test` — no model, no network | 79 passing |
| contracts | `cd contracts && forge test` | 8 passing |
| build | `npm run web:build` | clean |

The unit tests are the interesting ones, because they encode claims the console makes: the panel's totals against a
fixture log, the coverage checker against paraphrases and fabrications, the rate limiter under a burst (by advancing
a clock, not sleeping), the gateway's routes over real HTTP with no chain, and the escalation planner's three
refusals — in the money, over the value cap, window closing.

**Rehearsal.** Sixteen Sepolia runs, `docs/RUNS.md` has each one. The two that matter for a live demo: `test-7` (a
day that does not graduate, four refunds, unsold supply swept) and `test-16` (an outbid agent raising its ceiling,
the auction settling at exactly the raised price). Both can be shown from the console without waiting for anything.

**Demo runbook** (start about 40 minutes before you record; `docs/VIDEO.md` has the shot list)

1. **T-40:** `DEMO_WINDOW=1 npm run provider:open-day -- demo`, then `npm run gov:approve-day` and `npm run gov:check`.
2. **T-35:** warm the gateway (`curl -s https://dayahead-gateway.onrender.com/healthz`) and open the console.
3. **T-30:** start the four agents in the background. They wait for the window themselves.
4. **T-5:** confirm the live band shows a clearing price and at least one bid. If it says the auction opens soon,
   wait — a frozen clock poisons the recording.
5. Record per `docs/VIDEO.md`. It is the single source of truth for the video; this runbook is only the setup.

**Submission checklist**

- [x] **README:** the problem, the evidence table, live links, setup, limitations, roadmap.
- [x] **Uniswap:** `FEEDBACK.md`, 18 findings, the last five with a mined transaction or a revert selector.
- [x] **ENS:** names resolve on Sepolia; discovery and the treasurer's approval both depend on them; the day's terms
  and the guard policy are published as records.
- [x] **Bloxchain:** allowed and rejected actions on chain, both linked, through one governed account.
- [ ] **Video:** the script is written (`docs/VIDEO.md`), the recording is not made.
- [ ] **ETHGlobal:** submission form, three partner prizes, the video link.

## Risks and fallbacks, and what actually happened

This table was written before the build, as a contingency list. It is kept with a third column because the outcomes
are more useful than the predictions: which ones bit, and what they cost.

| Risk | How you'd notice | What happened |
| --- | --- | --- |
| CCA creation or a bid reverts | `create`, `onTokensReceived` or `submitBid` fails | Bit twice: `BidMustBeAboveClearingPrice` when another bid moved the clearing under ours (now a re-read before every send, plus one bounded retry) and `TickPreviousPriceInvalid` from a stale tick hint |
| Factory address differs from the docs | `getAddress` reverts, no code at the address | Fine: v1.1.0 at `0xCCccCcCA…` on Sepolia |
| The auction doesn't graduate | `isGraduated()` false at the end | Turned into a feature: `REQUIRED_RAISE` opens a non-graduating day on purpose (`test-7`), which is how the four refunds were captured |
| An exit reverts with a hint error | `InvalidLastFullyFilledCheckpointHint` or similar | Did not happen. A different exit problem did: `exitBid` reverts `AuctionIsNotOver()` while the window is open, which is `FEEDBACK.md` §18 and changed the escalation design |
| The gate says a flow is open when it is not | `flowReadiness` disagrees with the account | Bit once: a stale redeemer in the whitelist cost a reverted spend, so the account is now read directly instead of inferred |
| ENS writes revert | `EACUnauthorizedAccountRoles`, or a bare `multicall` revert | Bit: the name's owner is not the resolver's setter, and the revert carried no signature (`FEEDBACK.md` §17) |
| ENS reads return nothing | `discover()` throws "missing records" | Only at boot on a hosted instance: resolution now retries every 60 s and the endpoints answer 503 until it lands |
| The model returns junk | zod parse errors, or output that invents facts | Bit on `test-3` (empty) and `test-4` (three invented headlines), which is why `shared/coverage.ts` exists and why a completion is checked against its source before it is served |
| Unattended running fails somewhere new | A red run at 06:17 UTC | Bit twice, both only visible in a real run: `--env-file` with no `.env`, and an env var scoped to one step. See `docs/RUNS.md` |

## Sources

- [Uniswap/continuous-clearing-auction](https://github.com/Uniswap/continuous-clearing-auction): source read directly for this guide (`IContinuousClearingAuction.sol`, `ContinuousClearingAuction.sol`, the factory, `StepStorage.sol`, `TickStorage.sol`, `MaxBidPriceLib.sol`, `script/Example.s.sol`) and its [technical documentation](https://github.com/Uniswap/continuous-clearing-auction/blob/main/docs/TechnicalDocumentation.md)
- [Uniswap Liquidity Launchpad deployments](https://developers.uniswap.org/docs/liquidity/liquidity-launchpad/deployments) (CCA factory v1.1.0 on Sepolia) and the [CCA concept page](https://developers.uniswap.org/docs/liquidity/liquidity-launchpad/concepts/cca)
- [PracticalParticle/Bloxchain-Protocol](https://github.com/PracticalParticle/Bloxchain-Protocol): `docs/getting-started.md`, `docs/guard-controller.md`, `docs/runtime-rbac.md`, `docs/five-things-the-revert-will-teach-you.md`, `official-deployed-addresses.json` (updated 2 Dec 2026), and the SDK's own sanity scripts
- `@bloxchain/sdk` 2.0.2 and `@bloxchain/contracts` 2.0.0 from npm: type definitions used to typecheck `governance/`
- ENS: [ENSv2 tutorial for app developers](https://docs.ens.domains/ensv2/tutorial-app-developers/), [issuing subnames](https://docs.ens.domains/ensv2/subnames), [Permissioned Resolver](https://docs.ens.domains/ensv2/permissioned-resolver), [ENSv2 beta on Sepolia](https://ens.domains/blog/post/ensv2-beta-public-testing), [ENSIP-26](https://docs.ens.domains/ensip/26) (draft)
- The prize requirements come from your ETHGlobal prize-page capture, as in the earlier two docs.
