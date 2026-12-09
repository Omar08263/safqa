// Unit tests for the homepage real-deals snapshot (2026-12-06): real-discount math,
// eligibility (med30 reference required — no invented discounts), store-diverse pick,
// and the bounded builder against a fake DB/KV (no Turso, no D1).
import { describe, expect, it } from 'vitest';
import { buildHomeDeals, eligibleBest, getHomeDeals, pickBest, realDiscountPct, saneCard, type HomeCard } from './home-deals';
import { toCard } from './api';

const card = (over: Record<string, unknown> = {}): HomeCard => toCard({
  id: 'p00000000000000000001', title: 'T', title_ar: 'منتج', brand: 'B', category: 'phones', image: 'https://x/y.jpg',
  gtin: null, cond: 'new', price: 800, list_price: 1000, store: 'noon', url: 'https://noon.com/x', n_offers: 1,
  in_stock: 1, low: 800, med30: 1000, drop_pct: null, drop_at: null, heat: 10, hot: 0, cold: 0,
  first_seen: '2026-12-01T00:00:00Z', updated_at: '2026-12-06T00:00:00Z', checked_at: '2026-12-06T00:00:00Z', ...over,
});

describe('realDiscountPct', () => {
  it('computes a real discount vs list price', () => {
    expect(realDiscountPct(800, 1000)).toBe(20);
    expect(realDiscountPct(999, 1000)).toBe(0.1);
  });
  it('returns null without an honest reference', () => {
    expect(realDiscountPct(800, null)).toBeNull();
    expect(realDiscountPct(800, 800)).toBeNull();
    expect(realDiscountPct(900, 800)).toBeNull();
    expect(realDiscountPct(null, 1000)).toBeNull();
    expect(realDiscountPct(0, 1000)).toBeNull();
  });
});

describe('eligibleBest (no reference -> no discount section)', () => {
  it('accepts a proven deal (discount >=10%, price <= med30, in stock)', () => {
    expect(eligibleBest(card())).toBe(true);
  });
  it('rejects when med30 is missing (no reference data)', () => {
    expect(eligibleBest(card({ med30: null }))).toBe(false);
  });
  it('rejects when price is above its own 30-day median (pumped list price)', () => {
    expect(eligibleBest(card({ med30: 700 }))).toBe(false);
  });
  it('rejects tiny discounts, out-of-stock, and insane prices', () => {
    expect(eligibleBest(card({ price: 950 }))).toBe(false); // 5% only
    expect(eligibleBest(card({ in_stock: 0 }))).toBe(false);
    expect(eligibleBest(card({ price: 1_010_000, list_price: 2_000_000, med30: 2_000_000 }))).toBe(false);
    expect(eligibleBest(card({ price: 10, list_price: 100, med30: 100 }))).toBe(false); // below MIN_PRICE
  });
});

describe('pickBest', () => {
  it('sorts by real discount desc and caps per store', () => {
    const a = card({ id: 'p0000000000000000000a', price: 500, list_price: 1000, store: 'noon' }); // 50%
    const b = card({ id: 'p0000000000000000000b', price: 600, list_price: 1000, store: 'noon' }); // 40%
    const c = card({ id: 'p0000000000000000000c', price: 700, list_price: 1000, store: 'noon' }); // 30%
    const d = card({ id: 'p0000000000000000000d', price: 800, list_price: 1000, store: 'kimo' }); // 20%
    const picked = pickBest([d, c, b, a], 3, 2);
    expect(picked.map((x) => x.id)).toEqual([a.id, b.id, d.id]); // c skipped: noon cap=2
  });
});

describe('saneCard', () => {
  it('requires in-stock sane price', () => {
    expect(saneCard(card())).toBe(true);
    expect(saneCard(card({ in_stock: 0 }))).toBe(false);
    expect(saneCard(card({ price: 5 }))).toBe(false);
  });
});

