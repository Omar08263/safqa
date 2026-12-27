// Safqa v5 catalog API on the Worker: instant search, product + real history + prediction,
// hot deals (heat), live drops (SSE + polling), votes, coupons, paste-a-link, personalised feed,
// compare, and the priority recrawl used by the cron (hot/watched first, Keepa-style).
import { realTitle } from './real-titles';
import { rankByRelevance } from './rank';
import { outboundOk, safeFetch } from '../security/outbound';
import { edgeCacheGet, edgeCachePut, memo, sget, sput } from '../infra/state';
import { aePoint } from '../infra/budget';
import type { Env } from '../util';
import { fail, nowIso, parseJ, rateLimit, str, uid } from '../util';
import { CATEGORIES, canonicalUrl, categorize, categoryBySlug, condition, extractProduct, guessBrand, matchKey, normAr, normQuery, plausibleEgp, predict, productId, rowHeat, searchText, hasDistinguishingDiff, titleOverlap, type Extracted } from './core';
import * as amazon from './amazon';
import * as amz from './amazon-page';
import { aiExtract, healedSelector } from './ingest';
import { dealDna, fakeDiscount, seasonAdvice } from './insights';
import { getHomeDeals, getHomeTop } from './home-deals';
import { cleanPoints, plausibleDrop } from './price-sanity';
import { diversifyByStore, enrichHot, mergeCardRows, mirrorProductToTurso, SHARD_STORES, shardMeta, shardProduct, shardSearch, tursoCards, tursoCatCounts, tursoCounts, tursoLikeSearch, tursoProductRow, tursoReadMode, tursoSearchRows, tursoStoreCounts, unionProductRows } from './shard';
import { applyShardUnion } from './shard-union';
import { d1BackupMirror, isTursoPrimary } from '../infra/tursodb';
import { markDirty } from '../failover/dirty';
import { bump, deltasForCreate, deltasForSave, readCounters, seedCounters } from './counters';
import { writeOrQueue } from '../failover/tiers';
import { verifyJwt } from '../util';
import { noteLive } from '../live/deals';

// biome-ignore lint/suspicious/noExplicitAny: D1 rows.
type Row = Record<string, any>;
export interface Offer { s: string; u: string; p: number; l: number | null; k: 0 | 1; t: string; r?: number | null; src?: string; h: [number, number][]; /** this store's own product image */ i?: string | null }

/** Prices at or above this are store placeholders (e.g. a RAM stick listed at EGP 1,010,000), never shown. */
export const MAX_SANE_PRICE = 1_000_000;
/** Store images saved as http:// (e.g. kimostore.net) answer HTTP 500 on plain http but serve fine over https — always emit https. */
export const secureImage = (u?: string | null): string | null => (u ? String(u).replace(/^http:\/\//i, 'https://') : (u ?? null));

/** Which store an image URL belongs to (Shopify shop file ids + store hosts), so the UI can say «photo from X»
 * instead of silently showing one store's watermarked photo next to another store's price. */
const SHOPIFY_SHOP: Record<string, string> = { '0554/5594/0776': 'kimo', '0622/7050/5109': 'compumarts', '0647/8000/9538': 'tradeline', '0741/2557/4283': 'dream2000' };
const IMG_HOSTS: [RegExp, string][] = [[/sigma-computer\.com$/, 'sigma'], [/rayashop\.com$/, 'raya'], [/(^|\.)2b\.com\.eg$/, '2b'], [/elbadrgroupeg\.store$/, 'elbadr'], [/jumia\.(is|com\.eg)$/, 'jumia'], [/btech\.com$/, 'btech'], [/kimostore\.net$/, 'kimo'], [/compumarts\.com$/, 'compumarts'], [/tradelinestores\.com$/, 'tradeline'], [/dream2000\.com$/, 'dream2000'], [/raneen\.com$/, 'raneen'], [/egyptlaptop\.com$/, 'egyptlaptop'], [/homzmart\.com$/, 'homzmart'], [/spinneys-egypt\.com$/, 'spinneys'], [/chefaa\.com$/, 'chefaa'], [/(amazon|media-amazon|ssl-images-amazon)\./, 'amazon-eg'], [/noon(cdn)?\./, 'noon']];
export function imageStore(u?: string | null): string | null {
  if (!u) return null;
  const m = /cdn\.shopify\.com\/s\/files\/\d\/(\d+\/\d+\/\d+)/.exec(u);
  if (m) return SHOPIFY_SHOP[m[1]!] ?? null;
  try { const h = new URL(u).hostname; for (const [re, id] of IMG_HOSTS) if (re.test(h)) return id; } catch { /* not a URL */ }
  return null;
}

export const STORE_NAMES: Record<string, [string, string, string]> = {
  kimo: ['كيمو ستور', 'Kimo Store', 'kimostore.net'], compumarts: ['كمبيومارتس', 'Compumarts', 'compumarts.com'], tradeline: ['تريدلاين', 'Tradeline', 'tradelinestores.com'],
  btech: ['بي.تك', 'B.TECH', 'btech.com'], '2b': ['تو بي', '2B', '2b.com.eg'], raya: ['راية شوب', 'Raya Shop', 'rayashop.com'], elaraby: ['العربي جروب', 'El Araby', 'elarabygroup.com'],
  sigma: ['سيجما كمبيوتر', 'Sigma Computer', 'sigma-computer.com'], elbadr: ['البدر جروب', 'El Badr Group', 'elbadrgroupeg.store'], jumia: ['جوميا', 'Jumia', 'jumia.com.eg'],
  'amazon-eg': ['أمازون مصر', 'Amazon.eg', 'amazon.eg'], noon: ['نون', 'noon', 'noon.com'], user: ['رابط من مستخدم', 'User link', ''],
  // safqa-hunter stores (ids match the hunter's stores.ts; the sink answers unknown_store for any id missing here).
  dream2000: ['دريم 2000', 'Dream 2000', 'dream2000.com'], homzmart: ['هومزمارت', 'Homzmart', 'homzmart.com'], egyptlaptop: ['إيجيبت لاب توب', 'Egyptlaptop', 'egyptlaptop.com'],
  raneen: ['رنين', 'Raneen', 'raneen.com'], spinneys: ['سبينيس مصر', 'Spinneys Egypt', 'spinneys-egypt.com'], chefaa: ['شفا', 'Chefaa', 'chefaa.com'],
  decathlon: ['ديكاتلون مصر', 'Decathlon Egypt', 'decathlon.eg'], ikea: ['ايكيا مصر', 'IKEA Egypt', 'ikea.com'], seif: ['سيف أونلاين', 'Seif Online', 'seif-online.com'],
  imedia: ['آي ميديا', 'iMedia', 'imediastores.com'], kenzz: ['كنز', 'Kenzz', 'kenzz.com'], activ: ['أكتيف', 'Activ', 'activ.eg'],
  sourcebeauty: ['سورس بيوتي', 'Source Beauty', 'sourcebeauty.com'], azzam: ['صيدلية عزام', 'Azzam Pharmacy', 'azzampharmacy.com'], wayup: ['واي أب سبورتس', 'WayUp Sports', 'wayupsports.com'],
  mlameh: ['ملامح', 'Mlameh', 'mlameh.com'], bloom: ['صيدلية بلوم', 'Bloom Pharmacy', 'bloompharmacy.com'], eloutlet: ['الأوتلت', 'El Outlet', 'eloutleteg.com'],
  almicrophone: ['الميكروفون', 'Al Microphone', 'almicrophone.net'], egytools: ['إيجي تولز', 'Egytools', 'egytools.net'], gourmet: ['جورميه إيجيبت', 'Gourmet Egypt', 'gourmetegypt.com'],
};
const SHOPIFY = new Set(['kimo', 'compumarts', 'tradeline', 'dream2000']);
/** Stores refreshed only by the hunter (never by an on-view Worker fetch): Raneen sets Crawl-Delay 10 s and its product pages are ~1.2 MB. */
export const HUNTER_ONLY = new Set(['raneen']);
export const storeInfo = (id: string) => { const s = STORE_NAMES[id]; return { slug: id, nameAr: s?.[0] ?? id, nameEn: s?.[1] ?? id, domain: s?.[2] ?? '' }; };
/** Official affiliate tagging (Amazon Associates, amazon.eg). Free; referred sales are what unlock the Creators API
 * (Amazon requires 10 qualified sales in the trailing 30 days). Untouched when no tag is configured. */
export function affiliateUrl(env: Env, u: string): string {
  try {
    const url = new URL(u);
    if (env.AMAZON_PARTNER_TAG && /(^|\.)amazon\.eg$/.test(url.hostname)) { url.searchParams.set('tag', env.AMAZON_PARTNER_TAG); return url.toString(); }
  } catch { /* leave as is */ }
  return u;
}
export function storeFromHost(host: string): string | null {
  const h = host.replace(/^www\./, '');
  for (const [id, v] of Object.entries(STORE_NAMES)) if (v[2] && (h === v[2] || h.endsWith(`.${v[2]}`))) return id;
  return null;
}

const NAMED_ENTITIES: Record<string, string> = { quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', amp: '&' };
function decodeEntities(s: unknown): string {
  const str = typeof s === 'string' ? s : '';
  if (!str.includes('&')) return str;
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Card in the v4 ProductCard shape (so existing UI renders it) plus v5 fields. */
export function toCard(row: Row) {
  const r = realTitle(row);
  const cat = categoryBySlug(r.category);
  const disc = r.list_price && r.list_price > r.price ? Math.round(((r.list_price - r.price) / r.list_price) * 100) : null;
  const score = Math.max(10, Math.min(99, Math.round(50 + (r.heat ?? 0) / 3)));
  const titleEn = decodeEntities(r.title);
  const titleAr = decodeEntities(r.title_ar || r.title);
  return {
    id: r.id, titleAr, titleEn, brand: r.brand, model: null, ean: r.gtin ?? null, image: secureImage(r.image), imageStore: imageStore(r.image),
    category: cat ? { slug: cat.slug, nameAr: cat.ar, nameEn: cat.en } : { slug: 'other', nameAr: 'متنوع', nameEn: 'Other' },
    offerCount: r.n_offers, lowestPriceEgp: r.price, condition: r.cond,
    bestOffer: { id: `${r.id}:${r.store}`, url: r.url, title: titleEn, priceEgp: r.price, listPriceEgp: r.list_price, inStock: Boolean(r.in_stock), condition: r.cond === 'new' ? 'new' : 'used', rating: null,
      dealScore: score, dealLabel: score >= 80 ? 'great' : score >= 65 ? 'good' : 'fair', fakeDiscount: false, fakeDiscountReason: null, discountPct: disc, lastSeenAt: r.checked_at ?? r.updated_at, store: { ...storeInfo(r.store), adapterStatus: 'ok' } },
    v5: { heat: Math.round(r.heat ?? 0), hot: r.hot ?? 0, cold: r.cold ?? 0, low: r.low, med30: r.med30, dropPct: r.drop_pct, dropAt: r.drop_at, firstSeen: r.first_seen, checkedAt: r.checked_at },
  };
}
export const CARD_COLS = 'id,title,title_ar,brand,category,image,gtin,cond,price,list_price,store,url,n_offers,in_stock,low,med30,drop_pct,drop_at,heat,hot,cold,first_seen,updated_at,checked_at';

// ---------------- edge cache ----------------
// 2026-12-04 (counter race fix): optional stale-while-revalidate window (swr seconds,
// meta route only). The stored copy lives ttl+swr with an x-safqa-cached-at stamp; a hit
// younger than ttl is fresh, a hit inside the swr window is served immediately while the
// recompute runs in the background (waitUntil) — meta stops taking 1.2–2.3 s on the
// request path after warm-up, so the homepage counter race (229 snapshot number shown
// while meta was in flight) cannot recur from server latency. Client-facing freshness
// is unchanged: responses still carry max-age=ttl. noStore guards apply to revalidation
// too — an error/empty/notFound body is never stored and never replaces a good copy.
const revalidating = new Set<string>();
async function cached(req: Request, ttl: number, fn: () => Promise<unknown>, exec?: ExecutionContext, swr = 0): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL(req.url).toString(), { method: 'GET' });
  const storable = (body: unknown): boolean => {
    // 2026-12-02: never edge-cache an empty items list — a transient empty (shard race lost /
    // tier flap) stuck for the full TTL and showed «0 نتيجة» for shard stores (Omar's video).
    const emptyItems = Array.isArray((body as { items?: unknown })?.items) && ((body as { items: unknown[] }).items.length === 0);
    // 2026-12-03: never edge-cache an error-shaped body either (product/drops joined this cache).
    const errorBody = body != null && typeof body === 'object' && 'error' in (body as Record<string, unknown>);
    // 2026-12-03: a {found:false} miss (share card during D1 quota exhaustion / shard-only product)
    // must not stick for the full TTL anywhere — not here, not in downstream edge caches.
    const notFound = body != null && typeof body === 'object' && (body as { found?: unknown }).found === false;
    return !(emptyItems || errorBody || notFound);
  };
  const compute = async (): Promise<{ res: Response; stored: boolean }> => {
    const body = await fn();
    const ok = storable(body);
    const text = JSON.stringify(body);
    const res = new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': ok ? `public, max-age=${ttl}` : 'no-store' } });
    if (ok) {
      const copy = swr > 0
        ? new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ttl + swr}`, 'x-safqa-cached-at': String(Date.now()) } })
        : res.clone();
      const put = cache.put(key, copy).catch(() => undefined);
      if (exec) exec.waitUntil(put); else await put;
    }
    return { res, stored: ok };
  };
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    if (swr <= 0) return hit;
    const at = Number(hit.headers.get('x-safqa-cached-at') ?? 0);
    const age = at ? Date.now() - at : Number.POSITIVE_INFINITY;
    if (age < (ttl + swr) * 1000) {
      // Serve the stored copy with client-facing freshness (max-age=ttl), never the storage TTL.
      const text = await hit.text();
      const res = new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ttl}` } });
      if (age >= ttl * 1000 && exec && !revalidating.has(key.url)) {
        revalidating.add(key.url);
        exec.waitUntil(compute().catch(() => undefined).finally(() => revalidating.delete(key.url)));
      }
      return res;
    }
    // Older than ttl+swr (or unstamped legacy copy): fall through to a synchronous recompute.
  }
  return (await compute()).res;
}

