// Summary counters for meta() (2026-12-03, D1 read-quota fix): the old meta() recomputed
// COUNT(*)+SUM(n_offers) and GROUP BY store over the whole catalog on every memo expiry
// (~38k row-reads per recompute, measured by d1QueriesAdaptiveGroups 2026-12-03). This table
// keeps the same numbers as ~40 rows, updated by delta on every catalog write and reconciled
// hourly from one scan. meta() reads the counters when seeded; until the table exists and is
// seeded (migration 0017 + seed), every function here no-ops/falls back to the old scan path —
// deploying this code before the migration changes nothing.
import { sget, sput } from '../infra/state';
import { isTursoPrimary } from '../infra/tursodb';
import type { Env } from '../util';

// biome-ignore lint/suspicious/noExplicitAny: D1 rows.
type Row = Record<string, any>;

export interface Counters {
  products: number;
  offers: number;
  stores: Map<string, number>;
  cats: Map<string, number>;
  seededAt: string;
  source: string;
}

const UPSERT = 'INSERT INTO catalog_counters (key, n) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET n = n + excluded.n';
const SET = 'INSERT INTO catalog_counters (key, n) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET n = excluded.n';

/** Read all counters (~40 rows). Null when the table is missing, empty, or not seeded yet. */
export async function readCounters(env: Env): Promise<Counters | null> {
  try {
    const rows = (await env.DB.prepare('SELECT key, n FROM catalog_counters').all<Row>()).results;
    const byKey = new Map(rows.map((r) => [String(r.key), Number(r.n) || 0]));
    const seededAt = byKey.get('seeded_at');
    if (!seededAt) return null;
    // Audit 2026-12-03 (C-1): a seed older than 24 h with no reconcile since is not live
    // truth — fall back to the memo scan instead of serving stale counters forever.
    if (Date.now() - seededAt * 1000 > 24 * 3600_000) return null;
    const stores = new Map<string, number>(); const cats = new Map<string, number>();
    for (const [k, n] of byKey) {
      if (k.startsWith('store:')) stores.set(k.slice(6), n);
      else if (k.startsWith('cat:')) cats.set(k.slice(4), n);
    }
    return {
      products: byKey.get('products') ?? 0,
      offers: byKey.get('offers') ?? 0,
      stores, cats,
      seededAt: new Date(seededAt * 1000).toISOString(),
      source: byKey.get('seeded_src') === 2 ? 'turso' : 'd1-scan',
    };
  } catch { return null; }
}

/** Apply signed deltas (best-effort: a missing table or quota error must never fail a catalog write). */
export async function bump(env: Env, deltas: [string, number][]): Promise<void> {
  const live = deltas.filter(([, d]) => d !== 0);
  if (!live.length) return;
  try { await env.DB.batch(live.map(([k, d]) => env.DB.prepare(UPSERT).bind(k, d))); } catch { /* reconcile fixes drift */ }
}

/** Deltas for a brand-new catalog row (upsertOffer create path: n_offers = 1). Pure.
 *  Audit 2026-12-03 (B-05a): categorize() returns null when no rule matches; the key must
 *  be `cat:other` (as reconcile/seed write it), never `cat:null` — the null key was an
 *  orphan that meta() could not display and nothing ever deleted. */
export function deltasForCreate(store: string, category: string | null): [string, number][] {
  return [['products', 1], ['offers', 1], [`store:${store}`, 1], [`cat:${category || 'other'}`, 1]];
}

/** Deltas for saveOffers() rewriting an existing row: offer-count change + best-store move. Pure. */
export function deltasForSave(old: { n_offers?: unknown; store?: unknown }, newOffers: number, newStore: string): [string, number][] {
  const out: [string, number][] = [];
  const dOffers = newOffers - (Number(old.n_offers) || 0);
  if (dOffers) out.push(['offers', dOffers]);
  const oldStore = String(old.store ?? '');
  if (oldStore && oldStore !== newStore) out.push([`store:${oldStore}`, -1], [`store:${newStore}`, 1]);
  return out;
}

