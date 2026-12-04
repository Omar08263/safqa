// Unit tests for the Turso D1-adapter codec + dual-router classification (full-move 2026-12-04).
import { describe, expect, it } from 'vitest';
import { classify, decodeVal, encodeArg, mirrorable } from './tursodb';

describe('encodeArg / decodeVal', () => {
  it('round-trips scalar types', () => {
    expect(encodeArg(null)).toEqual({ type: 'null' });
    expect(encodeArg(undefined)).toEqual({ type: 'null' });
    expect(encodeArg(42)).toEqual({ type: 'integer', value: '42' });
    expect(encodeArg(4.5)).toEqual({ type: 'float', value: 4.5 });
    expect(encodeArg('x')).toEqual({ type: 'text', value: 'x' });
    expect(encodeArg(true)).toEqual({ type: 'integer', value: '1' });
    expect(decodeVal({ type: 'integer', value: '42' })).toBe(42);
    expect(decodeVal({ type: 'float', value: 4.5 })).toBe(4.5);
    expect(decodeVal({ type: 'text', value: 'x' })).toBe('x');
    expect(decodeVal({ type: 'null' })).toBeNull();
    expect(decodeVal(null)).toBeNull();
  });
  it('round-trips blobs', () => {
    const u8 = new Uint8Array([1, 2, 250]);
    const enc = encodeArg(u8);
    expect(enc.type).toBe('blob');
    expect([...(decodeVal(enc) as Uint8Array)]).toEqual([1, 2, 250]);
  });
});

describe('classify', () => {
  it('reads vs writes', () => {
    expect(classify('SELECT * FROM users')).toBe('read');
    expect(classify('  select 1')).toBe('read');
    expect(classify('WITH x AS (SELECT 1) SELECT * FROM x')).toBe('read');
    expect(classify('WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x')).toBe('write');
    expect(classify('INSERT INTO t VALUES (?)')).toBe('write');
    expect(classify('UPDATE t SET a=?')).toBe('write');
    expect(classify('DELETE FROM t WHERE id=?')).toBe('write');
    expect(classify('INSERT INTO rate (key) VALUES (?) ON CONFLICT(key) DO UPDATE SET count=1 RETURNING count')).toBe('write');
  });
});

describe('mirrorable', () => {
  it('mirrors normal app tables', () => {
    expect(mirrorable('INSERT INTO users (id) VALUES (?)')).toBe(true);
    expect(mirrorable('SELECT * FROM flags ORDER BY key')).toBe(true);
    expect(mirrorable('INSERT INTO catalog_counters (key,n) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET n=n+excluded.n')).toBe(true);
    expect(mirrorable('SELECT id,heat FROM catalog WHERE id IN (?)')).toBe(true); // read via Turso VIEW
  });
  it('never mirrors D1-only pieces', () => {
    expect(mirrorable('INSERT INTO catalog_fts (rowid, text) SELECT rowid, ? FROM catalog WHERE id=?')).toBe(false);
    expect(mirrorable('INSERT INTO catalog (id) VALUES (?)')).toBe(false);
    expect(mirrorable('UPDATE catalog SET heat=? WHERE id=?')).toBe(false);
    expect(mirrorable('DELETE FROM products')).toBe(false);
    expect(mirrorable('INSERT INTO products (id,title_ar,title_en,deal_score) VALUES (?,?,?,?)')).toBe(false);
    expect(mirrorable('SELECT id,title_en,deal_score FROM products')).toBe(false);
  });
});
