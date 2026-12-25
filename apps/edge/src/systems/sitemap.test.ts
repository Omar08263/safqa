import { describe, expect, it, vi } from 'vitest';
import { registerSystems, sitemapRange } from './api';

describe('sitemap shards', () => {
  it('cover every product id exactly once', () => {
    const ranges = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => sitemapRange(n)!);
    expect(ranges[0]).toEqual(['p0', 'p2']);
    expect(ranges[7]).toEqual(['pe', 'q']);
    for (let i = 1; i < ranges.length; i++) expect(ranges[i]![0]).toBe(ranges[i - 1]![1]);
    for (const id of ['p00000000000000000000', 'p1fffffffffffffffffff', 'p7a23b429d2c886b37c00', 'pffffffffffffffffffff']) {
      expect(ranges.filter(([lo, hi]) => id >= lo && id < hi)).toHaveLength(1);
    }
  });
  it('rejects unknown shards', () => {
    expect(sitemapRange(8)).toBeNull();
    expect(sitemapRange(-1)).toBeNull();
    expect(sitemapRange(Number.NaN)).toBeNull();
  });
  it('queries live catalog table and returns valid product ids', async () => {
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn(async () => undefined),
        put: vi.fn(async () => undefined),
      },
    });
    try {
      const routes = new Map<string, (c: any) => unknown>();
      registerSystems((m, p, h) => routes.set(`${m} ${p}`, h), {
        needAdmin: async () => 'admin',
        me: async () => 'user',
      });
      const handler = routes.get('GET /api/v6/sitemap/:n')!;
      const prepare = vi.fn(() => ({
        bind: vi.fn(() => ({
          all: vi.fn(async () => ({
            results: [
              { id: 'p0123456789abcdef0123', at: '2026-12-20T04:52:21.512Z' },
              { id: 'invalid-id', at: '2026-12-20T04:52:21.512Z' },
            ],
          })),
        })),
      }));
      const resp = (await handler({
        req: new Request('https://api.test/api/v6/sitemap/0'),
        env: { DB: { prepare } },
        p: ['0'],
      })) as Response;
      const res = (await resp.json()) as { shard: number; count: number; ids: [string, string | null][] };
      const sql = String(prepare.mock.calls[0]?.[0] ?? '');
      expect(sql).toContain('FROM catalog');
      expect(sql).not.toContain('offers');
      expect(res.shard).toBe(0);
      expect(res.ids).toEqual([['p0123456789abcdef0123', '2026-12-20']]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
