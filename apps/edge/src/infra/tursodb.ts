// 🗄️ Turso (libSQL over HTTPS) as a D1Database-compatible binding + the dual router
// (full-move 2026-12-04, Omar: «كل شئ انقله ل turso»).
//
// tursoAdapter(env): implements prepare/bind/first/all/run/raw/batch/exec over the
// libSQL /v2/pipeline HTTP API (TURSO_DB_URL + TURSO_DB_TOKEN secrets), returning
// D1-shaped results ({results, meta:{rows_read, rows_written, changes, last_row_id}}).
//
// routedDb(env): wraps the real D1 binding + the Turso adapter behind the same
// D1Database interface, so the ~650 existing env.DB call sites need no changes.
// Mode from env.DB_PRIMARY:
//   'd1'   — D1 only (pre-move behaviour; Turso untouched).
//   'dual' — reads: D1, on error Turso. writes: D1 + Turso mirror (best-effort).
//   'turso'— PERMANENT architecture (Omar 2026-12-04: «كل شئ ع turso والاحتياط فقط
//            cloudflare دائما»): reads: Turso ONLY — D1 is never read for service;
//            a Turso failure degrades honestly (failover tiers above), never a
//            silent D1 read. writes: Turso + D1 silent backup mirror (best-effort,
//            nothing depends on it, its quota is never the site's budget).
// Default 'dual'. Flip = redeploy with the var (instant rollback the same way).
//
// Read-fallback honesty rule: if the primary THROWS and the secondary answers
// "empty" (first→null / all→[]), the primary error is rethrown for `users` reads
// only — "user not found" must never be fabricated during an outage (it would
// create duplicate accounts in google()/register()). Everywhere else an empty
// secondary answer is accepted (sessions→401, flags→defaults, lists→empty).
//
// Mirror exclusions (statements that must never be mirrored to Turso):
//   • catalog_fts (D1 FTS5 search index; Turso catalog search uses LIKE).
//   • writes to the D1 `catalog` table (Turso holds the split products/offers
//     schema + a read-only `catalog` VIEW; split writes already mirror via
//     mirrorProductToTurso in catalog/shard.ts).
//   • the legacy D1 `products` snapshot table (name collision with Turso's
//     catalog `products`; detected by its legacy columns / snapshot rebuild).
// Reads from `catalog` ARE routed (the Turso VIEW answers in D1 shape).
import type { Env } from '../util';

type Row = Record<string, unknown>;
interface StmtLike { sql: string; args: unknown[] }

// ---------------------------------------------------------------- classification
const WRITE_KW = /\b(insert|update|delete|replace)\b/i;
export function classify(sql: string): 'read' | 'write' {
  const s = sql.replace(/^\s*(--[^\n]*\n\s*)*/g, '').trimStart();
  const kw = (s.match(/^[a-z]+/i)?.[0] ?? '').toUpperCase();
  if (kw === 'SELECT' || kw === 'PRAGMA' || kw === 'EXPLAIN') return 'read';
  if (kw === 'WITH') return WRITE_KW.test(s) ? 'write' : 'read';
  return 'write';
}

/** Tables whose reads must never fabricate "empty" during a primary outage. */
const NO_FAKE_EMPTY = /\bfrom\s+users\b/i;

