import { describe, expect, it, vi } from 'vitest';
import { lastGoodKey, levelOf } from './d1guard';
import { meter, pendingReads, hasPending } from './budget';

describe('D1 guard', () => {
  it('levels at 60 / 80 / 95 %', () => {
    expect(levelOf(10)).toBe('ok'); expect(levelOf(60)).toBe('warn'); expect(levelOf(80)).toBe('throttle'); expect(levelOf(95)).toBe('critical');
    expect(levelOf(1, true)).toBe('critical');
  });
  it('last-good keys only for public lists, query order-insensitive, cache-busters ignored', () => {
    expect(lastGoodKey(new URL('https://x/api/v5/deals?sort=heat&limit=8&t=123'))).toBe(lastGoodKey(new URL('https://x/api/v5/deals?limit=8&sort=heat')));
    expect(lastGoodKey(new URL('https://x/api/v5/product/abc'))).toBeNull();
    expect(lastGoodKey(new URL('https://x/api/v2/hub/overview'))).toBeNull();
  });
  it('meters rows read as well as written', () => {
    const before = pendingReads();
    meter('test', { meta: { rows_read: 1234, rows_written: 0 } });
    expect(pendingReads() - before).toBe(1234);
    expect(hasPending()).toBe(true);
  });
});

describe('usage() when D1 reports the quota gone', () => {
  it('reports 100% / critical instead of the (fresh) metered count', async () => {
    const { usage } = await import('./d1guard');
    const err = new Error('D1_ERROR: Exceeded maximum daily row read limit (daily row read limit)');
    const stmt = { bind: () => stmt, all: async () => { throw err; }, first: async () => { throw err; }, run: async () => { throw err; } };
    const env = { DB: { prepare: () => stmt, batch: async () => { throw err; } }, KV: { get: async () => null, put: async () => undefined } } as never;
    const u = await usage(env);
    expect(u.level).toBe('critical');
    expect(u.readPct).toBe(100);
  });
});

describe('usage() shares exhaustion across isolates', () => {
  it('a KV mark from another isolate makes the level critical', async () => {
    const { usage } = await import('./d1guard');
    const stmt = { bind: () => stmt, first: async () => ({ n: 10, r: 10 }), all: async () => ({ results: [] }), run: async () => ({}) };
    const env = { DB: { prepare: () => stmt }, KV: { get: async (k: string) => (k.startsWith('d1guard:ex:') ? 'read' : null), put: async () => undefined } } as never;
    await new Promise((r) => setTimeout(r, 0));
    const u = await usage(env);
    expect(u.level).toBe('critical');
  });
});

describe('usage() in Turso-primary mode — honest percentages (2026-12-07)', () => {
  it('reports the real metered readPct instead of a hardcoded 0', async () => {
    vi.resetModules();
    const { usage } = await import('./d1guard');
    // wbudget: 38,202 writes, 29,553,823 reads today (live shape on 2026-12-07).
    const stmt = { bind: () => stmt, first: async () => ({ n: 38202, r: 29553823 }), all: async () => ({ results: [] }), run: async () => ({}) };
    const env = {
      TURSO_DB_URL: 'https://safqa-catalog-om5r.aws-eu-central-1.turso.io',
      TURSO_DB_TOKEN: 't',
      DB_PRIMARY: 'turso',
      DB: { prepare: () => stmt },
      KV: { get: async () => null, put: async () => undefined },
    } as never;
    const u = await usage(env);
    expect(u.reads).toBe(29553823);
    expect(u.readPct).toBeCloseTo(591.1, 1);
    expect(u.writePct).toBeCloseTo(38.2, 1);
    // Level still reflects the SERVING database (Turso up), never the backup's quota.
    expect(u.level).toBe('ok');
  });
});