// ---------------- keyset browse cursors (2026-12-03, D1 read-quota fix) ----------------
// OFFSET paging scans (and bills) every skipped row; a keyset cursor on (sort value, id)
// reads only the next page. The legacy `page` parameter still works (OFFSET) for old
// clients; new clients pass `cursor` and receive `nextCursor`. Sort value + id ASC
// tie-break makes the order total, so pages never overlap or skip.
export interface BrowseCursor { s: string; v: number | string; id: string }
export function encodeCursor(c: BrowseCursor): string {
  return btoa(JSON.stringify(c)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeCursor(raw: string | null | undefined, sort: string): BrowseCursor | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(atob(raw.replace(/-/g, '+').replace(/_/g, '/'))) as BrowseCursor;
    if (!c || c.s !== sort || typeof c.id !== 'string' || !c.id || c.id.length > 64) return null;
    // Audit 2026-12-03 (B-09): the cursor value type must match the sort column. A string
    // v on a numeric sort (price/heat) makes SQLite's type ordering (`heat < 'abc'` is true
    // for every row) pin the client on page 1 forever, burning D1 reads — the exact cost
    // keyset cursors exist to avoid. Reject mismatched cursors (fall back to page 1 once).
    const numericSort = sort === 'price' || sort === '-price' || (sort !== 'drop' && sort !== 'new');
    if (numericSort) { if (typeof c.v !== 'number' || !Number.isFinite(c.v)) return null; }
    else if (typeof c.v !== 'string') return null;
    return c;
  } catch { return null; }
}
/** SQL fragment + binds for "rows strictly after the cursor" under each browse sort. Pure. */
export function keysetClause(sort: string, cur: BrowseCursor): { sql: string; binds: unknown[] } {
  const after = (col: string, desc: boolean) => ({ sql: `(${col} ${desc ? '<' : '>'} ? OR (${col} = ? AND c.id > ?))`, binds: [cur.v, cur.v, cur.id] });
  switch (sort) {
    case 'price': return after('c.price', false);
    case '-price': return after('c.price', true);
    case 'drop': return after('c.drop_at', true);
    case 'new': return after('c.first_seen', true);
    default: return after('c.heat', true);
  }
}
/** Cursor pointing at a browse row (for nextCursor). Pure. */
export function cursorOf(sort: string, r: Row): BrowseCursor {
  const v = sort === 'price' || sort === '-price' ? Number(r.price) : sort === 'drop' ? String(r.drop_at ?? '') : sort === 'new' ? String(r.first_seen ?? '') : Number(r.heat ?? 0);
  return { s: sort, v, id: String(r.id) };
}
export const browseOrder = (sort: string) => `${sort === 'price' ? 'c.price ASC' : sort === '-price' ? 'c.price DESC' : sort === 'drop' ? 'c.drop_at DESC' : sort === 'new' ? 'c.first_seen DESC' : 'c.heat DESC'}, c.id ASC`;

// ---------------- search ----------------
const trigrams = (w: string) => { const out: string[] = []; for (let i = 0; i + 3 <= w.length; i++) out.push(w.slice(i, i + 3)); return out; };
const ftsQuote = (s: string) => `"${s.replace(/"/g, '')}"`;
function scoreSim(q: string, text: string): number {
  const A = new Set(q.split(' ').flatMap(trigrams)); if (!A.size) return 0;
  const T = normAr(text); let hit = 0; for (const g of A) if (T.includes(g)) hit++;
  return hit / A.size;
}
/** Last-resort Turso fallback for an empty store/text result (2026-12-03, Omar: amazon-eg
 * store search showed «0 نتيجة»). Shard stores (amazon-eg/noon/azzam/wayup) live on the
 * sutoor D1 shard; when that shard's read quota is exhausted (or the shard fetch loses its
 * race) the merge silently yields zero rows and the UI shows an empty store that actually
 * has thousands of products. Turso holds the full heavy catalog (main + shard stores), so
 * an empty result is retried against Turso before it is ever returned. Best-effort: any
 * Turso failure returns [] and the caller serves the empty result exactly as before. */