export function mirrorable(sql: string): boolean {
  if (/catalog_fts/i.test(sql)) return false;
  // Temporary: `access_codes` has no D1 copy yet (migration 0021 pending) — skip the
  // noisy failing mirror until then; Turso is the only read path for this table.
  if (/\baccess_codes\b/i.test(sql)) return false;
  // legacy snapshot `products` (D1-only): legacy columns or the snapshot rebuild shape
  if (/\bproducts\b/i.test(sql) && /(title_en|deal_score|median30|min90|delete\s+from\s+products|insert\s+into\s+products)/i.test(sql)) return false;
  // Turso's SPLIT schema (products/offers) has no D1 twin: D1 `products` is the legacy snapshot table and D1 has no `offers`.
  // Mirroring those writes only produced "no such column: low / checked_at" errors every cron tick (the D1 backup of
  // catalog changes is done explicitly with the catalog-shaped statement by d1BackupMirror / mirrorProductToTurso).
  if (/\b(insert\s+(or\s+\w+\s+)?into|update|delete\s+from|replace\s+into)\s+offers\b/i.test(sql)) return false;
  if (/\b(insert\s+(or\s+\w+\s+)?into|update|delete\s+from|replace\s+into)\s+products\b/i.test(sql) && /\b(low|med30|checked_at|heat|hot|cold|drop_pct|drop_at|mkey|gtin|first_seen|n_offers)\b/i.test(sql)) return false;
  // writes to the D1 catalog table (split-schema mirror lives in catalog/shard.ts)
  if (classify(sql) === 'write' && /(insert\s+into|update|delete\s+from|replace\s+into)\s+catalog(?![\w])/i.test(sql)) return false;
  return true;
}

// ---------------------------------------------------------------- libSQL value codec
type TArg = { type: string; value?: unknown };
export function encodeArg(v: unknown): TArg {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  if (typeof v === 'bigint') return { type: 'integer', value: String(v) };
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const u8 = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    let bin = ''; for (const b of u8) bin += String.fromCharCode(b);
    return { type: 'blob', value: btoa(bin) };
  }
  return { type: 'text', value: String(v) };
}
export function decodeVal(c: { type?: string; value?: unknown } | null | undefined): unknown {
  if (!c || c.type === 'null' || c.value === null || c.value === undefined) return null;
  if (c.type === 'integer' || c.type === 'float') return Number(c.value);
  if (c.type === 'blob') {
    let bin: string;
    try { bin = atob(String(c.value)); } catch { throw new Error('turso invalid blob base64'); }
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  return c.value;
}

interface PipeResult { cols: { name: string }[]; rows: { type?: string; value?: unknown }[][]; affected_row_count?: number; last_insert_rowid?: string | null; rows_read?: number; rows_written?: number; query_duration_ms?: number }

async function pipeline(env: Env, stmts: StmtLike[], timeoutMs = 10_000): Promise<PipeResult[]> {
  const r = await fetch(`${env.TURSO_DB_URL}/v2/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.TURSO_DB_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ requests: [...stmts.map((s) => ({ type: 'execute', stmt: { sql: s.sql, args: s.args.map(encodeArg) } })), { type: 'close' }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`turso http ${r.status}: ${(await r.text().catch(() => '')).slice(0, 140)}`);
  const j = (await r.json()) as { results?: { type?: string; response?: { result?: PipeResult }; error?: { message?: string } }[] };
  const out: PipeResult[] = [];
  for (const x of j.results ?? []) {
    if (x.type === 'error') throw new Error(`turso: ${(x.error?.message ?? 'error').slice(0, 200)}`);
    if (x.response?.result) out.push(x.response.result);
  }
  return out;
}

// ---------------------------------------------------------------- request coalescing
// 2026-12-09: every Turso statement used to be its own HTTPS fetch, i.e. one
// Workers subrequest. On the free plan (50 subrequests / invocation) the Hub
// overview fan-out, the */10 cron and hunter batches hit «Too many subrequests»
// and 500'd. Single statements issued in the same tick (Promise.all fan-outs)
// are now sent together in ONE /v2/pipeline call. Each statement still gets its
// own result or error (Hrana keeps processing after a failed request), and
// order is preserved. Transactions (batch) keep their own direct pipeline.
type Pending = { stmt: StmtLike; resolve: (r: PipeResult | undefined) => void; reject: (e: unknown) => void };
const COALESCE_MAX = 24;

async function flushQueue(env: Env, items: Pending[]): Promise<void> {
  try {
    const r = await fetch(`${env.TURSO_DB_URL}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURSO_DB_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [...items.map((p) => ({ type: 'execute', stmt: { sql: p.stmt.sql, args: p.stmt.args.map(encodeArg) } })), { type: 'close' }] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`turso http ${r.status}: ${(await r.text().catch(() => '')).slice(0, 140)}`);
    const j = (await r.json()) as { results?: { type?: string; response?: { result?: PipeResult }; error?: { message?: string } }[] };
    const res = j.results ?? [];
    items.forEach((p, i) => {
      const x = res[i];
      if (!x) p.reject(new Error('turso: missing result'));
      else if (x.type === 'error') p.reject(new Error(`turso: ${(x.error?.message ?? 'error').slice(0, 200)}`));
      else p.resolve(x.response?.result);
    });
  } catch (e) {
    for (const p of items) p.reject(e);
  }
}

