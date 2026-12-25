// D1 write-budget meter + guard.
// Facts (verified Nov 2026, developers.cloudflare.com/d1/platform/pricing): the Workers Free plan allows
// 100,000 rows written per day PER ACCOUNT (all databases together), resetting 00:00 UTC (02:00 Cairo);
// index entries count as extra written rows. When exceeded, every write on the account fails until reset.
// So: meter every write (D1 returns meta.rows_written), keep background jobs far below the cap, and never
// block user actions with the guard.
import { isTursoPrimary } from './tursodb';
import * as Strict from './strict';
import type { Env } from '../util';

export const CAP = 100_000;
/** Background jobs (feeds, recrawl, hunter batches) stop at this many metered rows/day. */
export const BG_CAP = 40_000;
/** Everything non-essential (smart digests, AI headlines, telemetry) stops here; user actions are never blocked. */
export const SOFT_CAP = 70_000;

const acc = new Map<string, { rows: number; ops: number }>();
let current = 'api';
let lastFlush = Date.now();
export const setJob = (j: string) => { current = j; };
export const day = (d = new Date()) => d.toISOString().slice(0, 10); // UTC day = D1's reset boundary
/** UTC hour bucket (wbudget rows with day='YYYY-MM-DDTHH' hold per-hour totals for the strict budget). */
export const hourKey = (d = new Date()) => d.toISOString().slice(0, 13);

export function meter(job: string, res: unknown) {
  const m = (res as { meta?: { rows_written?: number; rows_read?: number; changes?: number } } | null)?.meta;
  const read = Number(m?.rows_read ?? 0);
  if (read) { const r = racc.get(job) ?? { rows: 0, ops: 0 }; r.rows += read; r.ops += 1; racc.set(job, r); }
  const rows = Number(m?.rows_written ?? 0);
  if (!rows) return;
  const a = acc.get(job) ?? { rows: 0, ops: 0 };
  a.rows += rows; a.ops += 1; acc.set(job, a);
}
/** Rows READ per job (D1 free tier: 5,000,000/day per account). Persisted as wbudget jobs named `read:<job>`. */
const racc = new Map<string, { rows: number; ops: number }>();
export const pendingReads = () => [...racc.values()].reduce((s, a) => s + a.rows, 0);
/** Anything (writes or reads) waiting to be persisted. */
export const hasPending = () => acc.size > 0 || racc.size > 0;
export const pending = () => [...acc.values()].reduce((s, a) => s + a.rows, 0);

const RAW = Symbol('raw');
type Stmt = D1PreparedStatement & { [RAW]?: D1PreparedStatement };
function wrapStmt(s: D1PreparedStatement): D1PreparedStatement {
  return new Proxy(s, {
    get(t, k) {
      if (k === RAW) return t;
      if (k === 'bind') return (...a: unknown[]) => wrapStmt(t.bind(...a));
      if (k === 'first') return async (col?: string) => { const job = current; try { const r = await t.all(); meter(job, r); const row = (r.results?.[0] ?? null) as Record<string, unknown> | null; return col ? (row ? (row[col] ?? null) : null) : row; } catch (e) { noteLimit(e); throw e; } };
      if (k === 'run' || k === 'all') return async (...a: unknown[]) => { const job = current; try { const r = await (t[k] as (...x: unknown[]) => Promise<unknown>).apply(t, a); meter(job, r); return r; } catch (e) { noteLimit(e); throw e; } };
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(t) : v;
    },
  });
}
/** Wrap a D1 binding so every run()/all()/batch() result is metered under the current job. */
export function metered(db: D1Database): D1Database {
  if ((db as unknown as { [RAW]?: unknown })[RAW]) return db;
  return new Proxy(db, {
    get(t, k) {
      if (k === RAW) return t;
      if (k === 'prepare') return (q: string) => wrapStmt(t.prepare(q));
      if (k === 'batch') return async (stmts: Stmt[]) => { const job = current; try { const r = await t.batch(stmts.map((s) => s[RAW] ?? s)); r.forEach((x) => meter(job, x)); return r; } catch (e) { noteLimit(e); throw e; } };
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(t) : v;
    },
  });
}

