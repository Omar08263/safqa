import { describe, expect, it } from 'vitest';
import { toCard } from './api';
import { rankDeal, rankTop } from './deal-rank';

const NOW = Date.parse('2026-12-09T01:00:00Z');
const h = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const card = (over: Record<string, unknown> = {}) => toCard({
  id: 'p00000000000000000001', title: 'Galaxy A55 128GB phone', title_ar: 'سامسونج جالاكسي A55', brand: 'Samsung', category: 'phones', image: 'https://x/y.jpg',
  gtin: null, cond: 'new', price: 800, list_price: 1000, store: 'noon', url: 'https://noon.com/x', n_offers: 1, in_stock: 1, low: 800, med30: 800,
  drop_pct: null, drop_at: null, heat: 0, hot: 0, cold: 0, first_seen: h(100), updated_at: h(2), checked_at: h(2), ...over,
});

describe('rankDeal — evidence ladder', () => {
  it('a matching observed drop is proof «drop» with the old price as «was»', () => {
    const r = rankDeal(card(), { store: 'noon', old: 1000, new: 800, pct: 20, at: h(1) }, NOW)!;
    expect(r.proof).toBe('drop');
    expect(r.proofPct).toBe(20);
    expect(r.was).toBe(1000);
  });
  it('a drop at another store or another price does not count', () => {
    expect(rankDeal(card(), { store: 'jumia', old: 1000, new: 800, pct: 20, at: h(1) }, NOW)!.proof).toBe('claimed');
    expect(rankDeal(card(), { store: 'noon', old: 1000, new: 700, pct: 30, at: h(1) }, NOW)!.proof).toBe('claimed');
  });
  it('below its own 30-day median is proof «median»', () => {
    const r = rankDeal(card({ med30: 1000, list_price: null }), undefined, NOW)!;
    expect(r).toMatchObject({ proof: 'median', proofPct: 20, was: 1000 });
  });
  it('store-claimed only ranks below observed evidence and at half weight', () => {
    const claimed = rankDeal(card({ list_price: 2000 }), undefined, NOW)!; // 60% claimed
    const median = rankDeal(card({ med30: 880, list_price: null }), undefined, NOW)!; // ~9% below median
    expect(claimed.proof).toBe('claimed');
    const top = rankTop([card({ id: 'p00000000000000000001', list_price: 2000 }), card({ id: 'p00000000000000000002', med30: 880, list_price: null })], new Map(), 5, 3, NOW);
    expect(top.map((d) => d.proof)).toEqual(['median', 'claimed']);
    expect(median.proofPct).toBeGreaterThan(5);
  });
});

describe('rankDeal — sanity guards', () => {
  it('rejects stale products (no re-read in 72 h — hard gate)', () => {
    expect(rankDeal(card({ med30: 1000, updated_at: h(120), checked_at: h(120) }), undefined, NOW)).toBeNull();
    expect(rankDeal(card({ med30: 1000, updated_at: h(73), checked_at: h(73) }), undefined, NOW)).toBeNull();
  });
  it('fresher beats older at equal evidence', () => {
    const a = rankDeal(card({ med30: 1000, checked_at: h(2) }), undefined, NOW)!;
    const b = rankDeal(card({ med30: 1000, checked_at: h(60), updated_at: h(60) }), undefined, NOW)!;
    expect(a.score).toBeGreaterThan(b.score);
  });
  it('a > 80% observed gap is polluted evidence: ignored, never headlined', () => {
    expect(rankDeal(card({ price: 100, list_price: null }), { store: 'noon', old: 1000, new: 100, pct: 90, at: h(1) }, NOW)).toBeNull();
    expect(rankDeal(card({ price: 100, med30: 1000, list_price: null }), undefined, NOW)).toBeNull();
  });
  it('placeholder medians (≥ 1,000,000) are ignored (RAM 1,010 vs med30 1,010,000)', () => {
    expect(rankDeal(card({ price: 1010, med30: 1_010_000, list_price: null }), undefined, NOW)).toBeNull();
    expect(rankDeal(card({ price: 1010, med30: 1_010_000, list_price: 1300 }), undefined, NOW)!.proof).toBe('claimed');
  });
  it('ignores an inflated «was» price (list ≥ 5× price) without observed evidence', () => {
    expect(rankDeal(card({ price: 88, list_price: 600 }), undefined, NOW)).toBeNull();
  });
  it('rejects out-of-stock, junk prices and brand-only titles', () => {
    expect(rankDeal(card({ in_stock: 0, med30: 1000 }), undefined, NOW)).toBeNull();
    expect(rankDeal(card({ price: 5, med30: 1000 }), undefined, NOW)).toBeNull();
    expect(rankDeal(card({ title: 'Samsung', title_ar: 'Samsung', med30: 1000 }), undefined, NOW)).toBeNull();
  });
  it('caps per store and dedups ids', () => {
    const cs = Array.from({ length: 6 }, (_, i) => card({ id: `p0000000000000000000${i}`, med30: 1000 + i }));
    expect(rankTop([...cs, cs[0]!], new Map(), 12, 3, NOW)).toHaveLength(3);
  });
});
