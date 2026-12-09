import { beforeEach, describe, expect, it, vi } from 'vitest';

// A minimal browser: localStorage + window (auth-tokens touches both at import time).
const store = new Map<string, string>();
const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=/g, '')}.s`;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

vi.stubGlobal('localStorage', ls);
vi.stubGlobal('window', { addEventListener: () => undefined, fetch: () => Promise.reject(new Error('no net')) });
vi.stubGlobal('navigator', {});
vi.stubGlobal('document', { addEventListener: () => undefined, visibilityState: 'visible' });
const T = await import('./auth-tokens');

const expired = () => Math.floor(Date.now() / 1000) - 3600;
const fresh = () => Math.floor(Date.now() / 1000) + 3600;

describe('silent refresh keeps the user signed in', () => {
  beforeEach(() => { store.clear(); T.saveTokens(jwt(expired()), 'r_old'); store.set(T.USER, '{"id":"u"}'); });

  it('expired access token -> refresh -> rotated tokens saved, user stays', async () => {
    const f = vi.fn(async () => json(200, { accessToken: jwt(fresh()), refreshToken: 'r_new', user: { id: 'u' } }));
    T.setNativeFetch(f as never);
    const a = await T.refreshAccess();
    expect(a).toBeTruthy();
    expect(T.getRefresh()).toBe('r_new');
    expect((T.accessTtl() ?? 0) > 3000).toBe(true);
  });

  it.each([[500, { error: { code: 'internal' } }], [429, { error: { code: 'rate_limited' } }], [503, null]])('HTTP %i on refresh keeps the session', async (status, body) => {
    T.setNativeFetch((async () => json(status, body)) as never);
    expect(await T.refreshAccess()).toBeNull();
    expect(T.getRefresh()).toBe('r_old');
    expect(store.get(T.USER)).toBeTruthy();
  });

  it('network failure keeps the session', async () => {
    T.setNativeFetch((async () => { throw new TypeError('Failed to fetch'); }) as never);
    expect(await T.refreshAccess()).toBeNull();
    expect(T.getRefresh()).toBe('r_old');
  });

  it('a 401 that is NOT invalid_refresh (signature/clock/proxy) keeps the session', async () => {
    T.setNativeFetch((async () => json(401, { error: { code: 'bad_signature' } })) as never);
    expect(await T.refreshAccess()).toBeNull();
    expect(T.getRefresh()).toBe('r_old');
  });

  it('only the server rejecting the refresh token (invalid_refresh) signs out', async () => {
    T.setNativeFetch((async () => json(401, { error: { code: 'invalid_refresh' } })) as never);
    expect(await T.refreshAccess()).toBeNull();
    expect(T.getRefresh()).toBeNull();
    expect(store.get(T.USER)).toBeUndefined();
  });

  it('parallel callers share one refresh (the rotating token is spent once)', async () => {
    const f = vi.fn(async () => json(200, { accessToken: jwt(fresh()), refreshToken: 'r_new' }));
    T.setNativeFetch(f as never);
    await Promise.all([T.refreshAccess(), T.refreshAccess(), T.refreshAccess()]);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
