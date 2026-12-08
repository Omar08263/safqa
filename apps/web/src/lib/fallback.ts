// 🔀 Client tiers of the DB failover (docs/db-failover.md): when the API can't answer a catalog read, the site
// answers from (1) the static snapshot shipped with the site (/fb/v5/*, rebuilt on every deploy from the replica)
// and (2) this browser's own last-good copy of the exact request. Search runs locally over the static index.
// EXCEPTION: /api/v5/meta never takes tier (1) — see fallback() (2026-12-07, case 26).
const BASE = '/fb/v5';
const CACHE = 'safqa-v5-lastgood';
const KEEP = /^\/api\/v5\/(search|deals|suggest|feed|meta|drops|product\/)/;
// Only real v5 product ids may be linked from a static snapshot: a stale demo
// deals.json carries UUID ids whose /p/<uuid> pages are dead («المنتج ده مش
// موجود», live case 2026-12-08). Anything else is dropped, never served.
const V5_ID = /^p[0-9a-f]{20}$/;

// biome-ignore lint/suspicious/noExplicitAny: mirrors the API JSON.
type J = any;
const memo = new Map<string, Promise<J | null>>();
// Same-origin Pages snapshot first, then read-only mirrors that live outside Cloudflare (jsDelivr / raw GitHub / Hugging Face datasets).
const MIRRORS = ((import.meta.env.VITE_FB_MIRRORS as string | undefined) ?? 'https://cdn.jsdelivr.net/gh/Omar08263/safqa-snapshot@main/v5').split(',').map((x) => x.trim().replace(/\/$/, '')).filter(Boolean);
async function fromBases(name: string): Promise<J | null> {
  for (const base of [BASE, ...MIRRORS]) {
    try { const r = await fetch(`${base}/${name}`, { cache: 'force-cache', signal: AbortSignal.timeout(6000) }); if (r.ok) return await r.json(); } catch { /* next mirror */ }
  }
  return null;
}
function file(name: string): Promise<J | null> {
  let p = memo.get(name);
  if (!p) { p = fromBases(name); memo.set(name, p); p.then((v) => { if (!v) memo.delete(name); }); }
  return p;
}
const norm = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim();

let index: { rows: J[][]; text: string[]; cols: string[] } | null = null;
async function loadIndex() {
  if (index) return index;
  const j = await file('search.json'); if (!j) return null;
  index = { rows: j.rows, cols: j.cols, text: j.rows.map((r: J[]) => norm(`${r[1]} ${r[2] ?? ''} ${r[3] ?? ''}`)) };
  return index;
}
async function cardOf(r: J[]) {
  const m = (await file('meta.json'))?.meta;
  const [id, title, titleAr, brand, category, price, listPrice, store, heat, image, inStock, offers, dropPct, cond, url, checkedAt] = r;
  const st = m?.stores?.find((s: J) => s.slug === store) ?? { slug: store, nameAr: store, nameEn: store, domain: '' };
  const cat = m?.categories?.find((c: J) => c.slug === category) ?? { slug: category ?? 'other', nameAr: 'متنوع', nameEn: 'Other' };
  const score = Math.max(10, Math.min(99, Math.round(50 + (heat ?? 0) / 3)));
  const disc = listPrice && listPrice > price ? Math.round(((listPrice - price) / listPrice) * 100) : null;
  return {
    id, titleAr: titleAr || title, titleEn: title, brand, model: null, ean: null, image, imageStore: null,
    category: { slug: cat.slug, nameAr: cat.nameAr, nameEn: cat.nameEn }, offerCount: offers, lowestPriceEgp: price, condition: cond,
    bestOffer: { id: `${id}:${store}`, url, title, priceEgp: price, listPriceEgp: listPrice, inStock: Boolean(inStock), condition: cond === 'new' ? 'new' : 'used', rating: null, dealScore: score, dealLabel: score >= 80 ? 'great' : score >= 65 ? 'good' : 'fair', fakeDiscount: false, fakeDiscountReason: null, discountPct: disc, lastSeenAt: checkedAt, store: { slug: st.slug, nameAr: st.nameAr, nameEn: st.nameEn, domain: st.domain, adapterStatus: 'ok' } },
    v5: { heat: Math.round(heat ?? 0), hot: 0, cold: 0, low: null, med30: null, dropPct, dropAt: null, firstSeen: checkedAt, checkedAt },
  };
}

