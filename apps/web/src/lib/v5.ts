// Safqa v5 catalog client: one data client, one base URL (EDGE_URL). Everything live comes from the
// Worker (/api/v5/*); the static Space falls back to a bundled catalog-lite index for offline search.
import type { ProductCard } from '@safqa/shared';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { EDGE_URL, edge } from './edge';
import { announceRestriction, type Restriction } from '../gate/expel';
import { getFingerprint } from '../gate/games/fingerprint';
import { takeEarly } from './early';
import { play } from './sound';
import { fallback, rememberGood } from './fallback';
import { normalizeV5Product } from './v5-guards';

export interface V5Extra { heat: number; hot: number; cold: number; low: number | null; med30: number | null; dropPct: number | null; dropAt: string | null; firstSeen: string; checkedAt: string | null }
export type V5Card = ProductCard & { image?: string | null; /** store the photo came from (may differ from the best-price store) */ imageStore?: string | null; condition?: string; v5?: V5Extra };
export interface V5Offer { store: { slug: string; nameAr: string; nameEn: string; domain: string }; url: string; priceEgp: number; listPriceEgp: number | null; inStock: boolean; checkedAt: string; source: string; userReported: boolean; points: number }
export interface Prediction { verdict: 'buy' | 'wait' | 'fair' | 'unknown'; confidence: number; reasonAr: string; reasonEn: string; low90?: number; median?: number; trend?: number }
export interface DnaFactor { key: string; points: number; ar: string; en: string; tone: 'good' | 'bad' | 'neutral' }
export interface FakeInfo { flag: boolean; kind?: string; ar: string; en: string }
export interface SeasonInfo { ar: string; en: string; days: number | null; active: { id: string; ar: string; en: string } | null; next?: { id: string; ar: string; en: string; from: string } }
export type V5Product = V5Card & { dna?: { score: number; grade: string; factors: DnaFactor[] }; fake?: FakeInfo; season?: SeasonInfo; war?: { stores: number; drops: number } | null; specs: Record<string, unknown>; offers: V5Offer[]; history: { at: string; price: number; store: string }[]; series: { at: string; price: number }[]; prediction: Prediction | null; similar: V5Card[]; votes: { hot: number; cold: number } };
export interface V5Meta { products?: number; offers?: number; /** second-shard counts the API adds on top of products (see catalogProducts) */ shard?: { products: number; offers: number } | null; stores: { slug: string; nameAr: string; nameEn: string; domain: string; kind: string; products: number; lastCrawl: string | null }[]; categories: { slug: string; nameAr: string; nameEn: string; emoji: string; n: number }[]; at?: string; drops24: number; amazon: boolean; noon: boolean }
export interface SearchRes { items: V5Card[]; page: number; more: boolean; total: number | null; fuzzy: boolean; query?: string; facets?: { categories: { id: string; n: number }[]; stores: { id: string; n: number }[] }; /** keyset cursor for the next browse page (2026-12-03); null = use page/OFFSET */ nextCursor?: string | null }
export interface Drop { dropId: number; old: number; new: number; pct: number; at: string; store: { slug: string; nameAr: string; nameEn: string }; product: V5Card }
/** Homepage real-deals snapshot (2026-12-06): built from the live catalog every ~15 min into KV. */
export interface HomeDropItem { card: V5Card; drop: { old: number; new: number; pct: number; at: string; store: { slug: string; nameAr: string; nameEn: string } } }
export interface HomeDealsRes { at: string | null; best: V5Card[]; drops: HomeDropItem[]; newest: V5Card[]; stats: { maxDiscountPct: number | null; eligible: number } }

