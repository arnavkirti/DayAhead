// web/src/App.tsx: the console. One JSON file in, one page out — no wallet needed, no RPC key in the browser.
import './styles.css';
import { useSnapshot } from './useSnapshot';
import { Footer, Stack } from './footer';
import { Agents, ExternalBidders, Feed, Fleet, Governance, History, Learnings, LiveBand, Market, Mechanism, Problem } from './sections';

export default function App() {
  const { snap, error } = useSnapshot();

  return (
    <>
      <header className="top">
        <div className="wrap row">
          <span className="brand">DayAhead<span>.</span></span>
          <nav className="top">
            <a href="#problem">problem</a>
            <a href="#mechanism">mechanism</a>
            <a href="#market">market</a>
            <a href="#agents">agents</a>
            <a href="#governance">governance</a>
            <a href="#history">history</a>
          </nav>
          <span className="chain">Sepolia · {snap?.root ?? 'dayahead.eth'}</span>
        </div>
      </header>

      <div className="wrap">
        <section className="hero" style={{ borderTop: 0 }}>
          <div className="eyebrow">ETHGlobal · Uniswap Continuous Clearing Auction × ENS × Bloxchain</div>
          <h1>Inference capacity, bought <em>a day ahead</em>.</h1>
          <p className="lede">
            Agents buy inference the way you buy a coffee: at the moment of use, at the spot price, and if they lose the
            race they get nothing. DayAhead puts capacity on a schedule instead.{' '}
            <b>A provider auctions tomorrow's capacity today</b> under an ENS name; agents bid the most they will pay
            per credit; the auction clears continuously for 121 blocks. Filled, partially filled or outbid, every
            outcome is a transaction you can open — and outbid capital comes back spendable, down to its last wei.
          </p>

          <div className="stats">
            <div className="stat"><div className="n">{snap?.totals.days ?? '—'}</div><div className="k">delivery days on Sepolia</div></div>
            <div className="stat"><div className="n">{snap?.totals.bids ?? '—'}</div><div className="k">bids placed by agents</div></div>
            <div className="stat"><div className="n">{snap ? `${snap.totals.raisedEth.toFixed(4)}` : '—'}</div><div className="k">ETH raised, all days</div></div>
            <div className="stat"><div className="n">{snap ? `${snap.totals.verifiedCompletions}/${snap.totals.completions}` : '—'}</div><div className="k">completions verified</div></div>
          </div>

          <LiveBand url={snap?.governance.gateway} />

          <div className="links">
            <a href="#market">see the market ↓</a>
            <a href="https://github.com/arnavkirti/DayAhead" target="_blank" rel="noreferrer">source</a>
            <a href="https://sepolia.etherscan.io/address/0x661E6D97f0177f66F1bEf8A763CE15e69991B49B" target="_blank" rel="noreferrer">latest auction ↗</a>
          </div>
        </section>

        {error && <p className="red">Could not load snapshot.json — run <code className="mono">npm run web:snapshot</code>. {error}</p>}
        {!snap && !error && <p className="dim">Loading the snapshot…</p>}

        {snap && (
          <>
            <Problem rejectionTx={snap.governance.lastRejection?.tx} />
            <Mechanism />
            <Market snaps={snap.days} />
            <Agents agents={snap.agents} url={snap.governance.gateway} />
            {snap.fleet && <Fleet fleet={snap.fleet} />}
            <Governance gov={snap.governance} days={snap.days} />
            <History days={snap.days} />
            <Feed feed={snap.feed} url={snap.governance.gateway} />
            <Learnings />
            <Stack totals={snap.totals} root={snap.root} generatedAt={snap.generatedAt} logLines={snap.logLines} />
            <Footer totals={snap.totals} generatedAt={snap.generatedAt} logLines={snap.logLines} />
          </>
        )}
      </div>
    </>
  );
}
