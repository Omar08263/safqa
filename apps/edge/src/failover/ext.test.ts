import { afterEach, describe, expect, it, vi } from 'vitest';
import { _resetExt, allow, bad, breakers, extRoute, hash, ok, orderedStores, pushAll, readExt, type ProviderState } from './ext';
import type { Env } from '../util';

const within = <T>(p: Promise<T>) => p;
afterEach(() => { _resetExt(); vi.restoreAllMocks(); });

describe('ext tiers', () => {
  it('routes API paths to blob keys', () => {
    expect(extRoute(new URL('https://x/api/v5/product/pab12cd'))?.key).toBe('p:ab');
    expect(extRoute(new URL('https://x/api/v5/meta'))?.key).toBe('meta');
    expect(extRoute(new URL('https://x/api/v5/deals?cat=phones&sort=drop'))?.key).toBe('d:phones:drop');
    expect(extRoute(new URL('https://x/api/v5/search?q=tv'))).toBeNull();
  });
  it('orders configured providers and honours FO_EXT_ORDER', () => {
    const env = { UPSTASH_REDIS_REST_URL: 'https://u', UPSTASH_REDIS_REST_TOKEN: 't', NEON_DATABASE_URL: 'postgres://a:b@h/db' } as Env;
    expect(orderedStores(env).map((s) => s.id)).toEqual(['neon', 'upstash']);
    expect(orderedStores({ ...env, FO_EXT_ORDER: 'upstash,neon' } as Env).map((s) => s.id)).toEqual(['upstash', 'neon']);
    expect(orderedStores({} as Env)).toEqual([]);
  });
  it('breaker: 3 failures open it, probe every 10 s, success closes', () => {
    vi.useFakeTimers(); vi.setSystemTime(100_000);
    bad('x', 'e1'); bad('x', 'e2'); expect(allow('x')).toBe(true); bad('x', 'e3');
    expect(allow('x')).toBe(true); // first half-open probe
    expect(allow('x')).toBe(false);
    vi.setSystemTime(112_000); expect(allow('x')).toBe(true);
    ok('x'); expect(allow('x')).toBe(true); expect(breakers().x!.open).toBe(false);
    vi.useRealTimers();
  });
  it('readExt falls through a failing provider to the next and answers from the blob', async () => {
    const env = { UPSTASH_REDIS_REST_URL: 'https://u.example', UPSTASH_REDIS_REST_TOKEN: 't', TURSO_URL: 'libsql://t.example', TURSO_TOKEN: 'k' } as Env;
    vi.stubGlobal('fetch', vi.fn(async (u: string) => u.includes('t.example') ? new Response('boom', { status: 500 }) : new Response(JSON.stringify({ result: JSON.stringify({ meta: { n: 1 }, drops: [] }) }))));
    const r = await readExt(env, new URL('https://x/api/v5/meta'), within, 450);
    expect(r?.tier).toBe('upstash'); expect(JSON.parse(r!.body)).toEqual({ n: 1 });
    vi.unstubAllGlobals();
  });
  it('pushAll sends only changed blobs', async () => {
    const env = { UPSTASH_REDIS_REST_URL: 'https://u.example', UPSTASH_REDIS_REST_TOKEN: 't' } as Env;
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string, init: RequestInit) => { calls.push(`${u} ${String(init.body).slice(0, 60)}`); return new Response(JSON.stringify([{ result: 'OK' }, { result: 'OK' }])); }));
    const hashes: Record<string, Record<string, string>> = {}; const state: Record<string, ProviderState> = {}; const inited = {};
    const e = new Map([['meta', '{"a":1}'], ['p:00', '[1]']]);
    await pushAll(env, e, hashes, state, inited);
    const first = calls.filter((c) => c.includes('/pipeline')).length;
    e.set('p:00', '[2]'); await pushAll(env, e, hashes, state, inited);
    const pipes = calls.filter((c) => c.includes('/pipeline'));
    expect(first).toBe(1); expect(pipes.length).toBe(2); expect(pipes[1]).toContain('p:00'); expect(pipes[1]).not.toContain('meta');
    expect(state.upstash!.ok).toBe(true); expect(await hash('a')).toHaveLength(20);
    vi.unstubAllGlobals();
  });
});

describe('extRoute — store-filtered search & stale demo ids (2026-12-08)', () => {
  const UUID = 'ac17a1b6-d620-5f29-bff6-ef9a1f56692a';
  const VALID = 'p0123456789abcdef0123';
  it('search with a store filter never gets the deals blob', () => {
    expect(extRoute(new URL('https://x/api/v5/search?store=kimo'))).toBeNull();
    expect(extRoute(new URL('https://x/api/v5/search?store=kimo&q=mouse'))).toBeNull();
  });
  it('deals pick drops non-v5 (UUID) items, null when only demo items remain', () => {
    const r = extRoute(new URL('https://x/api/v5/deals?sort=heat'));
    expect(r).not.toBeNull();
    expect((r!.pick({ items: [{ id: UUID }, { id: VALID }], total: 2 }) as any).items.map((x: any) => x.id)).toEqual([VALID]);
    expect(r!.pick({ items: [{ id: UUID }], total: 1 })).toBeNull();
  });
  it('control: unfiltered search without q still maps to the deals blob', () => {
    expect(extRoute(new URL('https://x/api/v5/search'))?.key).toBe('d:all:heat');
  });
});