export interface NotifyPrefs { opted_in: number; mode: 'instant' | 'digest' | 'off'; quiet_start: number; quiet_end: number; digest_hour: number; min_drop: number; max_per_day: number; auto_track: number }
export const isV5Id = (id: string) => /^p[0-9a-f]{20}$/.test(id);
async function get<T>(path: string, timeoutMs = 8000): Promise<T> {
  // 🔀 API (which itself fails over D1 → replica → KV → static) → static snapshot → this device's last-good copy.
  // EXCEPTION: /api/v5/meta never takes the static tier (fallback.ts, 2026-12-07, case 26) — a slow meta
  // must surface as «no number», never as the bundled snapshot's 229.
  let err: unknown;
  try {
    // x-safqa-fp: anonymous browser hash so the server can restrict a flagged
    // fingerprint from the data APIs too (defensive hook — the gate's 60 s
    // revalidation is the live enforcement; no per-request flag lookup is
    // done on the hot data path, to protect the Turso read budget).
    const r = await fetch(`${EDGE_URL}${path}`, { headers: { accept: 'application/json', 'x-safqa-fp': getFingerprint() }, signal: AbortSignal.timeout?.(timeoutMs) });
    if (r.ok) { const j = (await r.json()) as T; rememberGood(path, j); return j; }
    if (r.status === 403) {
      const j = (await r.clone().json().catch(() => ({}))) as { error?: { code?: string }; expel?: string; restriction?: Restriction };
      if (j?.error?.code === 'expelled' || j?.expel === 'restricted') announceRestriction(j.restriction ?? null);
    }
    err = new Error(`v5 ${r.status}`);
    if (r.status < 500) throw err; // 404 etc. are real answers
  } catch (e) { err = e; if (String(e).includes('v5 4')) throw e; }
  const fb = await fallback<T>(path);
  if (fb) return fb;
  throw err;
}
const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v));
  return p.toString();
};

// 2026-12-04 (counter race fix): synchronous localStorage mirror of the last good meta.
// The homepage badge must never show a wrong number while meta is in flight — it used to
// fall back to the bundled snapshot's 229 products. useV5Meta seeds React Query with this
// mirror (initialData) so a real, recent count renders on first paint; the network answer
// still replaces it. Only a meta with a positive products count is ever mirrored.
const META_KEY = 'safqa.v5.meta.last';
function readMetaMirror(): { data: V5Meta; at: number } | null {
  try {
    const raw = localStorage.getItem(META_KEY); if (!raw) return null;
    const j = JSON.parse(raw) as { data?: V5Meta; at?: number };
    if (!j.data || typeof j.data.products !== 'number' || !(j.data.products > 0) || !Array.isArray(j.data.stores)) return null;
    return { data: j.data, at: typeof j.at === 'number' ? j.at : 0 };
  } catch { return null; }
}
function writeMetaMirror(data: V5Meta) {
  try {
    if (typeof data?.products !== 'number' || !(data.products > 0)) return;
    localStorage.setItem(META_KEY, JSON.stringify({ data, at: Date.now() }));
  } catch { /* storage unavailable — the badge just waits for the network */ }
}

