// Pure parts of the live-deal client (no browser globals — unit-tested).
export type LiveProof = 'drop' | 'median' | 'low';
export interface LiveDeal {
  key: string; id: string | null; url: string; store: string; storeAr: string; t: string; img: string | null; cat: string | null;
  p: number; was: number; pct: number; proof: LiveProof; score: number; detectedAt: string; via: 'edge' | 'hunter';
  seq?: number; publishedAt?: string;
  publicAt?: string;
  /** Client-only: when this tab received it over the socket (drives the arrival animation). */
  arrivedAt?: number;
}
export type LiveStatus = 'connecting' | 'live' | 'polling' | 'offline';

export const NEW_BADGE_H = 6;
export const isNewDeal = (d: Pick<LiveDeal, 'publishedAt' | 'detectedAt'>, now = Date.now()) => now - Date.parse(d.publishedAt ?? d.detectedAt) < NEW_BADGE_H * 3_600_000;

/** Pure: merge incoming deals (newest seq first, one per key, cap). */
export function mergeDeals(cur: LiveDeal[], add: LiveDeal[], cap = 40): LiveDeal[] {
  const byKey = new Map<string, LiveDeal>();
  for (const d of [...add, ...cur]) { const k = d.key || d.url; const o = byKey.get(k); if (!o || (d.seq ?? 0) > (o.seq ?? 0)) byKey.set(k, d); }
  return [...byKey.values()].sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0)).slice(0, cap);
}

