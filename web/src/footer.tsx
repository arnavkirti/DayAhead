// web/src/footer.tsx: what the thing is built from, and how to run it. No marketing, just the stack.
import { Fragment } from 'react';
import type { Snapshot } from './useSnapshot';

const STACK: [string, string][] = [
  ['Uniswap Continuous Clearing Auction v1.1.0', 'the market: 121-block auction, tick-based clearing, graduated or refunded'],
  ['ENS v2 permissioned resolver', 'discovery: auction, credit, window, agents, gateway and redeemer as text records'],
  ['Bloxchain 2.0.2 (BasicAccount + GuardController)', 'governance: per-function, per-target whitelists enforced on chain'],
  ['viem 2.58 · zod 4 · React 19', 'typed chain access, validated LLM output, this page'],
  ['Solidity 0.8.26 · Foundry', 'CapacityCredit (ERC-20 + delivery window), Redeemer, BidCapHook'],
  ['Groq (openai/gpt-oss-120b)', 'the agents’ reasoning and the gateway’s completions'],
];

export function Stack({ totals, root, generatedAt, logLines }: { totals: Snapshot['totals']; root: string; generatedAt: number; logLines: number }) {
  return (
    <section id="stack">
      <div className="sec-head"><span className="num">09</span><h2>Built from</h2></div>
      <p className="sec-sub">
        Six pieces, and every one of them is load-bearing: remove the auction and the agent bids with no clearing price;
        remove ENS and discovery becomes a config file; remove the account and the treasury agent needs a hot key.
      </p>
      <div className="grid2">
        <div className="card">
          <dl className="kv">
            {STACK.map(([k, v]) => (
              <Fragment key={k}>
                <dt>{k}</dt>
                <dd style={{ fontFamily: 'var(--sans)', color: 'var(--dim)' }}>{v}</dd>
              </Fragment>
            ))}
          </dl>
        </div>
        <div className="card">
          <h3>Run it yourself</h3>
          <p style={{ marginBottom: 10 }}>
            The provider's name is the whole configuration. An agent needs <code className="mono">{root}</code> and an RPC.
          </p>
          <dl className="kv">
            <dt>build</dt><dd>forge build · npm test · npm run typecheck</dd>
            <dt>open a day</dt><dd>npm run provider:open-day -- test-N</dd>
            <dt>agents</dt><dd>npm run agent -- research | batch | monitor</dd>
            <dt>treasury</dt><dd>npm run gov:agent -- treasury</dd>
            <dt>settle</dt><dd>npm run provider:sweep -- test-N</dd>
            <dt>this page</dt><dd>npm run web</dd>
          </dl>
        </div>
      </div>
    </section>
  );
}

export function Footer({ totals, generatedAt, logLines }: { totals: Snapshot['totals']; generatedAt: number; logLines: number }) {
  const when = new Date(generatedAt * 1000).toISOString().replace('T', ' ').slice(0, 16);
  return (
    <footer>
      <div className="wrap grid2">
        <div>
          <h4>What the numbers on this page are</h4>
          <ul>
            <li>{totals.days} days · {totals.bids} bids · {totals.creditsBid} credits bid</li>
            <li>{totals.committedEth.toFixed(6)} ETH committed · {totals.raisedEth.toFixed(6)} ETH raised · {totals.refundedEth.toFixed(6)} ETH refunded</li>
            <li>{totals.creditsClaimed.toFixed(2)} credits claimed · {totals.completions} completions ({totals.verifiedCompletions} verified against their source)</li>
            <li>{totals.rejections} governed rejection(s) attempted · {totals.skipped} bid(s) refused by a guardrail before sending</li>
          </ul>
          <p style={{ marginTop: 12 }}>Snapshot built {when} from {logLines} log lines plus a chain read of every auction.</p>
          <p style={{ marginTop: 10 }}>
            <a href="https://youtu.be/MZB5nXUdt0Q" target="_blank" rel="noreferrer">
              Watch the demo video →
            </a>{' '}
            <span style={{ color: 'var(--dim)' }}>the same numbers, shown end to end.</span>
          </p>
        </div>
        <div>
          <h4>Honesty notes</h4>
          <ul>
            <li>Amounts are exact wei formatted for display; dust is shown to 18 decimals where it matters.</li>
            <li>A day with no bid says so — it is not omitted.</li>
            <li>Fees and gas are not counted in the figures above.</li>
            <li>Completions are verified by coverage against the source text, not by a second model.</li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
