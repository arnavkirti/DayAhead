// web/src/useSnapshot.ts: the page renders one JSON file, built by `npm run web:snapshot` from the agent log
// and the chain. No RPC key in the browser and no live polling: what a judge sees is what was recorded.
import { useEffect, useState } from 'react';

export type Chain = {
  graduated?: boolean; raisedEth?: number; clearingEth?: number; soldCredits?: number; supplyCredits?: number;
  requiredEth?: number; floorEth?: number; startBlock?: number; endBlock?: number; sweepCurrencyBlock?: number;
  sweepUnsoldBlock?: number; credit?: string; partial?: string; curve?: { block: number; clearingEth: number }[];
  /** The day's terms as published on its ENS record; the factory decode is the chain's word for the same thing. */
  rule?: { reserveEth?: number; floorEth?: number; supplyCredits?: number };
};
export type Bid = { agent: string; kind: string; credits: number; maxPriceEth: number; amountEth: number; bidId?: string; tx?: string };
export type Run = {
  label: string; name: string; auction?: string; bids: Bid[];
  /** The agents' own forecast of the clearing, averaged over everyone who decided that day. */
  forecastEth?: number;
  skips: { agent: string; kind: string; credits?: number; reason: string }[];
  refunds: { agent: string; bidId: string; path: string; tokensFilled: number; currencyRefundedEth: number; tx?: string }[];
  claims: { agent: string; bidId: string; tokens: number; tx: string }[];
  redeems: { agent: string; credits: number; verified: boolean; outputLen: number; method: string; missing: number; attempts: number; output: string; tx?: string }[];
  chain: Chain;
};
export type Snapshot = {
  generatedAt: number; chainId: number; root: string; logLines: number;
  /** The records a stranger reads from the name: what discovery actually sees. */
  ens?: { root: string; rootRecords: { name: string; key: string; value: string | null }[] };
  totals: { days: number; bids: number; creditsBid: number; committedEth: number; raisedEth: number; refundedEth: number;
    graduatedDays: number; creditsClaimed: number; completions: number; verifiedCompletions: number; rejections: number; skipped: number };
  days: Run[];
  /** The fleet as the root name publishes it, plus the ranking computed from the log. */
  /** Wallets that bid without being our agents: no profile, no model, nothing in the fleet. */
  external?: { bidders: string[]; totalEth: number;
    bids: { buyer: string; day: string; credits: number; ceilingEth: number; depositEth: number; bidId: number;
      tx?: string; credit?: string; clearingEth: number; buyerCredits: number | null; auctionUnclaimed: number | null;
      status: 'claimed' | 'unclaimed' | 'none' | 'unknown' }[] };
  fleet?: { root: string;
    registry?: { address: string | null; interop: string; chainId: number;
      members: { label: string; agentId: number | null; attested: boolean }[] };
    members: { label: string; name: string; status: string; generation: number; address: string | null }[];
    ranking: { label: string; days: number; wins: number; verified: number; spentEth: number; score: number; frictions: number }[];
    episodes: { t: number; agent: string; step: 'fleet-spawn' | 'fleet-prune' | 'fleet-repair'; role: string; why?: string; note?: string; fundedEth?: number; txHash?: string }[] };
  agents: { agent: string; decisions: number; lastRationale: string; viaGovernance: boolean;
    bids: (Bid & { day: string })[]; redeems: (Run['redeems'][number] & { day: string })[];
    skips: { agent: string; kind: string; credits?: number; reason: string; day: string }[] }[];
  feed: { t: number; agent: string; step: string; line: string; tx?: string }[];
  governance: { account: string; redeemer: string; root: string; submitBidTargets: string[]; spendTargets: string[];
    gateway?: string; nextDay?: string;
    publishedPolicy?: { account?: string; bid: string[]; spend: string[]; updated: string };
    lastRejection?: { target?: string; tx?: string; reason?: string }; minedRejections: number; attempts: number;
    decisions?: { t: number; agent: string; step: string; verdict: string; target?: string; tx?: string; note?: string }[] };
};

/**
 * Read a gateway response without assuming it is JSON. A service older than the page answers 404 with an HTML
 * error page, and `await r.json()` turns that into a SyntaxError that tells the reader nothing.
 */
export async function jsonOrThrow(r: Response) {
  const text = await r.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`gateway answered ${r.status}: ${text.replace(/\s+/g, ' ').slice(0, 80)}`);
  }
  if (!r.ok) throw new Error(body?.error ? String(body.error) : `gateway ${r.status}`);
  return body;
}

export function useSnapshot() {
  const [snap, setSnap] = useState<Snapshot>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}snapshot.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`snapshot ${r.status}`))))
      .then(setSnap)
      .catch((e) => setError(String(e)));
  }, []);
  return { snap, error };
}

export type LiveDay = {
  day: string; auction: string; phase: 'before' | 'bidding' | 'settled';
  head: number; start: number; end: number;
  clearingEth: number; raisedEth: number; soldCredits: number; soldPct: number; supplyCredits: number; graduated: boolean;
  bids: { owner: string; credits: number; maxPriceEth: number; block: number }[];
  updatedAt: number;
};

/**
 * Polls the hosted gateway for the running day, so the page can show a live auction instead of a snapshot.
 * Polling stops once the day is settled. Failures are surfaced rather than hidden: a free instance that is
 * asleep and a gateway that is broken look identical from the browser, and the reader deserves to know which.
 */
export function useLiveDay(url?: string, intervalMs = 12_000) {
  const [live, setLive] = useState<LiveDay>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!url) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      try {
        const j: LiveDay = await jsonOrThrow(await fetch(`${url}/v1/day`));
        if (stop) return;
        setLive(j);
        setError(undefined);
        if (j.phase === 'settled') return;
      } catch (e) {
        if (!stop) setError(String(e).slice(0, 160));
      }
      timer = setTimeout(tick, intervalMs);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [url, intervalMs]);
  return { live, error };
}
