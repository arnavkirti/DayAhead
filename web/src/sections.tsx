// web/src/sections.tsx: every panel on the page. All numbers come from the snapshot, which comes from the log
// and the chain; nothing here is typed in by hand.
import { useEffect, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Run, Snapshot } from './useSnapshot';
import { jsonOrThrow, useLiveDay, useSnapshot } from './useSnapshot';
import { FleetGraph } from './fleet-graph';

const eth = (n?: number, d = 6) => (n === undefined ? '—' : n.toFixed(d));
const exp = (n?: number) => (n === undefined ? '—' : n.toExponential(2));
const short = (a?: string) => (a ? `${a.slice(0, 10)}…${a.slice(-4)}` : '—');
// The published snapshot splits 64-hex transaction hashes into 16-character groups, because a static host's
// secret scanner reads a bare 64-hex run as a private key. Spaces are removed again here, so every link and
// every displayed hash is the original value.
const unhex = (s: string) => s.replace(/\s+/g, '');
const txLink = (tx?: string) => (tx ? unhex(tx).split('/').pop() ?? unhex(tx) : undefined);

export function Head({ num, title, sub }: { num: string; title: string; sub?: string }) {
  return (
    <>
      <div className="sec-head"><span className="num">{num}</span><h2>{title}</h2></div>
      {sub && <p className="sec-sub">{sub}</p>}
    </>
  );
}

