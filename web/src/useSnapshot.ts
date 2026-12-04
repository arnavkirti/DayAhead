// web/src/useSnapshot.ts: the page renders one JSON file, built by `npm run web:snapshot` from the agent log
// and the chain. No RPC key in the browser and no live polling: what a judge sees is what was recorded.
import { useEffect, useState } from 'react';

export type Chain = {
  graduated?: boolean; raisedEth?: number; clearingEth?: number; soldCredits?: number; supplyCredits?: number;
  requiredEth?: number; floorEth?: number; startBlock?: number; endBlock?: number; sweepCurrencyBlock?: number;
  sweepUnsoldBlock?: number; credit?: string; partial?: string; curve?: { block: number; clearingEth: number }[];
};
export type Bid = { agent: string; kind: string; credits: number; maxPriceEth: number; amountEth: number; bidId?: string; tx?: string };
export type Run = {
  label: string; name: string; auction?: string; bids: Bid[];
  skips: { agent: string; kind: string; credits?: number; reason: string }[];
  refunds: { agent: string; bidId: string; path: string; tokensFilled: number; currencyRefundedEth: number; tx?: string }[];
  claims: { agent: string; bidId: string; tokens: number; tx: string }[];
  redeems: { agent: string; credits: number; verified: boolean; outputLen: number; method: string; missing: number; attempts: number; output: string; tx?: string }[];
  chain: Chain;
};
export type Snapshot = {
  generatedAt: number; chainId: number; root: string; logLines: number;
  totals: { days: number; bids: number; creditsBid: number; committedEth: number; raisedEth: number; refundedEth: number;
    graduatedDays: number; creditsClaimed: number; completions: number; verifiedCompletions: number; rejections: number; skipped: number };
  days: Run[];
  agents: { agent: string; decisions: number; lastRationale: string; viaGovernance: boolean;
    bids: (Bid & { day: string })[]; redeems: (Run['redeems'][number] & { day: string })[];
    skips: { agent: string; kind: string; credits?: number; reason: string; day: string }[] }[];
  feed: { t: number; agent: string; step: string; line: string; tx?: string }[];
  governance: { account: string; redeemer: string; root: string; submitBidTargets: string[]; spendTargets: string[];
    gateway?: string; nextDay?: string;
    lastRejection?: { target?: string; tx?: string; reason?: string }; minedRejections: number; attempts: number };
};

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