export async function tursoEmptyFallback(env: Env, o: { q: string; store: string | null; cat: string | null; min: number; max: number; cond: string | null; inStock: boolean; limit: number }, prefetched?: Row[] | null, budgetMs = 1800): Promise<Row[]> {
  // 1800 ms budget (vs the usual 1000): this is the last resort before «0 نتيجة», and Turso
  // (Frankfurt) intermittently answers in >1 s from far PoPs — at 1000 ms the fallback itself
  // flaked (48 then 0, measured 2026-12-03). The shard fails fast on quota errors, so the
  // 2500 ms failover deadline still holds. The replica tier passes a smaller budget (its
  // tier deadline is 1500 ms).
  const trows = prefetched?.length ? prefetched : await tursoSearchRows(env, o, budgetMs).catch(() => null);
  // Stale-on-error (2026-12-03): even at 1800 ms Turso occasionally misses from far PoPs
  // (1-in-10 fresh computes still returned 0). Every successful fallback is kept for 24 h
  // in KV directly (global + independent of the D1 quota — one success warms every PoP;
  // kstate was tried first but sput writes D1 while sget falls back to KV on D1 errors,
  // so the copy could be written where it is never read). Writes throttled to 1/hour/key
  // (KV free tier = 1,000 writes/day); a failed fetch serves the copy, not an empty store.
  const key = `turso-fb:${o.store ?? ''}|${o.q}|${o.cat ?? ''}|${o.min}|${o.max}|${o.cond ?? ''}|${o.inStock ? 1 : 0}`;
  const kvGet = async (): Promise<string | null> => { try { return (await env.KV?.get(key)) ?? null; } catch { return null; } };
  if (trows?.length) {
    const rows = await enrichHot(env, trows);
    const prev = parseJ<{ at: number }>(await kvGet(), { at: 0 });
    if (Date.now() - (prev.at || 0) > 3600_000) await env.KV?.put(key, JSON.stringify({ at: Date.now(), rows }), { expirationTtl: 24 * 3600 }).catch(() => undefined);
    return rows;
  }
  const stale = parseJ<{ rows: Row[] }>(await kvGet(), { rows: [] });
  return stale.rows?.length ? stale.rows : [];
}
export async function search(env: Env, sp: URLSearchParams) {
  const qRaw = str(sp.get('q') ?? '', 120);
  const cat = sp.get('cat') || sp.get('category');
  const store = sp.get('store');
  const sort = sp.get('sort') ?? (qRaw ? 'relevance' : 'heat');
  const min = Number(sp.get('min') ?? 0) || 0, max = Number(sp.get('max') ?? 0) || 0;
  const cond = sp.get('cond');
  const inStock = sp.get('instock') === '1';
  const limit = Math.min(Number(sp.get('limit') ?? 40) || 40, 100);
  const page = Math.max(0, Number(sp.get('page') ?? 0) || 0);
  let rows: Row[] = []; let fuzzy = false;
  // Phase ب Turso read cutover (KV 'turso:read': off|shadow|on, default off — 2026-12-02).
  // 'on': Turso heavy catalog + D1 hot-field enrichment; any failure/empty falls back to the D1 path below.
  const tmode = await tursoReadMode(env).catch(() => 'off' as const);
  const trows = tmode !== 'off' ? await tursoSearchRows(env, { q: qRaw, store, cat, min, max, cond, inStock, limit }).catch(() => null) : null;
  if (tmode === 'on' && trows?.length) {
    rows = await enrichHot(env, trows);
    if (!qRaw) {
      // Shard merge on page 0 also when NO store filter (2026-12-03): deals/home browse never
      // merged the shard, so shard-only stores (amazon-eg/noon/azzam) were structurally absent
      // from every no-store listing. Pool of 200 gives the diversity ranking real candidates.
      // Turso-only (2026-12-04): the Turso catalog already holds shard-store rows —
      // the sutoor D1 shard read is skipped so serving has zero D1 dependency.
      if (!isTursoPrimary(env) && (!store || SHARD_STORES.has(store)) && page === 0) {
        const srows = await shardSearch(env, '', store, store ? limit + 1 : 200).catch(() => [] as Row[]);
        if (srows.length) rows = mergeCardRows(rows, srows);
      }
      if (sort === 'price') rows.sort((a, b) => a.price - b.price);
      else if (sort === '-price') rows.sort((a, b) => b.price - a.price);
      else if (sort === 'drop') rows.sort((a, b) => String(b.drop_at ?? '').localeCompare(String(a.drop_at ?? '')));
      else if (sort === 'new') rows.sort((a, b) => String(b.first_seen ?? '').localeCompare(String(a.first_seen ?? '')));
      else rows.sort((a, b) => (b.heat ?? 0) - (a.heat ?? 0));
      // Audit A-14: paginate over ONE deterministic ordering (diversified head +
      // heat-ordered tail). Previously page>0 re-served page-0 content here (or
      // OFFSET rows the diversification had already shown) — duplicates on scroll.
      const picked = !store && sort !== 'price' && sort !== '-price' && sort !== 'drop' && sort !== 'new'
        ? diversifyByStore(rows, limit, (r) => String(r.store ?? ''), (r) => Number(r.heat ?? 0))
        : rows.slice(0, limit);
      const pickedIds = new Set(picked.map((r) => String(r.id)));
      const ordered = [...picked, ...rows.filter((r) => !pickedIds.has(String(r.id)))];
      const pageRows = ordered.slice(page * limit, page * limit + limit);
      return { items: pageRows.map(toCard), page, more: ordered.length > (page + 1) * limit, total: null, fuzzy: false, nextCursor: null };
    }
  }
  const filt: string[] = []; const binds: unknown[] = [];
  if (cat) { filt.push('c.category=?'); binds.push(cat); }
  if (store) { filt.push('c.store=?'); binds.push(store); }
  if (min) { filt.push('c.price>=?'); binds.push(min); }
  if (max) { filt.push('c.price<=?'); binds.push(max); }
  if (cond) { filt.push('c.cond=?'); binds.push(cond); }
  if (inStock) filt.push('c.in_stock=1');
  filt.push(`c.price < ${MAX_SANE_PRICE}`);
  const where = ` AND ${filt.join(' AND ')}`;
  const q = qRaw ? normQuery(qRaw) : '';
  if (!rows.length && q) {
    const words = q.split(' ').filter((w) => w.length >= 3);
    const short = q.split(' ').filter((w) => w.length > 0 && w.length < 3);
    if (words.length && isTursoPrimary(env)) {
      // Turso-only (2026-12-04): Turso's catalog is a VIEW over products/offers —
      // it has no rowid, so the D1 FTS5 join (c.rowid=f.rowid) is structurally
      // impossible there. LIKE over the view is the Turso search path (same
      // normalised text the Turso LIKE search in shard.ts uses).
      // Read-economy fix (2026-12-06): the LIKE runs on the products table only
      // (one ~55k-row scan, no per-row VIEW subqueries ≈ 3-4× cheaper than the
      // VIEW version's ~220k rows); card rows for the matched ids come from the
      // split tables. Any failure falls back to the VIEW LIKE unchanged.
      const t = await tursoLikeSearch(env, words, { cat, store, min, max, cond, inStock }).catch(() => null);
      if (t) {
        rows = await enrichHot(env, t);
      } else {
        const like = words.map(() => '(c.title LIKE ? OR c.title_ar LIKE ?)').join(' AND ');
        rows = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog c WHERE ${like}${where} ORDER BY heat DESC LIMIT 400`).bind(...words.flatMap((w) => [`%${w}%`, `%${w}%`]), ...binds).all<Row>()).results;
      }
      if (short.length) rows = rows.filter((r) => short.every((s) => normAr(`${r.title} ${r.title_ar ?? ''}`).split(' ').some((w) => w.startsWith(s))));
    } else if (words.length) {
      const strict = words.map(ftsQuote).join(' AND ');
      rows = (await env.DB.prepare(`SELECT ${CARD_COLS.split(',').map((x) => `c.${x}`).join(',')} FROM catalog_fts f JOIN catalog c ON c.rowid=f.rowid WHERE catalog_fts MATCH ?${where} ORDER BY rank LIMIT 300`).bind(strict, ...binds).all<Row>()).results;
      if (short.length) rows = rows.filter((r) => short.every((s) => normAr(`${r.title} ${r.title_ar ?? ''}`).split(' ').some((w) => w.startsWith(s))));
      if (rows.length < 5) {
        // Typo tolerance: OR of every trigram, ranked by bm25, then re-scored by trigram overlap.
        // Strict D1 budget (2026-12-17): an OR of 40 trigrams read ~55k FTS rows for one Arabic query; 12 keeps typo tolerance at a fraction of the reads.
        const grams = [...new Set(words.flatMap(trigrams))].slice(0, 12);
        const loose = (await env.DB.prepare(`SELECT ${CARD_COLS.split(',').map((x) => `c.${x}`).join(',')} FROM catalog_fts f JOIN catalog c ON c.rowid=f.rowid WHERE catalog_fts MATCH ?${where} ORDER BY rank LIMIT 200`).bind(grams.map(ftsQuote).join(' OR '), ...binds).all<Row>()).results;
        const seen = new Set(rows.map((r) => r.id));
        const extra = loose.map((r) => ({ r, s: scoreSim(q, `${searchText(r.title, r.title_ar, r.brand)}`) })).filter((x) => x.s >= 0.5 && !seen.has(x.r.id)).sort((a, b) => b.s - a.s).map((x) => x.r);
        if (extra.length) { fuzzy = rows.length === 0; rows = [...rows, ...extra]; }
      }
    } else {
      rows = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog c WHERE (c.title LIKE ? OR c.title_ar LIKE ?)${where} ORDER BY heat DESC LIMIT 200`).bind(`%${q}%`, `%${q}%`, ...binds).all<Row>()).results;
    }
  } else if (!rows.length) {
    const order = sort === 'price' ? 'c.price ASC' : sort === '-price' ? 'c.price DESC' : sort === 'drop' ? 'c.drop_at DESC' : sort === 'new' ? 'c.first_seen DESC' : 'c.heat DESC';
    // Page-0 browse merges the second shard also with NO store filter (2026-12-03): deals/home
    // never merged it, so shard-only stores (amazon-eg/noon/azzam) could not appear in any
    // no-store listing (homepage hot rail, /hot). A 200-row pool per shard feeds the
    // store-diversity ranking (see diversifyByStore); page > 0 keeps the plain SQL path.
    if (page === 0 && !sp.get('cursor') && (!store || SHARD_STORES.has(store))) {
      const pool = store ? limit + 1 : 200;
      // Turso read-economy (2026-12-06): the VIEW browse below costs 90k–394k
      // rows_read per call (measured) and fires whenever tursoSearchRows times
      // out. For the default heat sort, the split-table heat pool returns the
      // same hottest-first cards for ~1.6–6.6k rows. Other sorts keep the VIEW
      // (their pools are sort-ordered, not heat-ordered); any Turso failure
      // falls through to the VIEW unchanged.
      if (isTursoPrimary(env) && sort === 'heat') {
        const t = await tursoCards(env, { store, category: cat, min, max, cond, inStock, limit: pool }).catch(() => null);
        if (t?.length) rows = await enrichHot(env, t);
      }
      if (!rows.length) {
        rows = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog c WHERE 1=1${where} ${sort === 'drop' ? 'AND c.drop_at IS NOT NULL' : ''} ORDER BY ${order} LIMIT ?`).bind(...binds, pool).all<Row>()).results;
      }
      if (!isTursoPrimary(env)) {
        const srows = await shardSearch(env, '', store, pool, 1000, sort).catch(() => [] as Row[]);
        if (srows.length) rows = mergeCardRows(rows, srows);
      }
      if (sort === 'drop') rows = rows.filter((r) => r.drop_at);
      if (sort === 'price') rows.sort((a, b) => a.price - b.price);
      else if (sort === '-price') rows.sort((a, b) => b.price - a.price);
      else if (sort === 'drop') rows.sort((a, b) => String(b.drop_at ?? '').localeCompare(String(a.drop_at ?? '')));
      else if (sort === 'new') rows.sort((a, b) => String(b.first_seen ?? '').localeCompare(String(a.first_seen ?? '')));
      else rows.sort((a, b) => (b.heat ?? 0) - (a.heat ?? 0));
      const more = rows.length > limit;
      const pageRows = !store && sort !== 'price' && sort !== '-price' && sort !== 'drop' && sort !== 'new'
        ? diversifyByStore(rows, limit, (r) => String(r.store ?? ''), (r) => Number(r.heat ?? 0))
        : rows.slice(0, limit);
      // Empty store browse must never reach the UI while the store is stocked (2026-12-03):
      // main D1 holds ~0 rows for shard stores, so a failed shard merge = «0 نتيجة».
      if (!pageRows.length && store) {
        const fb = await tursoEmptyFallback(env, { q: '', store, cat, min, max, cond, inStock, limit }, trows);
        if (fb.length) return { items: fb.slice(0, limit).map(toCard), page, more: fb.length > limit, total: null, fuzzy: false, nextCursor: null };
      }
      return { items: pageRows.map(toCard), page, more, total: null, fuzzy: false, nextCursor: null };
    }
    // Pages > 0 (and any cursor client): keyset when a cursor is supplied — reads only
    // LIMIT+1 rows past the cursor instead of scanning every OFFSET-skipped row
    // (2026-12-03, D1 read-quota fix). Legacy page-only clients keep OFFSET; both
    // paths return nextCursor so the web client can switch to keyset from page 2 on.
    const cursor = decodeCursor(sp.get('cursor'), sort);
    if (cursor) {
      const ks = keysetClause(sort, cursor);
      rows = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog c WHERE 1=1${where} ${sort === 'drop' ? 'AND c.drop_at IS NOT NULL' : ''} AND ${ks.sql} ORDER BY ${browseOrder(sort)} LIMIT ?`).bind(...binds, ...ks.binds, limit + 1).all<Row>()).results;
    } else {
      rows = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog c WHERE 1=1${where} ${sort === 'drop' ? 'AND c.drop_at IS NOT NULL' : ''} ORDER BY ${browseOrder(sort)} LIMIT ? OFFSET ?`).bind(...binds, limit + 1, page * limit).all<Row>()).results;
    }
    const more = rows.length > limit;
    const lastRow = rows[Math.min(limit, rows.length) - 1];
    return { items: rows.slice(0, limit).map(toCard), page, more, total: null, fuzzy: false, nextCursor: more && lastRow ? encodeCursor(cursorOf(sort, lastRow)) : null };
  }
  // Merge second-shard results (heavy catalogues) into text search; main-only on any shard failure.
  // Turso-only (2026-12-04): skipped in turso mode — Turso catalog holds shard rows already.
  if (!isTursoPrimary(env) && (!store || SHARD_STORES.has(store))) {
    const srows = await shardSearch(env, qRaw, store, 200).catch(() => [] as Row[]);
    if (srows.length) rows = mergeCardRows(rows, srows);
  }
  if (sort === 'price') rows.sort((a, b) => a.price - b.price);
  else if (sort === '-price') rows.sort((a, b) => b.price - a.price);
  else if (sort === 'heat') rows.sort((a, b) => b.heat - a.heat);
  else if (sort === 'drop') rows.sort((a, b) => (b.drop_pct ?? 0) - (a.drop_pct ?? 0));
  // Empty text/store result: retry against Turso before returning «0 نتيجة» (2026-12-03).
  if (!rows.length && (store || q)) {
    const fb = await tursoEmptyFallback(env, { q: qRaw, store, cat, min, max, cond, inStock, limit }, trows);
    if (fb.length) rows = fb;
  }
  // Wave 2: real relevance order (uFuzzy over the folded text) — sort=relevance used to mean «whatever the matcher returned».
  if (sort === 'relevance' && qRaw && rows.length > 1) rows = rankByRelevance(rows, qRaw);
  const facets = { categories: count(rows, 'category'), stores: count(rows, 'store') };
  if (tmode === 'shadow') {
    const tById = new Map((trows ?? []).map((r) => [String(r.id), r]));
    const diffs = rows.filter((r) => { const t = tById.get(String(r.id)); return t && Number(t.price) !== Number(r.price); }).length;
    console.log('[turso-shadow] search', JSON.stringify({ q: qRaw, store, d1: rows.length, turso: trows?.length ?? null, priceDiffs: diffs }));
  }
  return { items: rows.slice(page * limit, page * limit + limit).map(toCard), page, more: rows.length > (page + 1) * limit, total: rows.length, fuzzy, query: q, facets, nextCursor: null };
}
const count = (rows: Row[], k: string) => Object.entries(rows.reduce<Record<string, number>>((a, r) => { const v = r[k] ?? 'other'; a[v] = (a[v] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id, n]) => ({ id, n }));

// ---------------- product ----------------
export async function product(env: Env, id: string, exec?: ExecutionContext) {
  // 2026-12-02: war query only needs the id — run it concurrently with the row fetch
  // instead of after similar (sequential round-trips pushed new products past the
  // failover deadline -> 503 -> "حصلت لخبطة" on the product page).
  const warP = env.DB.prepare('SELECT COUNT(DISTINCT store) s, COUNT(*) n FROM drops WHERE product_id=? AND at > ?').bind(id, new Date(Date.now() - 14 * 86400_000).toISOString()).first<{ s: number; n: number }>().then((w) => (w && w.s >= 2 && w.n >= 3 ? { stores: w.s, drops: w.n } : null)).catch(() => null);
  const tmode = await tursoReadMode(env).catch(() => 'off' as const);
  const [mainRow, shardRow, tursoRow] = await Promise.all([
    env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(id).first<Row>(),
    // Turso-only (2026-12-04): Turso rows already carry shard-store offers — no sutoor D1 read.
    isTursoPrimary(env) ? Promise.resolve(null) : shardProduct(env, id).catch(() => null),
    tmode !== 'off' ? tursoProductRow(env, id).catch(() => null) : Promise.resolve(null),
  ]);
  if (tmode === 'shadow' && tursoRow && mainRow && Number(tursoRow.price) !== Number(mainRow.price)) {
    console.log('[turso-shadow] product price diff', JSON.stringify({ id, d1: mainRow.price, turso: tursoRow.price }));
  }
  // Cross-shard comparison: same product id in both shards -> union the offers.
  let r = mainRow && shardRow ? unionProductRows(mainRow, shardRow) : (mainRow ?? shardRow);
  // Phase ب: Turso heavy catalog fills products D1 lacks (or unions offers when both have it).
  if (tmode === 'on' && tursoRow) r = r ? unionProductRows(r, tursoRow) : tursoRow;
  if (!r) return null;
  // Similar products (2026-12-06 read-economy fix): the VIEW version scans the whole
  // category subset evaluating its per-row subqueries (~44k rows_read for a big
  // category). Turso-primary reads the split tables via the (category,brand,heat)
  // index instead; any Turso failure falls back to the VIEW query unchanged.
  const similarP = (async (): Promise<Row[]> => {
    if (isTursoPrimary(env)) {
      const t = await tursoCards(env, { category: r.category ?? null, brand: r.brand ?? null, excludeId: id, limit: 40 }).catch(() => null);
      if (t) return (await enrichHot(env, t)).slice(0, 8);
    }
    return (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE category=? AND id<>? AND brand IS ? AND price < 1000000 ORDER BY heat DESC LIMIT 8`).bind(r.category, id, r.brand).all<Row>()).results;
  })();
  const [similar, war] = await Promise.all([similarP, warP]);
  // Refresh on view (Keepa-style): a stale Shopify offer is re-read right away in the background.
  if (exec && r.checked_at && Date.now() - Date.parse(r.checked_at) > 6 * 3600_000) exec.waitUntil(refreshProduct(env, r).catch(() => null));
  return productView(env, r, similar, war);
}
/** Pure product page JSON from a full catalog row (shared by D1 and the failover replica). */
export function productView(env: Env, r: Row, similar: Row[], war: { stores: number; drops: number } | null) {
  const offers = parseJ<Offer[]>(r.offers, []);
  const points = offers.flatMap((o) => o.h.map(([t, p]) => ({ at: new Date(t * 60000).toISOString(), price: p, store: o.s })));
  // Daily best-price series across stores (step-held), for the chart.
  const series = bestSeries(offers);
  const pred = predict(series.map((x) => ({ at: x.at, price: x.price })), r.in_stock ? r.price : null);
  // Show the photo of the store whose price is shown, when we have it; otherwise say whose photo it is.
  const best = offers.filter((o) => o.k && o.p === r.price)[0] ?? offers.find((o) => o.s === r.store);
  const ownImg = best?.i || offers.find((o) => o.s === r.store && o.i)?.i || null;
  const image = secureImage(ownImg || r.image);
  return {
    ...toCard(r), image, imageStore: imageStore(image) ?? (ownImg ? r.store : null), specs: parseJ(r.specs, {}), offers: offers.sort((a, b) => b.k - a.k || a.p - b.p).map((o) => ({ store: storeInfo(o.s), url: affiliateUrl(env, o.u), priceEgp: o.p, listPriceEgp: o.l, inStock: Boolean(o.k), checkedAt: o.t, source: o.src ?? 'crawl', userReported: o.src === 'user', points: o.h.length })),
    history: points, series, prediction: pred, similar: similar.map(toCard), votes: { hot: r.hot, cold: r.cold },
    dna: dealDna({ price: r.price, offers, hot: Number(r.hot), cold: Number(r.cold), checkedAt: r.checked_at }),
    fake: fakeDiscount(offers.find((o) => o.p === r.price && o.src !== 'user') ?? null),
    season: seasonAdvice(Date.now(), r.category),
    war,
  };
}
export function bestSeries(offers: Offer[]) {
  const ev = offers.flatMap((o) => o.h.map(([t, p]) => ({ t, p, s: o.s }))).sort((a, b) => a.t - b.t);
  const cur = new Map<string, number>(); const out: { at: string; price: number }[] = [];
  for (const e of ev) {
    cur.set(e.s, e.p);
    const best = Math.min(...cur.values());
    const day = new Date(e.t * 60000).toISOString().slice(0, 10);
    if (out.length && out[out.length - 1]!.at.slice(0, 10) === day) out[out.length - 1] = { at: `${day}T12:00:00.000Z`, price: Math.min(out[out.length - 1]!.price, best) };
    else out.push({ at: `${day}T12:00:00.000Z`, price: best });
  }
  return out;
}

