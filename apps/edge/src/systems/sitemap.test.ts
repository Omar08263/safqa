import { describe, expect, it } from 'vitest';
import { sitemapRange } from './api';

describe('sitemap shards', () => {
  it('cover every product id exactly once', () => {
    const ranges = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => sitemapRange(n)!);
    expect(ranges[0]).toEqual(['p0', 'p2']);
    expect(ranges[7]).toEqual(['pe', 'q']);
    for (let i = 1; i < ranges.length; i++) expect(ranges[i]![0]).toBe(ranges[i - 1]![1]);
    for (const id of ['p00000000000000000000', 'p1fffffffffffffffffff', 'p7a23b429d2c886b37c00', 'pffffffffffffffffffff']) {
      expect(ranges.filter(([lo, hi]) => id >= lo && id < hi)).toHaveLength(1);
    }
  });
  it('rejects unknown shards', () => {
    expect(sitemapRange(8)).toBeNull();
    expect(sitemapRange(-1)).toBeNull();
    expect(sitemapRange(Number.NaN)).toBeNull();
  });
});
