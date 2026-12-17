// Second write shard (sutoor account, D1 safqa2) read-merge + Turso shadow counts.
// Every shard/Turso call is best-effort: on any failure the site serves main-D1 data exactly as before.
import { memo } from '../infra/state';
import { isTursoPrimary } from '../infra/tursodb';
import type { Env } from '../util';
import { parseJ } from '../util';
import type { Offer } from './api';
import { canonicalUrl } from './core';

// biome-ignore lint/suspicious/noExplicitAny: D1 rows.
type Row = Record<string, any>;

export const SHARD_STORES = new Set(['noon', 'amazon-eg', 'azzam', 'wayup']);

/** Race a best-effort external call against a short budget: failover gives the primary handler
 *  only D1_DEADLINE_MS (2500 ms) — a slow shard/Turso fetch must NEVER push meta/search/product
 *  past it, or stale fallback tiers get served instead of live data (regression 2026-12-02). */
async function withinMs<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((res) => { t = setTimeout(() => res(fallback), ms); })]).finally(() => clearTimeout(t));
}

async function shardFetch(env: Env, path: string): Promise<unknown | null> {
  if (!env.SHARD_API || !env.SHARD_TOKEN) return null;
  // Full-move (2026-12-04): in turso mode the shard stores' products already live in
  // Turso (backfill + hunter mirror), so the sutoor shard merge is retired — zero
  // dependency on the second D1. Dual mode keeps the merge until the flip.
  if ((env.DB_PRIMARY ?? '').toLowerCase() === 'turso') return null;
  try {
    const r = await fetch(`${env.SHARD_API}${path}`, {
      headers: { authorization: `Bearer ${env.SHARD_TOKEN}` },
      signal: AbortSignal.timeout(1200),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

export interface ShardMeta { products: number; offers: number; stores: { store: string; n: number }[] }
export async function shardMeta(env: Env): Promise<ShardMeta | null> {
  if (!env.SHARD_API || !env.SHARD_TOKEN) return null;
  // 2026-12-02: race 300->1000 ms (memoised 300 s, so amortised) — at 300 ms the shard count
  // intermittently vanished from the counter (22,080 shown instead of 23,718, Omar's video).
  return withinMs(memo(env, 'shard:meta', 300, async () => {
    const j = (await shardFetch(env, '/api/v5/meta')) as ShardMeta | null;
    return j && typeof j.products === 'number' ? j : null;
  }).catch(() => null), 1000, null);
}

export async function shardSearch(env: Env, q: string, store: string | null, limit = 200, budgetMs = 1000, sort?: string): Promise<Row[]> {
  const sp = new URLSearchParams({ q, limit: String(limit) });
  if (store) sp.set('store', store);
  // Audit 2026-12-03 (A-23): pass the sort through — without it the shard always
  // heat-sorts, so "cheapest" browse could miss the shard's cheapest product.
  if (sort) sp.set('sort', sort);
  // 2026-12-02: race budget 400->1000 ms. The failover deadline is 2500 ms now (was 900 when
  // 400 was chosen); a slow shard worker silently emptied shard-store searches (amazon-eg = 0
  // results intermittently, Omar's video 14:12). 1000 ms still leaves >1 s of headroom.
  const j = (await withinMs(shardFetch(env, `/api/v5/search?${sp}`), budgetMs, null)) as { rows?: Row[] } | null;
  return j?.rows ?? [];
}

export async function shardProduct(env: Env, id: string, budgetMs = 1000): Promise<Row | null> {
  const j = (await withinMs(shardFetch(env, `/api/v5/product/${encodeURIComponent(id)}`), budgetMs, null)) as { row?: Row } | null;
  return j?.row ?? null;
}

/** Merge card rows from both shards by product id (same matchKey -> same id). On overlap keep the
 *  cheaper offer's price/store/url and sum the offer counts; shard-only rows are appended. */
export function mergeCardRows(mainRows: Row[], shardRows: Row[]): Row[] {
  if (!shardRows.length) return mainRows;
  const byId = new Map(mainRows.map((r) => [String(r.id), r]));
  for (const s of shardRows) {
    const m = byId.get(String(s.id));
    if (!m) { mainRows.push(s); byId.set(String(s.id), s); continue; }
    const offers = unionOfferLists(parseJ<Offer[]>(m.offers, []), parseJ<Offer[]>(s.offers, []));
    const best = bestOffer(offers);
    if (best) {
      m.price = best.p; m.list_price = best.l; m.store = best.s; m.url = best.u;
      m.in_stock = offers.some((o) => o.k) ? 1 : 0;
    }
    m.n_offers = offers.length || (Number(m.n_offers) || 0) + (Number(s.n_offers) || 0);
    m.offers = JSON.stringify(offers);
  }
  return mainRows;
}

/**
 * Store-diversity ranking for heat-sorted browse/deals (2026-12-03, Omar: amazon/noon must
 * appear on the homepage like every other store). Pure heat order lets one store with many
 * hot products crowd out the whole first page (ikea held 16 of the top 40) and buries newer
 * stores whose products have not accumulated votes/drops yet (amazon-eg's hottest = 127 vs
 * main rank-40 = 199). Fair rule, applied to ALL stores equally (nothing hardcoded):
 * round-robin by within-store rank — every store's #1 (ordered by raw heat) comes before any
 * store's #2, then #2s, and so on. Input must already be heat-sorted; per-store queues keep
 * that order. Works on D1 rows and on rendered cards via the accessor functions.
 */
export function diversifyByStore<T>(items: T[], limit: number, storeOf: (x: T) => string, heatOf: (x: T) => number): T[] {
  if (items.length <= limit) return items;
  const byStore = new Map<string, T[]>();
  for (const x of items) { const k = storeOf(x); (byStore.get(k) ?? byStore.set(k, []).get(k)!).push(x); }
  const queues = [...byStore.values()];
  const out: T[] = [];
  for (let rank = 0; out.length < limit; rank++) {
    const round = queues.map((q) => q[rank]).filter((x): x is T => x !== undefined).sort((a, b) => heatOf(b) - heatOf(a));
    if (!round.length) break;
    for (const x of round) { if (out.length >= limit) break; out.push(x); }
  }
  return out;
}

export function unionOfferLists(a: Offer[], b: Offer[]): Offer[] {
  const byUrl = new Map<string, Offer>();
  for (const o of [...a, ...b]) {
    // Audit 2026-12-03 (C-3): dedupe by canonical URL (Turso rows carry raw URLs with
    // tracking params — the same real offer appeared twice), and merge price histories
    // instead of discarding the loser's (its points feed the historic low).
    const key = canonicalUrl(o.u);
    const prev = byUrl.get(key);
    if (!prev) { byUrl.set(key, { ...o, u: key }); continue; }
    const winner = String(o.t) > String(prev.t) ? o : prev;
    const loser = winner === o ? prev : o;
    const hist = new Map<number, number>();
    for (const [t, v] of [...(loser.h ?? []), ...(winner.h ?? [])]) hist.set(t, v);
    byUrl.set(key, { ...winner, u: key, h: [...hist.entries()].sort((x, y) => x[0] - y[0]) as Offer['h'] });
  }
  return [...byUrl.values()];
}

export function bestOffer(offers: Offer[]): Offer | null {
  const live = offers.filter((o) => o.k && o.src !== 'user');
  // Audit C-3: user-only offer sets must still produce a headline (previously null,
  // so a cheaper/in-stock shard offer stayed invisible).
  const pool = live.length ? live : offers.filter((o) => o.src !== 'user').length ? offers.filter((o) => o.src !== 'user') : offers;
  if (!pool.length) return null;
  return pool.reduce((x, y) => (y.p < x.p ? y : x));
}

/** Full-row merge for the product page: union both shards' offers, recompute headline fields. */
export function unionProductRows(main: Row, shard: Row): Row {
  const offers = unionOfferLists(parseJ<Offer[]>(main.offers, []), parseJ<Offer[]>(shard.offers, []));
  const best = bestOffer(offers);
  const out = { ...main };
  out.offers = JSON.stringify(offers);
  out.n_offers = offers.length;
  if (best) {
    out.price = best.p; out.list_price = best.l; out.store = best.s; out.url = best.u;
    out.in_stock = offers.some((o) => o.k) ? 1 : 0;
    const pts = offers.flatMap((o) => o.h.map(([, v]) => v));
    out.low = Math.min(best.p, ...pts);
  }
  return out;
}

// ---------------- Turso shadow (dual-write parity check; reads stay on D1 until cutover) ----------------
async function tursoQuery(env: Env, sql: string, timeoutMs = 1200): Promise<unknown[][] | null> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return null;
  try {
    const r = await fetch(`${env.TURSO_DB_URL}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURSO_DB_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql } }, { type: 'close' }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { results?: { response?: { result?: { rows?: { value: unknown }[][] } } }[] };
    const rows = j.results?.[0]?.response?.result?.rows;
    return rows ? rows.map((row) => row.map((c) => c.value)) : null;
  } catch { return null; }
}

export async function tursoCounts(env: Env): Promise<{ products: number; offers: number } | null> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return null;
  // Budgets (2026-12-07): the COUNT(*)×2 query takes ~2s from the Worker — the old 1200ms
  // abort + 1500ms withinMs made the /status Turso chip (`turso: null`) vanish on most requests.
  return withinMs(memo(env, 'turso:counts', 900, async () => {
    const rows = await tursoQuery(env, 'SELECT (SELECT COUNT(*) FROM products), (SELECT COUNT(*) FROM offers)', 3000);
    if (!rows?.length) throw new Error('turso counts unavailable'); // never cache a null for 15 min
    return { products: Number(rows[0]![0]) || 0, offers: Number(rows[0]![1]) || 0 };
  }).catch(() => null), 3500, null);
}

/** Per-store product counts from Turso (meta counter source when Turso reads are on). */
export async function tursoStoreCounts(env: Env): Promise<{ store: string; n: number }[] | null> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return null;
  return withinMs(memo(env, 'turso:stores', 300, async () => {
    const rows = await tursoQuery(env, 'SELECT store, COUNT(DISTINCT product_id) FROM offers GROUP BY store');
    if (!rows) throw new Error('turso stores unavailable');
    return rows.map((r) => ({ store: String(r[0]), n: Number(r[1]) || 0 }));
  }).catch(() => null), 1500, null);
}

/** Per-category product counts from Turso (meta chips when Turso reads are on). */
export async function tursoCatCounts(env: Env): Promise<{ category: string; n: number }[] | null> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return null;
  return withinMs(memo(env, 'turso:cats', 1800, async () => {
    const rows = await tursoQuery(env, 'SELECT category, COUNT(*) FROM products GROUP BY category');
    if (!rows) throw new Error('turso cats unavailable');
    return rows.map((r) => ({ category: String(r[0] ?? 'other'), n: Number(r[1]) || 0 }));
  }).catch(() => null), 1500, null);
}

// ---------------- Turso catalog reads (Phase ب cutover, flag-gated, 2026-12-02) ----------------
// Heavy catalog (identity + current offers) from Turso; hot fields (heat/low/med30/drop/votes)
// stay on D1 and are merged by enrichHot(). Mode from D1 settings key 'turso_read': off (default)
// | shadow | on — toggled by one settings UPDATE (instant rollback), memoised 60 s. Since the
// full-move order (2026-12-04) a settings READ FAILURE (e.g. D1 read-quota outage) means 'on':
// the catalog keeps serving from Turso instead of dying with D1. An explicit settings value
// (off/shadow/on) is still honoured whenever D1 can be read; rollback = settings 'off' + redeploy.
// Every call is raced at 1000 ms and best-effort: any failure -> caller falls back to the D1 path.
export type TursoReadMode = 'off' | 'shadow' | 'on';
export async function tursoReadMode(env: Env): Promise<TursoReadMode> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return 'off';
  if ((env.DB_PRIMARY ?? '').toLowerCase() === 'turso') return 'on'; // full-move: Turso is the primary DB
  // 2026-12-17: D1 serving (strict budget) -> catalog reads stay on D1; the D1 settings row turso_read=on from the
  // Turso era must not send every search/product/meta read to a quota-blocked (or, after Jan 1, stale) Turso copy.
  if ((env.DB_PRIMARY ?? '').toLowerCase() === 'd1') return 'off';
  const v = await withinMs(memo(env, 'turso:read-mode', 60, async () => {
    const r = await env.DB.prepare("SELECT value FROM settings WHERE key='turso_read'").first<{ value: string }>();
    return r?.value ?? 'off';
  }).catch(() => 'on'), 300, 'on');
  return v === 'on' || v === 'shadow' ? v : 'off';
}

type TArg = { type: string; value?: unknown };
const targ = (v: unknown): TArg =>
  v === null || v === undefined ? { type: 'null' }
    : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v })
      : { type: 'text', value: String(v) };

async function tursoQueryArgs(env: Env, sql: string, args: unknown[], timeoutMs = 1200): Promise<unknown[][] | null> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return null;
  try {
    const r = await fetch(`${env.TURSO_DB_URL}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURSO_DB_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args: args.map(targ) } }, { type: 'close' }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { results?: { type?: string; response?: { result?: { rows?: { value: unknown }[][] } } }[] };
    if (j.results?.[0]?.type === 'error') return null;
    const rows = j.results?.[0]?.response?.result?.rows;
    return rows ? rows.map((row) => row.map((c) => c.value)) : null;
  } catch { return null; }
}

// ---------------- Turso write mirror (full-move, 2026-12-04) ----------------
// The hunter mirrors its batches to Turso directly (safqa-hunter turso.ts). Edge-originated
// writes (user URL submissions, page fetches, Neon replay) go through upsertOffer -> D1 only,
// so without this mirror a product added at the edge would be invisible to Turso reads until
// the next backfill. Same delta-guarded split-write as the hunter: unchanged = 0 rows written.
// Best-effort: a Turso failure never fails the D1 write.
export interface TursoMirrorOffer { store: string; url: string; price: number; listPrice: number | null; inStock: boolean }
export interface TursoMirrorProduct { id: string; mkey: string; title: string; titleAr: string | null; brand: string | null; category: string | null; image: string | null; gtin: string | null; cond: string | null; firstSeen: string; updatedAt: string }

/** Pure builder (unit-tested): pipeline statements mirroring one product + its offers. */
export function buildTursoMirrorStmts(p: TursoMirrorProduct, offers: TursoMirrorOffer[]): { sql: string; args: unknown[] }[] {
  const stmts: { sql: string; args: unknown[] }[] = [{
    sql: 'INSERT INTO products (id,mkey,title,title_ar,brand,category,image,gtin,cond,first_seen,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, title_ar=excluded.title_ar, brand=excluded.brand, category=excluded.category, image=excluded.image, updated_at=excluded.updated_at WHERE products.title IS NOT excluded.title OR products.title_ar IS NOT excluded.title_ar OR products.category IS NOT excluded.category OR products.image IS NOT excluded.image',
    args: [p.id, p.mkey, p.title.slice(0, 200), p.titleAr?.slice(0, 200) ?? null, p.brand, p.category, p.image, p.gtin, p.cond, p.firstSeen, p.updatedAt],
  }];
  for (const o of offers) {
    const lp = o.listPrice && o.listPrice > o.price ? o.listPrice : null;
    const stock = o.inStock ? 1 : 0;
    // Duplicate-link guard (2026-12-05): never insert a URL another product already owns
    // (title-derived ids vary across crawls; the URL is the listing's true identity).
    stmts.push({ sql: 'INSERT INTO offers (product_id,store,url,price,list_price,in_stock,updated_at) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM offers WHERE url=? AND product_id<>?) ON CONFLICT(product_id,url) DO NOTHING', args: [p.id, o.store, o.url, o.price, lp, stock, p.updatedAt, o.url, p.id] });
    stmts.push({ sql: 'UPDATE offers SET price=?, list_price=?, updated_at=? WHERE product_id=? AND url=? AND (price IS NOT ? OR list_price IS NOT ?)', args: [o.price, lp, p.updatedAt, p.id, o.url, o.price, lp] });
    stmts.push({ sql: 'UPDATE offers SET in_stock=?, updated_at=? WHERE product_id=? AND url=? AND in_stock IS NOT ?', args: [stock, p.updatedAt, p.id, o.url, stock] });
  }
  return stmts;
}

export async function mirrorProductToTurso(env: Env, p: TursoMirrorProduct, offers: TursoMirrorOffer[]): Promise<void> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN || !offers.length) return;
  try {
    const requests = buildTursoMirrorStmts(p, offers).map((s) => ({ type: 'execute', stmt: { sql: s.sql, args: s.args.map(targ) } }));
    await fetch(`${env.TURSO_DB_URL}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURSO_DB_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
      signal: AbortSignal.timeout(1500),
    });
  } catch { /* best-effort: D1 remains the backup copy; backfill heals any miss */ }
}

export interface TursoSearchOpts { q: string; store: string | null; cat: string | null; min: number; max: number; cond: string | null; inStock: boolean; limit: number }
/** Pure SQL builder (unit-tested): cheapest offers first; JS dedupes per product. */
export function buildTursoSearchSql(o: TursoSearchOpts): { sql: string; args: unknown[] } {
  const filt: string[] = ['o.price < 1000000']; const args: unknown[] = [];
  if (o.store) { filt.push('o.store=?'); args.push(o.store); }
  if (o.cat) { filt.push('p.category=?'); args.push(o.cat); }
  if (o.min) { filt.push('o.price>=?'); args.push(o.min); }
  if (o.max) { filt.push('o.price<=?'); args.push(o.max); }
  if (o.cond) { filt.push('p.cond=?'); args.push(o.cond); }
  if (o.inStock) filt.push('o.in_stock=1');
  const tokens = o.q.split(' ').map((w) => w.trim()).filter((w) => w.length >= 2).slice(0, 6);
  // FTS5 (2026-12-04): LIKE '%tok%' over 45k titles took 2-6 s; the products_fts
  // index (kept in sync by triggers) answers in ms. Prefix phrases approximate
  // the old substring behaviour; the LIKE pool path remains the fallback.
  if (tokens.length) {
    // LIMIT inside the FTS subquery caps the matched-product set before the offers
    // join: without it, common tokens ('pro' = 46k rows_read measured 2026-12-06)
    // join+sort every match. 1200 ids ≈ 9.5k rows_read worst case, pool unchanged.
    filt.push('p.id IN (SELECT id FROM products_fts WHERE products_fts MATCH ? LIMIT 1200)');
    args.push(tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' '));
  }
  const sql = `SELECT p.id,p.title,p.title_ar,p.brand,p.category,p.image,p.gtin,p.cond,p.first_seen,p.updated_at,o.store,o.url,o.price,o.list_price,o.in_stock,o.updated_at,(SELECT COUNT(*) FROM offers x WHERE x.product_id=p.id) FROM products p JOIN offers o ON o.product_id=p.id WHERE ${filt.join(' AND ')} ORDER BY o.price ASC LIMIT 400`;
  return { sql, args };
}

/** Shape raw Turso join rows into D1 CARD_COLS-shaped rows (hot fields null until enrichHot). Pure. */
export function shapeTursoRows(raw: unknown[][]): Row[] {
  const byId = new Map<string, Row>();
  for (const r of raw) {
    const id = String(r[0]);
    if (byId.has(id)) continue; // price ASC order: first = cheapest offer
    byId.set(id, {
      id, title: r[1], title_ar: r[2], brand: r[3], category: r[4], image: r[5], gtin: r[6], cond: r[7],
      first_seen: r[8], updated_at: r[9], store: r[10], url: r[11], price: Number(r[12]), list_price: r[13] == null ? null : Number(r[13]),
      in_stock: Number(r[14]) || 0, checked_at: r[15], n_offers: Number(r[16]) || 1,
      low: null, med30: null, drop_pct: null, drop_at: null, heat: 0, hot: 0, cold: 0,
    });
  }
  return [...byId.values()];
}

export async function tursoSearchRows(env: Env, o: TursoSearchOpts, budgetMs = 3000): Promise<Row[] | null> {
  const { sql, args } = buildTursoSearchSql(o);
  const raw = await withinMs(tursoQueryArgs(env, sql, args, budgetMs + 200), budgetMs, null);
  return raw ? shapeTursoRows(raw) : null;
}

// ---------------- Turso split-table card pools (read-economy fix, 2026-12-06) ----------------
// The catalog VIEW evaluates 3 correlated subqueries (best-offer pick, COUNT offers,
// EXISTS in_stock) for EVERY product row a query scans. Queries whose filters cannot
// ride an offers index through the view (brand=?, list_price > price*x, LIKE over
// titles, GROUP BY store) therefore bill ~4 rows_read per catalog product
// (~220k rows per call at 55k products — measured via wbudget read:api 46.5M rows in
// ~7 h on 2026-12-06). These helpers run the same card pools directly on the split
// products/offers tables: filters ride products/offers indexes (migration 0020 adds
// (category,heat), (brand,heat), (category,brand,heat)), the only per-row subquery
// left is the n_offers COUNT over idx_offers_product for rows actually returned.
// Same column order as buildTursoSearchSql so shapeTursoRows applies unchanged.
export interface TursoCardsOpts {
  category?: string | null; brand?: string | null; store?: string | null;
  min?: number; max?: number; cond?: string | null; inStock?: boolean;
  excludeId?: string | null; ids?: string[]; discMin?: number;
  withHist?: boolean; limit?: number;
}
/** Pure SQL builder (unit-tested): heat-ordered card pool on split tables. */
export function buildTursoCardsSql(o: TursoCardsOpts): { sql: string; args: unknown[] } {
  const filt: string[] = ['o.price < 1000000']; const args: unknown[] = [];
  if (o.category) { filt.push('p.category=?'); args.push(o.category); }
  if (o.brand !== undefined) { filt.push('p.brand IS ?'); args.push(o.brand); }
  if (o.store) { filt.push('o.store=?'); args.push(o.store); }
  if (o.min) { filt.push('o.price>=?'); args.push(o.min); }
  if (o.max) { filt.push('o.price<=?'); args.push(o.max); }
  if (o.cond) { filt.push('p.cond=?'); args.push(o.cond); }
  if (o.inStock) filt.push('o.in_stock=1');
  if (o.excludeId) { filt.push('p.id<>?'); args.push(o.excludeId); }
  if (o.discMin) { filt.push('o.list_price > o.price * ?'); args.push(o.discMin); }
  if (o.ids?.length) { filt.push(`p.id IN (${o.ids.map(() => '?').join(',')})`); args.push(...o.ids); }
  const limit = Math.min(Math.max(o.limit ?? 120, 1), 1000);
  // Heat-driven pools must scan products in heat order and stop at LIMIT: with a
  // plain JOIN the planner instead scans ALL offers via idx_offers_price and sorts
  // (~58k rows per call — EXPLAIN-verified 2026-12-06; store pools too: noon
  // heat-ordered = 43k rows vs 1.6k heat-driven, measured). CROSS JOIN pins
  // products as the outer loop (heat/category/brand indexes). Id pools stay
  // PK-driven JOIN, where the planner already picks the right index.
  const join = !o.ids?.length ? 'CROSS JOIN' : 'JOIN';
  const sql = `SELECT p.id,p.title,p.title_ar,p.brand,p.category,p.image,p.gtin,p.cond,p.first_seen,p.updated_at,o.store,o.url,o.price,o.list_price,o.in_stock,o.updated_at,(SELECT COUNT(*) FROM offers x WHERE x.product_id=p.id)${o.withHist ? ',o.hist' : ''} FROM products p ${join} offers o ON o.product_id=p.id WHERE ${filt.join(' AND ')} ORDER BY p.heat DESC, o.price ASC LIMIT ${limit}`;
  return { sql, args };
}

export async function tursoCardsRaw(env: Env, o: TursoCardsOpts, budgetMs = 2500): Promise<unknown[][] | null> {
  const { sql, args } = buildTursoCardsSql(o);
  return withinMs(tursoQueryArgs(env, sql, args, budgetMs + 200), budgetMs, null);
}

export async function tursoCards(env: Env, o: TursoCardsOpts, budgetMs = 2500): Promise<Row[] | null> {
  const raw = await tursoCardsRaw(env, o, budgetMs);
  return raw ? shapeTursoRows(raw) : null;
}

/** Pure SQL builder (unit-tested): LIKE fallback ids on the products table only —
 *  one 55k-row scan with NO per-row subqueries, vs ~220k rows through the VIEW. */
export function buildTursoLikeIdsSql(words: string[], o: { cat?: string | null; cond?: string | null }): { sql: string; args: unknown[] } {
  const filt: string[] = []; const args: unknown[] = [];
  for (const w of words) { filt.push('(p.title LIKE ? OR p.title_ar LIKE ?)'); args.push(`%${w}%`, `%${w}%`); }
  if (o.cat) { filt.push('p.category=?'); args.push(o.cat); }
  if (o.cond) { filt.push('p.cond=?'); args.push(o.cond); }
  const sql = `SELECT p.id FROM products p WHERE ${filt.join(' AND ')} ORDER BY p.heat DESC LIMIT 400`;
  return { sql, args };
}

/** Text-search LIKE fallback on split tables (2026-12-06): ids by title LIKE, then
 *  card rows for those ids with the offer-side filters applied. Null on any failure
 *  (caller falls back to the VIEW path exactly as before). */
export async function tursoLikeSearch(env: Env, words: string[], o: { cat: string | null; store: string | null; min: number; max: number; cond: string | null; inStock: boolean }, budgetMs = 3000): Promise<Row[] | null> {
  const { sql, args } = buildTursoLikeIdsSql(words, o);
  const idRows = await withinMs(tursoQueryArgs(env, sql, args, budgetMs + 200), budgetMs, null);
  if (!idRows) return null;
  const ids = idRows.map((r) => String(r[0])).filter(Boolean);
  if (!ids.length) return [];
  return tursoCards(env, { ids, store: o.store, min: o.min, max: o.max, inStock: o.inStock, limit: 1000 }, budgetMs);
}

/** Synthesize a D1-catalog-shaped row from Turso product + offers (offers JSON, single-point history). Pure. */
export function shapeTursoProductRow(p: unknown[], offers: unknown[][]): Row | null {
  if (!p?.length || !offers.length) return null;
  const offs = offers.map((o) => {
    const at = String(o[6] ?? p[10] ?? '');
    const mins = Math.floor((Date.parse(at) || Date.now()) / 60000);
    return { s: String(o[1]), u: String(o[2]), p: Number(o[3]), l: o[4] == null ? null : Number(o[4]), k: Number(o[5]) ? 1 : 0, t: at, src: 'crawl', h: [[mins, Number(o[3])]] as [number, number][] };
  }).sort((a, b) => a.p - b.p);
  const best = offs.find((o) => o.k) ?? offs[0]!;
  return {
    id: p[0], mkey: p[1], title: p[2], title_ar: p[3], brand: p[4], category: p[5], image: p[6], gtin: p[7], cond: p[8],
    first_seen: p[9], updated_at: p[10], price: best.p, list_price: best.l, store: best.s, url: best.u,
    n_offers: offs.length, in_stock: offs.some((o) => o.k) ? 1 : 0, offers: JSON.stringify(offs),
    low: best.p, med30: null, drop_pct: null, drop_at: null, heat: 0, hot: 0, cold: 0, views: 0, specs: null,
    checked_at: offs.map((o) => o.t).sort().at(-1) ?? p[10],
  };
}

export async function tursoProductRow(env: Env, id: string): Promise<Row | null> {
  const [p, offers] = await Promise.all([
    withinMs(tursoQueryArgs(env, 'SELECT id,mkey,title,title_ar,brand,category,image,gtin,cond,first_seen,updated_at FROM products WHERE id=?', [id]), 2500, null),
    withinMs(tursoQueryArgs(env, 'SELECT product_id,store,url,price,list_price,in_stock,updated_at FROM offers WHERE product_id=?', [id]), 2500, null),
  ]);
  if (!p?.length || !offers) return null;
  return shapeTursoProductRow(p[0]!, offers);
}

/** Merge D1 hot fields (heat/low/med30/drop/votes/checked_at) into Turso-shaped rows. Best-effort. */
export async function enrichHot(env: Env, rows: Row[]): Promise<Row[]> {
  if (!rows.length) return rows;
  try {
    const ids = rows.map((r) => String(r.id));
    // Turso-primary: hot fields live on the products table — reading them via the
    // catalog VIEW re-runs its per-row JSON subqueries for every id (seconds).
    const table = isTursoPrimary(env) ? 'products' : 'catalog';
    const hot: Row[] = (await env.DB.prepare(`SELECT id,heat,low,med30,drop_pct,drop_at,hot,cold,checked_at FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<Row>()).results ?? [];
    const byId = new Map<string, Row>(hot.map((h: Row) => [String(h.id), h]));
    for (const r of rows) {
      const h = byId.get(String(r.id));
      if (h) { r.heat = h.heat; r.low = h.low; r.med30 = h.med30; r.drop_pct = h.drop_pct; r.drop_at = h.drop_at; r.hot = h.hot; r.cold = h.cold; r.checked_at = h.checked_at ?? r.checked_at; }
    }
  } catch { /* D1 unavailable (quota): serve Turso-only rows */ }
  return rows;
}