/** Set when D1 itself says the account's daily write limit is exhausted: everything background stops until 00:00 UTC. */
let exhaustedDay: string | null = null;
export function noteLimit(e: unknown) {
  const m = String(e);
  if (/row read limit|daily row read/i.test(m)) readsExhaustedDay = day();
  else if (/row write limit|exceeded D1's free tier/i.test(m)) exhaustedDay = day();
}
let readsExhaustedDay: string | null = null;
export const readsExhausted = () => readsExhaustedDay === day();
export const exhausted = () => exhaustedDay === day();

let usedCache: { at: number; day: string; rows: number } | null = null;
let readCache: { day: string; rows: number } | null = null;
/** Metered rows READ today (same 60 s cache as usedToday). */
export async function readsToday(env: Env): Promise<number> {
  await usedToday(env);
  return (readCache?.day === day() ? readCache.rows : 0) + pendingReads();
}
let hourCache: { at: number; hour: string; reads: number; writes: number } | null = null;
/** Metered rows read/written in the current UTC hour (strict budget's hourly cap). Cached 60 s per isolate. */
export async function hourToday(env: Env): Promise<{ reads: number; writes: number }> {
  const h = hourKey();
  if (!hourCache || hourCache.hour !== h || Date.now() - hourCache.at > 60_000) {
    try {
      const raw = (env.DB as unknown as { [RAW]?: D1Database })[RAW] ?? env.DB;
      const rows = (await raw.prepare("SELECT job, rows FROM wbudget WHERE day=? AND job IN ('h:r','h:w')").bind(h).all<{ job: string; rows: number }>()).results ?? [];
      hourCache = { at: Date.now(), hour: h, reads: Number(rows.find((x) => x.job === 'h:r')?.rows ?? 0), writes: Number(rows.find((x) => x.job === 'h:w')?.rows ?? 0) };
    } catch (e) { noteLimit(e); hourCache = { at: Date.now(), hour: h, reads: hourCache?.hour === h ? hourCache.reads : 0, writes: hourCache?.hour === h ? hourCache.writes : 0 }; }
  }
  return { reads: hourCache.reads + pendingReads(), writes: hourCache.writes + pending() };
}
/** Metered rows written today (Worker + box/hunter pushes that report in). Cached 60 s per isolate. */
export async function usedToday(env: Env): Promise<number> {
  const d = day();
  if (usedCache && usedCache.day === d && Date.now() - usedCache.at < 60_000) return usedCache.rows + pending();
  try {
    const r = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN job NOT LIKE 'read:%' THEN rows END),0) AS n, COALESCE(SUM(CASE WHEN job LIKE 'read:%' THEN rows END),0) AS r FROM wbudget WHERE day=?").bind(d).first<{ n: number; r: number }>();
    usedCache = { at: Date.now(), day: d, rows: Number(r?.n ?? 0) };
    readCache = { day: d, rows: Number(r?.r ?? 0) };
  } catch (e) { noteLimit(e); usedCache = { at: Date.now(), day: d, rows: 0 }; }
  return usedCache.rows + pending();
}
/** May a background job spend `need` more rows today?
 * Turso-only (2026-12-04): the D1 write-limit latch gates only d1/dual mode —
 * in turso mode the metered cap (Omar's BG_CAP) is the only budget gate. */
export async function allow(env: Env, need = 50, cap = BG_CAP): Promise<boolean> {
  if (!isTursoPrimary(env) && exhausted()) return false;
  // Strict budget (2026-12-17): background work also stops at the owner's daily/hourly background line.
  if (!(await Strict.allow(env, 'background').catch(() => true))) return false;
  return (await usedToday(env)) + need <= cap;
}

