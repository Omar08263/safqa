// Unit tests for the 2026-12-03 D1 read-quota fixes: keyset browse cursors + summary-counter deltas.
// Pure functions only — no D1. The SQL shapes are additionally guarded by d1-scans.test.ts (cron paths).
import { describe, expect, it } from 'vitest';
import { browseOrder, cursorOf, decodeCursor, encodeCursor, keysetClause } from './api';
import { deltasForCreate, deltasForSave } from './counters';

describe('keyset cursors', () => {
  it('round-trips encode/decode', () => {
    const c = { s: 'heat', v: 123.5, id: 'pabc' };
    expect(decodeCursor(encodeCursor(c), 'heat')).toEqual(c);
  });
  it('rejects garbage and sort mismatches', () => {
    expect(decodeCursor('not-base64!!', 'heat')).toBeNull();
    expect(decodeCursor(encodeCursor({ s: 'price', v: 10, id: 'p1' }), 'heat')).toBeNull();
    expect(decodeCursor(null, 'heat')).toBeNull();
    expect(decodeCursor('', 'heat')).toBeNull();
  });
  it('builds DESC keyset for heat (value < v OR (= v AND id >))', () => {
    const ks = keysetClause('heat', { s: 'heat', v: 50, id: 'p9' });
    expect(ks.sql).toBe('(c.heat < ? OR (c.heat = ? AND c.id > ?))');
    expect(ks.binds).toEqual([50, 50, 'p9']);
  });
  it('builds ASC keyset for price', () => {
    const ks = keysetClause('price', { s: 'price', v: 999, id: 'p2' });
    expect(ks.sql).toBe('(c.price > ? OR (c.price = ? AND c.id > ?))');
  });
  it('builds keysets for drop/new on timestamp columns', () => {
    expect(keysetClause('drop', { s: 'drop', v: '2026-12-01T00:00:00Z', id: 'p1' }).sql).toContain('c.drop_at < ?');
    expect(keysetClause('new', { s: 'new', v: '2026-12-01T00:00:00Z', id: 'p1' }).sql).toContain('c.first_seen < ?');
  });
  it('cursorOf picks the sort value from the row', () => {
    const r = { id: 'p7', heat: 42, price: 1500, drop_at: '2026-12-02T00:00:00Z', first_seen: '2026-11-01T00:00:00Z' };
    expect(cursorOf('heat', r)).toEqual({ s: 'heat', v: 42, id: 'p7' });
    expect(cursorOf('price', r).v).toBe(1500);
    expect(cursorOf('drop', r).v).toBe('2026-12-02T00:00:00Z');
    expect(cursorOf('new', r).v).toBe('2026-11-01T00:00:00Z');
    expect(cursorOf('heat', { id: 'p8' }).v).toBe(0);
  });
  it('browseOrder always ends with the id tie-break', () => {
    for (const s of ['heat', 'price', '-price', 'drop', 'new']) expect(browseOrder(s)).toMatch(/, c\.id ASC$/);
  });
});

describe('counter deltas', () => {
  it('create bumps products/offers/store/cat by 1', () => {
    expect(deltasForCreate('noon', 'phones')).toEqual([['products', 1], ['offers', 1], ['store:noon', 1], ['cat:phones', 1]]);
  });
  it('save with no offer/store change is a no-op', () => {
    expect(deltasForSave({ n_offers: 3, store: 'kimo' }, 3, 'kimo')).toEqual([]);
  });
  it('save with an added offer bumps offers only', () => {
    expect(deltasForSave({ n_offers: 2, store: 'kimo' }, 3, 'kimo')).toEqual([['offers', 1]]);
  });
  it('save with a best-store move shifts the store counters', () => {
    expect(deltasForSave({ n_offers: 2, store: 'kimo' }, 2, 'noon')).toEqual([['store:kimo', -1], ['store:noon', 1]]);
  });
  it('save with both changes combines deltas', () => {
    expect(deltasForSave({ n_offers: 1, store: 'kimo' }, 4, 'raya')).toEqual([['offers', 3], ['store:kimo', -1], ['store:raya', 1]]);
  });
});