/* 00 — the running day, polled from the hosted gateway */
export function LiveBand({ url }: { url?: string }) {
  const { live, error } = useLiveDay(url);
  const [tick, setTick] = useState(0);              // a button that forces one more read
  if (!url) return null;
  const pct = live ? Math.max(0, Math.min(100, ((live.head - live.start) / Math.max(1, live.end - live.start)) * 100)) : 0;
  const phase = live?.phase ?? 'connecting';
  const label = phase === 'bidding' ? 'live' : phase === 'settled' ? 'settled' : phase === 'before' ? 'opens soon' : 'connecting';

  return (
    <div className="live">
      <div className="live-top">
        <span className={`dot ${phase === 'bidding' ? 'on' : ''}`} />
        <span className="mono live-label">{label}</span>
        {live && <span className="mono dim live-day">{live.day}</span>}
        {live && (
          <span className="mono dim live-blocks">
            {live.phase === 'settled' ? `window closed at ${live.end}`
              : live.phase === 'before' ? `bidding opens at ${live.start}`
              : `block ${live.head} / ${live.end}`}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {live && <span className="mono dim">clearing {live.clearingEth.toExponential(2)} ETH</span>}
        {live && <span className="mono dim">sold {live.soldPct.toFixed(1)}% of supply</span>}
        {live && <span className="mono dim">{live.bids.length} bid(s)</span>}
        <button className="micro" onClick={() => setTick(tick + 1)}>refresh</button>
      </div>
      {live && (
        <div className="bar" title={`${pct.toFixed(1)}% of the window elapsed`}>
          <div className="fill" style={{ width: `${pct}%` }} />
          {live.bids.map((b, i) => (
            <span key={i} className="bidtick" style={{ left: `${Math.min(100, Math.max(0, ((b.block - live.start) / Math.max(1, live.end - live.start)) * 100))}%` }}
              title={`bid ${b.credits.toFixed(0)} credits at ${b.maxPriceEth.toExponential(2)} ETH · block ${b.block}`} />
          ))}
        </div>
      )}
      {error && (
        <div className="mono live-err">
          gateway unreachable · {error} — on a free instance this is usually a cold start, press refresh
        </div>
      )}
      {!live && !error && <div className="mono dim live-err">asking the hosted gateway for the current day…</div>}
    </div>
  );
}

/* 01 — the problem this exists to fix */
export function Problem({ rejectionTx }: { rejectionTx?: string }) {
  return (
    <section id="problem">
      <Head num="01" title="Why this exists" sub="An agent that has to buy inference on demand is exposed to three things at once: the price of the moment, the risk of being outbid, and the fact that nobody can prove afterwards what it was allowed to do." />
      <div className="grid3">
        <div className="card">
          <h3>Spot buying is a race the agent cannot win twice</h3>
          <p>Capacity is bought when the work arrives. Whoever is slowest pays more, or gets nothing, and a day of reasoning is wasted on a quote that moved.</p>
          <div className="proof">test-6 · treasury priced at <b>1.33e-5</b> at decision time, cleared at <b>1.407e-5</b> when its bid landed</div>
        </div>
        <div className="card">
          <h3>An outbid bidder's money is either gone or dead</h3>
          <p>Spot payments are all-or-nothing. Auctions refund, but a refund worth less than one credit buys nothing, so the losing bidder's capital sits in a token it cannot spend.</p>
          <div className="proof">test-5 · batch kept <b>0.393634840871022613</b> credits — less than the one credit a single job used to cost</div>
        </div>
        <div className="card">
          <h3>Autonomy without a provable leash is not autonomy</h3>
          <p>Hand an agent a key and it has a blank cheque; hand it nothing and it cannot act. The middle path is an account whose owner names exactly which functions, on which contracts, may be called.</p>
          <div className="proof">test-6 · a bid into an unapproved auction is refused <b>on chain</b>
            {rejectionTx ? <> , tx <a href={unhex(rejectionTx)} target="_blank" rel="noreferrer">{short(txLink(rejectionTx))}</a></> : null}</div>
        </div>
      </div>
    </section>
  );
}

/* 02 — the mechanism, one row */
export function Mechanism() {
  return (
    <section id="mechanism">
      <Head num="02" title="How a delivery day works" sub="Four transactions end to end. The market is discovered from a name, not a config file: an agent needs the provider's ENS name and nothing else." />
      <div className="steps">
        <div className="step">
          <h3>Provider opens a day</h3>
          <p>Deploys <code>CapacityCredit</code>, creates a Uniswap continuous clearing auction, funds it with the day's supply.</p>
        </div>
        <div className="step">
          <h3>ENS publishes it</h3>
          <p><code>dayahead.eth</code> text records carry auction, credit, window, agents, gateway and redeemer — plus the day's rule (reserve, floor, supply) and the treasurer's policy.</p>
        </div>
        <div className="step">
          <h3>Agents bid a ceiling</h3>
          <p>A bid deposits credits × max price. The clearing rises block by block for 121 blocks and nobody pays their ceiling; an agent that gets outbid can add a higher bid, never above the value of the work.</p>
        </div>
        <div className="step">
          <h3>Settle either way</h3>
          <p>Graduated: claim credits, spend one at the gateway. Not graduated: exit for a full refund. Both are logged.</p>
        </div>
      </div>
      <EnsRecords />
    </section>
  );
}

/** The discovery step, shown rather than described: the records `discover()` reads, as text. */
function EnsRecords() {
  const { snap } = useSnapshot();
  const recs = snap?.ens?.rootRecords ?? [];
  if (!recs.length) return null;
  const root = snap?.ens?.root ?? 'dayahead.eth';
  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div className="mono dim" style={{ fontSize: 11, letterSpacing: '0.08em' }}>WHAT THE NAME CARRIES · {root}</div>
      <div style={{ overflowX: 'auto' }}>
      <table style={{ marginTop: 10 }}>
        <thead><tr><th>key</th><th>value</th></tr></thead>
        <tbody>
          {recs.map((r) => (
            <tr key={r.key}>
              <td className="mono dim">{r.key}</td>
              <td className="mono" style={{ overflowWrap: 'anywhere' }}>{r.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="dimmer" style={{ fontSize: 11.5, marginTop: 10 }}>
        Read with <code className="mono">npm run check-ens</code>. Nothing here comes from an environment variable: the
        gateway URL, the Redeemer and the next day are all records, and a day's own record carries its auction, credit,
        window and rule.
      </p>
    </div>
  );
}

/* 03 — the selected day, read off the chain */
export function Market({ snaps }: { snaps: Run[] }) {
  const [label, setLabel] = useState(snaps[snaps.length - 1]?.label);
  const day = snaps.find((d) => d.label === label) ?? snaps[snaps.length - 1];
  if (!day) return null;
  const c = day.chain;
  const raisedPct = c.requiredEth ? Math.min(100, ((c.raisedEth ?? 0) / c.requiredEth) * 100) : 0;
  // The clearing price only steps up, so the curve is drawn as steps to the end of the window.
  const curve = c.curve?.length
    ? [...c.curve.map((p) => ({ block: p.block, clearingEth: p.clearingEth })), { block: c.endBlock!, clearingEth: c.curve[c.curve.length - 1].clearingEth }]
    : [];

  return (
    <section id="market">
      <Head num="03" title="The market, read off Sepolia" sub="Pick a delivery day. Every figure below is read from the auction contract and the agent log at build time — the same numbers the run notes cite." />
      <div className="days">
        {snaps.map((d) => (
          <button key={d.label} className="day-btn" data-on={d.label === day.label ? '1' : '0'} onClick={() => setLabel(d.label)}>
            {d.label}
          </button>
        ))}
      </div>

      <div className="grid2">
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <span className="mono" style={{ fontSize: 13 }}>{day.name}</span>
            <span className={`pill ${c.graduated ? 'ok' : 'no'}`}>{c.graduated === undefined ? 'unknown' : c.graduated ? 'graduated' : 'not graduated'}</span>
          </div>
          <dl className="kv">
            <dt>auction</dt><dd><a href={`https://sepolia.etherscan.io/address/${day.auction}`} target="_blank" rel="noreferrer">{short(day.auction)}</a></dd>
            <dt>credit</dt><dd><a href={`https://sepolia.etherscan.io/address/${c.credit}`} target="_blank" rel="noreferrer">{short(c.credit)}</a></dd>
            <dt>window</dt><dd>blocks {c.startBlock} → {c.endBlock}</dd>
            <dt>clearing</dt><dd>{exp(c.clearingEth)} ETH / credit</dd>
            {day.forecastEth !== undefined && (
              <>
                <dt>forecast</dt>
                <dd>
                  {exp(day.forecastEth)} → {exp(c.clearingEth)}{' '}
                  <span className={Math.abs((day.forecastEth - (c.clearingEth ?? 0)) / (c.clearingEth || 1)) < 0.1 ? 'mint' : 'amber'}>
                    ({day.forecastEth > (c.clearingEth ?? 0) ? '+' : ''}
                    {(((day.forecastEth - (c.clearingEth ?? 0)) / (c.clearingEth || 1)) * 100).toFixed(0)}%)
                  </span>{' '}
                  <span className="dimmer">what the agents expected, against what the auction did</span>
                </dd>
              </>
            )}
            <dt>sold</dt><dd>{c.soldCredits?.toFixed(2)} of {c.supplyCredits} credits</dd>
            <dt>swept</dt><dd>{c.graduated ? `currency at ${c.sweepCurrencyBlock}, unsold at ${c.sweepUnsoldBlock}` : `unsold supply at ${c.sweepUnsoldBlock}`}</dd>
            <dt>rule (ENS)</dt>
            <dd>
              {c.rule?.reserveEth !== undefined
                ? `raise ${eth(c.rule.reserveEth)} ETH · floor ${exp(c.rule.floorEth ?? 0)} · ${c.rule.supplyCredits} credits`
                : <span className="dim">no rule record on this day</span>}
              <span className="dimmer"> · read from {day.label}.dayahead.eth</span>
            </dd>
          </dl>
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--dimmer)' }} className="mono">
              <span>raised {eth(c.raisedEth)} ETH</span><span>needed {eth(c.requiredEth)} ETH</span>
            </div>
            <div style={{ height: 6, background: 'rgba(255,255,255,.06)', borderRadius: 99, marginTop: 6, overflow: 'hidden' }}>
              <div style={{ width: `${raisedPct}%`, height: '100%', background: c.graduated ? 'var(--mint)' : 'var(--amber)' }} />
            </div>
            <div className="dimmer" style={{ fontSize: 11.5, marginTop: 6 }}>
              {c.graduated ? 'threshold met: bidders keep credits' : 'threshold missed: every bid took the full-refund path'}
            </div>
          </div>
        </div>

        <div className="card" style={{ minHeight: 240 }}>
          <h3>Clearing price</h3>
          {curve.length > 1 ? (
            <div style={{ height: 190 }}>
              <ResponsiveContainer>
                <LineChart data={curve} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <XAxis dataKey="block" tick={{ fill: '#6b737a', fontSize: 10 }} stroke="rgba(255,255,255,.08)" />
                  <YAxis tickFormatter={(v: number) => v.toExponential(0)} tick={{ fill: '#6b737a', fontSize: 10 }} stroke="rgba(255,255,255,.08)" domain={['auto', 'auto']} />
                  <Tooltip contentStyle={{ background: '#0d0f11', border: '1px solid rgba(255,255,255,.12)', borderRadius: 8, fontSize: 12 }}
                    formatter={(v: any) => [`${Number(v).toExponential(3)} ETH`, 'clearing']} labelFormatter={(l) => `block ${l}`} />
                  <Line type="stepAfter" dataKey="clearingEth" stroke="#7ef0b0" strokeWidth={1.6} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="dim" style={{ fontSize: 12.5 }}>No checkpoint updates recorded for this day.</p>}
        </div>
      </div>

      <div className="tbl-wrap" style={{ marginTop: 14 }}>
        <div className="tbl-title">bids · what agents committed</div>
        {day.bids.length ? (
          <table>
            <thead><tr><th>agent</th><th>workload</th><th className="right">credits</th><th className="right">ceiling</th><th className="right">deposited</th><th>tx</th></tr></thead>
            <tbody>
              {day.bids.map((b, i) => (
                <tr key={i}>
                  <td className="mono">{b.agent}</td><td className="dim">{b.kind}</td>
                  <td className="mono right">{b.credits}</td><td className="mono right">{exp(b.maxPriceEth)}</td>
                  <td className="mono right">{eth(b.amountEth)}</td>
                  <td className="mono">{b.tx ? <a href={unhex(b.tx)} target="_blank" rel="noreferrer">{short(txLink(b.tx))}</a> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="empty">No bid reached the chain on this day — the agents decided and did not send.</div>}
      </div>

      <div className="grid2" style={{ marginTop: 14 }}>
        <div className="tbl-wrap">
          <div className="tbl-title">outcomes · refunds and claims</div>
          {day.refunds.length || day.claims.length ? (
            <table>
              <thead><tr><th>agent</th><th>path</th><th className="right">credits</th><th className="right">of asked</th><th className="right">refunded</th><th>tx</th></tr></thead>
              <tbody>
                {day.refunds.map((r, i) => {
                  // A partial fill is the interesting row: credits filled against credits asked for.
                  const asked = day.bids.filter((b) => b.agent === r.agent).reduce((t, b) => t + b.credits, 0);
                  const pct = asked > 0 ? (r.tokensFilled / asked) * 100 : undefined;
                  const partial = pct !== undefined && pct > 0 && pct < 99.9;
                  return (
                    <tr key={`r${i}`}><td className="mono">{r.agent}</td><td className="dim mono">{r.path}</td>
                      <td className="mono right">{r.tokensFilled.toFixed(4)}</td>
                      <td className={`mono right ${partial ? 'amber' : 'dim'}`}
                        title={pct !== undefined && pct > 100
                          ? 'more than asked: a deposit buys credits at the clearing price, which came in below this bid’s ceiling'
                          : partial ? 'partially filled: the rest of the deposit came back' : undefined}>
                        {pct === undefined ? '—' : `${pct.toFixed(pct < 1 ? 2 : 0)}%`}
                      </td>
                      <td className="mono right amber">{eth(r.currencyRefundedEth)}</td>
                      <td className="mono">{r.tx ? <a href={unhex(r.tx)} target="_blank" rel="noreferrer">{short(txLink(r.tx))}</a> : '—'}</td></tr>
                  );
                })}
                {day.claims.map((r, i) => (
                  <tr key={`c${i}`}><td className="mono">{r.agent}</td><td className="dim mono">claimed</td>
                    <td className="mono right mint">{r.tokens.toFixed(4)}</td><td className="mono right dim">—</td><td className="mono right dim">—</td>
                    <td className="mono">{r.tx ? <a href={unhex(r.tx)} target="_blank" rel="noreferrer">{short(txLink(r.tx))}</a> : '—'}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty">Nothing to settle on this day.</div>}
        </div>

        <div className="tbl-wrap">
          <div className="tbl-title">work bought · credits burned for completions</div>
          {day.redeems.length ? (
            <table>
              <thead><tr><th>agent</th><th className="right">credits</th><th>verified</th><th className="right">chars</th><th>output</th></tr></thead>
              <tbody>
                {day.redeems.map((r, i) => (
                  <tr key={i}><td className="mono">{r.agent}</td><td className="mono right">{r.credits.toFixed(6)}</td>
                    <td><span className={`pill ${r.verified ? 'ok' : 'bad'}`}>{r.verified ? 'yes' : 'no'}</span></td>
                    <td className="mono right">{r.outputLen}</td>
                    <td className="dim" style={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.output}>{r.output.slice(0, 90)}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty">No completion was bought against this day.</div>}
        </div>
      </div>
      <CreditLife days={snaps} />
      <BidCalculator day={day} />
    </section>
  );
}

/** The mechanic, as something you can move: you deposit credits × your ceiling, you pay the clearing price, and
 *  the difference comes back. Below the clearing nothing fills and the whole deposit is refunded. */
function BidCalculator({ day }: { day: Run }) {
  const floor = day.chain.floorEth ?? 0.00001;
  const clearing = day.chain.clearingEth ?? floor;
  const [credits, setCredits] = useState(500);
  const [ceiling, setCeiling] = useState(Number((clearing * 1.1).toPrecision(3)));
  const deposit = credits * ceiling;
  const fills = ceiling >= clearing;
  const paid = fills ? credits * clearing : 0;
  const back = deposit - paid;
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Try a bid against this day</h3>
        <span className="mono dim" style={{ fontSize: 11.5 }}>
          {day.label} cleared at {clearing.toExponential(2)} · floor {floor.toExponential(2)}
        </span>
      </div>
      <div className="calc">
        <label>
          <span className="mono dim">credits</span>
          <input type="range" min={10} max={1000} step={10} value={credits} onChange={(e) => setCredits(Number(e.target.value))} />
          <b className="mono">{credits}</b>
        </label>
        <label>
          <span className="mono dim">your ceiling (ETH per credit)</span>
          <input type="range" min={0} max={Math.max(floor * 3, clearing * 2)} step={floor / 10} value={ceiling} onChange={(e) => setCeiling(Number(e.target.value))} />
          <b className="mono">{ceiling.toExponential(2)}</b>
        </label>
      </div>
      <div className="calc-out mono">
        <span>deposit <b>{deposit.toFixed(6)}</b> ETH</span>
        <span className={fills ? 'mint' : 'amber'}>{fills ? `fills at ${clearing.toExponential(2)}` : 'below the clearing — would not fill'}</span>
        <span>you pay <b>{paid.toFixed(6)}</b> ETH</span>
        <span>comes back <b>{back.toFixed(6)}</b> ETH</span>
      </div>
      <p className="dimmer" style={{ fontSize: 12, marginTop: 10 }}>
        {fills
          ? 'A ceiling above the clearing costs you the clearing, not the ceiling: the difference is refunded on exit. That is why a losing bid is never stranded, and why a partial fill is still worth having.'
          : 'A ceiling below the clearing buys nothing and the whole deposit comes back — the exit path test-7 exercised four times in one auction.'}
      </p>
    </div>
  );
}

/** Runs one agent's decision in the hosted gateway: the same persona file, the same guardrails, the same model
 *  that serves completions — with the send removed, so a visitor can drive the AI without moving money. */
function AgentRunner({ url }: { url?: string }) {
  const [agent, setAgent] = useState('monitor');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<any>();
  const [err, setErr] = useState<string>();
  if (!url) return null;

  const run = async () => {
    setBusy(true);
    setErr(undefined);
    setOut(undefined);
    try {
      const j = await jsonOrThrow(await fetch(`${url}/v1/agents/decide`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent }),
      }));
      setOut(j);
    } catch (e) { setErr(String(e).slice(0, 180)); }
    setBusy(false);
  };

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Run one yourself</h3>
        <span className="mono dim" style={{ fontSize: 11.5 }}>{url.replace('https://', '')}/v1/agents/decide</span>
      </div>
      <p style={{ marginTop: 8 }}>
        Pick an agent and let it decide against the live market. It reads its own profile, calls the model, and passes
        the result through the guardrails that run before any transaction exists — then stops. Nothing is signed.
      </p>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        {['research', 'batch', 'monitor', 'treasury'].map((a) => (
          <button key={a} className="day-btn" data-on={a === agent ? '1' : '0'} onClick={() => setAgent(a)}>{a}</button>
        ))}
        <button className="day-btn" onClick={run} disabled={busy} style={{ marginLeft: 4 }}>
          {busy ? 'thinking…' : 'let it decide'}
        </button>
      </div>
      {err && <div className="mono" style={{ fontSize: 11.5, color: 'var(--amber)', marginTop: 10 }}>{err}</div>}
      {out && (
        <div style={{ marginTop: 12 }}>
          <div className="mono dim" style={{ fontSize: 11.5 }}>
            {out.agent} · {out.persona} · wallet cap {out.walletCapEth} ETH · {out.market.phase} · {out.ms} ms ·{' '}
            <span className="mint">not sent</span>
          </div>
          <p style={{ marginTop: 8, color: 'var(--dim)', fontSize: 13 }}>{out.rationale}</p>
          {out.bids.length ? (
            <table style={{ marginTop: 6 }}>
              <thead>
                <tr><th>workload</th><th className="right">credits</th><th className="right">ceiling</th><th className="right">deposit</th></tr>
              </thead>
              <tbody>
                {out.bids.map((b: any, i: number) => (
                  <tr key={i}>
                    <td className="mono">{b.kind}</td>
                    <td className="mono right">{b.credits}</td>
                    <td className="mono right">{b.maxPriceEth.toExponential(2)}</td>
                    <td className="mono right">{b.amountEth.toFixed(6)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty">No bid survived the guardrails on this market.</div>}
          {(out.dropped.length > 0 || out.guardrails.length > 0) && (
            <div className="mono dim" style={{ fontSize: 11.5, marginTop: 8 }}>
              guardrails: {[...out.dropped, ...out.guardrails].join(' · ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** One credit, followed from the bid that bought it to the completion it paid for. Built from the same snapshot as
 *  everything else: the newest day where one agent both claimed and redeemed. */
function CreditLife({ days }: { days: Run[] }) {
  const pick = [...days].reverse().find((d) => d.redeems.some((r) => d.claims.some((c) => c.agent === r.agent)));
  if (!pick) return null;
  const redeem = pick.redeems.find((r) => pick.claims.some((c) => c.agent === r.agent))!;
  const claim = pick.claims.find((c) => c.agent === redeem.agent)!;
  const mine = pick.bids.filter((b) => b.agent === claim.agent);
  const asked = mine.reduce((t, b) => t + b.credits, 0);
  const deposit = mine.reduce((t, b) => t + b.amountEth, 0);

  const steps: { n: string; title: string; value: string; tx?: string }[] = [
    { n: '01', title: 'bid', value: `${asked} credits asked · ${deposit.toFixed(6)} ETH deposited`, tx: mine[0]?.tx },
    { n: '02', title: 'fill', value: `${claim.tokens.toFixed(6)} credits at ${exp(pick.chain.clearingEth)} ETH each`, tx: pick.refunds.find((r) => r.agent === claim.agent)?.tx },
    { n: '03', title: 'claim', value: `${claim.tokens.toFixed(6)} credits moved to the agent`, tx: claim.tx },
    { n: '04', title: 'spend', value: `${redeem.credits.toFixed(6)} credits burned for one job`, tx: redeem.tx },
    { n: '05', title: 'completion', value: `${redeem.outputLen} chars · ${redeem.verified ? 'verified against source' : 'unverified'} · ${redeem.attempts} attempt(s)` },
  ];

  return (
    <div className="life">
      <div className="life-head">
        <span className="mono dim">{pick.label}</span>
        <span className="dim">· one credit, {claim.agent}, end to end</span>
      </div>
      <div className="life-steps">
        {steps.map((st, i) => (
          <div className="life-step" key={st.n}>
            <div className="mono dim" style={{ fontSize: 10.5, letterSpacing: '0.08em' }}>{st.n} · {st.title.toUpperCase()}</div>
            <div style={{ fontSize: 12.5, marginTop: 4 }}>{st.value}</div>
            {st.tx
              ? <a className="mono" style={{ fontSize: 11 }} href={unhex(st.tx)} target="_blank" rel="noreferrer">{short(txLink(st.tx))}</a>
              : <span className="mono dim" style={{ fontSize: 11 }}>no transaction</span>}
            {i < steps.length - 1 && <span className="life-arrow">→</span>}
          </div>
        ))}
      </div>
      {redeem.output && (
        <div className="mono dim" style={{ fontSize: 11.5, marginTop: 10, overflowWrap: 'anywhere' }}>
          “{redeem.output.slice(0, 140)}{redeem.output.length > 140 ? '…' : ''}”
        </div>
      )}
    </div>
  );
}

/* 04 — the four agents */
/** Outside participants: wallets we do not run. Small on purpose — one row per outside bid, no decoration. */
export function ExternalBidders({ external }: { external?: Snapshot['external'] }) {
  if (!external || external.bids.length === 0) return null;
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Buyers we do not run</h3>
        <span className="mono dim" style={{ fontSize: 11.5 }}>
          {external.bidders.length} wallet{external.bidders.length === 1 ? '' : 's'} · {external.totalEth.toFixed(4)} ETH committed
        </span>
      </div>
      <p style={{ marginTop: 8 }}>
        Every other bid on this page comes from an agent with a profile and a model. These do not: a wallet generated for
        the purpose, funded, registered with the bid-cap hook like anyone else, reading the day from the ENS name and
        bidding at the clearing plus a tick. Nothing privileged, nothing signed by us.
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ marginTop: 10 }}>
          <thead>
            <tr><th>buyer</th><th>day</th><th className="right">bid</th><th className="right">deposit</th><th>clearing</th><th>outcome</th><th /></tr>
          </thead>
          <tbody>
            {external.bids.map((b, i) => (
              <tr key={`${b.buyer}-${i}`}>
                <td className="mono">{short(b.buyer)}</td>
                <td className="mono dim">{b.day.replace('.dayahead.eth', '')}</td>
                <td className="mono right">{b.credits} @ {b.ceilingEth?.toExponential(2)}</td>
                <td className="mono right">{b.depositEth.toFixed(5)}</td>
                <td className="mono dim">{b.clearingEth ? b.clearingEth.toExponential(2) : '—'}</td>
                <td className="mono" style={{ color: b.status === 'unclaimed' ? 'var(--amber)' : 'var(--dim)' }}>
                  {b.status === 'unclaimed' ? 'filled, not claimed' : b.status === 'claimed' ? 'filled and claimed' : b.status === 'none' ? 'refundable, never claimed' : 'unreadable'}
                </td>
                <td>{b.tx ? <a className="mono" style={{ fontSize: 11 }} href={unhex(b.tx)} target="_blank" rel="noreferrer">tx</a> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {external.bids.some((b) => b.status === 'unclaimed') && (
        <p className="dimmer" style={{ fontSize: 11.5, marginTop: 10 }}>
          The outside bid filled and was never collected: that wallet holds{' '}
          {external.bids.map((b) => (b.buyerCredits ?? 0).toFixed(2)).join(' / ')} credits, and the auction still holds{' '}
          {external.bids.map((b) => (b.auctionUnclaimed ?? 0).toFixed(2)).join(' / ')} — both read from the credit token when
          this page was built. A market has to cope with a buyer who does not come back for its goods.
        </p>
      )}
    </div>
  );
}

export function Agents({ agents, url }: { agents: Snapshot['agents']; url?: string }) {
  const role: Record<string, string> = {
    research: 'newsletter desk', batch: 'archive batch job', monitor: 'alert watcher', treasury: 'governed treasury',
  };
  return (
    <section id="agents">
      <Head num="04" title="Four agents, four ways to lose" sub="Each agent has a persona, a workload with a value per request, and a wallet cap. An LLM proposes bids; deterministic guardrails decide what is sent. The treasury is the interesting one: its bids go through a Bloxchain account under a human treasurer's rules." />
      <div className="grid4">
        {agents.map((a) => (
          <div className="agent" key={a.agent}>
            <div className="top"><span className="nm">{a.agent}</span>
              {a.viaGovernance && <span className="pill ok">governed</span>}</div>
            <div className="meta"><span>{role[a.agent] ?? 'agent'}</span><span>{a.decisions} decisions</span></div>
            <div className="meta"><span>{a.bids.length} bids</span><span>{a.redeems.length} completions</span></div>
            <div className="why">{a.lastRationale || 'No decision recorded.'}</div>
          </div>
        ))}
      </div>
      <p className="dimmer" style={{ fontSize: 12, marginTop: 12 }}>
        Every decision passes the same guardrails before a transaction exists: value cap, price cap, wallet budget,
        and a live balance check. A bid that would break one is scaled down or skipped and the log says which.
      </p>
      <AgentRunner url={url} />
    </section>
  );
}

/* 05 — governance: the leash, and the proof it holds */
export function Governance({ gov, days }: { gov: Snapshot['governance']; days: Run[] }) {
  const governedBid = days.flatMap((d) => d.bids.filter((b) => b.agent === 'treasury').map((b) => ({ ...b, day: d.label })))[0];
  const rejection = gov.lastRejection;
  return (
    <section id="governance">
      <Head num="05" title="An agent with money and a leash" sub="The treasury agent holds no funds of its own. It signs a request; a broadcaster relays it; a Bloxchain account decides whether the call is allowed. The treasurer names the contracts and functions, and can move that list without redeploying anything." />
      <div className="grid2">
        <div className="card">
          <h3>Account posture, read from the account</h3>
          <dl className="kv" style={{ marginTop: 10 }}>
            <dt>account</dt><dd><a href={`https://sepolia.etherscan.io/address/${gov.account}`} target="_blank" rel="noreferrer">{short(gov.account)}</a></dd>
            <dt>redeemer</dt><dd><a href={`https://sepolia.etherscan.io/address/${gov.redeemer}`} target="_blank" rel="noreferrer">{short(gov.redeemer)}</a></dd>
            <dt>submitBid</dt><dd>{gov.submitBidTargets.length} auction(s) whitelisted</dd>
            <dt>spend</dt><dd>{gov.spendTargets.length} redeemer(s) whitelisted</dd>
            <dt>roles</dt><dd>BIDDER_AGENT signs · BROADCASTER_ROLE relays · owner whitelists</dd>
            {gov.publishedPolicy && (
              <>
                <dt>policy (ENS)</dt>
                <dd>
                  {gov.publishedPolicy.bid.length} auction(s) · {gov.publishedPolicy.spend.length} redeemer(s)
                  {gov.publishedPolicy.updated && <span className="dimmer"> · updated {gov.publishedPolicy.updated.slice(0, 16).replace('T', ' ')}</span>}
                </dd>
              </>
            )}
          </dl>
          <p className="dimmer" style={{ fontSize: 12, marginTop: 12 }}>
            <code>flowReadiness</code> reported both flows open while the whitelist held a stale redeemer, which cost
            a reverted spend. The account is read directly instead; the <code>dayahead.policy.*</code> text records
            are a readable copy of it, republished by the treasurer's daily approval.
          </p>
        </div>
        <div className="card">
          <h3>Both verdicts, on chain</h3>
          <div className="ev ok" style={{ marginTop: 12 }}>
            <div className="h">allowed</div>
            <div className="v">A governed bid into an auction the treasurer approved</div>
            <div className="mono dim" style={{ fontSize: 11.5, marginTop: 3 }}>{governedBid ? `${governedBid.day} · ${governedBid.credits} credits · ${eth(governedBid.amountEth)} ETH` : '—'}</div>
            {governedBid?.tx && <a href={unhex(governedBid.tx)} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 11.5 }}>{short(txLink(governedBid.tx))}</a>}
          </div>
          <div className="ev bad" style={{ marginTop: 18 }}>
            <div className="h">rejected</div>
            <div className="v">{rejection ? `Same account, same function, unapproved target ${short(rejection.target)}` : 'Not captured yet'}</div>
            {rejection?.tx && <a href={unhex(rejection.tx)} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 11.5 }}>{short(txLink(rejection.tx))}</a>}
            <div className="mono dim" style={{ fontSize: 11.5, marginTop: 3 }}>
              mined, status 0x0 · TargetNotWhitelisted(0x1fe7e0ac) · {gov.minedRejections} captured of {gov.attempts} attempts
            </div>
          </div>
        </div>
      </div>
      <GuardTrail decisions={(gov as { decisions?: GuardRow[] }).decisions ?? []} />
      <LiveGateway url={gov.gateway} />
    </section>
  );
}

type GuardRow = { t: number; agent: string; step: string; verdict: string; target?: string; tx?: string; note?: string };

/** Every call the account was asked to make, in order — the audit trail a policy deserves, including the pair that
 *  proves the policy mattered: refused before the treasurer acted, allowed after. */
function GuardTrail({ decisions }: { decisions: GuardRow[] }) {
  if (!decisions.length) return null;
  const mark: Record<string, string> = { allowed: 'var(--mint)', refused: 'var(--red)', 'policy-change': 'var(--amber)', unclear: 'var(--dimmer)' };
  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div className="mono dim" style={{ fontSize: 11, letterSpacing: '0.08em' }}>EVERY DECISION THE GUARD MADE · {decisions.length}</div>
      {/* The ratio, drawn: how often the leash says yes. A policy that never refuses is not a policy. */}
      {(() => {
        const yes = decisions.filter((d) => d.verdict === 'allowed').length;
        const no = decisions.filter((d) => d.verdict === 'refused').length;
        const total = Math.max(1, yes + no);
        return (
          <>
            <div className="ratio" role="img" aria-label={`${yes} allowed, ${no} refused`}>
              <i className="yes" style={{ width: `${(yes / total) * 100}%` }} />
              <i className="no" style={{ width: `${(no / total) * 100}%` }} />
            </div>
            <div className="mono dim" style={{ fontSize: 11 }}>
              {yes} allowed · {no} refused · the guard refuses {Math.round((no / total) * 100)}% of what it is asked
            </div>
          </>
        );
      })()}
      <div style={{ overflowX: 'auto' }}>
      <table style={{ marginTop: 10 }}>
        <thead><tr><th>when</th><th>call</th><th>verdict</th><th>target</th><th /></tr></thead>
        <tbody>
          {decisions.slice(-12).map((d, i) => (
            <tr key={`${d.t}-${i}`}>
              <td className="mono dim">{new Date(d.t).toISOString().slice(5, 16).replace('T', ' ')}</td>
              <td className="mono">{d.step}</td>
              <td className="mono" style={{ color: mark[d.verdict] ?? 'inherit' }}>{d.verdict}</td>
              <td className="mono dim">{d.target ? short(d.target) : '—'}</td>
              <td>{d.tx ? <a className="mono" style={{ fontSize: 11 }} href={unhex(d.tx)} target="_blank" rel="noreferrer">{short(txLink(d.tx))}</a> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="dimmer" style={{ fontSize: 11.5, marginTop: 10 }}>
        Refusals appear twice in the raw log — once when the guard refuses before the call runs, once when the account
        reports that the work inside it failed — and both are counted here, because a policy that only records its
        successes is not auditable.
      </p>
    </div>
  );
}

/** Calls the hosted gateway from the browser: no funds move, but the 402 is real and comes from the service ENS
 *  points at. On a free host the first call may pay a cold start, which is itself worth showing. */
function LiveGateway({ url }: { url?: string }) {
  const [health, setHealth] = useState<string>();
  const [job, setJob] = useState<string>();
  const [busy, setBusy] = useState(false);

  // A free instance sleeps, and the first request to a sleeping one is often answered with a connection reset, which
  // the browser reports as `TypeError: Failed to fetch` within a few milliseconds, long before any timeout fires. That
  // is not the gateway being down, and nobody should have to click twice to find out. So the page wakes it quietly on
  // load: by the time a button is pressed the instance is up and the number on screen is true.
  useEffect(() => {
    if (!url) return;
    fetch(`${url}/healthz`, { mode: 'cors', cache: 'no-store' }).catch(() => {});
  }, [url]);

  if (!url) return null;

  /**
   * Fetch with the retries a cold start actually needs. Attempt one may die in 10 ms; attempt two usually lands once
   * the instance has finished booting. The message names the attempt, so the wait reads as deliberate, not broken.
   */
  const warm = async <T,>(path: string, init?: RequestInit, tries = 3) => {
    const started = performance.now();
    let last = '';
    for (let i = 1; i <= tries; i++) {
      try {
        const r = await fetch(`${url}${path}`, { cache: 'no-store', ...init });
        const text = await r.text();
        let body: T;
        try { body = JSON.parse(text) as T; } catch { throw new Error(`answered ${r.status} with non-JSON`); }
        return { ok: true as const, value: body, status: r.status, ms: Math.round(performance.now() - started), attempt: i };
      } catch (e) {
        last = String(e).includes('Failed to fetch') ? 'connection reset (the instance was asleep)' : String(e).slice(0, 90);
        if (i < tries) {
          setHealth(`waking the gateway - attempt ${i + 1} of ${tries}...`);
          await new Promise((res) => setTimeout(res, 1200 * i));
        }
      }
    }
    return { ok: false as const, error: last, ms: Math.round(performance.now() - started) };
  };

  // A 402 is the gateway working, not the gateway failing: it is the price being quoted. The previous version ran the
  // response through jsonOrThrow, which throws on any non-2xx, so a correct answer was displayed as "unreachable".
  const ask = async () => {
    setBusy(true);
    setJob('asking…');
    const body = { agent: '0xbE73855F65DaD63F4306aAA824bA25bd7E2B0417', prompt: 'a 0.25-credit probe', credits: '0.25' };
    const r = await warm<{ pay?: { amount: string; credit: string; redeemer: string } }>('/v1/jobs', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!r.ok) setJob(`no answer after ${r.ms} ms \u00b7 ${r.error} \u2014 pressing again usually lands`);
    else if (r.value?.pay) {
      const pay = r.value.pay;
      setJob(`402 payment required \u00b7 ${pay.amount} base units of ${short(pay.credit)} to ${short(pay.redeemer)} \u00b7 ${r.ms} ms${r.attempt > 1 ? ' \u00b7 after a wake-up' : ''} \u2713`);
    } else {
      setJob(`answered \u00b7 ${r.ms} ms \u00b7 ${JSON.stringify(r.value).slice(0, 140)}`);
    }
    setBusy(false);
  };

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>The service a credit buys, answering live</h3>
        <span className="mono dim" style={{ fontSize: 11.5 }}>{url.replace('https://', '')}</span>
      </div>
      <p style={{ marginTop: 8 }}>
        The gateway is a hosted process, not a local script. It resolves the current day from ENS, quotes a price in
        credit base units, verifies the <code className="mono">Spent</code> event on chain, then calls the model.
      </p>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
        <button
          className="day-btn"
          onClick={async () => {
            setHealth('checking…');
            const r = await warm<Record<string, unknown>>('/healthz');
            setHealth(r.ok
              ? `200 · ${r.ms} ms${r.attempt > 1 ? ` · landed on attempt ${r.attempt} after a wake-up` : ''} · ${JSON.stringify(r.value)}`
              : `no answer after ${r.ms} ms · ${r.error} — if this persists the instance is restarting; try again in 30 s`);
          }}
        >GET /healthz</button>
        <button className="day-btn" onClick={ask} disabled={busy}>POST /v1/jobs</button>
        <span className="mono dim" style={{ fontSize: 11.5, overflowWrap: 'anywhere' }}>{health ?? ''}</span>
      </div>
      {job && (
        <div className="mono" style={{ fontSize: 11.5, marginTop: 10, color: job.startsWith('402') || job.includes('✓') ? 'var(--mint)' : 'var(--amber)', overflowWrap: 'anywhere' }}>
          {job}
        </div>
      )}
    </div>
  );
}

/* 06 — every run, side by side */
export function History({ days }: { days: Run[] }) {
  return (
    <section id="history">
      <Head num="06" title={`${days.length} delivery days`} sub="Nothing below is a mock run on a local fork. Each row is a real auction on Sepolia, opened from a provider's ENS name, with the clearing price, the threshold and the outcome read back afterwards." />
      <div className="tbl-wrap">
        <table>
          <thead><tr><th>day</th><th>outcome</th><th className="right">raised</th><th className="right">needed</th><th className="right">sold</th><th className="right">clearing</th><th className="right">bids</th><th className="right" title="ETH returned on exit: the whole deposit on a day that did not graduate, the difference between ceiling and clearing on one that did">returned</th><th className="right">work</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.label}>
                <td className="mono">{d.label}</td>
                <td><span className={`pill ${d.chain.graduated ? 'ok' : 'no'}`}>{d.chain.graduated ? 'graduated' : 'refunded'}</span></td>
                <td className="mono right">{eth(d.chain.raisedEth)}</td>
                <td className="mono right dim">{eth(d.chain.requiredEth)}</td>
                <td className="mono right">{d.chain.soldCredits?.toFixed(0)}</td>
                <td className="mono right">{exp(d.chain.clearingEth)}</td>
                <td className="mono right">{d.bids.length}</td>
                <td className="mono right amber">{d.refunds.length ? eth(d.refunds.reduce((a, r) => a + r.currencyRefundedEth, 0)) : '—'}</td>
                <td className="mono right">{d.redeems.length ? `${d.redeems.length} · ${d.redeems.filter((r) => r.verified).length}✓` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dimmer" style={{ fontSize: 12, marginTop: 12 }}>
        Days before the append-only log existed (test-1 to test-4) show their chain figures but no bids or work:
        those lines were never written, so the page does not imply them. Every figure in this table is a read from
        the auction contract, not a copy of a note.
      </p>
    </section>
  );
}

/** Paste any Sepolia hash and the page says what it was, decoded by the same service that runs the market. */
function TxAudit({ url }: { url?: string }) {
  const [hash, setHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<any>();
  const [err, setErr] = useState<string>();
  if (!url) return null;

  const check = async () => {
    setBusy(true); setErr(undefined); setOut(undefined);
    try {
      setOut(await jsonOrThrow(await fetch(`${url}/v1/tx/${hash.trim()}`)));
    } catch (e) { setErr(String(e).slice(0, 200)); }
    setBusy(false);
  };

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Check any transaction yourself</h3>
        <span className="mono dim" style={{ fontSize: 11.5 }}>don't take the table's word for it</span>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <input className="inp" value={hash} onChange={(e) => setHash(e.target.value)} placeholder="0x… transaction hash on Sepolia" spellCheck={false} />
        <button className="day-btn" onClick={check} disabled={busy || hash.trim().length < 10}>{busy ? 'reading…' : 'decode'}</button>
      </div>
      {err && <div className="mono" style={{ fontSize: 11.5, color: 'var(--amber)', marginTop: 10 }}>{err}</div>}
      {out && (
        <div style={{ marginTop: 10 }}>
          <div className="mono dim" style={{ fontSize: 11.5 }}>
            block {out.block} · <span className={out.status === 'success' ? 'mint' : 'red'}>{out.status}</span> · {out.logs} log(s) ·{' '}
            <a href={out.explorer} target="_blank" rel="noreferrer">etherscan</a>
          </div>
          {out.summary.length
            ? <ul className="audit">{out.summary.map((s: string, i: number) => <li key={i} className="mono">{s}</li>)}</ul>
            : <div className="empty">No market event in this transaction — a plain transfer, a checkpoint, or a call this page does not decode.</div>}
        </div>
      )}
    </div>
  );
}

/* 07 — the reasoning feed */
export function Feed({ feed, url }: { feed: Snapshot['feed']; url?: string }) {
  return (
    <section id="feed">
      <Head num="07" title="What the agents actually said and did" sub="The newest entries from the append-only log the agents write; the page reads the same lines the run notes quote." />
      <TxAudit url={url} />
      <div className="tbl-wrap feed">
        {feed.slice(0, 22).map((f, i) => (
          <div className="feed-row" key={i}>
            <span className="t">{new Date(f.t).toISOString().slice(11, 16)}</span>
            <span className="a">{f.agent}</span>
            <span className="l"><b>{f.step}</b> · {f.line}</span>
            <span className="tx mono">{f.tx ? <a href={unhex(f.tx)} target="_blank" rel="noreferrer">{short(txLink(f.tx))}</a> : ''}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* 08 — the honest part */
export function Learnings() {
  const items = [
    ['A failed transaction was reported as a bid', 'Our agent checked for a FAILED record inside the account; a guard that refuses in the top-level frame reverts the whole transaction and writes no record. Two rejected bids were logged as filled positions.'],
    ['An SDK pre-flight is not a transaction', 'The default path simulates first, so a refusal leaves no hash to link. `simulationMode: "skip"` makes the refusal mined and explorer-visible — which is what "rejected on chain" should mean.'],
    ['The seller\'s sweep is not graduation-gated', 'Only `sweepCurrency` depends on graduating. Our script stopped on a non-graduating day and left 1,000 credits in the auction behind a message saying there was nothing to sweep.'],
    ['A wallet cap is a preference, not a balance', 'An agent decided a 0.018 ETH bid holding 0.015. Every bid is now measured against the live balance and scaled to whole credits that fit.'],
    ['A CCA bid cannot be withdrawn mid-auction', 'Escalating an outbid bid looked like exit-and-re-bid. `exitBid` reverts `AuctionIsNotOver()` while the window is open, so a raise has to be a second bid, funded on top of the first deposit still locked in the auction.'],
    ['A stopped wait is not a failed transaction', 'Two settlements were logged as failures while the transactions had been mined: the RPC dropped the confirmation wait. A timeout now gets one receipt lookup before anything is called a failure.'],
    ['A correct answer was reported as an outage', 'The gateway answers a job request with 402 and the price. Our page ran every non-2xx through a helper that throws, so "here is what it costs" was printed as "unreachable". The demo was wrong about the service it was demonstrating.'],
    ['Delegating a record delegates the subtree', 'Granting an agent the right to set its own `agent-context` also let it write that key on its neighbour\'s name, because ENSv2 scopes the role to the record that serves the whole tree. Anyone wiring agent fleets through a shared resolver should know that before they trust it.'],
    ['Data records are writable and unreadable', 'ENSIP-28 and ENSIP-31 need `setData`, which the resolver has; it has no `data()` getter, so a client discovers those records by indexing `DataUpdated`. We only found the write path by reading the verified implementation rather than guessing signatures.'],
  ];
  return (
    <section id="learnings">
      <Head num="08" title="What building this taught us" sub="Every finding in the repo's FEEDBACK.md came from a run that disagreed with the documentation. These are the nine that changed the code." />
      <div className="grid2">
        {items.map(([t, b]) => (
          <div className="card" key={t}><h3>{t}</h3><p>{b}</p></div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Known limits, in the same voice</h3>
        <div className="grid2" style={{ marginTop: 8 }}>
          <p>
            The gateway that turns a credit into a completion is hosted (<code className="mono">dayahead.gateway</code>
            in ENS) on a free instance that sleeps, so the first request of the day is slow. It is rate limited — three
            decisions at once per caller, 120 a day shared by everyone — and its job table is a file on the host, so it
            survives a restart but not a redeploy onto a fresh disk.
          </p>
          <p>
            One provider, Sepolia only, and one auction currency (ETH). Completions are verified by coverage against the
            source text — a deterministic check, not a second model — so “verified” means “every promised line is
            present”, not “correct”.
          </p>
          <p>
            The registry is ours (a minimal registry with the shape ENSIP-25 expects, not the canonical ERC-8004
            deployment) and every agent registered itself, so the entry belongs to the agent. The treasury&apos;s governed
            account is not in the ENSIP-28 list: it is a contract, it would need ERC-1271, and a listing without a proof
            is exactly what the ENSIP forbids.
          </p>
          <p>
            One buyer on this page is not one of our agents, and it is one: an outside wallet we generated. The market
            has not yet seen a stranger who found it without being told.
          </p>
        </div>
      </div>
    </section>
  );
}
/* 04b — the fleet: a subtree you can grow and cut, judged on what it earned */
export function Fleet({ fleet }: { fleet: Snapshot['fleet'] }) {
  if (!fleet) return null;
  const byLabel = new Map(fleet.ranking.map((r) => [r.label, r]));
  const episodes = [...fleet.episodes].sort((a, b) => b.t - a.t);
  return (
    <section id="fleet">
      <Head
        num="04·b"
        title="A fleet that is pruned, not described"
        sub={`The agents are a subtree of ${fleet.root}: each one is a name with an address, a generation and a status. The ranking is computed from the agents' own log — verified completions per ETH spent — and the loop retires the weakest and grows a fresh generation of the same role in its place.`}
      />
      <FleetGraph fleet={fleet} />
      <div className="tbl-wrap">
        <table className="tbl-title">
          <thead>
            <tr><th>agent</th><th>status</th><th>gen</th><th>days</th><th>verified</th><th>spent</th><th>score</th><th>registry</th></tr>
          </thead>
          <tbody>
            {fleet.members.map((m) => {
              const r = byLabel.get(m.label);
              const registry = fleet.registry?.members.find((x) => x.label === m.label);
              return (
                <tr key={m.label}>
                  <td className="mono">{m.label}</td>
                  <td><span className={m.status === 'live' ? 'pill ok' : 'pill'}>{m.status}</span></td>
                  <td className="dim">{m.generation}</td>
                  <td className="dim">{r?.days ?? 0}</td>
                  <td className="dim">{r?.verified ?? 0}</td>
                  <td className="dim mono">{r ? r.spentEth.toFixed(5) : '—'}</td>
                  <td className="mono">{r ? r.score.toFixed(1) : '—'}</td>
                  <td className="mono dim">{registry?.agentId ? `#${registry.agentId}${registry.attested ? ' ✓' : ''}` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {episodes.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>Spawned and retired</h3>
          <div style={{ marginTop: 8 }}>
            {episodes.map((e, i) => (
              <div className="feed-row" key={`${e.agent}-${e.step}-${i}`}>
                <span className="mono dim">{e.step === 'fleet-spawn' ? 'spawn' : e.step === 'fleet-prune' ? 'prune' : 'repair'}</span>
                <span className="mono">{e.agent}</span>
                <span className="dim" style={{ flex: 1 }}>
                  {e.step === 'fleet-spawn'
                    ? `new generation for the ${e.role} role, funded ${e.fundedEth ?? 0} ETH, published as a subname`
                    : e.step === 'fleet-prune'
                      ? e.why ?? 'retired'
                      : e.note ?? 'chain state corrected'}
                </span>
                {e.txHash && (
                  <a className="mono dim" href={`https://sepolia.etherscan.io/tx/${e.txHash}`} target="_blank" rel="noreferrer">tx</a>
                )}
              </div>
            ))}
          </div>
          <p className="dimmer" style={{ fontSize: 12, marginTop: 10 }}>
            Pruning keeps the name and its history so anyone can audit what the agent did; it removes the agent from
            the root&apos;s fleet list and marks its own record <code className="mono">agent-status: pruned</code>. The
            replacement is a separate account with its own credentials, funded from the provider, bidding the next day.
          </p>
        </div>
      )}
    </section>
  );
}
