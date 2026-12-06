// fleet-graph.tsx: the fleet as what it actually is — a tree hanging off one name.
//
// Everything drawn here comes from the snapshot: the roll from the root's ENS record, the scores from the agents' log,
// the prunes from the loop's own log lines, and the registry ids from the chain. Nothing is decorative — a node exists
// because the name resolves, an edge exists because the root lists that agent, and a ghost exists because that agent
// was retired and kept.
//
// Two layouts, because one drawing cannot be readable at 390px and 1440px: a fan under the root on a wide screen, a
// stack on a phone. Both come from the same data; neither is a separate hand-made picture.
import { useEffect, useState } from 'react';
import type { Snapshot } from './useSnapshot';

type Fleet = NonNullable<Snapshot['fleet']>;
type Rank = Fleet['ranking'][number];

const NODE_W = 208;
const NODE_H = 92;
const GHOST_H = 64;

const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');
const barW = (score: number, best: number) => Math.max(3, Math.round((score / Math.max(best, 1)) * 96));

/** Width, in SVG units, that the drawing is authored at (wide) or kept to (narrow). */
const WIDE = 1000;
const NARROW = 400;

export function FleetGraph({ fleet }: { fleet: Fleet }) {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 720);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 720);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const rank = new Map<string, Rank>(fleet.ranking.map((r) => [r.label, r]));
  const reg = new Map((fleet.registry?.members ?? []).map((m) => [m.label, m]));
  const pruned = fleet.episodes.filter((e) => e.step === 'fleet-prune').map((e) => e.agent);
  const live = fleet.members;
  const best = Math.max(1, ...fleet.ranking.map((r) => r.score));
  const W = narrow ? NARROW : WIDE;

  // Node positions. Wide: a fan under the root. Narrow: a column, root on top, ghosts filed under their successor.
  const liveNodes = live.map((m, i) => {
    if (narrow) return { ...m, x: (W - 320) / 2, y: 96 + i * (NODE_H + 44) };
    const span = WIDE - NODE_W - 80;
    const step = live.length > 1 ? span / (live.length - 1) : 0;
    return { ...m, x: 40 + i * step, y: 168 };
  });
  // A ghost sits under the agent that replaced it, and any further ghost stacks below that — never on top of a node.
  const ghostRows: number[] = [];
  const ghosts = pruned.map((label) => {
    const successor = live.find((m) => m.label.startsWith(`${label}-`));
    const host = successor ? liveNodes.find((n) => n.label === successor.label) : undefined;
    if (narrow) {
      const base = host ? host.y + NODE_H + 18 : 96 + liveNodes.length * (NODE_H + 44);
      const y = base + ghostRows.length * (GHOST_H + 16);
      ghostRows.push(y);
      return { label, x: host ? host.x : (W - 320) / 2, y };
    }
    return { label, x: host ? host.x : 40, y: 318 };
  });
  const bottoms = [
    ...liveNodes.map((n) => n.y + NODE_H),
    ...ghosts.map((g) => g.y + GHOST_H),
  ];
  const height = Math.max(...bottoms, narrow ? 0 : 300) + (narrow ? 24 : 26);
  const nodeW = narrow ? 320 : NODE_W;
  const rootW = narrow ? 320 : 260;
  const rootX = narrow ? (W - rootW) / 2 : WIDE / 2 - 130;

  return (
    <svg className="fleet-graph" viewBox={`0 0 ${W} ${height}`} role="img" aria-label="the agent fleet as a subtree of the name">
      <defs>
        <linearGradient id="edge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--mint)" stopOpacity="0.8" />
          <stop offset="100%" stopColor="var(--mint)" stopOpacity="0.16" />
        </linearGradient>
      </defs>

      {/* edges first, so the nodes sit on top of them */}
      {liveNodes.map((n) => {
        const cx = n.x + nodeW / 2;
        const d = narrow
          ? `M ${cx} ${70} L ${cx} ${n.y}`
          : `M ${rootX + 130} ${62} C ${rootX + 130} ${122}, ${cx} ${n.y - 60}, ${cx} ${n.y}`;
        return <path key={`e-${n.label}`} className="edge-live" d={d} fill="none" stroke="url(#edge)" strokeWidth="1.5" />;
      })}
      {ghosts.map((g) => (
        <path
          key={`g-${g.label}`}
          className="edge-pruned"
          d={`M ${g.x + nodeW / 2} ${g.y - 4} L ${g.x + nodeW / 2} ${g.y - 40}`}
          fill="none"
          stroke="var(--dim)"
          strokeWidth="1.5"
          strokeDasharray="3 5"
        />
      ))}

      {/* the root: one name, and what it points at */}
      <g>
        <rect x={rootX} y={10} width={rootW} height={54} rx="4" className="node node-root" />
        <text x={rootX + 14} y={32} className="node-title">{fleet.root}</text>
        <text x={rootX + 14} y={50} className="node-sub">
          {live.length} agents · {fleet.registry?.interop ? 'ENSIP-25 attested' : 'no registry'}
        </text>
        <circle cx={rootX + rootW - 20} cy={37} r="4" className="dot" />
      </g>

      {/* live agents */}
      {liveNodes.map((m) => {
        const r = rank.get(m.label);
        const id = reg.get(m.label);
        return (
          <g key={m.label} className="node-live">
            <rect x={m.x} y={m.y} width={nodeW} height={NODE_H} rx="4" className="node" />
            <text x={m.x + 12} y={m.y + 22} className="node-title">{m.label}</text>
            <text x={m.x + nodeW - 12} y={m.y + 22} textAnchor="end" className="node-gen">g{m.generation}</text>
            <text x={m.x + 12} y={m.y + 40} className="node-sub">
              {r ? `${r.verified} verified · ${r.spentEth.toFixed(4)} ETH · ${r.days}d` : 'no evidence yet'}
            </text>
            <rect x={m.x + 12} y={m.y + 50} width={96} height={4} rx="2" className="bar-bg" />
            <rect x={m.x + 12} y={m.y + 50} width={barW(r?.score ?? 0, best)} height={4} rx="2" className="bar-fill" />
            <text x={m.x + 116} y={m.y + 55} className="node-score">{r ? r.score.toFixed(0) : '—'}/ETH</text>
            <text x={m.x + 12} y={m.y + 72} className="node-sub">
              {id?.agentId ? `agent #${id.agentId}` : 'unregistered'}{id?.attested ? ' ✓' : ''} · {short(m.address)}
            </text>
            <circle cx={m.x + nodeW - 16} cy={m.y + NODE_H - 18} r="3.5" className="dot" />
          </g>
        );
      })}

      {/* retired agents: kept, marked, and no longer on the roll */}
      {ghosts.map((g) => {
        const r = rank.get(g.label);
        return (
          <g key={g.label} className="node-pruned">
            <rect x={g.x} y={g.y} width={nodeW} height={GHOST_H} rx="4" className="node" />
            <text x={g.x + 12} y={g.y + 21} className="node-title struck">{g.label}</text>
            <text x={g.x + nodeW - 12} y={g.y + 21} textAnchor="end" className="node-sub">pruned · kept</text>
            <text x={g.x + 12} y={g.y + 38} className="node-sub">
              {r ? `${r.verified} verified · ${r.spentEth.toFixed(4)} ETH` : 'retired'}
              <tspan x={g.x + 12} dy="13">name kept for audit</tspan>
            </text>
            <path d={`M ${g.x + nodeW - 26} ${g.y + 47} l 11 11 M ${g.x + nodeW - 15} ${g.y + 47} l -11 11`} stroke="var(--amber)" strokeWidth="1.6" />
          </g>
        );
      })}
    </svg>
  );
}