// ---------------- refresh (cron + on view) ----------------
export { cached };
export type { Ctx, On };
export const UA = 'SafqaBot/5.0 (+https://safqaeg.pages.dev/about; price comparison)';
async function readOffer(env: Env, o: Offer): Promise<{ price: number | null; inStock: boolean | null; listPrice?: number | null } | 'blocked' | null> {
  const u = new URL(o.u);
  if (HUNTER_ONLY.has(o.s)) return null; // hunter-only store: keep the last known price, no live fetch
  if (o.s === 'amazon-eg') { // polite path only: 6 h cache, 1 req / 3 s, stops on any bot check
    const asin = amz.asinFromPath(u.pathname);
    if (!asin) return null;
    const a = await amz.fetchProduct(env, asin);
    if (a.status === 'blocked') return 'blocked';
    if (a.status === 'notfound') return { price: null, inStock: false };
    return a.status === 'ok' ? { price: a.product.price, inStock: a.product.inStock, listPrice: a.product.listPrice } : null;
  }
  if (!(await robotsOk(env, u))) return null;
  if (SHOPIFY.has(o.s)) {
    const r = await fetch(`${u.origin}${u.pathname}.js`, { headers: { 'user-agent': UA, accept: 'application/json' }, cf: { cacheTtl: 600 }, signal: AbortSignal.timeout(8_000) } as RequestInit);
    if (r.status === 403 || r.status === 429) return 'blocked';
    if (r.status === 404) return { price: null, inStock: false };
    if (!r.ok) return null;
    // biome-ignore lint/suspicious/noExplicitAny: Shopify JSON.
    const j: any = await r.json();
    // biome-ignore lint/suspicious/noExplicitAny: Shopify JSON.
    const vars: any[] = (j.variants ?? []).filter((v: any) => v.price > 0);
    const avail = vars.filter((v) => v.available);
    const v = (avail.length ? avail : vars).sort((a, b) => a.price - b.price)[0];
    if (!v) return null;
    if (v.price / 100 >= MAX_SANE_PRICE) return null; // store placeholder price: keep the last real one
    return { price: v.price / 100, inStock: avail.length > 0, listPrice: v.compare_at_price ? v.compare_at_price / 100 : null };
  }
  const r = await fetch(o.u, { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(8_000) });
  if (r.status === 403 || r.status === 429 || r.status === 503) return 'blocked';
  if (r.status === 404 || r.status === 410) return { price: null, inStock: false };
  if (!r.ok) return null;
  const ex = await extractFromResponse(r, env);
  return ex?.price ? { price: ex.price, inStock: ex.inStock ?? true } : null;
}
/**
 * Collect only JSON-LD + meta tags with HTMLRewriter (cheap on CPU), then parse. When the page has no structured
 * data, fall back to the self-healing extractor: price-like elements (+ the class remembered for this host) are
 * handed to Workers AI once, and the winning class is remembered so later reads skip the AI.
 */
async function extractFromResponse(r: Response, env?: Env): Promise<Extracted | null> {
  let ld = ''; let metas = ''; let inLd = false; let title = '';
  const host = (() => { try { return new URL(r.url).host; } catch { return ''; } })();
  const healed = env && host ? await healedSelector(env, host) : null;
  const cands: { cls: string; text: string }[] = []; let healedText = '';
  let cur: { cls: string; text: string } | null = null;
  let inTitle = false;
  const rw = new HTMLRewriter()
    .on('script[type="application/ld+json"]', { element() { inLd = true; ld += '<script type="application/ld+json">'; }, text(t) { if (inLd) { ld += t.text; if (t.lastInTextNode) { ld += '</script>'; inLd = false; } } } })
    .on('meta', { element(e) { const p = e.getAttribute('property') ?? e.getAttribute('name') ?? e.getAttribute('itemprop'); const c = e.getAttribute('content'); if (p && c && /^(og:|product:)/.test(p)) metas += `<meta property="${p}" content="${c.replace(/"/g, '&quot;')}">`; } })
    .on('title', { element() { inTitle = true; }, text(t) { if (inTitle) { title += t.text; if (t.lastInTextNode) inTitle = false; } } })
    .on('[class*="price"], [class*="Price"], [itemprop="price"]', {
      element(e) { if (cands.length < 24) { cur = { cls: (e.getAttribute('class') ?? '').split(/\s+/).find((c) => /price/i.test(c)) ?? '', text: '' }; cands.push(cur); } },
      text(t) { if (cur && cur.text.length < 80) cur.text += t.text; },
    });
  if (healed) rw.on(`.${healed.replace(/[^a-zA-Z0-9_-]/g, '')}`, { text(t) { if (healedText.length < 80) healedText += t.text; } });
  await rw.transform(r).arrayBuffer();
  if (/captcha|robot check/i.test(metas + title)) return null;
  const ex = extractProduct(ld + metas);
  if (ex?.price) return ex;
  // Healed selector first (no AI), then AI with the price-like candidates.
  const num = (s: string) => { const m = s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/,/g, '').match(/\d{2,7}(\.\d+)?/); return m ? Number(m[0]) : null; };
  const t = (ex?.title || title).trim();
  if (healedText && num(healedText) && t) return { ...(ex ?? {}), title: t, price: num(healedText), currency: 'EGP', inStock: true, crumbs: [], source: 'healed' } as Extracted;
  if (!env || !t) return ex;
  const useful = cands.map((c) => ({ cls: c.cls, text: c.text.replace(/\s+/g, ' ').trim() })).filter((c) => /\d/.test(c.text));
  const ai = await aiExtract(env, host, t, useful);
  return ai ? ({ ...(ex ?? {}), title: ai.title, price: ai.price, currency: 'EGP', inStock: true, crumbs: [], source: 'ai' } as Extracted) : ex;
}
export async function robotsOk(env: Env, u: URL): Promise<boolean> {
  const key = `robots:${u.host}`;
  let txt = await edgeCacheGet<string>(key);
  if (txt === null) {
    const r = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8_000) }).catch(() => null);
    txt = r?.ok ? (await r.text()).slice(0, 20000) : '';
    await edgeCachePut(key, txt, 86400);
  }
  let active = false; let best: { allow: boolean; len: number } | null = null;
  const path = u.pathname + u.search;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
    const k = m[1]!.toLowerCase(); const v = m[2]!.trim();
    if (k === 'user-agent') { active = v === '*' || /safqabot/i.test(v); continue; }
    if (!active || (k !== 'allow' && k !== 'disallow') || !v || v.length > 128) continue;
    const norm = v.replace(/\*+/g, '*');
    if ((norm.match(/\*/g) || []).length > 4) continue;
    const re = new RegExp('^' + norm.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || v.length > best.len)) best = { allow: k === 'allow', len: v.length };
  }
  return best ? best.allow : true;
}
export async function refreshProduct(env: Env, r: Row): Promise<{ changed: boolean; drop?: number } | null> {
  const offers = parseJ<Offer[]>(r.offers, []);
  const target = offers.filter((o) => o.src !== 'user').sort((a, b) => (SHOPIFY.has(b.s) ? 1 : 0) - (SHOPIFY.has(a.s) ? 1 : 0) || a.t.localeCompare(b.t))[0];
  if (!target) return null;
  const got = await readOffer(env, target).catch(() => null);
  const now = nowIso();
  if (got === 'blocked' || got === null) { await stampChecked(env, r.id, now); return null; }
  target.t = now;
  if (got.price && plausibleEgp(got.price, r.category)) {
    if (!target.h.length || target.h[target.h.length - 1]![1] !== got.price) target.h.push([Math.floor(Date.now() / 60000), got.price]);
    target.h = target.h.slice(-240);
    target.p = got.price; if (got.listPrice !== undefined) target.l = got.listPrice;
  }
  target.k = got.inStock === false ? 0 : 1;
  return saveOffers(env, r, offers);
}
/** Stamp checked_at on the serving DB (Turso products in turso mode, D1 catalog otherwise). */
const stampChecked = (env: Env, id: string, now: string) =>
  isTursoPrimary(env)
    ? env.DB.prepare('UPDATE products SET checked_at=? WHERE id=?').bind(now, id).run()
    : env.DB.prepare('UPDATE catalog SET checked_at=? WHERE id=?').bind(now, id).run();

/** Duplicate-link guard, round 2 (2026-12-06): EVERY offers-table write must refuse a
 *  URL another product already owns (rides idx_offers_url). Round 1 (2026-12-05) guarded
 *  the hunter and the Turso mirror (shard.ts), but writeCatalogState's materialization
 *  and upsertOffer's create path stayed unguarded, and upsertOffer's owner check ran only
 *  when no title-derived product existed (`!r`). Heavy writes after the 2026-12-06 02:00
 *  budget reset produced 5 duplicates through those holes (measured 03:29 EET: existing
 *  twin products appending owned URLs; one create-path race). The NOT EXISTS probe is
 *  statement-atomic, so concurrent writers cannot both win the same URL. */
export const OFFER_MATERIALIZE_SQL = 'INSERT INTO offers (product_id,store,url,price,list_price,in_stock,updated_at,hist) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM offers WHERE url=? AND product_id<>?) ON CONFLICT(product_id,url) DO UPDATE SET store=excluded.store, price=excluded.price, list_price=excluded.list_price, in_stock=excluded.in_stock, updated_at=excluded.updated_at, hist=excluded.hist';
export const OFFER_CREATE_SQL = 'INSERT INTO offers (product_id,store,url,price,list_price,in_stock,updated_at,hist) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM offers WHERE url=? AND product_id<>?) ON CONFLICT(product_id,url) DO NOTHING';

/** Persist recomputed catalog state. Turso-primary (permanent architecture):
 *  split writes on Turso — products hot fields + one offers row per offer (with
 *  price hist) — and the D1-shaped catalog UPDATE goes only to the silent D1
 *  backup mirror. Dual/d1 modes keep the legacy catalog UPDATE. */
async function writeCatalogState(env: Env, r: Row, offers: Offer[], best: Offer, low: number, med30: number, dropPct: number | null, dropAt: string | null, heat: number, now: string) {
  const live = offers.filter((o) => o.k && o.src !== 'user');
  if (!isTursoPrimary(env)) {
    await env.DB.prepare('UPDATE catalog SET offers=?, price=?, list_price=?, store=?, url=?, n_offers=?, in_stock=?, low=?, med30=?, drop_pct=?, drop_at=?, heat=?, checked_at=?, updated_at=? WHERE id=?')
      .bind(JSON.stringify(offers), best.p, best.l, best.s, best.u, offers.length, live.length ? 1 : 0, low, med30, dropPct, dropAt, Math.max(0, heat), now, now, r.id).run();
    return;
  }
  const stmts = [
    env.DB.prepare('UPDATE products SET low=?, med30=?, drop_pct=?, drop_at=?, heat=?, checked_at=?, updated_at=? WHERE id=?')
      .bind(low, med30, dropPct, dropAt, Math.max(0, heat), now, now, r.id),
    ...offers.map((o) => env.DB.prepare(OFFER_MATERIALIZE_SQL)
      .bind(r.id, o.s, o.u, o.p, o.l ?? null, o.k ? 1 : 0, o.t || now, JSON.stringify(o.h ?? []), o.u, r.id)),
  ];
  await env.DB.batch(stmts);
  await d1BackupMirror(env, 'UPDATE catalog SET offers=?, price=?, list_price=?, store=?, url=?, n_offers=?, in_stock=?, low=?, med30=?, drop_pct=?, drop_at=?, heat=?, checked_at=?, updated_at=? WHERE id=?',
    [JSON.stringify(offers), best.p, best.l, best.s, best.u, offers.length, live.length ? 1 : 0, low, med30, dropPct, dropAt, Math.max(0, heat), now, now, r.id]);
}

