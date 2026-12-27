// Neon write-overflow layer (Phase C of the write-ceiling plan, Omar-approved 2026-12-02):
// when the D1 daily write budget is exhausted, hunter batches are written to Neon Postgres
// (raw extracted items, keyed by store+url) instead of being dropped, so no captured product
// is lost. A replay drain (cron trickle + authed endpoint) writes them through the normal
// upsertOffer path once budget returns, then deletes them — Neon is a transient queue +
// archive, never the read path (read cutover stays with Turso). Uses the existing
// NEON_DATABASE_URL Worker secret over Neon's serverless HTTP /sql endpoint (same as
// failover/ext.ts). Best-effort only: any Neon failure falls back to today's budget-stop.
//
// Mode (Worker var NEON_OVERFLOW_MODE): 'off' | 'auto' (default: overflow only when D1
// budget is dead) | 'mirror-test' (also dual-write D1-accepted items; used for live
// write/read verification, then switched back to 'auto').
import type { Env } from '../util';
import type { Extracted } from './core';

export const OV_DAILY_CAP = 150_000; // rows/day guard: Neon free = 0.5 GB/project; a row ≈0.6–1 KB, replay drains daily
const OV_TIMEOUT_MS = 20_000; // scale-to-zero wake can take seconds

export type OvMode = 'off' | 'auto' | 'mirror-test';
export const ovMode = (env: Env): OvMode => {
  const m = (env.NEON_OVERFLOW_MODE ?? 'auto').trim().toLowerCase();
  return m === 'off' || m === 'mirror-test' ? m : 'auto';
};
export const ovConfigured = (env: Env): boolean => Boolean(env.NEON_DATABASE_URL) && ovMode(env) !== 'off';

export interface OvItem { store: string; url: string; ex: Extracted }

const neonHost = (env: Env) => { try { return new URL(env.NEON_DATABASE_URL!).host; } catch { return ''; } };

interface NeonResult { rows?: Record<string, unknown>[]; rowCount?: number }
async function neonSql(env: Env, queries: { query: string; params?: unknown[] }[]): Promise<NeonResult[]> {
  const r = await fetch(`https://${neonHost(env)}/sql`, {
    method: 'POST',
    headers: { 'neon-connection-string': env.NEON_DATABASE_URL!, 'content-type': 'application/json' },
    body: JSON.stringify(queries.length === 1 ? queries[0] : { queries }),
    signal: AbortSignal.timeout(OV_TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`neon ${r.status} ${(await r.text()).slice(0, 120)}`);
  const j = (await r.json()) as NeonResult & { results?: NeonResult[] };
  return j.results ?? [j];
}

let ensured = false;
async function ovEnsure(env: Env): Promise<void> {
  if (ensured) return;
  await neonSql(env, [
    { query: 'CREATE TABLE IF NOT EXISTS ov_items (store TEXT NOT NULL, url TEXT NOT NULL, payload JSONB NOT NULL, price DOUBLE PRECISION, in_stock SMALLINT, captured_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (store, url))' },
    { query: 'CREATE INDEX IF NOT EXISTS ov_items_captured_idx ON ov_items (captured_at)' },
  ]);
  ensured = true;
}
export const _resetOvEnsure = () => { ensured = false; };

export interface OvStats { rows: number; today: number; oldest: string | null }
export async function ovStats(env: Env): Promise<OvStats> {
  await ovEnsure(env);
  const [r] = await neonSql(env, [{ query: "SELECT count(*)::int AS rows, count(*) FILTER (WHERE captured_at >= date_trunc('day', now() AT TIME ZONE 'UTC'))::int AS today, min(captured_at)::text AS oldest FROM ov_items" }]);
  const row = r?.rows?.[0] ?? {};
  return { rows: Number(row.rows ?? 0), today: Number(row.today ?? 0), oldest: (row.oldest as string | null) ?? null };
}

/**
 * Write items to the overflow queue. Delta-guarded upsert: an unchanged re-send costs
 * nothing and keeps the original captured_at (oldest-first replay stays fair).
 * Returns the number of items accepted (written or already queued unchanged).
 */
export async function ovWrite(env: Env, items: OvItem[]): Promise<{ ok: boolean; accepted: number; error?: string }> {
  if (!items.length) return { ok: true, accepted: 0 };
  try {
    await ovEnsure(env);
    const st = await ovStats(env);
    if (st.today >= OV_DAILY_CAP) return { ok: false, accepted: 0, error: 'overflow daily cap' };
    const room = Math.min(items.length, OV_DAILY_CAP - st.today);
    const take = items.slice(0, room);
    await neonSql(env, take.map(({ store, url, ex }) => ({
      query: 'INSERT INTO ov_items (store,url,payload,price,in_stock,captured_at) VALUES ($1,$2,$3::jsonb,$4,$5,now()) ON CONFLICT (store,url) DO UPDATE SET payload=EXCLUDED.payload, price=EXCLUDED.price, in_stock=EXCLUDED.in_stock, captured_at=now() WHERE ov_items.payload IS DISTINCT FROM EXCLUDED.payload',
      params: [store, url, JSON.stringify(ex), ex.price ?? null, ex.inStock === false ? 0 : 1],
    })));
    return { ok: room === items.length, accepted: room, ...(room < items.length ? { error: 'overflow daily cap' } : {}) };
  } catch (e) {
    return { ok: false, accepted: 0, error: String(e).slice(0, 160) };
  }
}

/** Oldest-first page of queued items (payload parsed back to Extracted). */
export async function ovPeek(env: Env, limit: number): Promise<OvItem[]> {
  await ovEnsure(env);
  const [r] = await neonSql(env, [{ query: 'SELECT store, url, payload FROM ov_items ORDER BY captured_at ASC LIMIT $1', params: [limit] }]);
  const out: OvItem[] = [];
  for (const row of r?.rows ?? []) {
    try {
      const ex = (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) as Extracted;
      out.push({ store: String(row.store), url: String(row.url), ex });
    } catch { /* skip corrupt overflow payload */ }
  }
  return out;
}

export async function ovDelete(env: Env, items: { store: string; url: string }[]): Promise<void> {
  if (!items.length) return;
  await neonSql(env, items.map(({ store, url }) => ({ query: 'DELETE FROM ov_items WHERE store=$1 AND url=$2', params: [store, url] })));
}

/**
 * Replay up to `limit` queued items through `write` (the normal D1 upsert path).
 * Only successfully written items are deleted from the queue; failures stay for the
 * next drain. Returns counts; never throws.
 */
export async function ovReplay(
  env: Env,
  limit: number,
  write: (item: OvItem) => Promise<boolean>,
): Promise<{ replayed: number; failed: number; remaining: number | null }> {
  try {
    const page = await ovPeek(env, limit);
    let replayed = 0;
    let failed = 0;
    for (const item of page) {
      const okItem = await write(item).catch(() => false);
      if (!okItem) { failed++; continue; }
      // Delete immediately after each successful write (2026-12-04): the */10 cron
      // invocation can die mid-loop on the Workers subrequest limit — batching the
      // deletes at the end lost ALL progress (942 rows stuck, oldest never advancing).
      await ovDelete(env, [{ store: item.store, url: item.url }]).catch(() => undefined);
      replayed++;
    }
    const st = await ovStats(env).catch(() => null);
    return { replayed, failed, remaining: st?.rows ?? null };
  } catch {
    return { replayed: 0, failed: 0, remaining: null };
  }
}
