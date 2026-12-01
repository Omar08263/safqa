import { describe, expect, it } from 'vitest';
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
