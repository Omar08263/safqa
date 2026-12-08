import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Br from './breaker';
import * as T from './tiers';
import * as M from './memquery';

function kv() {
  const m = new Map<string, { v: string; md?: unknown }>();
  return {
    m,
    get: async (k: string, t?: string) => { const x = m.get(k); return x ? (t === 'json' ? JSON.parse(x.v) : x.v) : null; },
    getWithMetadata: async (k: string) => { const x = m.get(k); return { value: x?.v ?? null, metadata: x?.md ?? null }; },
    put: async (k: string, v: string, o?: { metadata?: unknown }) => { m.set(k, { v, md: o?.metadata }); },
  };
}
const exec = { waitUntil: (p: Promise<unknown>) => { void p; } } as unknown as ExecutionContext;
const ok = () => Promise.resolve(new Response('{"items":[1]}', { status: 200 }));
const quota = () => Promise.reject(new Error(T.QUOTA_MSG));
function envWith(replica?: unknown) { return { KV: kv(), REPLICA: replica ? { idFromName: () => 'x', get: () => replica } : undefined, SITE_URL: 'http://static.invalid' } as never; }

describe('breaker', () => {
  beforeEach(() => Br._reset());
  it('one quota error opens until the UTC reset; later requests skip D1', async () => {
    const env = envWith();
    expect((await Br.allow(env)).ok).toBe(true);
    Br.failure(env, new Error(T.QUOTA_MSG));
    const g = await Br.allow(env);
    expect(g.ok).toBe(false);
    expect(Br.state()).toBe('open');
    const snap = await Br.snapshot(env);
    expect(Date.parse(snap.openUntil!)).toBe(Br.nextUtcMidnight() + 60_000);
  });
  it('3 non-quota failures in 30 s open it even with successes in between (edge-cache hits)', async () => {
    const env = envWith();
    Br.failure(env, new Error('D1_ERROR: timed out')); Br.success(); Br.failure(env, new Error('D1_ERROR: timed out')); Br.success();
    expect(Br.state()).toBe('closed');
    Br.failure(env, new Error('D1_ERROR: timed out'));
    expect(Br.state()).toBe('open');
  });
  it('half-open probe success closes', async () => {
    const env = envWith();
    vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2026, 11, 1, 23, 0));
    for (let i = 0; i < 3; i++) Br.failure(env, new Error('D1_ERROR: x'));
    vi.setSystemTime(Date.UTC(2026, 11, 1, 23, 1));
    const g = await Br.allow(env);
    expect(g).toMatchObject({ ok: true, probe: true, state: 'half-open' });
    Br.success(true);
    expect(Br.state()).toBe('closed');
    vi.useRealTimers();
  });
  it('owner simulation forces open and expires', async () => {
    const env = envWith();
    await Br.simulate(env, 5, 'owner');
    expect((await Br.allow(env)).ok).toBe(false);
    await Br.simulate(env, 0, 'owner');
    expect((await Br.allow(env)).ok).toBe(true);
  });
});

describe('serveRead tiers', () => {
  beforeEach(() => Br._reset());
  const url = new URL('https://api/api/v5/deals?sort=heat&page=0&limit=24');
  it('healthy → d1', async () => {
    const r = await T.serveRead(envWith(), exec, url, ok);
    expect(r.headers.get('x-safqa-tier')).toBe('d1');
  });
  it('quota → replica, then breaker skips D1 without calling it', async () => {
    const rep = { serve: vi.fn(async () => ({ status: 200, body: '{"items":[2]}', at: 'now' })) };
    const env = envWith(rep);
    const r1 = await T.serveRead(env, exec, url, quota);
    expect(r1.headers.get('x-safqa-tier')).toBe('replica');
    const primary = vi.fn(ok);
    const r2 = await T.serveRead(env, exec, url, primary);
    expect(primary).not.toHaveBeenCalled();
    expect(r2.headers.get('x-safqa-fallback')).toBe('breaker-open');
    expect(await r2.json()).toEqual({ items: [2] });
  });
  it('replica down → KV snapshot', async () => {
    const env = envWith({ serve: async () => { throw new Error('DO overloaded'); } }) as { KV: ReturnType<typeof kv> };
    await env.KV.put(T.kvKey(url.pathname, url.searchParams), '{"items":[3]}', { metadata: { at: Date.now() } });
    const r = await T.serveRead(env as never, exec, url, quota);
    expect(r.headers.get('x-safqa-tier')).toBe('kv');
  });
  it('stale KV copy (>24h) is not served as live (audit C-5.1)', async () => {
    const env = envWith({ serve: async () => { throw new Error('DO overloaded'); } }) as { KV: ReturnType<typeof kv> };
    await env.KV.put(T.kvKey(url.pathname, url.searchParams), '{"items":[3]}', { metadata: { at: Date.now() - 25 * 3600_000 } });
    const r = await T.serveRead(env as never, exec, url, quota);
    expect(r.headers.get('x-safqa-tier')).not.toBe('kv');
  });
  it('slow D1 is cut at the deadline', async () => {
    const rep = { serve: async () => ({ status: 200, body: '{}', at: 'now' }) };
    const t = Date.now();
    const r = await T.serveRead(envWith(rep), exec, url, () => new Promise((res) => setTimeout(() => res(new Response('{}')), 5000)));
    expect(r.headers.get('x-safqa-tier')).toBe('replica');
    expect(Date.now() - t).toBeLessThan(T.D1_DEADLINE_MS + 300);
  });
  it('nothing left → 503 d1_unavailable (client falls back)', async () => {
    globalThis.fetch = vi.fn(async () => new Response('nope', { status: 404 })) as never;
    const r = await T.serveRead(envWith(), exec, url, quota);
    expect(r.status).toBe(503);
  });
});