/** Write absolute counter values + seed flag (source: 1 = exact D1 scan, 2 = Turso bootstrap). */
export async function seedCounters(env: Env, v: { products: number; offers: number; stores: [string, number][]; cats: [string, number][] }, source: 1 | 2): Promise<void> {
  // Audit 2026-12-03 (B-05b): absolute seeding must first wipe the table — otherwise
  // store/cat keys that vanished from the catalog (e.g. after merge-repair) keep their
  // stale counts forever, since SET only overwrites keys present in the new scan.
  const stmts = [
    env.DB.prepare('DELETE FROM catalog_counters'),
    env.DB.prepare(SET).bind('products', v.products),
    env.DB.prepare(SET).bind('offers', v.offers),
    ...v.stores.map(([s, n]) => env.DB.prepare(SET).bind(`store:${s}`, n)),
    ...v.cats.map(([c, n]) => env.DB.prepare(SET).bind(`cat:${c}`, n)),
    env.DB.prepare(SET).bind('seeded_at', Math.floor(Date.now() / 1000)),
    env.DB.prepare(SET).bind('seeded_src', source),
  ];
  await env.DB.batch(stmts);
}

/**
 * Periodic reconciliation: one exact scan (the same queries meta() used to run per memo expiry)
 * overwrites the counters, correcting any delta drift. Gated to once per 6 h via kstate
 * (measured 2026-12-03: the three scans ≈ 55k row-reads, so 6-hourly ≈ 220k/day ≈ 4.4% of the
 * 5M free quota; hourly would be ~1.3M/day). Also serves as the exact self-seed when counters
 * were never seeded. Returns true when it ran.
 */
export async function reconcileCounters(env: Env, force = false): Promise<boolean> {
  try {
    if (!force) {
      const last = Number((await sget(env, 'counters:reconcileAt')) ?? 0);
      if (last && Date.now() - last < 6 * 3600_000) return false;
    }
    // Turso-primary (2026-12-06 read-economy fix): reconcile on the split tables.
    // The catalog VIEW version evaluates its per-row subqueries for all ~55k
    // products (~220k+ rows_read per reconcile, wbudget read:counters); the split
    // scans bill ~171k covering-index rows and match meta()'s Turso semantics
    // (store = COUNT(DISTINCT product_id) per store). Source 2 = Turso bootstrap.
    if (isTursoPrimary(env)) {
      const [tot, byStore, byCat] = await Promise.all([
        env.DB.prepare('SELECT (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM offers) AS offers').first<{ products: number; offers: number }>(),
        env.DB.prepare('SELECT store, COUNT(DISTINCT product_id) AS n FROM offers GROUP BY store').all<Row>(),
        env.DB.prepare('SELECT category, COUNT(*) AS n FROM products GROUP BY category').all<Row>(),
      ]);
      await seedCounters(env, {
        products: tot?.products ?? 0, offers: tot?.offers ?? 0,
        stores: byStore.results.map((r) => [String(r.store), Number(r.n)] as [string, number]),
        cats: byCat.results.map((r) => [String(r.category ?? 'other'), Number(r.n)] as [string, number]),
      }, 2);
      await sput(env, 'counters:reconcileAt', String(Date.now()));
      return true;
    }
    // Collapse 3 separate full catalog scans into 1 single GROUP BY scan (3x fewer D1 reads).
    const grouped = (await env.DB.prepare("SELECT store, COALESCE(category,'other') AS category, COUNT(*) AS n, COALESCE(SUM(n_offers),0) AS offers FROM catalog GROUP BY store, COALESCE(category,'other')").all<Row>()).results;
    let products = 0;
    let offers = 0;
    const storeMap = new Map<string, number>();
    const catMap = new Map<string, number>();
    for (const r of grouped) {
      const n = Number(r.n ?? 0);
      const o = Number(r.offers ?? 0);
      const s = String(r.store ?? '');
      const c = String(r.category ?? 'other');
      products += n;
      offers += o;
      if (s) storeMap.set(s, (storeMap.get(s) ?? 0) + n);
      catMap.set(c, (catMap.get(c) ?? 0) + n);
    }
    await seedCounters(env, {
      products, offers,
      stores: [...storeMap.entries()],
      cats: [...catMap.entries()],
    }, 1);
    await sput(env, 'counters:reconcileAt', String(Date.now()));
    return true;
  } catch { return false; }
}
