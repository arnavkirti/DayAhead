// web/src/App.tsx: one screen. Type a provider name; everything else is resolved.
import { useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { useDay } from './useDay';

export default function App() {
  const [input, setInput] = useState('dayahead.eth');
  const [root, setRoot] = useState('');
  return (
    <main style={{ maxWidth: 960, margin: '24px auto', fontFamily: 'system-ui' }}>
      <h1>DayAhead</h1>
      <form onSubmit={(e) => { e.preventDefault(); setRoot(input.trim()); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="provider ENS name" />
        <button>Open market</button>
      </form>
      {root && <Day root={root} />}
    </main>
  );
}

function Day({ root }: { root: string }) {
  const s = useDay(root);
  if (s.loading) return <p>Resolving {root}…</p>;
  if (s.error) return <p>Error: {s.error}</p>;
  const left = Math.max(0, s.end - s.head);
  return (
    <section>
      <h2>{s.day.name}</h2>
      <p>Auction {s.day.auction} · {left} blocks left · raised {s.raisedEth.toFixed(4)} ETH · {s.graduated ? 'graduated' : 'not graduated yet'}</p>
      <div style={{ height: 260 }}>
        <ResponsiveContainer>
          <LineChart data={s.curve}>
            <XAxis dataKey="block" />
            <YAxis tickFormatter={(v: number) => v.toExponential(1)} />
            <Tooltip />
            <Line type="stepAfter" dataKey="price" dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <table>
        <thead><tr><th>Bid</th><th>Agent</th><th>Max price (ETH/credit)</th><th>Budget (ETH)</th><th>Block</th></tr></thead>
        <tbody>{s.bids.map((b: any) => (
          <tr key={b.id}><td>{b.id}</td><td>{b.name ?? b.owner}</td><td>{b.maxPrice.toExponential(2)}</td><td>{b.amountEth.toFixed(4)}</td><td>{b.block}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
}
