// Phase ب Turso read cutover (2026-12-02): pure-function tests for the Turso search SQL builder,
// card-row shaping (cheapest-offer dedupe) and product-row synthesis. No network, no D1.
import { describe, expect, it } from 'vitest';
import { buildTursoSearchSql, shapeTursoProductRow, shapeTursoRows } from './shard';

describe('buildTursoSearchSql', () => {
  it('store browse: filters + price ceiling + bound args', () => {
    const { sql, args } = buildTursoSearchSql({ q: '', store: 'amazon-eg', cat: null, min: 0, max: 0, cond: null, inStock: false, limit: 40 });
    expect(sql).toContain('o.store=?');
    expect(sql).toContain('o.price < 1000000');
    expect(sql).toContain('ORDER BY o.price ASC LIMIT 400');
    expect(args).toEqual(['amazon-eg']);
  });
  it('text tokens become one FTS5 MATCH of prefix phrases, capped at 6 tokens', () => {
    const { sql, args } = buildTursoSearchSql({ q: 'iphone 15 pro max ultra mega extra words here', store: null, cat: 'phones', min: 100, max: 9000, cond: 'new', inStock: true, limit: 40 });
    expect(sql).toContain('p.category=?');
    expect(sql).toContain('o.in_stock=1');
    expect(sql).toContain('products_fts MATCH ?');
    expect(args).toContain('"iphone"* "15"* "pro"* "max"* "ultra"* "mega"*');
    expect(args.join(' ')).not.toContain('here');
  });
});

describe('shapeTursoRows', () => {
  const row = (id: string, price: number, store = 'amazon-eg') =>
    [id, 'Title', null, 'Brand', 'phones', 'img', null, 'new', '2026-12-02T00:00:00Z', '2026-12-02T01:00:00Z', store, 'https://x', price, null, 1, '2026-12-02T01:00:00Z', 2];
  it('dedupes per product keeping the cheapest offer (price ASC input)', () => {
    const out = shapeTursoRows([row('p1', 100), row('p1', 150, 'noon'), row('p2', 200)]);
    expect(out).toHaveLength(2);
    expect(out[0]!.price).toBe(100);
    expect(out[0]!.store).toBe('amazon-eg');
    expect(out[0]!.n_offers).toBe(2);
    expect(out[0]!.heat).toBe(0);
    expect(out[0]!.low).toBeNull();
  });
  it('empty input -> empty output', () => {
    expect(shapeTursoRows([])).toEqual([]);
  });
});

describe('shapeTursoProductRow', () => {
  const p = ['p9', 'mk', 'Shoe', null, 'Activ', 'fashion', 'img', null, 'new', '2026-12-02T01:39:13Z', '2026-12-02T02:00:00Z'];
  const offers = [
    ['p9', 'activ', 'https://a', 749, 999, 1, '2026-12-02T02:00:00Z'],
    ['p9', 'btech', 'https://b', 799, null, 0, '2026-12-02T01:00:00Z'],
  ];
  it('synthesizes catalog row: best live offer wins, offers JSON with history points', () => {
    const r = shapeTursoProductRow(p, offers)!;
    expect(r.price).toBe(749);
    expect(r.store).toBe('activ');
    expect(r.n_offers).toBe(2);
    expect(r.in_stock).toBe(1);
    const offs = JSON.parse(r.offers as string);
    expect(offs).toHaveLength(2);
    expect(offs[0].h).toHaveLength(1);
    expect(offs[0].h[0][1]).toBe(749);
  });
  it('no offers -> null (caller falls back to D1)', () => {
    expect(shapeTursoProductRow(p, [])).toBeNull();
  });
});

describe('buildTursoMirrorStmts (full-move write mirror, 2026-12-04)', () => {
  it('product upsert + delta-guarded offer writes; list price only when above price', async () => {
    const { buildTursoMirrorStmts } = await import('./shard');
    const stmts = buildTursoMirrorStmts(
      { id: 'p1', mkey: 't:x', title: 'T', titleAr: null, brand: 'b', category: 'phones', image: null, gtin: null, cond: 'new', firstSeen: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T01:00:00Z' },
      [{ store: 'noon', url: 'https://x', price: 100, listPrice: 150, inStock: true }, { store: 'kimo', url: 'https://y', price: 90, listPrice: 80, inStock: false }],
    );
    expect(stmts).toHaveLength(7); // 1 product + 3 per offer
    expect(stmts[0]!.sql).toContain('ON CONFLICT(id) DO UPDATE');
    expect(stmts[1]!.sql).toContain('ON CONFLICT(product_id,url) DO NOTHING');
    expect(stmts[1]!.args).toContain(150); // list > price kept
    expect(stmts[4]!.args).toContain(null); // list <= price dropped
    expect(stmts[2]!.sql).toContain('price IS NOT ?'); // delta guard: unchanged = 0 writes
  });
  it('offer insert carries the duplicate-link NOT EXISTS guard (2026-12-05)', async () => {
    const { buildTursoMirrorStmts } = await import('./shard');
    const stmts = buildTursoMirrorStmts(
      { id: 'p1', mkey: 't:x', title: 'T', titleAr: null, brand: 'b', category: 'phones', image: null, gtin: null, cond: 'new', firstSeen: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T01:00:00Z' },
      [{ store: 'noon', url: 'https://x', price: 100, listPrice: null, inStock: true }],
    );
    expect(stmts[1]!.sql).toContain('WHERE NOT EXISTS (SELECT 1 FROM offers WHERE url=? AND product_id<>?)');
    expect(stmts[1]!.args.slice(-2)).toEqual(['https://x', 'p1']);
  });
});
