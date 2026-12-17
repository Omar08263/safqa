// Unit tests for the Turso D1-adapter codec + dual-router classification (full-move 2026-12-04).
import { describe, expect, it } from 'vitest';
import { __resetTursoBlocked, classify, decodeVal, encodeArg, isTursoQuotaBlock, mirrorable, routedDb, tursoBlockedRecently } from './tursodb';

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

describe('mirrorable: Turso split-schema writes are never mirrored to D1', () => {
  it.each([
    'UPDATE products SET checked_at=? WHERE id=?',
    'UPDATE products SET low=?, med30=?, drop_pct=?, drop_at=?, heat=?, checked_at=?, updated_at=? WHERE id=?',
    'UPDATE products SET heat=? WHERE id=?',
    'INSERT INTO offers (product_id,store,url,price) VALUES (?,?,?,?)',
    'UPDATE offers SET price=? WHERE product_id=?',
  ])('%s', (sql) => expect(mirrorable(sql)).toBe(false));
  it('still mirrors ordinary tables', () => {
    expect(mirrorable('UPDATE users SET last_seen=? WHERE id=?')).toBe(true);
    expect(mirrorable('INSERT INTO drops (product_id,old,new) VALUES (?,?,?)')).toBe(true);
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

describe('request coalescing (one subrequest per tick)', () => {
  it('statements issued together share ONE pipeline fetch; each gets its own result or error, in order', async () => {
    const { tursoAdapter } = await import('./tursodb');
    const calls: { requests: { type: string; stmt?: { sql: string } }[] }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_u: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      const results = body.requests.map((r: { type: string; stmt?: { sql: string } }) => {
        if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
        if (r.stmt!.sql.includes('BAD')) return { type: 'error', error: { message: 'no such table: BAD' } };
        return { type: 'ok', response: { type: 'execute', result: { cols: [{ name: 'v' }], rows: [[{ type: 'text', value: r.stmt!.sql }]] } } };
      });
      return new Response(JSON.stringify({ results }), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      const db = tursoAdapter({ TURSO_DB_URL: 'https://t.test', TURSO_DB_TOKEN: 'x' } as never);
      const [a, b, c] = await Promise.allSettled([
        db.prepare('SELECT 1').first<{ v: string }>(),
        db.prepare('SELECT BAD').all(),
        db.prepare('SELECT 3').bind(1).first<{ v: string }>(),
      ]);
      expect(calls.length).toBe(1);
      expect(calls[0]!.requests.length).toBe(4); // 3 executes + close
      expect(a.status === 'fulfilled' && a.value?.v).toBe('SELECT 1');
      expect(b.status).toBe('rejected');
      expect(c.status === 'fulfilled' && c.value?.v).toBe('SELECT 3');
      // A later tick is a new pipeline.
      await db.prepare('SELECT 4').first();
      expect(calls.length).toBe(2);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// 2026-12-17 incident: Turso free-plan read quota block took every turso-mode read down.
describe('turso quota block → D1 backup reads', () => {
  const blocked = new Error('turso: Operation was blocked: SQL read operations are forbidden (reads are blocked, do you need to upgrade your plan?)');
  const mkDb = (impl: { first?: () => Promise<unknown>; all?: () => Promise<unknown>; run?: () => Promise<unknown> }) => ({
    prepare: () => ({ bind: () => ({ first: impl.first ?? (async () => null), all: impl.all ?? (async () => ({ results: [] })), run: impl.run ?? (async () => ({})), raw: async () => [] }) }),
  });
  const mkEnv = (turso: 'blocked' | 'other', d1Row: unknown) => {
    const d1 = mkDb({ first: async () => d1Row, all: async () => ({ results: [d1Row] }), run: async () => ({ d1: true }) });
    return { d1, env: { DB: d1, TURSO_DB_URL: 'https://t.example', TURSO_DB_TOKEN: 'x', DB_PRIMARY: 'turso' }, err: turso === 'blocked' ? blocked : new Error('turso http 500: boom') };
  };
  it('detects the quota block text', () => {
    expect(isTursoQuotaBlock(blocked)).toBe(true);
    expect(isTursoQuotaBlock(new Error('turso http 500: boom'))).toBe(false);
  });
  it('falls back for reads only on the quota block, never for writes or other errors', async () => {
    __resetTursoBlocked();
    const realFetch = globalThis.fetch;
    for (const kind of ['blocked', 'other'] as const) {
      const { env, err } = mkEnv(kind, { key: 'k' });
      globalThis.fetch = (async () => new Response(JSON.stringify({ results: [{ type: 'error', error: { message: err.message.replace(/^turso: /, '') } }, { type: 'ok' }] }), { status: kind === 'blocked' ? 200 : 200 })) as typeof fetch;
      const db = routedDb(env as never);
      const read = db.prepare('SELECT key FROM settings LIMIT 1').first();
      if (kind === 'blocked') {
        await expect(read).resolves.toEqual({ key: 'k' });
        expect(tursoBlockedRecently()).toBe(true);
        await expect(db.prepare('UPDATE settings SET v=1').run()).rejects.toThrow(/blocked/);
      } else {
        await expect(read).rejects.toThrow();
      }
      __resetTursoBlocked();
    }
    globalThis.fetch = realFetch;
  });
});