/** Recompute best price/low/median/heat from offers and persist; records a real drop when the best price falls. */
export async function saveOffers(env: Env, r: Row, offers: Offer[]): Promise<{ changed: boolean; drop?: number }> {
  const live = offers.filter((o) => o.k && o.src !== 'user');
  const pool = live.length ? live : offers.filter((o) => o.src !== 'user');
  if (!pool.length) return { changed: false };
  const best = pool.reduce((a, b) => (b.p < a.p ? b : a));
  // 2026-12-09: sentinel prices (1,000,000+) and ×20 mis-scales are dropped before low/med30 (price-sanity.ts).
  const pts = cleanPoints(offers.filter((o) => o.src !== 'user').flatMap((o) => o.h.map(([, v]) => v)), best.p);
  const low = Math.min(best.p, ...pts);
  const since = Math.floor(Date.now() / 60000) - 30 * 1440;
  const recent = cleanPoints(offers.flatMap((o) => o.h.filter(([t]) => t >= since).map(([, v]) => v)), best.p).sort((a, b) => a - b);
  const med30 = recent.length ? recent[Math.floor(recent.length / 2)]! : best.p;
  const now = nowIso();
  // Write budget: compare offers semantically (ignoring `t`, `src`, `i`, and array order) so an unchanged
  // hunter refresh doesn't rewrite all 9 secondary indexes. When unchanged, skip stampChecked if < 24 h fresh.
  const normOffer = (o: Offer) => [o.u, o.s, Number(o.p), o.l ?? null, o.k ? 1 : 0];
  const strip = (os: Offer[]) => JSON.stringify(os.filter((o) => o.src !== 'user').map(normOffer).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  if (best.p === Number(r.price) && (best.l ?? null) === (r.list_price ?? null) && (live.length ? 1 : 0) === Number(r.in_stock) && offers.length === Number(r.n_offers) && best.s === r.store && strip(offers) === strip(parseJ<Offer[]>(r.offers, []))) {
    const checkedMs = r.checked_at ? Date.parse(String(r.checked_at)) : 0;
    if (!Number.isFinite(checkedMs) || Date.now() - checkedMs > 24 * 3600_000) {
      await stampChecked(env, r.id, now);
    }
    aePoint(env, 'obs', [r.id, best.s, 'same'], [best.p]);
    return { changed: false };
  }
  aePoint(env, 'obs', [r.id, best.s, 'changed'], [best.p, Number(r.price) || 0]);
  // ⚡ live deals (2026-12-09): note an observed drop / below-median / new low for the live feed (no I/O here;
  // the invocation owner flushes once). History-based only — the store's «was» price alone never qualifies.
  if (live.length && best.p !== Number(r.price)) {
    try { noteLive({ id: String(r.id), url: best.u, store: best.s, storeAr: storeInfo(best.s).nameAr, title: String(r.title_ar || r.title || ''), image: (r.image as string | null) ?? best.i ?? null, cat: (r.category as string | null) ?? null, price: best.p, prev: Number(r.price) || null, med30, low: Number(r.low) || null, points: pts.length, inStock: true, via: 'edge' }); } catch { /* never fail a write for the live feed */ }
  }
  let dropPct = r.drop_pct, dropAt = r.drop_at, drop: number | undefined;
  if (r.price && best.p < r.price * 0.995 && live.length && plausibleDrop(Number(r.price), best.p)) {
    dropPct = Math.round(((r.price - best.p) / r.price) * 1000) / 10; dropAt = now; drop = dropPct;
    // Audit B-17: two concurrent writers can both observe the same drop against a
    // stale r.price and double-insert drops/alerts. Re-read the live best price:
    // if it is already at/below best.p, another writer recorded this drop — skip.
    // 2026-12-09: was `(await …first()).catch(…)` — .catch on the RESULT threw "catch is not a function" for
    // every real drop, so hunter/batch saves with a price drop failed and no drop was ever recorded.
    const cur = await (isTursoPrimary(env)
      ? env.DB.prepare('SELECT MIN(price) AS p FROM offers WHERE product_id=? AND in_stock=1').bind(r.id).first<{ p: number | null }>()
      : env.DB.prepare('SELECT price AS p FROM catalog WHERE id=?').bind(r.id).first<{ p: number | null }>()
    ).catch(() => null);
    const alreadyRecorded = cur?.p != null && Number(cur.p) <= best.p;
    if (!alreadyRecorded) {
      await env.DB.prepare('INSERT INTO drops (product_id, store, old, new, pct, at) VALUES (?,?,?,?,?,?)').bind(r.id, best.s, r.price, best.p, dropPct, now).run();
      await env.DB.prepare(`INSERT INTO alerts (id,user_id,type,title,body,product_id,read,created_at) SELECT 'al_'||lower(hex(randomblob(8))), user_id, 'price_drop', ?, ?, ?, 0, ? FROM watchlist WHERE product_id=? AND (target IS NULL OR target >= ?)`)
        .bind(`📉 نزل ${dropPct}%: ${(r.title_ar || r.title).slice(0, 80)}`, `من ${Math.round(r.price)} لـ ${Math.round(best.p)} ج.م في ${storeInfo(best.s).nameAr}`, r.id, now, r.id, best.p).run();
      if (dropPct >= 5) await env.DB.prepare('INSERT INTO price_events (product_id,old_price,new_price,drop_pct,category,headline,at) VALUES (?,?,?,?,?,?,?)').bind(r.id, r.price, best.p, dropPct, r.category, `${r.title_ar || r.title}`.slice(0, 120), now).run();
    }
  }
  const ageH = dropAt ? (Date.now() - Date.parse(dropAt)) / 3600_000 : 999;
  const claimed = best.l && best.l > best.p ? ((best.l - best.p) / best.l) * 100 : 0;
  const h = rowHeat({ hot: Number(r.hot), cold: Number(r.cold), dropPct: ageH < 168 ? dropPct : 0, vsMedian: med30 > best.p ? ((med30 - best.p) / med30) * 100 : 0, atLow: pts.length > 1 && best.p <= low, ageHours: Math.min(ageH, 72), claimed, liveStores: live.length, price: best.p });
  markDirty(r.id);
  await writeCatalogState(env, r, offers, best, low, med30, dropPct, dropAt, h, now);
  // Summary counters delta (2026-12-03): offer-count change + best-store move. Best-effort —
  // a missing counters table (pre-migration 0017) must never fail the catalog write.
  await bump(env, deltasForSave(r, offers.length, best.s));
  return { changed: best.p !== r.price, drop };
}
/** Cron: re-read the stalest of the hottest/watched products (a handful per run, free-tier CPU friendly). */
export async function priorityRecrawl(env: Env, n = 6) {
  const hot = (await env.DB.prepare('SELECT id, checked_at FROM catalog ORDER BY heat DESC LIMIT 150').all<Row>()).results;
  const watched = (await env.DB.prepare("SELECT c.id, c.checked_at FROM watchlist w JOIN catalog c ON c.id=w.product_id GROUP BY c.id LIMIT 150").all<Row>()).results;
  const cutoff = Date.now() - 2 * 3600_000;
  const pick = [...new Map([...watched, ...hot].map((x) => [x.id, x])).values()].filter((x) => !x.checked_at || Date.parse(x.checked_at) < cutoff).sort((a, b) => String(a.checked_at ?? '').localeCompare(String(b.checked_at ?? ''))).slice(0, n);
  let changed = 0, drops = 0;
  for (const p of pick) {
    const r = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(p.id).first<Row>();
    if (!r) continue;
    const res = await refreshProduct(env, r).catch(() => null);
    if (res?.changed) changed++; if (res?.drop) drops++;
  }
  return { checked: pick.length, changed, drops };
}

// ---------------- votes ----------------
export async function vote(env: Env, userKey: string, id: string, v: number) {
  const val = v > 0 ? 1 : v < 0 ? -1 : 0;
  const r = await env.DB.prepare('SELECT id, hot, cold, heat FROM catalog WHERE id=?').bind(id).first<Row>();
  if (!r) fail(404, 'not_found', 'المنتج مش موجود');
  const prev = (await env.DB.prepare('SELECT v FROM votes WHERE user_key=? AND product_id=?').bind(userKey, id).first<{ v: number }>())?.v ?? 0;
  if (prev === val) return { hot: r!.hot, cold: r!.cold, heat: Math.round(r!.heat), mine: val };
  const hot = r!.hot + (val === 1 ? 1 : 0) - (prev === 1 ? 1 : 0);
  const cold = r!.cold + (val === -1 ? 1 : 0) - (prev === -1 ? 1 : 0);
  const newHeat = Math.max(0, r!.heat + ((val - prev) * 12));
  markDirty(id);
  const stmts = [isTursoPrimary(env)
    ? env.DB.prepare('UPDATE products SET hot=?, cold=?, heat=? WHERE id=?').bind(hot, cold, newHeat, id)
    : env.DB.prepare('UPDATE catalog SET hot=?, cold=?, heat=? WHERE id=?').bind(hot, cold, newHeat, id)];
  stmts.push(val === 0 ? env.DB.prepare('DELETE FROM votes WHERE user_key=? AND product_id=?').bind(userKey, id) : env.DB.prepare('INSERT OR REPLACE INTO votes (user_key, product_id, v, at) VALUES (?,?,?,?)').bind(userKey, id, val, nowIso()));
  await env.DB.batch(stmts);
  return { hot, cold, heat: Math.round(newHeat), mine: val };
}

// ---------------- paste a link ----------------
export async function submitLink(env: Env, rawUrl: string, userKey: string) {
  let u: URL;
  try { u = new URL(rawUrl.trim()); } catch { return fail(400, 'bad_url', 'الرابط مش مظبوط'); }
  if (!/^https?:$/.test(u.protocol)) fail(400, 'bad_url', 'الرابط لازم يبدأ بـ https');
  if (!outboundOk(u)) fail(400, 'bad_url', 'الرابط ده مش لمتجر'); // SSRF guard (security/outbound.ts)
  const url = canonicalUrl(u.toString());
  const storeId = storeFromHost(u.hostname) ?? 'user';
  const sid = uid('sub_');
  if (amz.isAmazonHost(u.hostname)) return submitAmazon(env, u.toString(), userKey, sid);
  if (storeId === 'noon') { // noon refuses bot connections: dormant, no request is made
    await env.DB.prepare('INSERT INTO submissions (id,url,user_key,status,product_id,note,created_at) VALUES (?,?,?,?,?,?,?)').bind(sid, url, userKey, 'blocked', null, 'noon dormant', nowIso()).run();
    return { status: 'blocked', message: 'نون بيقفل القراءة الآلية، وإحنا مش بنتحايل على ده. استنّى موافقتهم الرسمية أو استخدم إضافة صفقة للمتصفح.' };
  }
  const record = async (status: string, productId: string | null, note: string) => { await env.DB.prepare('INSERT INTO submissions (id,url,user_key,status,product_id,note,created_at) VALUES (?,?,?,?,?,?,?)').bind(sid, url, userKey, status, productId, note, nowIso()).run(); };
  // Already tracked?
  const known = await env.DB.prepare('SELECT id FROM catalog WHERE url=? LIMIT 1').bind(url).first<{ id: string }>();
  if (known) { await record('known', known.id, ''); return { status: 'known', productId: known.id }; }
  let ex: Extracted | null = null; let via = 'page';
  if (storeId === 'amazon-eg' && amazon.configured(env)) {
    const asin = url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/)?.[1];
    if (asin) { ex = await amazon.getItem(env, asin).catch(() => null); via = 'amazon-creators-api'; }
  }
  if (!ex) {
    if (!(await robotsOk(env, u))) { await record('robots', null, 'robots.txt disallows'); return { status: 'robots', message: 'المتجر ده مانع القراءة الآلية للصفحة دي في robots.txt — مش هنقرأها. جرّب إضافة صفقة للمتصفح: بتقرا الصفحة اللي إنت فاتحها بنفسك.' }; }
    const r = await safeFetch(url, { headers: { 'user-agent': UA, accept: 'text/html', 'accept-language': 'ar,en;q=0.8' } });
    if (!r || r.status === 403 || r.status === 429 || r.status === 503) {
      await record('blocked', null, `status ${r?.status ?? 'network'}`);
      return { status: 'blocked', message: 'المتجر رفض الطلب الآلي — مش هنحاول نتخفّى. جرّب إضافة صفقة للمتصفح.' };
    }
    if (!r.ok) { await record('error', null, `status ${r.status}`); return { status: 'error', message: `المتجر رد بـ ${r.status}` }; }
    ex = await extractFromResponse(r, env);
  }
  if (!ex?.price || !ex.title) { await record('noproduct', null, ''); return { status: 'noproduct', message: 'ملقيناش بيانات منتج منظمة (schema.org) في الصفحة دي.' }; }
  if (ex.currency && !/EGP|LE|جنيه/i.test(ex.currency)) { await record('currency', null, String(ex.currency)); return { status: 'currency', message: `السعر بعملة ${ex.currency} — صفقة بتقارن بالجنيه بس.` }; }
  const saved = await upsertOffer(env, ex, url, storeId, via === 'page' ? 'jsonld' : 'api');
  await record('added', saved.id, via);
  return { status: saved.created ? 'added' : 'merged', productId: saved.id, via };
}
/** Amazon.eg link (amazon.eg / amzn.eu / amzn.to): polite on-demand read (see amazon-page.ts), stored as a real product. */
async function submitAmazon(env: Env, raw: string, userKey: string, sid: string) {
  const record = async (status: string, productId: string | null, note: string, url = raw) => { await env.DB.prepare('INSERT INTO submissions (id,url,user_key,status,product_id,note,created_at) VALUES (?,?,?,?,?,?,?)').bind(sid, url.slice(0, 500), userKey, status, productId, note, nowIso()).run(); };
  const ra = await amz.resolveAsin(env, raw);
  if (!('asin' in ra)) { await record(ra.status, null, 'amazon-page'); return { status: ra.status, message: ra.message }; }
  const url = `https://www.amazon.eg/dp/${ra.asin}`;
  const r = await amz.fetchProduct(env, ra.asin);
  if (r.status !== 'ok') { await record(r.status, null, 'amazon-page', url); return { status: r.status, message: r.message }; }
  const known = await env.DB.prepare('SELECT id FROM catalog WHERE url=? LIMIT 1').bind(url).first<{ id: string }>();
  if (known && r.cached) { await record('known', known.id, 'amazon-page cached', url); return { status: 'known', productId: known.id, via: 'amazon-page', fetchedAt: r.product.fetchedAt }; }
  const p = r.product;
  const ex: Extracted = { title: p.title, price: p.price, listPrice: p.listPrice, currency: 'EGP', image: p.image, inStock: p.inStock, crumbs: [], source: 'amazon-page' };
  const saved = await upsertOffer(env, ex, url, 'amazon-eg', p.priceKind === 'buybox' ? 'amazon-page' : 'amazon-lowest');
  await record('added', saved.id, 'amazon-page', url);
  return { status: saved.created ? 'added' : 'merged', productId: saved.id, via: 'amazon-page', priceKind: p.priceKind, fetchedAt: p.fetchedAt, title: p.title, priceEgp: p.price };
}
/** Extension: the user's browser read the product from the page they are viewing. Labelled as user-reported. */
export async function observe(env: Env, b: Row, userKey: string) {
  const url = canonicalUrl(str(b.url, 600));
  let host: string; try { host = new URL(url).hostname; } catch { return fail(400, 'bad_url', 'bad url'); }
  const storeId = storeFromHost(host);
  if (!storeId) fail(400, 'unknown_store', 'متجر مش مدعوم');
  const ex: Extracted = { title: str(b.title, 200), brand: str(b.brand, 60) || null, price: Number(b.price) || null, currency: str(b.currency, 8) || 'EGP', image: str(b.image, 600) || null, inStock: b.inStock !== false, gtin: str(b.gtin, 20) || null, crumbs: [], source: 'user' };
  if (!ex.title || !ex.price || !/EGP|LE/i.test(ex.currency ?? '')) fail(400, 'invalid', 'بيانات ناقصة');
  const saved = await upsertOffer(env, ex, url, storeId!, 'user');
  return { ok: true, productId: saved.id, userReported: true, by: userKey.slice(0, 6) };
}
/** Which product already owns this store URL, if any (duplicate-link root fix 2026-12-05:
 * a store URL is the true identity of a listing; title-derived ids vary across crawls).
 * Turso mode reads the offers table (idx_offers_url); D1 mode best-effort via catalog.url
 * (the best-offer URL column). Never throws into the ingest path — callers catch. */
