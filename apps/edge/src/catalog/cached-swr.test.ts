// 2026-12-04 (counter race fix): stale-while-revalidate in cached() — meta route only.
// The homepage counter raced a 1.2–2.3 s meta compute and showed the bundled snapshot's
// 229 while meta was in flight. SWR serves the stored copy instantly inside the window
// and recomputes in the background; client-facing freshness (max-age=ttl) is unchanged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cached } from './api';

class FakeCache {
  store = new Map<string, Response>();
  async match(key: Request) { const r = this.store.get(key.url); return r ? r.clone() : undefined; }
  async put(key: Request, res: Response) { this.store.set(key.url, res.clone()); }
}

const URL_META = 'https://safqa-api.safqaeg.workers.dev/api/v5/meta';
const req = () => new Request(URL_META);
const body = async (r: Response) => JSON.parse(await r.text()) as { products?: number; error?: string };

let fake: FakeCache;
let pending: Promise<unknown>[];
const exec = { waitUntil: (p: Promise<unknown>) => { pending.push(Promise.resolve(p)); } } as unknown as ExecutionContext;
const drain = async () => { await Promise.all(pending.splice(0)); };

/** Seed the fake cache with a copy stamped `ageMs` in the past (storage TTL ttl+swr). */
async function seed(products: number, ageMs: number, ttl = 30, swr = 600) {
  await fake.put(req(), new Response(JSON.stringify({ products }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ttl + swr}`, 'x-safqa-cached-at': String(Date.now() - ageMs) },
  }));
}

beforeEach(() => {
  fake = new FakeCache();
  pending = [];
  (globalThis as { caches?: unknown }).caches = { default: fake };
});
afterEach(() => { delete (globalThis as { caches?: unknown }).caches; vi.restoreAllMocks(); });

describe('cached() stale-while-revalidate', () => {
  it('swr=0 keeps legacy behaviour: hit returns stored response, fn runs once', async () => {
    const fn = vi.fn(async () => ({ products: 45078 }));
    const r1 = await cached(req(), 30, fn, exec);
    expect((await body(r1)).products).toBe(45078);
    expect(r1.headers.get('cache-control')).toBe('public, max-age=30');
    const r2 = await cached(req(), 30, fn, exec);
    expect((await body(r2)).products).toBe(45078);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('fresh hit inside ttl: served from cache with client max-age=ttl, no recompute', async () => {
    await seed(45072, 5_000);
    const fn = vi.fn(async () => ({ products: 99999 }));
    const r = await cached(req(), 30, fn, exec, 600);
    expect((await body(r)).products).toBe(45072);
    expect(r.headers.get('cache-control')).toBe('public, max-age=30');
    expect(fn).not.toHaveBeenCalled();
  });

  it('stale hit inside swr window: served instantly, background revalidate refreshes the copy', async () => {
    await seed(45072, 120_000); // 2 min old: past 30 s ttl, inside 600 s swr
    const fn = vi.fn(async () => ({ products: 45078 }));
    const r = await cached(req(), 30, fn, exec, 600);
    expect((await body(r)).products).toBe(45072); // stale served, never blocks
    await drain();
    expect(fn).toHaveBeenCalledTimes(1);
    const r2 = await cached(req(), 30, fn, exec, 600);
    expect((await body(r2)).products).toBe(45078); // refreshed copy now served
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('expired hit beyond ttl+swr: synchronous recompute', async () => {
    await seed(45072, 700_000); // older than 30+600 s
    const fn = vi.fn(async () => ({ products: 45078 }));
    const r = await cached(req(), 30, fn, exec, 600);
    expect((await body(r)).products).toBe(45078);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('unstamped legacy copy is treated as expired and recomputed', async () => {
    await fake.put(req(), new Response(JSON.stringify({ products: 1 }), { headers: { 'cache-control': 'public, max-age=30' } }));
    const fn = vi.fn(async () => ({ products: 45078 }));
    const r = await cached(req(), 30, fn, exec, 600);
    expect((await body(r)).products).toBe(45078);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('error body is never stored (no-store) and never replaces a good copy on revalidate', async () => {
    const bad = vi.fn(async () => ({ error: 'boom' }));
    const r1 = await cached(req(), 30, bad, exec, 600);
    expect(r1.headers.get('cache-control')).toBe('no-store');
    expect(fake.store.size).toBe(0);
    // Now a good copy exists; a failing revalidation must leave it in place.
    await seed(45072, 120_000);
    const r2 = await cached(req(), 30, bad, exec, 600);
    expect((await body(r2)).products).toBe(45072);
    await drain();
    const stored = fake.store.get(URL_META);
    expect(stored && (await body(stored.clone())).products).toBe(45072);
  });

  it('without exec, a stale hit falls back to serving the copy (no background work)', async () => {
    await seed(45072, 120_000);
    const fn = vi.fn(async () => ({ products: 45078 }));
    const r = await cached(req(), 30, fn, undefined, 600);
    expect((await body(r)).products).toBe(45072);
    expect(fn).not.toHaveBeenCalled();
  });
});