// ---- builder against a fake DB/KV ----
function fakeEnv() {
  const kv = new Map<string, string>();
  const catalogRows: Record<string, Record<string, unknown>> = {};
  const mk = (id: string, over: Record<string, unknown> = {}) => ({
    id, title: 'T', title_ar: 'منتج', brand: 'B', category: 'phones', image: 'https://x/y.jpg', gtin: null, cond: 'new',
    price: 800, list_price: 1000, store: 'noon', url: 'https://noon.com/x', n_offers: 1, in_stock: 1, low: 800, med30: 1000,
    drop_pct: null, drop_at: null, heat: 10, hot: 0, cold: 0, first_seen: '2026-12-05T00:00:00Z',
    updated_at: '2026-12-06T00:00:00Z', checked_at: '2026-12-06T00:00:00Z', ...over,
  });
  catalogRows['p00000000000000000001'] = mk('p00000000000000000001'); // eligible 20%
  catalogRows['p00000000000000000002'] = mk('p00000000000000000002', { price: 500, med30: 1000 }); // eligible 50%
  catalogRows['p00000000000000000003'] = mk('p00000000000000000003', { med30: null }); // no reference -> excluded from best
  const queries: string[] = [];
  const DB = {
    prepare(sql: string) {
      queries.push(sql);
      return {
        bind(...args: unknown[]) { (this as { args?: unknown[] }).args = args; return this; },
        async all() {
          if (sql.includes('FROM offers INDEXED BY')) return { results: [{ product_id: 'p00000000000000000002' }, { product_id: 'p00000000000000000001' }, { product_id: 'p00000000000000000003' }] };
          if (sql.includes('FROM drops')) return { results: [{ product_id: 'p00000000000000000001', store: 'noon', old: 1000, new: 800, pct: 20, at: new Date(Date.now() - 3_600_000).toISOString() }] };
          if (sql.includes('FROM products ORDER BY first_seen')) return { results: [{ id: 'p00000000000000000003' }, { id: 'p00000000000000000001' }] };
          if (sql.includes('FROM catalog WHERE id IN')) {
            const ids = ((this as { args?: unknown[] }).args ?? []) as string[];
            return { results: ids.map((id) => catalogRows[id]).filter(Boolean) };
          }
          return { results: [] };
        },
        async first() { return null; },
        async run() { return {}; },
      };
    },
  };
  const KV = {
    async get(k: string) { return kv.get(k) ?? null; },
    async put(k: string, v: string) { kv.set(k, v); },
    async delete(k: string) { kv.delete(k); },
  };
  return { env: { DB, KV, DB_PRIMARY: 'turso', TURSO_DB_URL: 'https://example.turso.io', TURSO_DB_TOKEN: 'test-token' } as never, kv, queries };
}

describe('buildHomeDeals (fake DB)', () => {
  it('builds best/drops/newest from real rows and writes KV', async () => {
    const { env, kv, queries } = fakeEnv();
    const out = await buildHomeDeals(env);
    expect(out.best.map((c) => c.id)).toEqual(['p00000000000000000002', 'p00000000000000000001']); // 50% before 20%; no-reference excluded
    expect(out.stats.maxDiscountPct).toBe(50);
    expect(out.stats.eligible).toBe(2);
    expect(out.drops).toHaveLength(1);
    expect(out.drops[0]!.drop).toMatchObject({ old: 1000, new: 800, pct: 20 });
    expect(out.newest.map((c) => c.id)).toEqual(['p00000000000000000003', 'p00000000000000000001']);
    expect(kv.has('home:deals:v1')).toBe(true);
    // bounded queries only: every SELECT carries a LIMIT or an IN-list
    for (const q of queries) expect(q).toMatch(/LIMIT|IN \(/);
  });

  it('getHomeDeals serves the fresh KV snapshot without rebuilding', async () => {
    const { env, queries } = fakeEnv();
    await buildHomeDeals(env);
    const n = queries.length;
    const again = await getHomeDeals(env);
    expect(again.best).toHaveLength(2);
    expect(queries.length).toBe(n); // no new DB queries on a fresh snapshot
  });
});
