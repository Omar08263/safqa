import { describe, expect, it } from 'vitest';
import { earlyUntil } from './routes';

describe('early-live badge', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  it('no badge → 0', () => { expect(earlyUntil([], now)).toBe(0); expect(earlyUntil(['innocent'], now)).toBe(0); expect(earlyUntil(null, now)).toBe(0); });
  it('legacy bare badge counts as active', () => { expect(earlyUntil(['early-live'], now)).toBeGreaterThan(now); });
  it('timed badge expires after 24 h', () => {
    expect(earlyUntil([`early-live:${now + 3_600_000}`], now)).toBe(now + 3_600_000);
    expect(earlyUntil([`early-live:${now - 1}`], now)).toBe(0);
  });
});