export async function urlOwner(env: Env, url: string): Promise<string | null> {
  if (isTursoPrimary(env)) {
    const o = await env.DB.prepare('SELECT product_id FROM offers WHERE url=? LIMIT 1').bind(url).first<{ product_id: string }>();
    return o?.product_id ?? null;
  }
  const c = await env.DB.prepare('SELECT id FROM catalog WHERE url=? LIMIT 1').bind(url).first<{ id: string }>();
  return c?.id ?? null;
}

/** Batch form of urlOwner for feed pages: canonical URL -> owning product id. */
export async function urlOwners(env: Env, urls: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!isTursoPrimary(env) || !urls.length) return out;
  for (let i = 0; i < urls.length; i += 90) {
    const chunk = urls.slice(i, i + 90);
    const res = await env.DB.prepare(`SELECT product_id,url FROM offers WHERE url IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<{ product_id: string; url: string }>();
    for (const r of res.results) if (!out.has(r.url)) out.set(r.url, r.product_id);
  }
  return out;
}

/** Pure decision for upsertOffer's owner merge (duplicate-link fix round 2, 2026-12-06):
 *  merge into the URL's owner whenever the resolved product does not already carry this
 *  URL — round 1 checked only when no product was found (`!r`), so an existing twin
 *  product appended URLs owned by another product. Returns the owner id to merge into,
 *  or null to keep the resolved product. */
export function ownerMergeTarget(rHasUrl: boolean, owner: string | null, selfId: string): string | null {
  return !rHasUrl && owner && owner !== selfId ? owner : null;
}

export async function upsertOffer(env: Env, ex: Extracted, url: string, storeId: string, src: string): Promise<{ id: string; created: boolean }> {
  const brand = guessBrand(ex.title, ex.brand);
  let key = matchKey({ title: ex.title, brand, gtin: ex.gtin, mpn: ex.mpn });
  let id = await productId(key);
  const now = nowIso();
  if (!ex.price || ex.price >= MAX_SANE_PRICE) throw new Error('implausible_price');
  const offer: Offer = { s: storeId, u: url, p: ex.price!, l: ex.listPrice ?? null, k: ex.inStock === false ? 0 : 1, t: now, src, h: [[Math.floor(Date.now() / 60000), ex.price!]], ...(ex.image ? { i: String(ex.image).slice(0, 400) } : {}) };
  let r = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(id).first<Row>();
  // Merge guard (2026-12-02, Omar's video): a title-key collision must not attach a different
  // product's offer to this row (wrong photo/price/offers on the page). New URL + near-zero
  // title overlap -> keep them apart under the fine key (same shape applyPage uses). GTIN/MPN
  // keys are strong identifiers and are never second-guessed.
  if (r && key.startsWith('t:') && !parseJ<Offer[]>(r.offers, []).some((o) => o.u === url)  && (titleOverlap(ex.title, r.title) < 0.2 || hasDistinguishingDiff(ex.title, r.title))) {
    const fine = `${key}|${normAr(ex.title).split(' ').sort().join('-').slice(0, 160)}`;
    const fid = await productId(fine);
    const fr = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(fid).first<Row>();
    if (fr) { r = fr; id = fid; } else { key = fine; id = fid; r = null; }
  }
  // Duplicate-link root fix (2026-12-05; widened 2026-12-06): if this URL already belongs
  // to another product (a title variant derived a different id), merge into the owner
  // instead of carrying the same URL on a second product. Reproduced root: 1 URL -> 3
  // product ids. Round 1 ran this only when no product was found (`!r`); the 2026-12-06
  // post-reset writes proved an EXISTING twin product that does not yet carry the URL
  // must be checked too — so the check now runs whenever the resolved product does not
  // already carry this URL (the normal refresh path, URL present, pays no extra read).
  const rHasUrl = r ? parseJ<Offer[]>(r.offers, []).some((o) => o.u === url) : false;
  if (!rHasUrl) {
    const owner = await urlOwner(env, url).catch(() => null);
    const target = ownerMergeTarget(rHasUrl, owner, id);
    if (target) {
      const or = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(target).first<Row>().catch(() => null);
      if (or) { r = or; id = target; }
    }
  }
  if (r) {
    const all = parseJ<Offer[]>(r.offers, []);
    const idx = all.findIndex((o) => o.u === url);
    const prev = idx >= 0 ? all[idx] : undefined;
    if (prev?.h.length) offer.h = [...prev.h, ...(prev.h[prev.h.length - 1]![1] !== offer.p ? offer.h : [])].slice(-240); // keep history
    // Update in place instead of filter+push so offer array order remains stable.
    const offers = [...all];
    if (idx >= 0) offers[idx] = offer; else offers.push(offer);
    await saveOffers(env, r, offers);
    // Skip Turso mirror when D1 is primary (saves up to 1.5s latency per write when Turso quota is exhausted).
    if (isTursoPrimary(env)) {
      await mirrorProductToTurso(env, { id, mkey: String(r.mkey ?? key), title: String(r.title), titleAr: (r.title_ar as string | null) ?? null, brand: (r.brand as string | null) ?? brand, category: (r.category as string | null) ?? null, image: (r.image as string | null) ?? null, gtin: (r.gtin as string | null) ?? null, cond: (r.cond as string | null) ?? null, firstSeen: String(r.first_seen ?? now), updatedAt: now }, offers.map((o) => ({ store: o.s, url: o.u, price: o.p, listPrice: o.l ?? null, inStock: o.k === 1 })));
    }
    return { id, created: false };
  }
  const cat = categorize(ex.title, ex.crumbs);
  const isAr = /[\u0600-\u06FF]/.test(ex.title);
  if (isTursoPrimary(env)) {
    // Turso-primary: split insert on Turso; D1 catalog row only as silent backup.
    await env.DB.batch([
      env.DB.prepare('INSERT INTO products (id,mkey,title,title_ar,brand,category,image,gtin,cond,source,first_seen,updated_at,checked_at,low,med30,heat) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)')
        .bind(id, key, ex.title.slice(0, 200), isAr ? ex.title.slice(0, 200) : null, brand, cat, ex.image ?? null, ex.gtin ?? null, condition(ex.title), src, now, now, now, ex.price, ex.price),
      env.DB.prepare(OFFER_CREATE_SQL)
        .bind(id, storeId, url, ex.price, ex.listPrice ?? null, offer.k, now, JSON.stringify(offer.h), url, id),
    ]);
    await d1BackupMirror(env, 'INSERT INTO catalog (id,mkey,title,title_ar,brand,category,image,gtin,cond,price,list_price,store,url,n_offers,in_stock,offers,low,med30,heat,source,first_seen,updated_at,checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,0,?,?,?,?)',
      [id, key, ex.title.slice(0, 200), isAr ? ex.title.slice(0, 200) : null, brand, cat, ex.image ?? null, ex.gtin ?? null, condition(ex.title), ex.price, ex.listPrice ?? null, storeId, url, offer.k, JSON.stringify([offer]), ex.price, ex.price, src, now, now, now]);
  } else {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO catalog (id,mkey,title,title_ar,brand,category,image,gtin,cond,price,list_price,store,url,n_offers,in_stock,offers,low,med30,heat,source,first_seen,updated_at,checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,0,?,?,?,?)`)
        .bind(id, key, ex.title.slice(0, 200), isAr ? ex.title.slice(0, 200) : null, brand, cat, ex.image ?? null, ex.gtin ?? null, condition(ex.title), ex.price, ex.listPrice ?? null, storeId, url, offer.k, JSON.stringify([offer]), ex.price, ex.price, src, now, now, now),
      env.DB.prepare('INSERT INTO catalog_fts (rowid, text) SELECT rowid, ? FROM catalog WHERE id=?').bind(searchText(ex.title, brand).slice(0, 600), id),
    ]);
  }
  // Summary counters delta (2026-12-03): +1 product/offer/store/category. Best-effort.
  await bump(env, deltasForCreate(storeId, cat));
  // Full-move: only mirror new products to Turso when Turso is primary.
  if (isTursoPrimary(env)) {
    await mirrorProductToTurso(env, { id, mkey: key, title: ex.title.slice(0, 200), titleAr: isAr ? ex.title.slice(0, 200) : null, brand, category: cat, image: ex.image ?? null, gtin: ex.gtin ?? null, cond: condition(ex.title), firstSeen: now, updatedAt: now }, [{ store: storeId, url, price: ex.price!, listPrice: ex.listPrice ?? null, inStock: offer.k === 1 }]);
  }
  return { id, created: true };
}

