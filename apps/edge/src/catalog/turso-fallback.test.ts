// Unit tests for the 2026-12-03 empty-store Turso fallback (Omar: amazon-eg store search
// showed «0 نتيجة» while the store has thousands of products on the sutoor shard).
// D1 + shard are mocked empty; Turso is a stubbed fetch. No network, no D1.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { search } from './api';

const cell = (value: unknown) => ({ value });
const tursoRow = (id: string, store: string, price: number) => [
  cell(id), cell(`Product ${id}`), cell(null), cell('brand'), cell('phones'), cell(null), cell(null), cell('new'),
  cell('2026-12-01T00:00:00Z'), cell('2026-12-02T00:00:00Z'), cell(store), cell(`https://example.com/${id}`),
  cell(price), cell(null), cell(1), cell('2026-12-02T00:00:00Z'), cell(1),
];

function mockEnv(dbRows: unknown[] = []) {
  const stmt = {
    bind: () => stmt,
    all: async () => ({ results: dbRows }),
    first: async () => ({ value: 'off' }),
    run: async () => ({}),
  };
  return {
    DB: { prepare: () => stmt, batch: async () => [] },
    TURSO_DB_URL: 'https://turso.test',
    TURSO_DB_TOKEN: 'test-token',
    KV: { get: async () => null, put: async () => undefined },
  } as never;
}

function stubTurso(rows: unknown[][]) {
  const fn = vi.fn(async () => new Response(JSON.stringify({
    results: [{ type: 'ok', response: { result: { rows } } }],
  }), { headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('turso empty-store fallback', () => {
  it('serves Turso rows when D1 + shard return nothing for a shard store', async () => {
    stubTurso([tursoRow('p111', 'amazon-eg', 500), tursoRow('p222', 'amazon-eg', 700)]);
    const r = await search(mockEnv([]), new URLSearchParams({ store: 'amazon-eg', limit: '48' }));
    expect(r.items.length).toBe(2);
    expect(r.items[0]!.bestOffer.store.slug).toBe('amazon-eg');
    expect(r.items[0]!.lowestPriceEgp).toBe(500);
  });

  it('stays empty when Turso also has nothing (legit empty store)', async () => {
    stubTurso([]);
    const r = await search(mockEnv([]), new URLSearchParams({ store: 'amazon-eg', limit: '48' }));
    expect(r.items.length).toBe(0);
  });

  it('does not call Turso when D1 already returns rows', async () => {
    const fn = stubTurso([tursoRow('p999', 'amazon-eg', 1)]);
    const d1Row = {
      id: 'pabc', title: 'Real D1 product', title_ar: null, brand: 'b', category: 'phones', image: null, gtin: null,
      cond: 'new', price: 1234, list_price: null, store: 'amazon-eg', url: 'https://example.com/x', n_offers: 1,
      in_stock: 1, low: 1234, med30: null, drop_pct: null, drop_at: null, heat: 10, hot: 0, cold: 0,
      first_seen: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', checked_at: '2026-12-02T00:00:00Z',
    };
    const r = await search(mockEnv([d1Row]), new URLSearchParams({ store: 'amazon-eg', limit: '48' }));
    expect(r.items.length).toBe(1);
    expect(r.items[0]!.id).toBe('pabc');
    expect(fn).not.toHaveBeenCalled();
  });
});

import { secureImage } from './api';
describe('secureImage', () => {
  it('upgrades http store images (kimostore answers 500 on http) and leaves the rest alone', () => {
    expect(secureImage('http://kimostore.net/cdn/shop/files/a.png?v=1')).toBe('https://kimostore.net/cdn/shop/files/a.png?v=1');
    expect(secureImage('https://f.nooncdn.com/x.jpg')).toBe('https://f.nooncdn.com/x.jpg');
    expect(secureImage(null)).toBeNull();
    expect(secureImage('')).toBe('');
  });
});
