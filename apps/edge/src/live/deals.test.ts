import { afterEach, describe, expect, it } from 'vitest';
import { classifyLive, isNew, noteLive, pendingLive, takeLive } from './deals';

const base = { id: 'p1', url: 'https://kimostore.net/products/x', store: 'kimo', title: 'Xiaomi Redmi Note 14 Pro 256GB', price: 9000, via: 'edge' as const };

describe('classifyLive', () => {
  afterEach(() => { takeLive(); });
  it('real observed drop ≥5% is a deal', () => {
    const d = classifyLive({ ...base, prev: 10000 });
    expect(d?.proof).toBe('drop'); expect(d?.pct).toBe(10); expect(d?.was).toBe(10000); expect(d?.key).toBe('p1');
  });
  it('tiny drop is not news', () => { expect(classifyLive({ ...base, prev: 9200 })).toBeNull(); });
  it('store «was» price alone never qualifies (no history fields)', () => { expect(classifyLive({ ...base })).toBeNull(); });
  it('placeholder / implausible previous prices are ignored', () => {
    expect(classifyLive({ ...base, prev: 1_010_000 })).toBeNull();
    expect(classifyLive({ ...base, price: 100, prev: 10000 })).toBeNull(); // −99% = parse error / variant, not a deal
  });
  it('below 30-day median ≥8%', () => {
    const d = classifyLive({ ...base, prev: 9100, med30: 10000 });
    expect(d?.proof).toBe('median'); expect(d?.pct).toBe(10);
  });
  it('new low needs ≥3 observations', () => {
    expect(classifyLive({ ...base, prev: 9100, low: 9400, points: 2 })).toBeNull();
    expect(classifyLive({ ...base, prev: 9100, low: 9400, points: 5 })?.proof).toBe('low');
  });
  it('rejects junk titles, out of stock and bad urls', () => {
    expect(classifyLive({ ...base, prev: 10000, title: 'Xiaomi' })).toBeNull();
    expect(classifyLive({ ...base, prev: 10000, inStock: false })).toBeNull();
    expect(classifyLive({ ...base, prev: 10000, url: 'javascript:alert(1)' })).toBeNull();
  });
  it('drop outranks median at the same %', () => {
    const a = classifyLive({ ...base, prev: 10000 })!; const b = classifyLive({ ...base, prev: 9050, med30: 10000 })!;
    expect(a.score).toBeGreaterThan(b.score);
  });
  it('buffer dedupes by key and keeps the cheapest', () => {
    noteLive({ ...base, prev: 10000 }); noteLive({ ...base, price: 8500, prev: 10000 }); noteLive({ ...base, price: 8800, prev: 10000 });
    expect(pendingLive()).toBe(1); expect(takeLive()[0]!.p).toBe(8500); expect(pendingLive()).toBe(0);
  });
  it('«جديد» lasts 6 h', () => {
    const now = Date.parse('2026-12-09T12:00:00Z');
    expect(isNew({ detectedAt: '2026-12-09T07:00:00Z' }, now)).toBe(true);
    expect(isNew({ detectedAt: '2026-12-09T05:00:00Z' }, now)).toBe(false);
  });
});