// ---------------- coupons ----------------
export async function coupons(env: Env, store?: string | null) {
  const rows = (await env.DB.prepare(`SELECT * FROM coupons WHERE status='visible' AND (expires IS NULL OR expires > ?) ${store ? 'AND store=?' : ''} ORDER BY (worked - failed) DESC, created_at DESC LIMIT 100`).bind(nowIso(), ...(store ? [store] : [])).all<Row>()).results;
  // Real store-side sales from the feeds (the store's own compare-at price), as a second section.
  // Turso-primary (2026-12-06): split-table disc pool — the VIEW version full-scans
  // ~55k products × per-row subqueries on every 120 s cache recompute.
  let sales: Row[] | null = null;
  if (isTursoPrimary(env)) {
    const t = await tursoCards(env, { discMin: 1.15, inStock: true, limit: 120 }).catch(() => null);
    if (t) sales = (await enrichHot(env, t)).slice(0, 24);
  }
  if (!sales) sales = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE list_price > price * 1.15 AND in_stock=1 ORDER BY heat DESC LIMIT 24`).all<Row>()).results;
  return { coupons: rows.map((c) => ({ ...c, store: storeInfo(c.store) })), storeSales: (sales ?? []).map(toCard) };
}

// ---------------- feed / meta ----------------
export async function feed(env: Env, sp: URLSearchParams) {
  const cats = (sp.get('cats') ?? '').split(',').filter((c) => categoryBySlug(c)).slice(0, 5);
  const brands = (sp.get('brands') ?? '').split(',').map((b) => normAr(b)).filter(Boolean).slice(0, 5);
  const max = Number(sp.get('max') ?? 0) || 0;
  const out: Row[] = [];
  // Turso-primary (2026-12-06 read-economy fix): split-table pools via the
  // (category,heat)/(brand,heat) indexes. The VIEW versions billed ~33k rows per
  // category and ~220k per brand (full scan × per-row subqueries) on every 180 s
  // cache recompute. Any Turso failure falls back to the VIEW query unchanged.
  const turso = isTursoPrimary(env);
  for (const c of cats) {
    const t = turso ? await tursoCards(env, { category: c, inStock: true, max, limit: 60 }).catch(() => null) : null;
    out.push(...(t ? (await enrichHot(env, t)).slice(0, 12) : (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE category=? AND in_stock=1 ${max ? 'AND price<=?' : ''} ORDER BY heat DESC LIMIT 12`).bind(c, ...(max ? [max] : [])).all<Row>()).results));
  }
  for (const b of brands) {
    const t = turso ? await tursoCards(env, { brand: b, inStock: true, limit: 40 }).catch(() => null) : null;
    out.push(...(t ? (await enrichHot(env, t)).slice(0, 8) : (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE brand=? AND in_stock=1 ORDER BY heat DESC LIMIT 8`).bind(b).all<Row>()).results));
  }
  if (out.length < 12) {
    const t = turso ? await tursoCards(env, { inStock: true, limit: 120 }).catch(() => null) : null;
    out.push(...(t ? (await enrichHot(env, t)).slice(0, 24) : (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE in_stock=1 ORDER BY heat DESC LIMIT 24`).all<Row>()).results));
  }
  const seen = new Set<string>();
  const items = out.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))).sort((a, b) => b.heat - a.heat).slice(0, 40).map(toCard);
  return { items, personalised: cats.length + brands.length > 0 };
}
export async function meta(env: Env) {
  // Live headline counts (2026-12-02, Omar's order): the catalog_meta blob is a
  // stale snapshot (frozen 2026-11-25) — products/offers/per-store counts are
  // computed from the catalog itself on every call so the homepage counter is
  // always real. The blob only carries any extra legacy fields.
  // 2026-12-02 (later): every query below is independent — run them ALL in
  // parallel. Sequential awaits took 400–900+ ms and deadline misses served
  // the stale counter from fallback tiers.
  // Live counts are full-catalog scans (~44k row-reads per compute) — memoised 60 s in
  // kstate (1 row read) so the counter stays real within a minute without burning the
  // 5M/day free read quota (exhausted 2026-12-02 ~10:30 UTC by per-call scans + plan reads).
  // 2026-12-03 (D1 read-quota fix): summary counters (catalog/counters.ts, migration 0017)
  // replace the scans once seeded — meta reads ~40 counter rows instead of ~38k scanned
  // rows. Until the table exists and is seeded, the memoised scan path below runs exactly
  // as before and self-seeds the counters from its own exact scan (best-effort).
  const liveCountsP = (async () => {
    const c = await readCounters(env).catch(() => null);
    if (c) return { products: c.products, offers: c.offers, stores: [...c.stores].map(([store, n]) => ({ store, n })), cats: [...c.cats].map(([category, n]) => ({ category, n })), fromCounters: true, source: c.source };
    // Fallback scan memo 60 s -> 300 s (2026-12-06): a counters outage must not turn
    // into ~171k rows_read every minute (~10M/h); the self-seed below re-seeds the
    // counters from this scan, so 5 min of staleness is the worst case, once.
    const scanned = await memo(env, 'meta:live', 300, async () => {
      // Turso-primary: scan the split tables, never the catalog VIEW (its per-row
      // JSON subqueries made these GROUP BYs take seconds and blow the meta deadline).
      if (isTursoPrimary(env)) {
        const [l, sc] = await Promise.all([
          env.DB.prepare('SELECT (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM offers) AS offers').first<{ products: number; offers: number }>(),
          env.DB.prepare('SELECT store, COUNT(DISTINCT product_id) AS n FROM offers GROUP BY store').all<Row>(),
        ]);
        return { products: l?.products ?? 0, offers: l?.offers ?? 0, stores: sc.results.map((r) => ({ store: String(r.store), n: Number(r.n) })) };
      }
      const [l, sc] = await Promise.all([
        env.DB.prepare('SELECT COUNT(*) AS products, COALESCE(SUM(n_offers),0) AS offers FROM catalog').first<{ products: number; offers: number }>(),
        env.DB.prepare('SELECT store, COUNT(*) AS n FROM catalog GROUP BY store').all<Row>(),
      ]);
      return { products: l?.products ?? 0, offers: l?.offers ?? 0, stores: sc.results.map((r) => ({ store: String(r.store), n: Number(r.n) })) };
    });
    return { ...scanned, cats: null as { category: string; n: number }[] | null, fromCounters: false };
  })();
  const [blobRow, liveCounts, sm, turso, storesRes, drops24, tiers] = await Promise.all([
    env.DB.prepare("SELECT value FROM settings WHERE key='catalog_meta'").first<{ value: string }>(),
    liveCountsP,
    // Turso-only (2026-12-04): shard counts already ignored when Turso serves — skip the D1 shard read.
    // 2026-12-17 (strict D1 budget): the sutoor second shard is retired — its counts are a frozen Dec-3 copy
    // (58,938 products) that inflated meta.products (86,245) and the shard-store counts (noon 28,121).
    // The counts now come from the serving D1 catalog only; the shard is no longer called from meta.
    Promise.resolve(null as Awaited<ReturnType<typeof shardMeta>>),
    // Read-economy fix (2026-12-06): when the summary counters are fresh they ARE
    // the headline truth (bumped on every Edge + hunter write, reconciled 6-hourly)
    // — skip tursoCounts' two full-table COUNT(*) scans (~113k rows_read per 15-min
    // memo expiry ≈ 450k/h) and the extra Turso round trip on meta's hot path.
    // The exact scan still runs whenever counters are missing/stale.
    liveCountsP.then((lc) => (lc.fromCounters ? { products: lc.products, offers: lc.offers } : tursoCounts(env).catch(() => null))).catch(() => null),
    env.DB.prepare('SELECT * FROM stores ORDER BY products DESC').all<Row>(),
    // drops24 was an unmemoised index-range COUNT on every meta() call (2026-12-03 fix: 60 s memo).
    memo(env, 'meta:drops24', 60, async () => (await env.DB.prepare('SELECT COUNT(*) n FROM drops WHERE at > ?').bind(new Date(Date.now() - 86400_000).toISOString()).first<{ n: number }>())?.n ?? 0),
    tiersInfo(env).catch(() => ({ A: 0, B: 0, at: null as string | null })),
  ]);
  // Category counts: the summary counters carry them — the 3 h memo scan below is
  // only a fallback, computed lazily so a cold memo never delays meta(). In Turso
  // mode it scans the split products table: the catalog VIEW's per-row JSON
  // subqueries made this GROUP BY take ~2.7 s, blowing the 2.5 s failover deadline
  // and serving the stale 229-product static snapshot (ZG smoke, 2026-12-04).
  const catsMemo = liveCounts.cats?.length ? [] : await memo(env, 'meta:cats', 3 * 3600, async () => (await env.DB.prepare(isTursoPrimary(env) ? 'SELECT category, COUNT(*) n FROM products GROUP BY category' : 'SELECT category, COUNT(*) n FROM catalog GROUP BY category').all<Row>()).results);
  const cats = liveCounts.cats?.length ? liveCounts.cats : catsMemo;
  // Exact self-seed (best-effort, fire-and-forget): the first successful scan after
  // migration 0017 lands seeds the counters; from then on meta() reads counters only.
  // Category counts come from the existing 3 h memo (no extra scan); the 6-hourly
  // reconcileCounters() in the cron corrects any staleness.
  if (!liveCounts.fromCounters) {
    // Audit 2026-12-03 (A-15/B-05c): guard the self-seed with a KV flag so concurrent
    // meta() calls don't race absolute SETs over fresh bumps. One seed per 10 min max.
    const seedFlag = await env.KV.get('counters:seeding').catch(() => null);
    if (!seedFlag) {
      await env.KV.put('counters:seeding', new Date().toISOString(), { expirationTtl: 600 }).catch(() => undefined);
      seedCounters(env, {
        products: liveCounts.products, offers: liveCounts.offers,
        stores: liveCounts.stores.map((s) => [s.store, s.n] as [string, number]),
        cats: catsMemo.map((r) => [String(r.category ?? 'other'), Number(r.n)] as [string, number]),
      }, 1).catch(() => undefined);
    }
  }
  const m = parseJ<Row>(blobRow?.value, {});
  const countByStore = new Map(liveCounts.stores.map((r) => [r.store, r.n]));
  // Second shard (sutoor safqa2) counts merged in; Turso shadow counts for dual-write parity.
  // Full-move: counters seeded from Turso already include the shard stores — never add twice.
  const countersFromTurso = (liveCounts as { source?: string }).source === 'turso';
  void sm; // retired shard counts are never merged any more (see above)
  const stores = storesRes.results;
  // Full-move (2026-12-04): when Turso reads are ON, the counter truth is Turso
  // (it already includes the shard stores — adding shardMeta again would double-count).
  const tmodeMeta = await tursoReadMode(env).catch(() => 'off' as const);
  const useTursoCounts = tmodeMeta === 'on' && turso != null;
  // Fresh summary counters already carry per-store/per-category counts (bumped on
  // every write, reconciled 6-hourly) — only pay the extra Turso GROUP BYs when
  // they don't. Headline products/offers still come from tursoCounts (exact).
  if (useTursoCounts && !(liveCounts.fromCounters && liveCounts.stores.length)) {
    const ts = await tursoStoreCounts(env).catch(() => null);
    if (ts) { countByStore.clear(); for (const s of ts) countByStore.set(s.store, s.n); }
  }
  const catsFinal = useTursoCounts && !(liveCounts.fromCounters && liveCounts.cats?.length) ? ((await tursoCatCounts(env).catch(() => null)) ?? cats) : cats;
  const out = {
    ...m,
    products: useTursoCounts ? turso!.products : liveCounts.products,
    offers: useTursoCounts ? turso!.offers : liveCounts.offers,
    shard: null,
    tursoShadow: turso,
    dbSource: useTursoCounts || countersFromTurso ? 'turso' : 'd1',
    tiers,
    at: new Date().toISOString(),
    drops24, amazon: amazon.configured(env), noon: Boolean(env.NOON_FEED_URL),
    stores: stores.map((s) => ({ ...storeInfo(s.id), kind: s.kind, products: countByStore.get(String(s.id)) ?? s.products ?? 0, lastCrawl: s.last_crawl })),
    categories: CATEGORIES.map((c) => ({ slug: c.slug, nameAr: c.ar, nameEn: c.en, emoji: c.emoji, n: catsFinal.find((x) => x.category === c.slug)?.n ?? 0 })),
  };
  // Increment 4 (2026-12-17): counts = D1 ∪ shard products that search still merges, deduplicated by id
  // (precomputed shard snapshot + measured overlap, see shard-union.ts). Only while D1 serves; Turso holds both.
  return useTursoCounts || countersFromTurso ? out : applyShardUnion(out);
}
// ---------------- heat tiers (Phase 0, final plan 2026-12-02) ----------------
// Nightly tiers seeded from REAL drop history: A = volatile (>=3 drops/30d) or top-3% heat,
// B = >=1 drop/30d. Everything else is C/D (batch hunts cover it). Stored in kstate; the hunter
// plan orders A first so the instant lane spends its cycles where prices actually move.
export async function computeTiers(env: Env): Promise<{ A: number; B: number; at: string }> {
  const prev = parseJ<{ at?: string }>(await sget(env, 'tiers:v1'), {});
  if (prev.at && Date.now() - Date.parse(prev.at) < 20 * 3600_000) {
    const cur = parseJ<{ map?: Record<string, string> }>(await sget(env, 'tiers:v1'), {});
    const vals = Object.values(cur.map ?? {});
    const out = { A: vals.filter((v) => v === 'A').length, B: vals.filter((v) => v === 'B').length, at: prev.at };
    // Keep the tiny tiers:info summary fresh so tiersInfo() never parses the map.
    await sput(env, 'tiers:info', JSON.stringify(out)).catch(() => undefined);
    return out;
  }
  const drops30 = (await env.DB.prepare('SELECT product_id, COUNT(*) n FROM drops WHERE at > ? GROUP BY product_id').bind(new Date(Date.now() - 30 * 86400_000).toISOString()).all<{ product_id: string; n: number }>()).results;
  // Turso-primary (2026-12-06): count + heat-top on the products table — the catalog
  // VIEW versions evaluate its per-row subqueries for all ~55k products nightly.
  const turso = isTursoPrimary(env);
  const total = (await env.DB.prepare(turso ? 'SELECT COUNT(*) n FROM products' : 'SELECT COUNT(*) n FROM catalog').first<{ n: number }>())?.n ?? 0;
  const heatTop = (await env.DB.prepare(turso ? 'SELECT id FROM products ORDER BY heat DESC LIMIT ?' : 'SELECT id FROM catalog ORDER BY heat DESC LIMIT ?').bind(Math.max(50, Math.round(total * 0.03))).all<{ id: string }>()).results;
  const map: Record<string, string> = {};
  for (const r of drops30) map[r.product_id] = r.n >= 3 ? 'A' : 'B';
  for (const r of heatTop) map[r.id] = 'A';
  const at = nowIso();
  await sput(env, 'tiers:v1', JSON.stringify({ at, map }));
  const vals = Object.values(map);
  const out = { A: vals.filter((v) => v === 'A').length, B: vals.filter((v) => v === 'B').length, at };
  await sput(env, 'tiers:info', JSON.stringify(out)).catch(() => undefined);
  return out;
}
export async function tierMap(env: Env): Promise<Record<string, string>> {
  return memo(env, 'tiers:map', 3600, async () => parseJ<{ map?: Record<string, string> }>(await sget(env, 'tiers:v1'), {}).map ?? {}).catch(() => ({}));
}
export async function tiersInfo(env: Env): Promise<{ A: number; B: number; at: string | null }> {
  // Read-economy fix (2026-12-06): meta() calls this on every compute — parsing the
  // ~311 KB tiers:v1 map (and shipping it from Turso) each time was pure waste.
  // computeTiers maintains a tiny tiers:info summary; fall back to the legacy parse
  // only until the next nightly compute writes it.
  const info = parseJ<{ A?: number; B?: number; at?: string | null }>(await sget(env, 'tiers:info'), {});
  if (typeof info.A === 'number' && typeof info.B === 'number') return { A: info.A, B: info.B, at: info.at ?? null };
  const t = parseJ<{ at?: string; map?: Record<string, string> }>(await sget(env, 'tiers:v1'), {});
  const vals = Object.values(t.map ?? {});
  return { A: vals.filter((v) => v === 'A').length, B: vals.filter((v) => v === 'B').length, at: t.at ?? null };
}

