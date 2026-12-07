// Regression tests — whole-site sweep (2026-12-07): the /status crash class
// (`toLocaleString`/dereference on a missing value) existed across v5 pages.
// A product with `bestOffer: null` (schema-nullable, server returns it when a
// product has no offers) must never crash a list or the product page.
import { describe, expect, it } from 'vitest';
import { hasBestOffer, normalizeV5Product } from './v5-guards';
import type { V5Card, V5Product } from './v5';

const store = { slug: 'kimo', nameAr: 'كيمو', nameEn: 'Kimo', domain: 'kimostore.net' };
const goodCard = { id: 'p1', titleAr: 'x', titleEn: 'x', bestOffer: { store, url: 'https://x', priceEgp: 100, listPriceEgp: null, inStock: true, checkedAt: '2026-12-07T00:00:00Z', source: 'feed', userReported: false, points: 0 } } as unknown as V5Card;

describe('hasBestOffer()', () => {
  it('false for null / undefined / missing bestOffer', () => {
    expect(hasBestOffer(null)).toBe(false);
    expect(hasBestOffer(undefined)).toBe(false);
    expect(hasBestOffer({ id: 'p1' } as unknown as V5Card)).toBe(false);
    expect(hasBestOffer({ ...goodCard, bestOffer: null })).toBe(false);
  });
  it('false for a non-numeric price or a missing store', () => {
    expect(hasBestOffer({ ...goodCard, bestOffer: { ...goodCard.bestOffer!, priceEgp: undefined } as never })).toBe(false);
    expect(hasBestOffer({ ...goodCard, bestOffer: { ...goodCard.bestOffer!, priceEgp: NaN } as never })).toBe(false);
    expect(hasBestOffer({ ...goodCard, bestOffer: { ...goodCard.bestOffer!, store: undefined } as never })).toBe(false);
  });
  it('true for a complete best offer', () => {
    expect(hasBestOffer(goodCard)).toBe(true);
  });
});

describe('normalizeV5Product()', () => {
  const base = { id: 'p1', titleAr: 'x', titleEn: 'x', bestOffer: null, specs: {} } as unknown as V5Product;
  it('defaults every list the page maps over to []', () => {
    const n = normalizeV5Product(base);
    expect(n.offers).toEqual([]);
    expect(n.history).toEqual([]);
    expect(n.series).toEqual([]);
    expect(n.similar).toEqual([]);
  });
  it('defaults votes to 0/0 and keeps a null prediction null', () => {
    const n = normalizeV5Product(base);
    expect(n.votes).toEqual({ hot: 0, cold: 0 });
    expect(n.prediction).toBeNull();
  });
  it('drops similar entries without an id', () => {
    const n = normalizeV5Product({ ...base, similar: [goodCard, null, { id: 5 }] as never });
    expect(n.similar).toHaveLength(1);
  });
  it('passes a complete payload through unchanged', () => {
    const full = { ...base, bestOffer: goodCard.bestOffer, offers: [goodCard.bestOffer], history: [{ at: '2026-12-07T00:00:00Z', price: 100, store: 'kimo' }], series: [{ at: '2026-12-07T00:00:00Z', price: 100 }], similar: [goodCard], votes: { hot: 3, cold: 1 }, prediction: { verdict: 'buy', confidence: 0.8, reasonAr: 'r', reasonEn: 'r' } } as unknown as V5Product;
    const n = normalizeV5Product(full);
    expect(n.offers).toHaveLength(1);
    expect(n.votes).toEqual({ hot: 3, cold: 1 });
    expect(n.prediction?.verdict).toBe('buy');
  });
});
