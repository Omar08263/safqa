// Strict D1 budget (2026-12-17) — caps, tiers and throttle order.
import { describe, expect, it } from 'vitest';
import { capsOf, clampCfg, DEFAULT_CFG, evaluate, memGet, memKey, memPut, _clearMem, tierOf } from './strict';

describe('strict budget caps', () => {
  it('defaults are 70 % of the D1 free limits with a 2× hourly allowance', () => {
    const c = capsOf(DEFAULT_CFG);
    expect(c).toEqual({ readDay: 3_500_000, writeDay: 70_000, readHour: 291_666, writeHour: 5_833 });
  });
  it('owner values are clamped to safe bounds', () => {
    const c = clampCfg({ readPct: 150, writePct: 1, bgPct: 0, hourMult: 99, cacheTtl: 5, enforce: false });
    expect(c).toEqual({ readPct: 90, writePct: 10, bgPct: 10, hourMult: 6, cacheTtl: 60, enforce: false });
    expect(clampCfg({ readPct: Number.NaN } as never).readPct).toBe(70);
  });
});

describe('throttle order', () => {
  const used = (rd: number, wd: number, rh = 0, wh = 0) => ({ readsDay: rd, writesDay: wd, readsHour: rh, writesHour: wh });
  it('ok below the background line', () => {
    expect(evaluate(DEFAULT_CFG, used(1_000_000, 10_000)).throttled).toEqual([]);
  });
  it('background stops first at 60 % of the daily cap', () => {
    const e = evaluate(DEFAULT_CFG, used(2_100_000, 1_000));
    expect(e.throttled).toEqual(['background']);
    expect(e.level).toBe('background_stopped');
  });
  it('normal stops at 100 % of the daily cap (writes count too)', () => {
    const e = evaluate(DEFAULT_CFG, used(100, 70_000));
    expect(e.throttled).toEqual(['background', 'normal']);
    expect(e.level).toBe('normal_limited');
  });
  it('a spike that eats the hourly cap stops normal for the rest of the hour', () => {
    expect(evaluate(DEFAULT_CFG, used(300_000, 100, 291_666, 0)).throttled).toContain('normal');
  });
  it('D1 itself exhausted → essential only', () => {
    expect(evaluate(DEFAULT_CFG, used(0, 0), true).level).toBe('essential_only');
  });
});

describe('tiers', () => {
  it('essential: auth, owner Hub, price push, live deals DO, csp-report, news, home-top/home-deals/events', () => {
    for (const p of ['/api/auth/register', '/api/auth/login', '/api/v2/admin/snapshot', '/api/v2/hub/overview', '/api/v2/admin/budget', '/api/v5/live-deals', '/api/v5/hunter/live-deals', '/api/health', '/api/v2/csp-report']) expect(tierOf('POST', p)).toBe('essential');
    for (const p of ['/api/v2/news', '/api/v2/events/active', '/api/v5/home-top', '/api/v5/home-deals']) expect(tierOf('GET', p)).toBe('essential');
  });
  it('background: hunters, telemetry, leaderboards', () => {
    for (const p of ['/api/v5/hunter/batch', '/api/v2/telemetry', '/api/v2/rum', '/api/v2/leaderboard', '/api/v6/leaderboard']) expect(tierOf('POST', p)).toBe('background');
  });
  it('normal: catalog and search', () => {
    expect(tierOf('GET', '/api/v5/search')).toBe('normal');
    expect(tierOf('GET', '/api/v5/product/abc')).toBe('normal');
  });
});

describe('memory cache', () => {
  it('caches public GETs only, never with auth', () => {
    const u = new URL('https://x/api/v5/search?q=iphone&t=123');
    expect(memKey(new Request(u), u)).toBe('/api/v5/search?q=iphone');
    expect(memKey(new Request(u, { headers: { authorization: 'Bearer x' } }), u)).toBeNull();
    const p = new URL('https://x/api/v2/me');
    expect(memKey(new Request(p), p)).toBeNull();
  });
  it('honours the TTL', () => {
    _clearMem();
    memPut('k', '{"a":1}', 'application/json');
    expect(memGet('k', 60_000)?.body).toBe('{"a":1}');
    expect(memGet('k', -1)).toBeNull();
  });
});
