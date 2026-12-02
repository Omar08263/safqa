// Second write shard (sutoor account, D1 safqa2) read-merge + Turso shadow counts.
// Every shard/Turso call is best-effort: on any failure the site serves main-D1 data exactly as before.
import { memo } from '../infra/state';
import type { Env } from '../util';
import { parseJ } from '../util';
import type { Offer } from './api';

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

export async function shardSearch(env: Env, q: string, store: string | null, limit = 200, budgetMs = 1000): Promise<Row[]> {
  const sp = new URLSearchParams({ q, limit: String(limit) });
  if (store) sp.set('store', store);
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

export function unionOfferLists(a: Offer[], b: Offer[]): Offer[] {
  const byUrl = new Map<string, Offer>();
  for (const o of [...a, ...b]) {
    const prev = byUrl.get(o.u);
    if (!prev || String(o.t) > String(prev.t)) byUrl.set(o.u, o);
  }
  return [...byUrl.values()];
}

export function bestOffer(offers: Offer[]): Offer | null {
  const live = offers.filter((o) => o.k && o.src !== 'user');
  const pool = live.length ? live : offers.filter((o) => o.src !== 'user');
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
async function tursoQuery(env: Env, sql: string): Promise<unknown[][] | null> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return null;
  try {
    const r = await fetch(`${env.TURSO_DB_URL}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURSO_DB_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql } }, { type: 'close' }] }),
      signal: AbortSignal.timeout(1200),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { results?: { response?: { result?: { rows?: { value: unknown }[][] } } }[] };
    const rows = j.results?.[0]?.response?.result?.rows;
    return rows ? rows.map((row) => row.map((c) => c.value)) : null;
  } catch { return null; }
}

export async function tursoCounts(env: Env): Promise<{ products: number; offers: number } | null> {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return null;
  return withinMs(memo(env, 'turso:counts', 900, async () => {
    const rows = await tursoQuery(env, 'SELECT (SELECT COUNT(*) FROM products), (SELECT COUNT(*) FROM offers)');
    if (!rows?.length) return null;
    return { products: Number(rows[0]![0]) || 0, offers: Number(rows[0]![1]) || 0 };
  }).catch(() => null), 300, null);
}
