// Regression (2026-12-09, found by the ops team's live log check): saveOffers threw
// "TypeError: (…).catch is not a function" on every real price drop, so /api/v5/hunter/batch
// lost the update and no drop/alert was recorded.
import { describe, expect, it } from 'vitest';
import { saveOffers } from './api';

describe('saveOffers — a real price drop is saved and recorded', () => {
  it('does not throw and inserts the drop', async () => {
    const sqls: string[] = [];
    const stmt = (sql: string) => ({
      bind: () => stmt(sql),
      first: async () => { sqls.push(sql); return sql.startsWith('SELECT price AS p FROM catalog') ? { p: 1000 } : null; },
      all: async () => { sqls.push(sql); return { results: [] }; },
      run: async () => { sqls.push(sql); return {}; },
    });
    const env = { DB: { prepare: (s: string) => stmt(s), batch: async () => [] }, KV: { get: async () => null, put: async () => undefined } } as never;
    const t = Math.floor(Date.now() / 60000);
    const row = { id: 'p1', title: 'Phone', title_ar: null, category: 'phones', price: 1000, list_price: null, in_stock: 1, n_offers: 1, store: 'btech', offers: '[]', drop_pct: null, drop_at: null, hot: 0, cold: 0 };
    const offers = [{ s: 'btech', u: 'https://btech.com/p1', p: 800, l: null, k: true, src: 'feed', h: [[t - 100, 1000], [t, 800]], t: new Date().toISOString() }];
    const out = await saveOffers(env, row as never, offers as never);
    expect(out.changed).toBe(true);
    expect(out.drop).toBe(20);
    expect(sqls.some((s) => s.startsWith('INSERT INTO drops'))).toBe(true);
  });
});
