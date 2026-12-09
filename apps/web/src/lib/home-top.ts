// «أحسن الصفقات دلوقتي» data (2026-12-09): ranked on the edge (apps/edge/src/catalog/deal-rank.ts),
// served slim from KV by /api/v5/home-top. Fastest path, in order:
//   1. last good copy from this device (localStorage, ≤ 6 h old) → cards on the very first render;
//   2. the request appearance.js already started from <head> (parallel with the bundle);
//   3. a normal fetch. First 2 photos are preloaded with high priority.
import { useQuery } from '@tanstack/react-query';
import { EDGE_URL } from './auth-tokens';
import { imgSrc } from './early';

export type Proof = 'drop' | 'median' | 'claimed';
export interface TopDeal {
  id: string; t: string; tAr: string; img: string | null; p: number; was: number | null;
  proof: Proof; pct: number; stores: number; store: { slug: string; nameAr: string; nameEn: string };
  score: number; seenAt: string | null; cat: string;
}
export interface HomeTop { at: string | null; top: TopDeal[]; stats?: { verified?: number; candidates?: number } }

const KEY = 'safqa.hometop.v1';
const MAX_AGE = 6 * 3_600_000;

function readCache(): { data: HomeTop; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { data: HomeTop; savedAt: number };
    if (!v?.data?.top?.length || Date.now() - v.savedAt > MAX_AGE) return null;
    return v;
  } catch { return null; }
}

let preloaded = false;
function preloadPhotos(d: HomeTop | null) {
  if (preloaded || !d?.top?.length) return;
  preloaded = true;
  for (const t of d.top.slice(0, 2)) {
    const src = imgSrc(t.img, 400);
    if (!src) continue;
    const l = document.createElement('link');
    l.rel = 'preload'; l.as = 'image'; l.href = src; l.setAttribute('fetchpriority', 'high'); l.referrerPolicy = 'no-referrer';
    document.head.appendChild(l);
  }
}

async function load(): Promise<HomeTop> {
  const w = window as unknown as { __sfqTop?: Promise<HomeTop | null> };
  let d: HomeTop | null = null;
  if (w.__sfqTop) { d = await w.__sfqTop.catch(() => null); w.__sfqTop = undefined; }
  if (!d) {
    const r = await fetch(`${EDGE_URL}/api/v5/home-top`, { credentials: 'omit', signal: AbortSignal.timeout?.(8000) });
    if (!r.ok) throw new Error(`home-top ${r.status}`);
    d = (await r.json()) as HomeTop;
  }
  preloadPhotos(d);
  if (d?.top?.length) { try { localStorage.setItem(KEY, JSON.stringify({ data: d, savedAt: Date.now() })); } catch { /* quota */ } }
  return d ?? { at: null, top: [] };
}

export function useHomeTop() {
  const cached = typeof window !== 'undefined' ? readCache() : null;
  return useQuery({
    queryKey: ['v5', 'home-top'], queryFn: load, staleTime: 2 * 60_000, retry: 2,
    ...(cached ? { initialData: cached.data, initialDataUpdatedAt: cached.savedAt } : {}),
  });
}
