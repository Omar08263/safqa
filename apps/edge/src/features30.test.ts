import { describe, expect, it } from 'vitest';
import { clampStar, imgAllowed, leaderboardStale, monthRange, validRef, validTarget, weekStart } from './features30';

describe('features30 helpers', () => {
  it('validates follow targets', () => {
    expect(validTarget('store', 'btech')).toBe(true);
    expect(validTarget('store', 'evil')).toBe(false);
    expect(validTarget('brand', 'Samsung')).toBe(true);
    expect(validTarget('brand', 'سامسونج')).toBe(true);
    expect(validTarget('brand', '<script>')).toBe(false);
    expect(validTarget('user', 'u_abc123')).toBe(true);
    expect(validTarget('user', '../x')).toBe(false);
    expect(validTarget('group', 'x')).toBe(false);
  });
  it('clamps stars', () => {
    expect(clampStar(5)).toBe(5); expect(clampStar('3')).toBe(3); expect(clampStar(0)).toBe(0); expect(clampStar(9)).toBe(0); expect(clampStar('x')).toBe(0);
  });
  it('month ranges', () => {
    expect(monthRange('2026-11')).toEqual({ from: '2026-10-31T22:00:00.000Z', to: '2026-11-30T22:00:00.000Z' });
    expect(monthRange('2026-12')?.to).toBe('2026-12-31T22:00:00.000Z');
    expect(monthRange('2026-13')).toBeNull(); expect(monthRange("2026-11' OR 1")).toBeNull();
  });
  it('week start is 7 days back', () => { expect(weekStart(Date.UTC(2026, 11, 8))).toBe('2026-12-01T00:00:00.000Z'); });
  it('image proxy allowlist (no SSRF)', () => {
    expect(imgAllowed('https://cdn.shopify.com/s/files/x.jpg')).toBe(true);
    expect(imgAllowed('https://eg.jumia.is/unsafe/x.jpg')).toBe(true);
    expect(imgAllowed('https://btech.com/media/x.jpg')).toBe(true);
    expect(imgAllowed('http://cdn.shopify.com/x.jpg')).toBe(false);
    expect(imgAllowed('https://169.254.169.254/latest')).toBe(false);
    expect(imgAllowed('https://evilbtech.com/x.jpg')).toBe(false);
    expect(imgAllowed('https://localhost/x')).toBe(false);
  });
  it('referral codes are server user ids only', () => {
    expect(validRef('u_c4d07ae62fd46fa615151e70')).toBe(true);
    expect(validRef('SAFQA-OMAR-AB12')).toBe(false); expect(validRef('u_x')).toBe(false); expect(validRef("u_abc' OR 1=1")).toBe(false);
  });
});

describe('leaderboard stale copy', () => {
  it('reads the KV stale key only (no D1), week by default', async () => {
    const seen: string[] = [];
    const env = { KV: { get: async (k: string) => { seen.push(k); return k.endsWith(':all') ? '{"period":"all"}' : null; } } } as any;
    expect(await leaderboardStale(env, 'all')).toBe('{"period":"all"}');
    expect(await leaderboardStale(env, 'bogus')).toBe(null);
    expect(seen).toEqual(['f30:lb:all', 'f30:lb:week', 'f30:lb-stale:week']);
  });
});