export const v5 = {
  // Meta is tiny (~6 KB) and edge-cached, but on a slow first load it queues
  // behind the homepage's parallel API calls: live 2026-12-08 both attempts
  // aborted at the generic 8 s timeout while sibling calls landed at ~21-25 s,
  // leaving the counters on «لسه بنحسب» forever. Give meta 30 s to land.
  meta: async () => { const m = await get<V5Meta>('/api/v5/meta', 30_000); writeMetaMirror(m); return m; },
  search: (o: { q?: string; cat?: string; store?: string; sort?: string; min?: number; max?: number; cond?: string; instock?: boolean; page?: number; limit?: number; cursor?: string }) => get<SearchRes>(`/api/v5/search?${qs(o)}`),
  suggest: (q: string) => get<{ items: { id: string; title: string; image: string | null; price: number; store: string }[]; fuzzy: boolean }>(`/api/v5/suggest?${qs({ q })}`),
  deals: (o: { cat?: string; sort?: string; page?: number; limit?: number; cursor?: string }) => get<SearchRes>(`/api/v5/deals?${qs(o)}`),
  homeDeals: () => get<HomeDealsRes>('/api/v5/home-deals'),
  feed: (o: { cats?: string; brands?: string; max?: number }) => get<{ items: V5Card[]; personalised: boolean }>(`/api/v5/feed?${qs(o)}`),
  // 2026-12-07 (whole-site sweep): every product payload is normalized at the
  // client boundary — a partial shape (missing offers/history/votes/prediction)
  // can never reach a page that maps over it.
  product: async (id: string) => normalizeV5Product(await (takeEarly<V5Product>(id) ?? get<V5Product>(`/api/v5/product/${id}`))),
  compare: (ids: string[]) => get<{ items: V5Product[] }>(`/api/v5/compare?ids=${ids.join(',')}`),
  drops: (since = 0, limit = 30) => get<{ items: Drop[]; last: number }>(`/api/v5/drops?${qs({ since, limit })}`),
  coupons: (store?: string) => get<{ coupons: { id: string; store: { slug: string; nameAr: string; nameEn: string }; code: string | null; title: string; expires: string | null; worked: number; failed: number; created_at: string }[]; storeSales: V5Card[] }>(`/api/v5/coupons?${qs({ store })}`),
  vote: (id: string, v: number) => edge<{ hot: number; cold: number; heat: number; mine: number }>('/api/v5/vote', { method: 'POST', body: { id, v } }),
  myVotes: (ids: string[]) => edge<{ votes: Record<string, number> }>(`/api/v5/votes/mine?ids=${ids.join(',')}`),
  submit: (url: string) => edge<{ status: string; productId?: string; message?: string; via?: string }>('/api/v5/submit', { method: 'POST', body: { url } }),
  addCoupon: (b: { store: string; title: string; code?: string; expires?: string }) => edge<{ id: string }>('/api/v5/coupons', { method: 'POST', body: b }),
  health: () => get<Record<string, any>>('/api/v5/health'),
  radarFake: () => get<{ scanned: number; items: (V5Card & { fake: FakeInfo })[] }>('/api/v5/radar/fake'),
  wars: () => get<{ items: (V5Card & { war: { slug: string; nameAr: string; nameEn: string; drops: number }[] })[] }>('/api/v5/wars'),
  seasons: () => get<{ seasons: { id: string; ar: string; en: string; from: string; to: string }[]; now: SeasonInfo }>('/api/v5/seasons'),
  basket: async (ids: string[], fee?: number) => {
    const r = await fetch(`${EDGE_URL}/api/v5/basket`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, fee }) });
    if (!r.ok) throw new Error(`basket ${r.status}`);
    return r.json() as Promise<{ best: { total: number; fees: number; plan: { id: string; store: string; price: number }[]; stores: string[] } | null; single: { store: string; total: number } | null; missing: string[]; assumedFee: number; products: V5Card[]; stores: { slug: string; nameAr: string; nameEn: string }[] }>;
  },
  notify: () => edge<{ prefs: NotifyPrefs; telegram: boolean; email: boolean; interests: { cats: number; brands: number; viewed: number; searches: number } }>('/api/v5/me/notify'),
  saveNotify: (p: NotifyPrefs) => edge('/api/v5/me/notify', { method: 'PUT', body: p }),
  syncInterests: (b: unknown) => edge('/api/v5/me/interests', { method: 'POST', body: b }),
  couponFeedback: (id: string, worked: boolean) => edge(`/api/v5/coupons/${id}/feedback`, { method: 'POST', body: { worked } }),
};

export const useV5Meta = () => {
  const mirror = readMetaMirror();
  return useQuery({
    // retry 3 (like useHomeDeals): one slow-network abort must not kill the
    // homepage counters for the whole visit (live 2026-12-08).
    queryKey: ['v5', 'meta'], queryFn: v5.meta, staleTime: 5 * 60_000, retry: 3,
    // Seed with the last good meta from this device so counters render a real number on
    // first paint instead of a placeholder; initialDataUpdatedAt keeps it honestly stale,
    // so React Query still refetches in the background once it is older than staleTime.
    ...(mirror ? { initialData: mirror.data, initialDataUpdatedAt: mirror.at } : {}),
  });
};
export const useV5Product = (id: string) => useQuery({ queryKey: ['v5', 'product', id], queryFn: () => v5.product(id), enabled: Boolean(id), retry: 1, refetchInterval: 60_000 });
// retry 3: the snapshot is KV/edge-cached, so a retry after a slow-network abort is
// cheap and fast — the homepage sections must not vanish on one 8 s timeout.
export const useHomeDeals = () => useQuery({ queryKey: ['v5', 'home-deals'], queryFn: v5.homeDeals, staleTime: 5 * 60_000, retry: 3 });
export function useV5Deals(cat: string | undefined, sort: string) {
  // Keyset paging (2026-12-03): page 0/1 keep the server's pool/OFFSET semantics;
  // from page 2 on, the server's nextCursor drives keyset queries (no OFFSET scan).
  type PageParam = { page: number; cursor?: string };
  return useInfiniteQuery({
    queryKey: ['v5', 'deals', cat ?? '', sort],
    queryFn: ({ pageParam }: { pageParam: PageParam }) => v5.deals({ cat, sort, page: pageParam.page, cursor: pageParam.cursor, limit: 24 }),
    initialPageParam: { page: 0 } as PageParam,
    getNextPageParam: (last): PageParam | undefined => (last.more ? { page: last.page + 1, cursor: last.nextCursor ?? undefined } : undefined),
    retry: 1,
  });
}

