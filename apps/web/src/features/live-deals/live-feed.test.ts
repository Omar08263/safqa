import { describe, expect, it } from 'vitest';
import { isNewDeal, mergeDeals, type LiveDeal } from './live-core';

const d = (key: string, seq: number, p = 100): LiveDeal => ({ key, id: key, url: `https://x.test/${key}`, store: 's', storeAr: 'س', t: 'منتج تجريبي للاختبار', img: null, cat: null, p, was: 120, pct: 16.7, proof: 'drop', score: 50, detectedAt: '2026-12-09T10:00:00Z', via: 'edge', seq, publishedAt: '2026-12-09T10:00:01Z' });

describe('live feed', () => {
  it('merges newest-first, one per key', () => {
    const m = mergeDeals([d('a', 1), d('b', 2)], [d('a', 5, 90), d('c', 3)]);
    expect(m.map((x) => `${x.key}${x.seq}`)).toEqual(['a5', 'c3', 'b2']);
    expect(m[0]!.p).toBe(90);
  });
  it('caps the list', () => { expect(mergeDeals([], Array.from({ length: 60 }, (_, i) => d(`k${i}`, i)), 40)).toHaveLength(40); });
  it('«جديد» for 6 h after publish', () => {
    expect(isNewDeal(d('a', 1), Date.parse('2026-12-09T15:59:00Z'))).toBe(true);
    expect(isNewDeal(d('a', 1), Date.parse('2026-12-09T16:01:00Z'))).toBe(false);
  });
});

import { safeHttpUrl, safeNavPath } from './live-feed';

describe('safeNavPath & safeHttpUrl', () => {
  it('allows relative paths and safqaeg.pages.dev for navigation', () => {
    expect(safeNavPath('/p/123')).toBe('/p/123');
    expect(safeNavPath('/hot?tab=drops')).toBe('/hot?tab=drops');
    expect(safeNavPath('https://safqaeg.pages.dev/p/abc?x=1')).toBe('/p/abc?x=1');
  });
  it('blocks XSS schemes, protocol-relative, and external origins', () => {
    expect(safeNavPath('javascript:alert(1)')).toBeNull();
    expect(safeNavPath('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeNavPath('//evil.example/phish')).toBeNull();
    expect(safeNavPath('https://evil.example/p/123')).toBeNull();
    expect(safeNavPath('')).toBeNull();
  });
  it('allows relative paths and https URLs only in safeHttpUrl', () => {
    expect(safeHttpUrl('/icon-192.png')).toBe('/icon-192.png');
    expect(safeHttpUrl('https://cdn.example.com/img.webp')).toBe('https://cdn.example.com/img.webp');
    expect(safeHttpUrl('http://insecure.example.com/a.png')).toBeNull();
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
  });
});
