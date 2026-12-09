import { describe, expect, it } from 'vitest';
import { slimCards } from './snapshot';

const card = (id: string, over: Record<string, unknown> = {}, offer: Record<string, unknown> = {}) => ({
  id, titleAr: `منتج ${id}`, titleEn: `Product ${id}`, image: `https://cdn.example/${id}.jpg`, v5: { heat: 9 },
  bestOffer: { priceEgp: 500, inStock: true, title: 'long title', store: { slug: 'noon', nameAr: 'نون', nameEn: 'Noon', domain: 'noon.com', adapterStatus: 'ok', notes: 'x'.repeat(200) }, ...offer },
  ...over,
});

describe('slimCards', () => {
  it('drops out-of-stock, insane prices, missing/dead images and duplicates', () => {
    const out = slimCards([
      card('a'), card('a'), card('b', {}, { inStock: false }), card('c', {}, { priceEgp: 5 }), card('d', {}, { priceEgp: 2_000_000 }),
      card('e', { image: null }), card('f', { image: 'https://www.imediastores.com/wp-content/uploads/2015/05/x.jpg' }), card('g'),
    ]);
    expect(out.map((c) => c.id)).toEqual(['a', 'g']);
  });
  it('strips server-only fields and long text', () => {
    const [c] = slimCards([card('a')]);
    expect(c.v5).toBeUndefined();
    expect(c.bestOffer.title).toBe('');
    expect(c.bestOffer.store.notes).toBeUndefined();
    expect(c.bestOffer.store.slug).toBe('noon');
  });
  it('honours the cap', () => {
    expect(slimCards(Array.from({ length: 50 }, (_, i) => card(String(i))), 10)).toHaveLength(10);
  });
});
