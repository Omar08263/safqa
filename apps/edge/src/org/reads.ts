// D1 rows-read meter for the AI organisation. The free tier is 5M rows read/day for the WHOLE site (it ran out daily from
// Nov 25 until 01e8e80), so the org gets a hard share (ORG_READ_BUDGET, default 200k/day) counted from D1's own
// meta.rows_read on every query; past the share, agents back off until the next day. All org queries are indexed + LIMITed.
const RAW = Symbol('orgraw');
type Count = (rows: number) => void;
function stmt(s: D1PreparedStatement, count: Count): D1PreparedStatement {
  return new Proxy(s, {
    get(t, k) {
      if (k === RAW) return t;
      if (k === 'bind') return (...a: unknown[]) => stmt(t.bind(...a), count);
      if (k === 'all' || k === 'run') return async () => { const r = await t[k](); count(Number((r as D1Result).meta?.rows_read ?? 0)); return r; };
      if (k === 'first') return async (col?: string) => { const r = await t.all<Record<string, unknown>>(); count(Number(r.meta?.rows_read ?? 0)); const row = r.results[0] ?? null; return col ? (row ? row[col] ?? null : null) : row; };
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(t) : v;
    },
  });
}
export function readMetered(db: D1Database, count: Count): D1Database {
  return new Proxy(db, {
    get(t, k) {
      if (k === 'prepare') return (q: string) => stmt(t.prepare(q), count);
      if (k === 'batch') return async (ss: D1PreparedStatement[]) => { const r = await t.batch(ss.map((s) => (s as unknown as Record<symbol, D1PreparedStatement>)[RAW] ?? s)); r.forEach((x) => count(Number(x.meta?.rows_read ?? 0))); return r; };
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(t) : v;
    },
  });
}
export const readBudget = (env: unknown) => Math.max(20_000, Number((env as { ORG_READ_BUDGET?: string }).ORG_READ_BUDGET ?? 200_000));

/** Tiny per-instance memo (DO memory): no D1/KV writes at all for cached reads. */
const mem = new Map<string, { exp: number; v: unknown }>();
export async function cached<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const h = mem.get(key);
  if (h && h.exp > Date.now()) return h.v as T;
  const v = await fn();
  mem.set(key, { exp: Date.now() + ttlSec * 1000, v });
  return v;
}