// ---------------- interests (personalised feed, stays on this device) ----------------
const INT_KEY = 'safqa.v5.interests';
type Interests = { cats: Record<string, number>; brands: Record<string, number>; maxSeen: number[] };
const readInt = (): Interests => { try { return { cats: {}, brands: {}, maxSeen: [], ...JSON.parse(localStorage.getItem(INT_KEY) ?? '{}') }; } catch { return { cats: {}, brands: {}, maxSeen: [] }; } };
export function noteInterest(p: { category?: { slug: string } | null; brand?: string | null; lowestPriceEgp?: number | null }, weight = 1) {
  const i = readInt();
  if (p.category?.slug && p.category.slug !== 'other') i.cats[p.category.slug] = (i.cats[p.category.slug] ?? 0) + weight;
  if (p.brand) i.brands[p.brand.toLowerCase()] = (i.brands[p.brand.toLowerCase()] ?? 0) + weight;
  if (p.lowestPriceEgp) i.maxSeen = [...i.maxSeen.slice(-19), p.lowestPriceEgp];
  localStorage.setItem(INT_KEY, JSON.stringify(i));
}
export function topInterests() {
  const i = readInt();
  const top = (o: Record<string, number>, n: number) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
  return { cats: top(i.cats, 3), brands: top(i.brands, 3), hasAny: Object.keys(i.cats).length + Object.keys(i.brands).length > 0 };
}
export const clearInterests = () => localStorage.removeItem(INT_KEY);

// ---------------- live drops (SSE with polling fallback) ----------------
export function useLiveDrops(max = 12) {
  const [items, setItems] = useState<Drop[]>([]);
  const [live, setLive] = useState(false);
  const [flash, setFlash] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    let es: EventSource | null = null; let timer: number | undefined; let stopped = false;
    v5.drops(0, max).then((d) => { if (stopped) return; setItems(d.items); last.current = d.last; start(); }).catch(() => start());
    function start() {
      if (stopped) return;
      if (typeof EventSource !== 'undefined') {
        es = new EventSource(`${EDGE_URL}/api/v5/live?since=${last.current}`);
        es.addEventListener('hello', () => setLive(true));
        es.addEventListener('drops', (e) => {
          let fresh: Drop[];
          try { fresh = JSON.parse((e as MessageEvent).data) as Drop[]; } catch { return; } // a corrupt SSE message kills the live stream only if it throws (2026-12-07)
          if (!Array.isArray(fresh)) return;
          last.current = Math.max(last.current, ...fresh.map((x) => x.dropId));
          if (fresh.length) { setFlash(Date.now()); if (document.visibilityState === 'visible') play('deal'); }
          setItems((cur) => [...fresh, ...cur.filter((c) => !fresh.some((f) => f.dropId === c.dropId))].slice(0, max));
        });
        es.onerror = () => { setLive(false); };
      } else {
        timer = window.setInterval(async () => { const d = await v5.drops(last.current, 10).catch(() => null); if (d?.items.length) { last.current = d.last; setItems((cur) => [...d.items, ...cur].slice(0, max)); } }, 30_000);
      }
    }
    return () => { stopped = true; es?.close(); if (timer) window.clearInterval(timer); };
  }, [max]);
  return { items, live, flash };
}

/** Relative "x minutes ago" in Egyptian Arabic / English with Latin digits. */
export function ago(iso: string | null | undefined, ar: boolean): string {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return ar ? 'دلوقتي' : 'just now';
  if (m < 60) return ar ? `من ${m} دقيقة` : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return ar ? `من ${h} ساعة` : `${h} h ago`;
  const d = Math.round(h / 24);
  return ar ? `من ${d} يوم` : `${d} d ago`;
}