/** Per-adapter coalescer. An adapter lives inside ONE request/invocation (routedDb
 * is built per request), so a shared fetch never crosses request contexts. */
export type Coalescer = (stmt: StmtLike) => Promise<PipeResult | undefined>;
export function makeCoalescer(env: Env): Coalescer {
  let q: Pending[] | null = null;
  return (stmt) => new Promise((resolve, reject) => {
    if (!q) {
      const mine: Pending[] = [];
      q = mine;
      setTimeout(() => {
        if (q === mine) q = null;
        for (let i = 0; i < mine.length; i += COALESCE_MAX) void flushQueue(env, mine.slice(i, i + COALESCE_MAX));
      }, 0);
    }
    q.push({ stmt, resolve, reject });
  });
}

const toRows = (res: PipeResult): Row[] => res.rows.map((row) => Object.fromEntries(res.cols.map((c, i) => [c.name, decodeVal(row[i])])));
const metaOf = (res: PipeResult) => ({
  duration: res.query_duration_ms ?? 0,
  size_after: 0,
  rows_read: res.rows_read ?? res.rows.length,
  rows_written: res.rows_written ?? res.affected_row_count ?? 0,
  last_row_id: res.last_insert_rowid != null ? Number(res.last_insert_rowid) : 0,
  changed_db: (res.affected_row_count ?? 0) > 0,
  changes: res.affected_row_count ?? 0,
});

// ---------------------------------------------------------------- Turso adapter (D1-shaped)
class TursoStmt {
  constructor(private env: Env, public sql: string, public args: unknown[] = [], private co: Coalescer = makeCoalescer(env)) {}
  bind(...a: unknown[]) { return new TursoStmt(this.env, this.sql, a, this.co); }
  async first<T = Row>(col?: string): Promise<T | null> {
    const res = await this.co({ sql: this.sql, args: this.args });
    const rows = res ? toRows(res) : [];
    const row = rows[0] ?? null;
    return (col ? (row ? (row[col] ?? null) : null) : row) as T | null;
  }
  async all<T = Row>() {
    const res = await this.co({ sql: this.sql, args: this.args });
    return { success: true, results: (res ? toRows(res) : []) as T[], meta: res ? metaOf(res) : metaOf({ cols: [], rows: [] }) };
  }
  async run() {
    const res = await this.co({ sql: this.sql, args: this.args });
    return { success: true, results: [] as Row[], meta: res ? metaOf(res) : metaOf({ cols: [], rows: [] }) };
  }
  async raw<T = unknown[]>() {
    const res = await this.co({ sql: this.sql, args: this.args });
    return (res ? res.rows.map((row) => row.map(decodeVal)) : []) as T[];
  }
}

export function tursoAdapter(env: Env): D1Database {
  const co = makeCoalescer(env);
  const db = {
    prepare: (sql: string) => new TursoStmt(env, sql, [], co),
    batch: async (stmts: TursoStmt[]) => {
      if (!stmts.length) return [];
      // One pipeline = one connection: BEGIN IMMEDIATE … COMMIT is transactional;
      // any statement error rolls the whole batch back (D1 batch semantics).
      try {
        const results = await pipeline(env, [{ sql: 'BEGIN IMMEDIATE', args: [] }, ...stmts.map((s) => ({ sql: s.sql, args: s.args })), { sql: 'COMMIT', args: [] }]);
        return results.slice(1, 1 + stmts.length).map((res) => ({ success: true, results: toRows(res), meta: metaOf(res) }));
      } catch (e) {
        await pipeline(env, [{ sql: 'ROLLBACK', args: [] }]).catch(() => undefined);
        throw e;
      }
    },
    exec: async (sql: string) => {
      const parts = sql.split(';').map((x) => x.trim()).filter(Boolean);
      const t0 = Date.now();
      if (parts.length) await pipeline(env, parts.map((p) => ({ sql: p, args: [] })));
      return { count: parts.length, duration: Date.now() - t0 };
    },
    dump: async () => { throw new Error('turso adapter: dump unsupported'); },
    withSession: () => db,
  };
  return db as unknown as D1Database;
}

