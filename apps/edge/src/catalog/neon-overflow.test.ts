import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../util';
import type { Extracted } from './core';
import { _resetOvEnsure, ovConfigured, ovMode, ovPeek, ovReplay, ovStats, ovWrite, type OvItem } from './neon-overflow';

const env = { NEON_DATABASE_URL: 'postgres://u:p@ep-test.eu-central-1.aws.neon.tech/db' } as Env;
const item = (url: string, price = 100): OvItem => ({
  store: 'kimo',
  url,
  ex: { title: 'Test product', brand: null, price, listPrice: null, currency: 'EGP', image: null, inStock: true, gtin: null, mpn: null, crumbs: [], source: 'jsonld' } as Extracted,
});

interface Call { url: string; body: { query?: string; params?: unknown[]; queries?: { query: string; params?: unknown[] }[] } }
function mockNeon(handler: (q: string, params?: unknown[]) => { rows?: Record<string, unknown>[] }) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (u: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Call['body'];
    calls.push({ url: String(u), body });
    const qs = body.queries ?? [{ query: body.query!, params: body.params }];
    const results = qs.map((q) => handler(q.query, q.params));
    return new Response(JSON.stringify(body.queries ? { results } : results[0]));
  }));
  return calls;
}
const statsHandler = (rows: number, today: number) => (q: string) =>
  q.includes('count(*)') ? { rows: [{ rows, today, oldest: rows ? '2026-12-03T00:00:00Z' : null }] } : { rows: [] };

afterEach(() => { _resetOvEnsure(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('neon overflow', () => {
  it('mode + configured gates', () => {
    expect(ovMode(env)).toBe('auto');
    expect(ovMode({ ...env, NEON_OVERFLOW_MODE: 'off' })).toBe('off');
    expect(ovMode({ ...env, NEON_OVERFLOW_MODE: 'mirror-test' })).toBe('mirror-test');
    expect(ovMode({ ...env, NEON_OVERFLOW_MODE: 'bogus' })).toBe('auto');
    expect(ovConfigured(env)).toBe(true);
    expect(ovConfigured({} as Env)).toBe(false);
    expect(ovConfigured({ ...env, NEON_OVERFLOW_MODE: 'off' })).toBe(false);
  });

  it('ovWrite ensures DDL once, then delta-guarded upserts; unchanged payload keeps captured_at', async () => {
    const calls = mockNeon(statsHandler(0, 0));
    const w = await ovWrite(env, [item('https://kimostore.net/p/1'), item('https://kimostore.net/p/2', 200)]);
    expect(w).toEqual({ ok: true, accepted: 2 });
    const all = calls.flatMap((c) => c.body.queries ?? [{ query: c.body.query!, params: c.body.params }]);
    expect(all.filter((q) => q.query.startsWith('CREATE TABLE'))).toHaveLength(1);
    const upserts = all.filter((q) => q.query.startsWith('INSERT INTO ov_items'));
    expect(upserts).toHaveLength(2);
    expect(upserts[0]!.query).toContain('WHERE ov_items.payload IS DISTINCT FROM EXCLUDED.payload');
    expect(upserts[0]!.params?.[1]).toBe('https://kimostore.net/p/1');
    expect(JSON.parse(String(upserts[0]!.params?.[2])).price).toBe(100);
    // second write: DDL not repeated
    await ovWrite(env, [item('https://kimostore.net/p/3')]);
    const all2 = calls.flatMap((c) => c.body.queries ?? [{ query: c.body.query!, params: c.body.params }]);
    expect(all2.filter((q) => q.query.startsWith('CREATE TABLE'))).toHaveLength(1);
  });

  it('ovWrite respects the daily cap (partial accept, then refuse)', async () => {
    mockNeon(statsHandler(149_999, 149_999));
    const w = await ovWrite(env, [item('https://kimostore.net/p/1'), item('https://kimostore.net/p/2')]);
    expect(w.accepted).toBe(1);
    expect(w.ok).toBe(false);
    mockNeon(statsHandler(150_000, 150_000));
    const w2 = await ovWrite(env, [item('https://kimostore.net/p/9')]);
    expect(w2).toEqual({ ok: false, accepted: 0, error: 'overflow daily cap' });
  });

  it('ovWrite never throws on Neon failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 500 })));
    const w = await ovWrite(env, [item('https://kimostore.net/p/1')]);
    expect(w.ok).toBe(false);
    expect(w.accepted).toBe(0);
    expect(w.error).toContain('neon 500');
  });

  it('ovStats parses counts', async () => {
    mockNeon(statsHandler(42, 7));
    expect(await ovStats(env)).toEqual({ rows: 42, today: 7, oldest: '2026-12-03T00:00:00Z' });
  });

  it('ovPeek returns oldest-first parsed items', async () => {
    mockNeon((q) => q.startsWith('SELECT store') ? { rows: [{ store: 'kimo', url: 'https://kimostore.net/p/1', payload: { title: 'T', price: 55 } }] } : { rows: [] });
    const page = await ovPeek(env, 5);
    expect(page).toHaveLength(1);
    expect(page[0]!.ex.price).toBe(55);
  });

  it('ovReplay deletes only successfully written items', async () => {
    const deleted: string[] = [];
    mockNeon((q, params) => {
      if (q.startsWith('SELECT store')) return { rows: [
        { store: 'kimo', url: 'https://kimostore.net/p/1', payload: { title: 'A', price: 10 } },
        { store: 'kimo', url: 'https://kimostore.net/p/2', payload: { title: 'B', price: 20 } },
      ] };
      if (q.startsWith('DELETE')) { deleted.push(String(params?.[1])); return { rows: [] }; }
      if (q.includes('count(*)')) return { rows: [{ rows: 1, today: 1, oldest: null }] };
      return { rows: [] };
    });
    const r = await ovReplay(env, 6, async (it) => it.url.endsWith('/p/1'));
    expect(r).toEqual({ replayed: 1, failed: 1, remaining: 1 });
    expect(deleted).toEqual(['https://kimostore.net/p/1']);
  });
});
