import { describe, it, expect } from 'vitest';
import { matchKey, titleOverlap, hasDistinguishingDiff } from './core';
import { decodeCursor, encodeCursor } from './api';
import { deltasForCreate } from './counters';

// Audit 2026-12-03 regression tests (F-2 merge guard, B-09 keyset cursor, B-05a counters).
describe('audit: matchKey separation (Omar cases)', () => {
  const k = (title: string, brand?: string) => matchKey({ title, brand: brand ?? null });
  it('PS5 Console vs DualSense separate', () => {
    expect(k('PlayStation 5 Console', 'Sony')).not.toBe(k('PlayStation 5 DualSense Wireless Controller', 'Sony'));
  });
  it('Portal vs Returnal PS5 separate', () => {
    expect(k('PlayStation Portal Remote Player', 'Sony')).not.toBe(k('Returnal PS5 Game', 'Sony'));
  });
  it('Arabic-only medicines separate', () => {
    expect(k('بانادول اكسترا 24 قرص')).not.toBe(k('بروفين 400 مجم 30 قرص'));
  });
  it('storage spec distinguishes variants (by design)', () => {
    expect(k('Sony PlayStation 5 Console 825GB', 'Sony')).not.toBe(k('PlayStation 5 Console - Sony', 'Sony'));
  });
  it('boundary: empty and digits-only titles do not throw', () => {
    expect(typeof k('')).toBe('string');
    expect(typeof k('12345')).toBe('string');
  });
});

describe('audit: distinguishing-word guard (F-2)', () => {
  it('front-load vs top-load washer: same coarse key, guard splits', () => {
    const a = 'Bosch Series 4 Washing Machine Front Load';
    const b = 'Bosch Series 4 Washing Machine Top Load';
    expect(matchKey({ title: a, brand: 'Bosch' })).toBe(matchKey({ title: b, brand: 'Bosch' }));
    expect(titleOverlap(a, b)).toBeGreaterThan(0.2); // overlap alone would NOT split
    expect(hasDistinguishingDiff(a, b)).toBe(true);
  });
  it('colour variants do not split', () => {
    expect(hasDistinguishingDiff('Philips Airfryer XL Connected Black', 'Philips Airfryer XL Connected White')).toBe(false);
  });
  it('same title does not split', () => {
    expect(hasDistinguishingDiff('iPhone 15 Pro 128GB', 'iPhone 15 Pro 128GB')).toBe(false);
  });
  it('split vs window AC splits', () => {
    expect(hasDistinguishingDiff('Carrier Split AC 1.5 HP', 'Carrier Window AC 1.5 HP')).toBe(true);
  });
});

describe('audit: keyset cursor type validation (B-09)', () => {
  it('string v on numeric sort rejected', () => {
    const raw = encodeCursor({ s: 'heat', v: 'abc' as never, id: 'p1' });
    expect(decodeCursor(raw, 'heat')).toBeNull();
  });
  it('numeric v on price sort accepted', () => {
    const raw = encodeCursor({ s: 'price', v: 1500, id: 'p1' });
    expect(decodeCursor(raw, 'price')).toEqual({ s: 'price', v: 1500, id: 'p1' });
  });
  it('numeric v on drop (string) sort rejected', () => {
    const raw = encodeCursor({ s: 'drop', v: 42 as never, id: 'p1' });
    expect(decodeCursor(raw, 'drop')).toBeNull();
  });
  it('string v on new sort accepted', () => {
    const raw = encodeCursor({ s: 'new', v: '2026-12-03T00:00:00Z', id: 'p1' });
    expect(decodeCursor(raw, 'new')).not.toBeNull();
  });
  it('NaN/Infinity v rejected', () => {
    expect(decodeCursor(encodeCursor({ s: 'heat', v: Number.NaN, id: 'p1' }), 'heat')).toBeNull();
  });
  it('empty id rejected', () => {
    expect(decodeCursor(encodeCursor({ s: 'heat', v: 5, id: '' }), 'heat')).toBeNull();
  });
});

describe('audit: counters category key (B-05a)', () => {
  it('null category -> cat:other', () => {
    expect(deltasForCreate('noon', null)).toContainEqual(['cat:other', 1]);
  });
  it('real category preserved', () => {
    expect(deltasForCreate('noon', 'phones')).toContainEqual(['cat:phones', 1]);
  });
});

describe('audit: matchKey word-order independence (A-13)', () => {
  const k = (title: string) => matchKey({ title, brand: null });
  it('marketing word position does not change the key', () => {
    expect(k('Bundle PlayStation 5 Console Slim')).toBe(k('PlayStation 5 Console Slim Bundle'));
  });
});

describe('audit C-6ب: distinguishing guard needs both sides', () => {
  it('marketing asymmetry does not split', () => {
    expect(hasDistinguishingDiff('Anker PowerCore 10000 Power Bank', 'Anker PowerCore 10000 Portable Power Bank')).toBe(false);
  });
  it('opposing variants still split', () => {
    expect(hasDistinguishingDiff('Bosch Series 4 Washing Machine Front Load', 'Bosch Series 4 Washing Machine Top Load')).toBe(true);
  });
});