// ---------------------------------------------------------------- quota block (2026-12-17)
// Turso's free plan answers «Operation was blocked: SQL read operations are forbidden
// (reads are blocked …)» once the monthly read quota is gone, until it resets. In
// turso mode that took every D1-twinned read (users, settings, announcements, catalog,
// admin tables…) down with it, although D1 holds the silent-backup copy of exactly
// those tables. Reads of mirrorable tables now fall back to that copy ONLY for this
// specific quota block; writes still go to Turso alone (fail honestly) and any other
// Turso error still throws. Health keeps reporting the serving DB as down.
const TURSO_BLOCKED = /reads are blocked|read operations are forbidden|operation was blocked/i;
export const isTursoQuotaBlock = (e: unknown): boolean => TURSO_BLOCKED.test(String((e as { message?: string })?.message ?? e));
let tursoBlockedAt = 0;
/** True when a Turso quota block was seen in this isolate within the last 10 minutes. */
export const tursoBlockedRecently = (now = Date.now()): boolean => tursoBlockedAt > 0 && now - tursoBlockedAt < 600_000;
export const __resetTursoBlocked = () => { tursoBlockedAt = 0; };

// ---------------------------------------------------------------- dual router
export type DbMode = 'd1' | 'dual' | 'turso';
export function dbMode(env: Env): DbMode {
  if (!env.TURSO_DB_URL || !env.TURSO_DB_TOKEN) return 'd1';
  const m = (env.DB_PRIMARY ?? 'dual').toLowerCase();
  return m === 'turso' || m === 'd1' ? m : 'dual';
}

const MIRROR_MS = 800;
async function mirror(p: Promise<unknown>, sql: string) {
  try {
    await Promise.race([p, new Promise((res) => setTimeout(res, MIRROR_MS))]);
  } catch (e) { console.log('[db-mirror]', sql.slice(0, 80), String(e).slice(0, 120)); }
}

class RoutedStmt {
  // tursoOnly: permanent architecture — reads never fall back to D1, writes never
  // land on D1 as the service copy (D1 mirror after Turso success only).
  constructor(private primary: D1Database, private secondary: D1Database | null, public sql: string, public args: unknown[] = [], private tursoOnly = false) {}
  bind(...a: unknown[]) { return new RoutedStmt(this.primary, this.secondary, this.sql, a, this.tursoOnly); }
  private p() { return this.primary.prepare(this.sql).bind(...this.args); }
  private s() { return this.secondary!.prepare(this.sql).bind(...this.args); }
  /** Read fallback to the secondary: always in dual mode; in turso mode only on the quota block. */
  private readFallbackOk(e: unknown): boolean {
    if (!this.secondary || !mirrorable(this.sql)) return false;
    if (!this.tursoOnly) return true;
    if (!isTursoQuotaBlock(e)) return false;
    tursoBlockedAt = Date.now();
    return true;
  }

