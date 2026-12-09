import { describe, expect, it } from 'vitest';
import { cleanPoints, isPlaceholderPrice, plausibleDrop } from './price-sanity';

describe('price sanity', () => {
  it('flags sentinel prices', () => {
    for (const v of [1_010_000, 1_000_000, 99999, 111111, 123456, 0, -1, Number.NaN]) expect(isPlaceholderPrice(v)).toBe(true);
    for (const v of [1010, 18999, 250, 54321, 100000]) expect(isPlaceholderPrice(v)).toBe(false);
  });
  it('drops sentinels and ×20 outliers from the history used for med30/low', () => {
    expect(cleanPoints([1010, 1010000, 990, 1050], 1010)).toEqual([1010, 990, 1050]);
    expect(cleanPoints([30, 1000, 900], 1000)).toEqual([1000, 900]);
  });
  it('never records a drop from a placeholder', () => {
    expect(plausibleDrop(1_010_000, 1010)).toBe(false);
    expect(plausibleDrop(1299, 999)).toBe(true);
  });
});