describe('writeOrQueue', () => {
  beforeEach(() => Br._reset());
  it('queues on quota with an idempotent key', async () => {
    const keys: string[] = [];
    const env = envWith({ enqueue: async (k: string) => { keys.push(k); return { queued: true, size: 1 }; } });
    const a = await T.writeOrQueue(env, exec, 'vote', { k: 'u:1', id: 'p1', v: 1 }, quota as never);
    const b = await T.writeOrQueue(env, exec, 'vote', { k: 'u:1', id: 'p1', v: 1 }, quota as never);
    expect(a).toMatchObject({ queued: true }); expect(b).toMatchObject({ queued: true });
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('memquery', () => {
  const rows = [
    { id: 'pa', title: 'Logitech Mouse', title_ar: 'ماوس لوجيتك', brand: 'Logitech', category: 'computing', price: 300, store: 'kimo', heat: 50, in_stock: 1, cond: 'new' },
    { id: 'pb', title: 'Samsung SSD 1TB', title_ar: null, brand: 'Samsung', category: 'computing', price: 2500, store: '2b', heat: 90, in_stock: 1, cond: 'new', drop_at: '2026-11-30' },
    { id: 'pc', title: 'Samsung TV', title_ar: null, brand: 'Samsung', category: 'tv', price: 15000, store: 'btech', heat: 10, in_stock: 0, cond: 'new' },
  ];
  const m = M.build(rows);
  it('search matches all words, Arabic too', () => {
    expect(M.search(m, new URLSearchParams({ q: 'samsung ssd' })).items.map((x) => x.id)).toEqual(['pb']);
    expect(M.search(m, new URLSearchParams({ q: 'ماوس' })).items.map((x) => x.id)).toEqual(['pa']);
  });
  it('deals: in stock, by heat', () => {
    expect(M.deals(m, new URLSearchParams({})).items.map((x) => x.id)).toEqual(['pb', 'pa']);
  });
});

describe('staticPathFor — store-filtered search & stale demo ids (2026-12-08)', () => {
  const UUID = 'ac17a1b6-d620-5f29-bff6-ef9a1f56692a';
  const VALID = 'p0123456789abcdef0123';
  it('search with a store filter never gets the deals list', () => {
    expect(T.staticPathFor(new URL('https://api/api/v5/search?store=kimo'))).toBeNull();
    expect(T.staticPathFor(new URL('https://api/api/v5/search?store=kimo&q=mouse'))).toBeNull();
  });
  it('deals pick drops non-v5 (UUID) items, null when only demo items remain', () => {
    const s = T.staticPathFor(new URL('https://api/api/v5/deals?sort=heat'));
    expect(s).not.toBeNull();
    const mixed = { all: { heat: { items: [{ id: UUID }, { id: VALID }], total: 2 } } };
    expect((s!.pick(mixed) as any).items.map((x: any) => x.id)).toEqual([VALID]);
    const demoOnly = { all: { heat: { items: [{ id: UUID }], total: 1 } } };
    expect(s!.pick(demoOnly)).toBeNull();
  });
  it('control: unfiltered search without q still maps to deals', () => {
    expect(T.staticPathFor(new URL('https://api/api/v5/search'))?.file).toBe('/fb/v5/deals.json');
  });
});