  async first<T = Row>(col?: string): Promise<T | null> {
    if (classify(this.sql) === 'write') { // e.g. INSERT … RETURNING
      try {
        const r = await this.p().first<T>(col);
        if (this.secondary && mirrorable(this.sql)) await mirror(this.s().run(), this.sql);
        return r;
      } catch (e) {
        // Write landed on the secondary instead (primary down): truthful success,
        // the backfill reconciles the primary copy. Never in tursoOnly mode: a
        // D1-only write would diverge from the Turso service copy.
        if (!this.tursoOnly && this.secondary && mirrorable(this.sql)) return this.s().first<T>(col);
        throw e;
      }
    }
    try { return await this.p().first<T>(col); }
    catch (e) {
      if (!this.readFallbackOk(e)) throw e;
      const r = await this.s().first<T>(col).catch(() => null);
      if (r === null && NO_FAKE_EMPTY.test(this.sql)) throw e;
      return r;
    }
  }
  async all<T = Row>() {
    if (classify(this.sql) === 'write') {
      const r = await this.p().all<T>();
      if (this.secondary && mirrorable(this.sql)) await mirror(this.s().run(), this.sql);
      return r;
    }
    try { return await this.p().all<T>(); }
    catch (e) {
      if (!this.readFallbackOk(e)) throw e;
      const r = await this.s().all<T>().catch(() => null);
      if (!r || (!r.results.length && NO_FAKE_EMPTY.test(this.sql))) throw e;
      return r;
    }
  }
  async run() {
    let out: unknown; let err: unknown;
    try { out = await this.p().run(); } catch (e) { err = e; }
    if (this.secondary && mirrorable(this.sql)) {
      if (err) {
        // Primary refused the write (e.g. D1 quota): the secondary accepting it is a
        // truthful success — the other copy is reconciled by the backfill.
        // tursoOnly: never — the write must land on Turso or fail honestly.
        if (!this.tursoOnly) { try { return await this.s().run(); } catch { throw err; } }
      } else {
        await mirror(this.s().run(), this.sql);
      }
    }
    if (err) throw err;
    return out;
  }
  async raw<T = unknown[]>() {
    try { return await this.p().raw<T>(); }
    catch (e) {
      if (!this.readFallbackOk(e)) throw e;
      return this.s().raw<T>();
    }
  }
}

/** Wrap rawEnv.DB (real D1) with the Turso router per env.DB_PRIMARY. */
export function routedDb(env: Env): D1Database {
  const mode = dbMode(env);
  if (mode === 'd1') return env.DB;
  const turso = tursoAdapter(env);
  const tursoOnly = mode === 'turso';
  const primary = tursoOnly ? turso : env.DB;
  const secondary = tursoOnly ? env.DB : turso;
  const db = {
    prepare: (sql: string) => new RoutedStmt(primary, secondary, sql, [], tursoOnly),
    batch: async (stmts: RoutedStmt[]) => {
      const pStmts = stmts.map((s) => primary.prepare(s.sql).bind(...s.args));
      let out: unknown; let err: unknown;
      try { out = await primary.batch(pStmts as never); } catch (e) { err = e; }
      const mStmts = stmts.filter((s) => mirrorable(s.sql)).map((s) => secondary.prepare(s.sql).bind(...s.args));
      if (mStmts.length) {
        if (err) {
          if (!tursoOnly) { try { return await secondary.batch(mStmts as never); } catch { throw err; } }
        } else {
          await mirror(secondary.batch(mStmts as never), `batch(${mStmts.length})`);
        }
      }
      if (err) throw err;
      return out;
    },
    exec: async (sql: string) => {
      const out = await primary.exec(sql);
      if (mirrorable(sql)) await mirror(secondary.exec(sql), sql);
      return out;
    },
    dump: () => env.DB.dump(),
    withSession: () => db,
    // Raw D1 handle for the silent-backup mirror of catalog-shaped writes in
    // turso mode (catalog/api.ts writeCatalog). Never used for service reads.
    __rawD1: env.DB,
  };
  return db as unknown as D1Database;
}

/** True when Turso is the sole service database (permanent architecture). */
export const isTursoPrimary = (env: Env): boolean => dbMode(env) === 'turso';

/** Best-effort silent-backup mirror of one D1-shaped statement (turso mode only). */
export async function d1BackupMirror(env: Env, sql: string, args: unknown[]): Promise<void> {
  const raw = (env.DB as unknown as { __rawD1?: D1Database }).__rawD1;
  if (!raw) return;
  await mirror(raw.prepare(sql).bind(...args).run(), sql);
}