// ---------------- adapters so v4 screens (compare) accept v5 catalog ids ----------------
export async function v5AsDetail(id: string) {
  const p = await v5.product(id);
  return {
    ...p,
    median30: p.v5?.med30 ?? null,
    min90: p.prediction?.low90 ?? p.v5?.low ?? null,
    offers: p.offers.map((o) => ({ id: `${id}-${o.store.slug}`, store: o.store, url: o.url, priceEgp: o.priceEgp, listPriceEgp: o.listPriceEgp, inStock: o.inStock, checkedAt: o.checkedAt })),
  };
}
export async function v5AsHistory(id: string) {
  const p = await v5.product(id);
  return { series: [{ store: p.bestOffer?.store ?? null, points: p.series.map((s) => ({ t: s.at, priceEgp: s.price })) }] };
}
export async function v5AsPrediction(id: string) {
  const p = await v5.product(id);
  return { recommendation: p.prediction?.verdict === 'buy' ? 'buy_now' : p.prediction?.verdict === 'wait' ? 'wait' : 'unknown' };
}

// ---------------- auto price tracking for everything you view (on this device; synced if signed in) ----------------
const VIEW_KEY = 'safqa.v5.viewed';
export type Viewed = [string, number, string]; // id, price when viewed, ISO time
export const viewedList = (): Viewed[] => { try { return JSON.parse(localStorage.getItem(VIEW_KEY) ?? '[]'); } catch { return []; } };
export function noteView(id: string, price: number | null | undefined) {
  if (!price || localStorage.getItem('safqa.v5.autotrack') === 'off') return;
  const cur = viewedList().filter((v) => v[0] !== id);
  localStorage.setItem(VIEW_KEY, JSON.stringify([[id, price, new Date().toISOString()], ...cur].slice(0, 60)));
  scheduleSync();
}
export const clearViewed = () => localStorage.removeItem(VIEW_KEY);
const SEARCH_KEY = 'safqa.v5.searches';
export function noteSearch(q: string) {
  const t = q.trim(); if (t.length < 3) return;
  let cur: string[] = []; try { cur = JSON.parse(localStorage.getItem(SEARCH_KEY) ?? '[]'); } catch { /* */ }
  localStorage.setItem(SEARCH_KEY, JSON.stringify([t, ...cur.filter((x) => x !== t)].slice(0, 20)));
  scheduleSync();
}
let syncTimer: number | undefined;
function scheduleSync() {
  if (!localStorage.getItem('safqa.access')) return; // signed-in users only
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    let ints: { cats?: Record<string, number>; brands?: Record<string, number> } = {};
    try { ints = JSON.parse(localStorage.getItem('safqa.v5.interests') ?? '{}'); } catch { /* */ }
    let searches: string[] = []; try { searches = JSON.parse(localStorage.getItem(SEARCH_KEY) ?? '[]'); } catch { /* */ }
    void v5.syncInterests({ cats: ints.cats, brands: ints.brands, viewed: viewedList().slice(0, 40), searches }).catch(() => undefined);
  }, 4000);
}
/** Products you viewed whose best price is now lower than when you looked. */
export function useDroppedSinceViewed() {
  const ids = viewedList().map((v) => v[0]).slice(0, 12);
  return useQuery({
    queryKey: ['v5', 'since-viewed', ids.join(',')],
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const r = await v5.compare(ids);
      const seen = new Map(viewedList().map((v) => [v[0], v[1]]));
      return r.items.map((p) => ({ p, was: seen.get(p.id) ?? 0, now: p.bestOffer?.priceEgp ?? 0 })).filter((x) => x.now && x.was && x.now < x.was * 0.995).sort((a, b) => (b.was - b.now) / b.was - (a.was - a.now) / a.was);
    },
  });
}

/** Real catalog size for display (2026-12-17). Since D1 serves again, /api/v5/meta adds the
 *  retired second-shard count on top of the D1 catalog (86,245 = 27,307 D1 + 58,938 shard).
 *  The D1 catalog is the serving truth, so subtract the shard part when the API reports it.
 *  Pure: reads the meta response the page already has, no extra request. */
export function catalogProducts(m?: Pick<V5Meta, 'products' | 'shard'> | null): number {
  const p = m?.products ?? 0;
  const sh = m?.shard?.products ?? 0;
  return sh > 0 && p > sh ? p - sh : p;
}