export async function drops(env: Env, since: number, limit = 30) {
  const rows = (await env.DB.prepare(`SELECT d.id AS drop_id, d.old, d.new, d.pct, d.at, d.store AS drop_store, ${CARD_COLS.split(',').map((x) => `c.${x}`).join(',')} FROM drops d JOIN catalog c ON c.id=d.product_id WHERE d.id > ? ORDER BY d.id DESC LIMIT ?`).bind(since, limit).all<Row>()).results;
  return { items: rows.map((r) => ({ dropId: r.drop_id, old: r.old, new: r.new, pct: r.pct, at: r.at, store: storeInfo(r.drop_store), product: toCard(r) })), last: rows[0]?.drop_id ?? since };
}

// ---------------- routes ----------------
type Ctx = { req: Request; env: Env; url: URL; p: string[]; exec: ExecutionContext };
type On = (m: string, path: string, h: (c: Ctx) => Promise<unknown> | unknown) => void;
async function userKey(c: Ctx, authenticate: (env: Env, req: Request) => Promise<{ user: { id: string } } | null>): Promise<string> {
  const a = await authenticate(c.env, c.req).catch(() => null);
  if (a) return `u:${a.user.id}`;
  // D1 down (failover): authenticate() can't load the user, but a valid signed access token still identifies them.
  const tok = (c.req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (tok.split('.').length === 3) { const cl = await verifyJwt<{ sub?: string; typ?: string }>(tok, c.env.JWT_SECRET).catch(() => null); if (cl?.sub && (cl.typ === undefined || cl.typ === 'access')) return `u:${cl.sub}`; }
  const ip = c.req.headers.get('cf-connecting-ip') ?? '0';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${c.req.headers.get('user-agent') ?? ''}|${c.env.JWT_SECRET.slice(0, 8)}`));
  return `a:${Array.from(new Uint8Array(d).slice(0, 8), (x) => x.toString(16).padStart(2, '0')).join('')}`;
}
export function register(on: On, authenticate: (env: Env, req: Request) => Promise<{ user: { id: string } } | null>) {
  on('GET', '/api/v5/meta', (c) => cached(c.req, 30, () => meta(c.env), c.exec, 600)); // 30 s fresh + 600 s SWR (2026-12-04): Omar's counter stays real, meta never blocks the request path
  on('GET', '/api/v5/search', (c) => cached(c.req, 120, () => search(c.env, c.url.searchParams), c.exec));
  on('GET', '/api/v5/suggest', (c) => cached(c.req, 300, async () => { const sp = new URLSearchParams({ q: c.url.searchParams.get('q') ?? '', limit: '8' }); const r = await search(c.env, sp); return { items: r.items.map((x) => ({ id: x.id, title: x.titleAr, image: x.image, price: x.lowestPriceEgp, store: x.bestOffer.store.nameAr })), fuzzy: r.fuzzy }; }, c.exec));
  on('GET', '/api/v5/deals', (c) => cached(c.req, 120, () => search(c.env, new URLSearchParams({ cat: c.url.searchParams.get('cat') ?? '', sort: c.url.searchParams.get('sort') ?? 'heat', limit: c.url.searchParams.get('limit') ?? '40', page: c.url.searchParams.get('page') ?? '0', cursor: c.url.searchParams.get('cursor') ?? '', instock: '1' })), c.exec));
  on('GET', '/api/v5/feed', (c) => cached(c.req, 180, () => feed(c.env, c.url.searchParams), c.exec));
  // Homepage real-deals snapshot (2026-12-06): KV-backed (built every ~15 min by cron),
  // so the homepage v4 sections show live catalog deals instead of the frozen 2026-11-18
  // demo snapshot. Edge-cached 60 s; the KV payload itself is the freshness bound.
  on('GET', '/api/v5/home-deals', (c) => cached(c.req, 60, () => getHomeDeals(c.env), c.exec));
  // 2026-12-09: slim ranked top deals for the homepage first paint (fetched from <head> by appearance.js).
  on('GET', '/api/v5/home-top', (c) => cached(c.req, 60, () => getHomeTop(c.env), c.exec, 240));
  // 2026-12-03 (D1 read-quota fix): product page edge-cached 90 s (was uncached — every view
  // cost a full-row read + similar scan + war count). 404s throw before caching; error
  // bodies are never cached (see cached()). The web client refetches every 60 s, so a
  // price change shows within ≤90 s; refresh-on-view still runs on cache misses.
  on('GET', '/api/v5/product/:id', (c) => cached(c.req, 90, async () => { const p = await product(c.env, c.p[0]!, c.exec); if (!p) fail(404, 'not_found', 'المنتج مش موجود'); return p; }, c.exec));
  on('GET', '/api/v5/compare', async (c) => {
    const ids = (c.url.searchParams.get('ids') ?? '').split(',').filter(Boolean).slice(0, 4);
    const items = []; for (const id of ids) { const p = await product(c.env, id); if (p) items.push(p); }
    return { items };
  });
  // 2026-12-03: drops polling edge-cached 60 s per (since,limit) key; empty lists are
  // never cached (cached() guard), so a fresh drop still appears on the next poll.
  on('GET', '/api/v5/drops', (c) => cached(c.req, 60, () => drops(c.env, Number(c.url.searchParams.get('since') ?? 0) || 0, Math.min(Number(c.url.searchParams.get('limit') ?? 30) || 30, 60)), c.exec));
  // Server-sent events: pushes new drops as they are recorded (cron/user refreshes). Clients reconnect every ~25 s.
  on('GET', '/api/v5/live', async (c) => {
    let last = Number(c.url.searchParams.get('since') ?? c.req.headers.get('last-event-id') ?? 0) || 0;
    if (!last) {
      // 2026-12-03: MAX(id) via 30 s edge cache (Cache API, no D1 read) — every SSE
      // reconnect used to cost a D1 query; the stream itself cannot be edge-cached.
      const hit = await edgeCacheGet<number>('drops:maxid').catch(() => null);
      if (hit != null) last = hit;
      else { last = (await c.env.DB.prepare('SELECT MAX(id) m FROM drops').first<{ m: number }>())?.m ?? 0; await edgeCachePut('drops:maxid', last, 30).catch(() => undefined); }
    }
    const { readable, writable } = new TransformStream();
    const w = writable.getWriter(); const enc = new TextEncoder();
    c.exec.waitUntil((async () => {
      await w.write(enc.encode(`retry: 5000\nevent: hello\ndata: {"since":${last}}\n\n`));
      for (let i = 0; i < 3; i++) {
        const d = await drops(c.env, last, 10);
        if (d.items.length) { last = d.last; await w.write(enc.encode(`id: ${last}\nevent: drops\ndata: ${JSON.stringify(d.items)}\n\n`)); }
        else await w.write(enc.encode(': ping\n\n'));
        await new Promise((r) => setTimeout(r, 8000));
      }
      await w.close();
    })().catch(() => w.close().catch(() => null)));
    return new Response(readable, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } });
  });
  on('POST', '/api/v5/vote', async (c) => {
    const k = await userKey(c, authenticate);
    if (!(await rateLimit(c.env, `vote:${k}`, 60, 3600))) fail(429, 'slow_down', 'استنى شوية قبل ما تصوّت تاني');
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const id = str(b.id, 40), v = Number(b.v);
    return writeOrQueue(c.env, c.exec, 'vote', { k, id, v }, () => vote(c.env, k, id, v), { mine: v });
  });
  on('GET', '/api/v5/votes/mine', async (c) => {
    const k = await userKey(c, authenticate);
    const ids = (c.url.searchParams.get('ids') ?? '').split(',').filter(Boolean).slice(0, 60);
    if (!ids.length) return { votes: {} };
    const rows = (await c.env.DB.prepare(`SELECT product_id, v FROM votes WHERE user_key=? AND product_id IN (${ids.map(() => '?').join(',')})`).bind(k, ...ids).all<Row>()).results;
    return { votes: Object.fromEntries(rows.map((r) => [r.product_id, r.v])) };
  });
  on('POST', '/api/v5/submit', async (c) => {
    const k = await userKey(c, authenticate);
    if (!(await rateLimit(c.env, `submit:${k}`, 15, 3600))) fail(429, 'slow_down', 'وصلت للحد — جرّب بعد ساعة');
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const u = str(b.url, 800);
    return writeOrQueue(c.env, c.exec, 'submit', { k, url: u }, () => submitLink(c.env, u, k), { status: 'queued' });
  });
  on('POST', '/api/v5/observe', async (c) => {
    const k = await userKey(c, authenticate);
    if (!(await rateLimit(c.env, `observe:${k}`, 40, 3600))) fail(429, 'slow_down', 'وصلت للحد');
    const b = (await c.req.json().catch(() => ({}))) as Row;
    return writeOrQueue(c.env, c.exec, 'observe', { k, b }, () => observe(c.env, b, k));
  });
  on('GET', '/api/v5/coupons', (c) => cached(c.req, 120, () => coupons(c.env, c.url.searchParams.get('store')), c.exec));
  on('POST', '/api/v5/coupons', async (c) => {
    const a = await authenticate(c.env, c.req); if (!a) fail(401, 'unauthorized', 'سجّل دخول عشان تشارك كوبون');
    if (!(await rateLimit(c.env, `coupon:${a!.user.id}`, 10, 86400))) fail(429, 'slow_down', 'كفاية كوبونات النهارده 🙏');
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const store = str(b.store, 30); const title = str(b.title, 140);
    if (!STORE_NAMES[store] || !title) fail(400, 'invalid', 'اختار متجر واكتب وصف');
    if (/https?:\/\/|wa\.me|\+?\d{10,}/i.test(`${title} ${b.code ?? ''}`)) fail(400, 'invalid', 'من غير روابط أو أرقام تليفونات');
    const id = uid('cp_');
    await c.env.DB.prepare('INSERT INTO coupons (id,store,code,title,url,expires,source,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, store, str(b.code, 40) || null, title, null, str(b.expires, 30) || null, 'community', a!.user.id, nowIso()).run();
    return { id };
  });
  on('POST', '/api/v5/coupons/:id/feedback', async (c) => {
    const k = await userKey(c, authenticate);
    if (!(await rateLimit(c.env, `cpfb:${k}:${c.p[0]}`, 1, 86400 * 30))) return { ok: true, dup: true };
    const b = (await c.req.json().catch(() => ({}))) as Row;
    const id = c.p[0]!, worked = Boolean(b.worked);
    return writeOrQueue(c.env, c.exec, 'coupon_feedback', { k, id, worked }, async () => { await c.env.DB.prepare(`UPDATE coupons SET ${worked ? 'worked=worked+1' : 'failed=failed+1'} WHERE id=?`).bind(id).run(); return { ok: true }; }, { ok: true });
  });
  on('GET', '/api/v5/amazon/search', async (c) => {
    if (!amazon.configured(c.env)) return { configured: false, docs: 'https://github.com/Omar08263/safqa/blob/main/docs/catalog.md#amazon-creators-api' };
    return { configured: true, items: await amazon.search(c.env, str(c.url.searchParams.get('q') ?? '', 100)) };
  });
}