async function fromStatic(path: string): Promise<J | null> {
  const u = new URL(path, 'https://x'); const p = u.pathname; const sp = u.searchParams;
  const pm = /^\/api\/v5\/product\/(p[0-9a-f]{2}[^/]*)$/.exec(p);
  if (pm) { const id = pm[1]!; return ((await file(`p/${id.slice(1, 3)}.json`)) as J[] | null)?.find((x) => x.id === id) ?? null; }
  if (p === '/api/v5/meta') return (await file('meta.json'))?.meta ?? null;
  if (p === '/api/v5/drops') return (await file('meta.json'))?.drops ?? null;
  const q = sp.get('q')?.trim();
  if ((p === '/api/v5/search' || p === '/api/v5/suggest') && q) {
    const ix = await loadIndex(); if (!ix) return null;
    const words = norm(q).split(' ').filter(Boolean);
    const cat = sp.get('cat'); const store = sp.get('store'); const limit = Math.min(Number(sp.get('limit') ?? 24) || 24, 100); const page = Number(sp.get('page') ?? 0) || 0;
    const hits: J[][] = [];
    ix.rows.forEach((r, i) => { if ((!cat || r[4] === cat) && (!store || r[7] === store) && words.every((w) => ix.text[i]!.includes(w))) hits.push(r); });
    hits.sort((a, b) => (b[8] ?? 0) - (a[8] ?? 0));
    const sort = sp.get('sort'); if (sort === 'price') hits.sort((a, b) => a[5] - b[5]); else if (sort === '-price') hits.sort((a, b) => b[5] - a[5]);
    const items = await Promise.all(hits.slice(page * limit, page * limit + limit).map(cardOf));
    if (p === '/api/v5/suggest') return { items: items.slice(0, 8).map((x) => ({ id: x.id, title: x.titleAr, image: x.image, price: x.lowestPriceEgp, store: x.bestOffer.store.nameAr })), fuzzy: false };
    const count = (k: number) => Object.entries(hits.reduce<Record<string, number>>((a, r) => { const v = r[k] ?? 'other'; a[v] = (a[v] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id, n]) => ({ id, n }));
    return { items, page, more: hits.length > (page + 1) * limit, total: hits.length, fuzzy: false, query: q, facets: { categories: count(4), stores: count(7) } };
  }
  // Store-filtered search without q (e.g. /search?store=kimo) must never be
  // answered from deals.json — that list ignores the store filter and linked
  // dead UUID products (live case 2026-12-08). Serve it from the search index
  // filtered by store (and cat), or not at all when the index is absent.
  if (p === '/api/v5/search' && !q && sp.get('store')) {
    const ix = await loadIndex(); if (!ix) return null;
    const store = sp.get('store'); const cat = sp.get('cat');
    const limit = Math.min(Number(sp.get('limit') ?? 24) || 24, 100); const page = Number(sp.get('page') ?? 0) || 0;
    const hits = ix.rows.filter((r) => V5_ID.test(r[0]) && r[7] === store && (!cat || r[4] === cat));
    hits.sort((a, b) => (b[8] ?? 0) - (a[8] ?? 0));
    const items = await Promise.all(hits.slice(page * limit, page * limit + limit).map(cardOf));
    const count = (k: number) => Object.entries(hits.reduce<Record<string, number>>((a, r) => { const v = r[k] ?? 'other'; a[v] = (a[v] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id, n]) => ({ id, n }));
    return { items, page, more: hits.length > (page + 1) * limit, total: hits.length, fuzzy: false, query: '', facets: { categories: count(4), stores: count(7) } };
  }
  if (p === '/api/v5/deals' || p === '/api/v5/feed' || p === '/api/v5/search') {
    const d = await file('deals.json'); if (!d) return null;
    const sort = ['heat', 'drop', 'price', 'new'].includes(sp.get('sort') ?? '') ? sp.get('sort')! : 'heat';
    const list = d[sp.get('cat') || sp.get('category') || 'all']?.[sort] ?? d.all?.heat; if (!list) return null;
    const valid = (list.items ?? []).filter((x: J) => V5_ID.test(x?.id ?? ''));
    if (!valid.length) return null; // stale demo snapshot only — let the device copy answer instead
    const limit = Math.min(Number(sp.get('limit') ?? 24) || 24, 48); const page = Number(sp.get('page') ?? 0) || 0;
    const items = valid.slice(page * limit, page * limit + limit);
    return p === '/api/v5/feed' ? { items, personalised: false } : { ...list, items, page, more: valid.length > (page + 1) * limit };
  }
  return null;
}

/** Remember a good API answer for this exact request (Cache API; ignored where unavailable). */
export function rememberGood(path: string, body: unknown) {
  if (!KEEP.test(path) || typeof caches === 'undefined') return;
  void caches.open(CACHE).then((c) => c.put(new Request(`/__lastgood${path}`), new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'x-at': new Date().toISOString() } }))).catch(() => undefined);
}
export type FallbackTier = 'static' | 'device';
export let lastFallback: { tier: FallbackTier; path: string; at: number } | null = null;
/** API unavailable: static snapshot first (fresh daily, full catalog), then this device's last-good copy.
 * EXCEPTION — /api/v5/meta (2026-12-07, case 26 recurrence, 4th occurrence of the
 * «wrong counter value» category): meta must NEVER resolve from the static snapshot.
 * Its bundled count (229) is not a real catalog count: on a slow meta fetch the 8 s
 * timeout in v5.ts fell through to this snapshot and the homepage badge displayed
 * «229 منتج» as if live (local smoke 4/6, API 60,251), and v5.meta() then wrote 229
 * into the localStorage mirror, poisoning the seed for later visits. For meta only
 * the device's last-good copy — a real past value — may answer; with no live answer
 * and no device copy the call returns null, get() throws, and the badge renders its
 * neutral text (no number). The generalised rule: absence of the real value is never
 * displayed as a substitute value from a different source. */
async function deviceCopy<T>(path: string): Promise<T | null> {
  if (typeof caches === 'undefined') return null;
  const hit = await caches.open(CACHE).then((c) => c.match(new Request(`/__lastgood${path}`))).catch(() => undefined);
  if (!hit) return null;
  lastFallback = { tier: 'device', path, at: Date.now() };
  return (await hit.json()) as T;
}
export async function fallback<T>(path: string): Promise<T | null> {
  if (!KEEP.test(path)) return null;
  if (new URL(path, 'https://x').pathname === '/api/v5/meta') return deviceCopy<T>(path);
  const s = await fromStatic(path).catch(() => null);
  if (s) { lastFallback = { tier: 'static', path, at: Date.now() }; return s as T; }
  return deviceCopy<T>(path);
}
