// Store-diversity ranking (2026-12-03): pure-function tests. The rule must surface every
// store's best product before any store's second-best, so newer stores (amazon-eg/noon)
// appear in heat-sorted browse/deals instead of being crowded out by one hot store.
import { describe, expect, it } from 'vitest';
import { diversifyByStore } from './shard';

type R = { id: string; store: string; heat: number };
const storeOf = (r: R) => r.store;
const heatOf = (r: R) => r.heat;
const mk = (store: string, heats: number[]): R[] => heats.map((h, i) => ({ id: `${store}-${i}`, store, heat: h }));

describe('diversifyByStore', () => {
  it('returns input unchanged when it fits the limit', () => {
    const rows = [...mk('a', [10, 5]), ...mk('b', [7])];
    expect(diversifyByStore(rows, 8, storeOf, heatOf)).toEqual(rows);
  });

  it('every store #1 (by heat) comes before any store #2', () => {
    // ikea floods the top by raw heat; amazon-eg's best is far below ikea's #4.
    const rows = [...mk('ikea', [357, 349, 336, 327]), ...mk('compumarts', [498, 377]), ...mk('noon', [288]), ...mk('amazon-eg', [127])]
      .sort((a, b) => b.heat - a.heat);
    const out = diversifyByStore(rows, 6, storeOf, heatOf);
    expect(out.map((r) => r.id)).toEqual(['compumarts-0', 'ikea-0', 'noon-0', 'amazon-eg-0', 'compumarts-1', 'ikea-1']);
  });

  it('amazon-eg appears in a 16-slot home rail even with 12 hotter stores', () => {
    const stores: [string, number][] = [['compumarts', 498], ['raya', 396], ['kimo', 369], ['ikea', 357], ['btech', 304], ['noon', 288], ['sigma', 236], ['dream2000', 200], ['jumia', 194], ['sourcebeauty', 192], ['tradeline', 170], ['amazon-eg', 127]];
    const rows = stores.flatMap(([s, h]) => mk(s, [h, h - 10, h - 20])).sort((a, b) => b.heat - a.heat);
    const out = diversifyByStore(rows, 16, storeOf, heatOf);
    expect(out.some((r) => r.store === 'amazon-eg')).toBe(true);
    expect(out.some((r) => r.store === 'noon')).toBe(true);
    expect(out).toHaveLength(16);
  });

  it('no duplicates and never exceeds the limit', () => {
    const rows = [...mk('a', [9, 8, 7, 6, 5]), ...mk('b', [4, 3, 2, 1])].sort((x, y) => y.heat - x.heat);
    const out = diversifyByStore(rows, 5, storeOf, heatOf);
    expect(new Set(out.map((r) => r.id)).size).toBe(out.length);
    expect(out).toHaveLength(5);
  });
});
