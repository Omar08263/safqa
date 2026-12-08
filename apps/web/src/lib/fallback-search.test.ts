// Regression test — live case 2026-12-08: /search?store=kimo (no q) timed out
// into fallback(), which served deals.json ignoring the store filter; the stale
// demo snapshot's first card linked /p/ac17a1b6-… (UUID) → «المنتج ده مش موجود».
// Store-filtered search without q must come from the search.json index filtered
// by store (heat desc, paged), or null when the index is absent — never deals.
// Static deals items are additionally restricted to real v5 ids (p + 20 hex).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const UUID = 'ac17a1b6-d620-5f29-bff6-ef9a1f56692a';
const KIMO_HOT = 'p0123456789abcdef0123';
const KIMO_COLD = 'paaaaaaaaaaaaaaaaaaaa';
const OTHER_STORE = 'pbbbbbbbbbbbbbbbbbbbb';
// search.json row: [id,title,titleAr,brand,category,price,listPrice,store,heat,image,inStock,offers,dropPct,cond,url,checkedAt]
const row = (id: string, store: string, heat: number, cat = 'computing') =>
  [id, `Product ${id}`, null, 'Brand', cat, 1000, 1200, store, heat, null, 1, 1, 17, 'new', 'https://example.invalid/x', '2026-12-08T00:00:00Z'];
const SEARCH_INDEX = {
  at: '2026-12-08T00:00:00Z',
  cols: ['id', 'title', 'titleAr', 'brand', 'category', 'price', 'listPrice', 'store', 'heat', 'image', 'inStock', 'offers', 'dropPct', 'cond', 'url', 'checkedAt'],
  rows: [row(UUID, 'kimo', 1000), row(KIMO_COLD, 'kimo', 10), row(OTHER_STORE, 'amazon-eg', 999), row(KIMO_HOT, 'kimo', 90)],
};
const META = { meta: { stores: [{ slug: 'kimo', nameAr: 'كيمو', nameEn: 'Kimo', domain: '' }], categories: [{ slug: 'computing', nameAr: 'كمبيوتر', nameEn: 'Computing' }] }, drops: { items: [] } };
const DEALS = { all: { heat: { items: [{ id: UUID }, { id: KIMO_HOT }], total: 2, more: false } } };

async function loadFallback() {
  vi.resetModules();
  return import('./fallback');
}

describe('fallback() — store-filtered search without q (2026-12-08)', () => {
  const realCaches = (globalThis as any).caches;
  const RealRequest = globalThis.Request;
  let withIndex = true;

  beforeEach(() => {
    withIndex = true;
    (globalThis as any).fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/search.json')) return withIndex ? { ok: true, json: async () => SEARCH_INDEX } : { ok: false, json: async () => ({}) };
      if (url.endsWith('/meta.json')) return { ok: true, json: async () => META };
      if (url.endsWith('/deals.json')) return { ok: true, json: async () => DEALS };
      return { ok: false, json: async () => ({}) };
    });
    delete (globalThis as any).caches;
    (globalThis as any).Request = class { constructor(public input: string) {} };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    (globalThis as any).caches = realCaches;
    globalThis.Request = RealRequest;
    vi.restoreAllMocks();
  });

  it('serves only kimo items from the index, heat desc — no UUID, no other store', async () => {
    const { fallback } = await loadFallback();
    const r: any = await fallback('/api/v5/search?store=kimo');
    expect(r.items.map((x: any) => x.id)).toEqual([KIMO_HOT, KIMO_COLD]);
    expect(r.items.every((x: any) => x.bestOffer.store.slug === 'kimo')).toBe(true);
    expect(r.total).toBe(2);
    expect(r.more).toBe(false);
    expect(r.page).toBe(0);
  });

  it('pages the index results with limit/page and reports more', async () => {
    const { fallback } = await loadFallback();
    const r: any = await fallback('/api/v5/search?store=kimo&limit=1&page=1');
    expect(r.items.map((x: any) => x.id)).toEqual([KIMO_COLD]);
    expect(r.total).toBe(2);
    expect(r.more).toBe(false);
    const first: any = await fallback('/api/v5/search?store=kimo&limit=1&page=0');
    expect(first.more).toBe(true);
  });

  it('returns null when the index is absent — never falls back to deals', async () => {
    withIndex = false;
    const { fallback } = await loadFallback();
    await expect(fallback('/api/v5/search?store=kimo')).resolves.toBeNull();
  });

  it('static deals drop non-v5 (UUID) items', async () => {
    const { fallback } = await loadFallback();
    const r: any = await fallback('/api/v5/deals?sort=heat');
    expect(r.items.map((x: any) => x.id)).toEqual([KIMO_HOT]);
  });

  it('search with q AND store also respects the store filter', async () => {
    const { fallback } = await loadFallback();
    const r: any = await fallback('/api/v5/search?q=product&store=kimo');
    expect(r.items.every((x: any) => x.bestOffer.store.slug === 'kimo')).toBe(true);
    expect(r.items.map((x: any) => x.id)).not.toContain(OTHER_STORE);
  });
});