/** Persist metered counts (one upsert per job) and mirror them to Analytics Engine (free, separate quota). */
export async function flush(env: Env, force = false) {
  if (!acc.size && !racc.size) return;
  if (!force && pending() < 25 && pendingReads() < 5_000 && Date.now() - lastFlush < 120_000) return; // batch HTTP-side counts
  const d = day(); const items = [...acc.entries()]; acc.clear(); lastFlush = Date.now();
  const reads = [...racc.entries()].map(([j, a]) => [`read:${j}`, a] as const); racc.clear();
  try {
    const raw = (env.DB as unknown as { [RAW]?: D1Database })[RAW] ?? env.DB;
    const up = 'INSERT INTO wbudget (day,job,rows,ops) VALUES (?,?,?,?) ON CONFLICT(day,job) DO UPDATE SET rows=rows+excluded.rows, ops=ops+excluded.ops';
    const h = hourKey(), hw = items.reduce((x, [, a]) => x + a.rows + 1, 0) + reads.length + 2, hr = reads.reduce((x, [, a]) => x + a.rows, 0);
    await raw.batch([
      ...items.map(([job, a]) => raw.prepare(up).bind(d, job, a.rows + 1, a.ops)), ...reads.map(([job, a]) => raw.prepare(up).bind(d, job, a.rows, a.ops)),
      // per-hour totals for the strict budget (2 extra rows per flush; day column holds the hour bucket)
      raw.prepare(up).bind(h, 'h:w', hw, 1), raw.prepare(up).bind(h, 'h:r', hr, 1),
    ]);
    if (hourCache?.hour === h) { hourCache.writes += hw; hourCache.reads += hr; }
    if (usedCache?.day === d) usedCache.rows += items.reduce((s, [, a]) => s + a.rows + 1, 0) + reads.length;
    if (readCache?.day === d) readCache.rows += reads.reduce((s, [, a]) => s + a.rows, 0);
  } catch {
    // Audit B-22: a failed batch must not lose the counts — put them back so the
    // next flush retries (acc.clear() above already dropped them otherwise).
    for (const [job, a] of items) { const cur = acc.get(job) ?? { rows: 0, ops: 0 }; cur.rows += a.rows; cur.ops += a.ops; acc.set(job, cur); }
    for (const [job, a] of reads) { const j = job.slice(5); const cur = racc.get(j) ?? { rows: 0, ops: 0 }; cur.rows += a.rows; cur.ops += a.ops; racc.set(j, cur); }
  }
  for (const [job, a] of items) aePoint(env, 'writes', [job], [a.rows, a.ops]);
  for (const [job, a] of reads) aePoint(env, 'reads', [job], [a.rows, a.ops]);
}

/** Workers Analytics Engine data point (free: 100k points/day, 3-month retention). No-op without the binding. */
export function aePoint(env: Env, kind: string, blobs: string[], doubles: number[], index?: string) {
  try { env.OBS?.writeDataPoint({ indexes: [index ?? kind], blobs: [kind, ...blobs].slice(0, 20), doubles: doubles.slice(0, 20) }); } catch { /* best effort */ }
}

export async function report(env: Env) {
  const d = day();
  let jobs: { job: string; rows: number; ops: number }[] = [];
  let week: { day: string; rows: number }[] = [];
  try {
    jobs = (await env.DB.prepare('SELECT job, rows, ops FROM wbudget WHERE day=? ORDER BY rows DESC').bind(d).all<{ job: string; rows: number; ops: number }>()).results;
    week = (await env.DB.prepare("SELECT day, SUM(rows) AS rows FROM wbudget WHERE job NOT LIKE 'read:%' AND length(day)=10 GROUP BY day ORDER BY day DESC LIMIT 7").all<{ day: string; rows: number }>()).results;
  } catch { /* not migrated yet */ }
  const readJobs = jobs.filter((j) => j.job.startsWith('read:'));
  jobs = jobs.filter((j) => !j.job.startsWith('read:'));
  const used = jobs.reduce((s, j) => s + j.rows, 0);
  const resetsAt = new Date(`${d}T00:00:00Z`); resetsAt.setUTCDate(resetsAt.getUTCDate() + 1);
  return {
    day: d, cap: CAP, bgCap: BG_CAP, softCap: SOFT_CAP, used, pct: Math.round((used / CAP) * 1000) / 10,
    exhausted: exhausted(),
    state: exhausted() || used >= SOFT_CAP ? 'red' : used >= BG_CAP ? 'amber' : 'green',
    jobs, week, resetsAt: resetsAt.toISOString(),
    reads: { used: readJobs.reduce((s, j) => s + j.rows, 0), cap: 5_000_000, jobs: readJobs.map((j) => ({ ...j, job: j.job.slice(5) })) },
    note: 'Metered by the Worker from D1 meta.rows_written plus pushes that report in; the account-wide truth is in Cloudflare analytics (cli.ts budget).',
  };
}
