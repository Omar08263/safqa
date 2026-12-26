// 🌍 External read-failover tiers (docs/db-failover.md): free, card-less databases that hold a copy of the public
// catalog as small blobs. Each provider is optional and switches on only when its secrets exist:
//   turso    TURSO_URL + TURSO_TOKEN                      libSQL over HTTPS (/v2/pipeline)
//   neon     NEON_DATABASE_URL                            Postgres over Neon's serverless HTTP endpoint (/sql)
//   supabase SUPABASE_URL + SUPABASE_SERVICE_KEY          PostgREST (table fo_blob, see docs for the one-time SQL)
//   upstash  UPSTASH_REDIS_REST_URL + _TOKEN              Redis REST pipeline
// Blob keys:  meta · d:<cat>:<sort> (deals, 24 items) · p:<xx> (product pages of id bucket xx, ≈190 KB)
// Every provider has its own circuit breaker (3 failures / 30 s → open 30 s, one probe every 10 s), a health ping
// recorded by the sync, and an incremental push (content hash per blob, only changed blobs, batched ≤700 KB).
import type { Env } from '../util';

export interface Store {
  id: string; label: string; free: string;
  configured(env: Env): boolean;
  get(env: Env, k: string): Promise<string | null>;
  putMany(env: Env, rows: [string, string][]): Promise<void>;
  init?(env: Env): Promise<void>;
  ping(env: Env): Promise<void>;
}
const DDL_PG = 'CREATE TABLE IF NOT EXISTS fo_blob (k TEXT PRIMARY KEY, v TEXT NOT NULL, at BIGINT NOT NULL)';
const need = async (r: Response, what: string) => { if (!r.ok) throw new Error(`${what} ${r.status} ${(await r.text()).slice(0, 120)}`); return r; };
const now = () => Date.now();

// ---------------------------------------------------------------- Upstash (REST)
const upstash: Store = {
  id: 'upstash', label: 'Upstash Redis', free: '256 MB · 500k commands/month · no card',
  configured: (e) => Boolean(e.UPSTASH_REDIS_REST_URL && e.UPSTASH_REDIS_REST_TOKEN),
  async get(e, k) { const r = await need(await fetch(e.UPSTASH_REDIS_REST_URL!, { method: 'POST', headers: { authorization: `Bearer ${e.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(['GET', `fo:${k}`]), signal: AbortSignal.timeout(5_000) }), 'upstash get'); return ((await r.json()) as { result: string | null }).result; },
  async putMany(e, rows) { await need(await fetch(`${e.UPSTASH_REDIS_REST_URL}/pipeline`, { method: 'POST', headers: { authorization: `Bearer ${e.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(rows.map(([k, v]) => ['SET', `fo:${k}`, v, 'EX', 14 * 86400])), signal: AbortSignal.timeout(5_000) }), 'upstash set'); },
  async ping(e) { await need(await fetch(e.UPSTASH_REDIS_REST_URL!, { method: 'POST', headers: { authorization: `Bearer ${e.UPSTASH_REDIS_REST_TOKEN}` }, body: '["PING"]', signal: AbortSignal.timeout(5_000) }), 'upstash ping'); },
};

// ---------------------------------------------------------------- Neon (HTTP SQL)
const neonHost = (e: Env) => { try { return new URL(e.NEON_DATABASE_URL!).host; } catch { return ''; } };
async function neonSql(e: Env, queries: { query: string; params?: unknown[] }[]) {
  const r = await need(await fetch(`https://${neonHost(e)}/sql`, { method: 'POST', headers: { 'neon-connection-string': e.NEON_DATABASE_URL!, 'content-type': 'application/json' }, body: JSON.stringify(queries.length === 1 ? queries[0] : { queries }), signal: AbortSignal.timeout(5_000) }), 'neon sql');
  return (await r.json()) as { rows?: { v: string }[]; results?: { rows: { v: string }[] }[] };
}
const neon: Store = {
  id: 'neon', label: 'Neon Postgres', free: '0.5 GB · 100 CU-h · scale-to-zero · no card',
  configured: (e) => Boolean(e.NEON_DATABASE_URL),
  init: async (e) => { await neonSql(e, [{ query: DDL_PG }]); },
  async get(e, k) { return (await neonSql(e, [{ query: 'SELECT v FROM fo_blob WHERE k=$1', params: [k] }])).rows?.[0]?.v ?? null; },
  async putMany(e, rows) { await neonSql(e, rows.map(([k, v]) => ({ query: 'INSERT INTO fo_blob (k,v,at) VALUES ($1,$2,$3) ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v, at=EXCLUDED.at', params: [k, v, now()] }))); },
  async ping(e) { await neonSql(e, [{ query: 'SELECT 1 AS v' }]); },
};

// ---------------------------------------------------------------- Turso (libSQL HTTP)
const tursoBase = (e: Env) => e.TURSO_URL!.replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
type Arg = { type: 'text' | 'integer'; value: string };
const tx = (v: string): Arg => ({ type: 'text', value: v });
async function tursoRun(e: Env, stmts: { sql: string; args?: Arg[] }[]) {
  const r = await need(await fetch(`${tursoBase(e)}/v2/pipeline`, { method: 'POST', headers: { authorization: `Bearer ${e.TURSO_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ requests: [...stmts.map((s) => ({ type: 'execute', stmt: { sql: s.sql, args: s.args ?? [] } })), { type: 'close' }] }), signal: AbortSignal.timeout(5_000) }), 'turso');
  const j = (await r.json()) as { results: { type: string; response?: { result?: { rows: { value?: string }[][] } }; error?: { message: string } }[] };
  const bad = j.results.find((x) => x.type === 'error'); if (bad) throw new Error(`turso ${bad.error?.message ?? 'error'}`.slice(0, 160));
  return j.results;
}
const turso: Store = {
  id: 'turso', label: 'Turso (libSQL)', free: '5 GB · 500M reads + 10M writes/month · no card',
  configured: (e) => Boolean(e.TURSO_URL && e.TURSO_TOKEN),
  init: async (e) => { await tursoRun(e, [{ sql: 'CREATE TABLE IF NOT EXISTS fo_blob (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL)' }]); },
  async get(e, k) { return (await tursoRun(e, [{ sql: 'SELECT v FROM fo_blob WHERE k=?', args: [tx(k)] }]))[0]?.response?.result?.rows?.[0]?.[0]?.value ?? null; },
  async putMany(e, rows) { await tursoRun(e, rows.map(([k, v]) => ({ sql: 'INSERT INTO fo_blob (k,v,at) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at', args: [tx(k), tx(v), { type: 'integer', value: String(now()) }] }))); },
  async ping(e) { await tursoRun(e, [{ sql: 'SELECT 1' }]); },
};

// ---------------------------------------------------------------- Supabase (PostgREST)
const sbH = (e: Env, extra: Record<string, string> = {}) => ({ apikey: e.SUPABASE_SERVICE_KEY!, authorization: `Bearer ${e.SUPABASE_SERVICE_KEY}`, ...extra });
const supabase: Store = {
  id: 'supabase', label: 'Supabase Postgres', free: '500 MB · pauses after 7 idle days (the sync keeps it warm) · no card',
  configured: (e) => Boolean(e.SUPABASE_URL && e.SUPABASE_SERVICE_KEY),
  async get(e, k) { const r = await need(await fetch(`${e.SUPABASE_URL}/rest/v1/fo_blob?k=eq.${encodeURIComponent(k)}&select=v`, { headers: sbH(e), signal: AbortSignal.timeout(5_000) }), 'supabase get'); return ((await r.json()) as { v: string }[])[0]?.v ?? null; },
  async putMany(e, rows) { await need(await fetch(`${e.SUPABASE_URL}/rest/v1/fo_blob?on_conflict=k`, { method: 'POST', headers: sbH(e, { 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(rows.map(([k, v]) => ({ k, v, at: now() }))), signal: AbortSignal.timeout(5_000) }), 'supabase upsert'); },
  async ping(e) { await need(await fetch(`${e.SUPABASE_URL}/rest/v1/fo_blob?select=k&limit=1`, { headers: sbH(e), signal: AbortSignal.timeout(5_000) }), 'supabase ping'); },
};

export const STORES: Store[] = [turso, neon, supabase, upstash]; // default order: biggest free read allowance first
export const orderedStores = (env: Env): Store[] => {
  const want = (env.FO_EXT_ORDER ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const all = want.length ? want.map((id) => STORES.find((s) => s.id === id)).filter(Boolean) as Store[] : STORES;
  return all.filter((s) => s.configured(env));
};

// ---------------------------------------------------------------- per-provider circuit breaker (isolate memory)
interface B { fails: number[]; openUntil: number; lastProbe: number; lastErr: string; lastOkAt: number }
const brk = new Map<string, B>();
const bOf = (id: string) => { let b = brk.get(id); if (!b) { b = { fails: [], openUntil: 0, lastProbe: 0, lastErr: '', lastOkAt: 0 }; brk.set(id, b); } return b; };
export function allow(id: string): boolean {
  const b = bOf(id), t = Date.now();
  if (t >= b.openUntil) return true;
  if (t - b.lastProbe >= 10_000) { b.lastProbe = t; return true; } // half-open probe
  return false;
}
export function ok(id: string) { const b = bOf(id); b.fails = []; b.openUntil = 0; b.lastOkAt = Date.now(); }
export function bad(id: string, e: unknown) { const b = bOf(id), t = Date.now(); b.lastErr = String(e).slice(0, 120); b.fails = [...b.fails.filter((x) => t - x < 30_000), t]; if (b.fails.length >= 3 || t < b.openUntil) b.openUntil = t + 30_000; }
export const breakers = () => Object.fromEntries([...brk].map(([k, b]) => [k, { open: Date.now() < b.openUntil, fails: b.fails.length, lastErr: b.lastErr || null, lastOkAt: b.lastOkAt ? new Date(b.lastOkAt).toISOString() : null }]));
export const _resetExt = () => brk.clear();

// ---------------------------------------------------------------- read routing over the blob layout
// biome-ignore lint/suspicious/noExplicitAny: mirrors the API JSON.
type J = any;
export function extRoute(url: URL): { key: string; pick: (j: J) => unknown } | null {
  const p = url.pathname, sp = url.searchParams;
  const pm = /^\/api\/v5\/product\/(p[0-9a-f]{2}[^/]*)$/.exec(p);
  if (pm) { const id = pm[1] as string; return { key: `p:${id.slice(1, 3)}`, pick: (j: J[]) => j.find((x) => x.id === id) ?? null }; }
  if (p === '/api/v5/meta') return { key: 'meta', pick: (j) => j.meta };
  if (p === '/api/v5/drops') return { key: 'meta', pick: (j) => j.drops };
  // Store-filtered search must never get the deals blob (it ignores the store
  // filter and, from a stale snapshot, linked dead UUID products — live case
  // 2026-12-08, /search?store=kimo; same guard as tiers.staticPathFor).
  if (p === '/api/v5/search' && sp.get('store')) return null;
  if (p === '/api/v5/deals' || p === '/api/v5/feed' || (p === '/api/v5/search' && !sp.get('q'))) {
    const sort = ['heat', 'drop', 'price', 'new'].includes(sp.get('sort') ?? '') ? (sp.get('sort') as string) : 'heat';
    const cat = sp.get('cat') || sp.get('category') || 'all'; const page = Number(sp.get('page') ?? 0) || 0; const limit = Math.min(Number(sp.get('limit') ?? 24) || 24, 24);
    // Only real v5 ids may be linked; a stale demo blob carries UUID ids.
    return { key: `d:${cat}:${sort}`, pick: (d) => { const valid = (d.items ?? []).filter((x: J) => /^p[0-9a-f]{20}$/.test(x?.id ?? '')); if (!valid.length) return null; const items = valid.slice(page * limit, page * limit + limit); return p === '/api/v5/feed' ? { items, personalised: false } : { ...d, items, page, more: valid.length > (page + 1) * limit }; } };
  }
  return null;
}
/** Try each configured provider in order; first answer wins. `null` = nobody had it. */
export async function readExt(env: Env, url: URL, deadline: <T>(p: Promise<T>, ms: number) => Promise<T>, ms: number): Promise<{ body: string; tier: string } | null> {
  const r = extRoute(url); if (!r) return null;
  for (const s of orderedStores(env)) {
    if (!allow(s.id)) continue;
    try {
      const raw = await deadline(s.get(env, r.key), ms);
      ok(s.id);
      if (!raw) continue;
      const v = r.pick(JSON.parse(raw));
      if (v) return { body: JSON.stringify(v), tier: s.id };
    } catch (e) { bad(s.id, e); }
  }
  return null;
}

// ---------------------------------------------------------------- incremental push
const MAX_BATCH_BYTES = 700_000;
export async function hash(s: string) { const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)); return Array.from(new Uint8Array(d).slice(0, 10), (x) => x.toString(16).padStart(2, '0')).join(''); }
export interface ProviderState { ok: boolean; at: number; ms: number; error: string | null; pushedAt: number; pushed: number; blobs: number }
/**
 * Push `entries` (key → JSON string) to every configured provider, only those whose content hash changed.
 * `hashes` is the persisted per-provider hash map (mutated); `state` the per-provider health record (mutated).
 */
export async function pushAll(env: Env, entries: Map<string, string>, hashes: Record<string, Record<string, string>>, state: Record<string, ProviderState>, inited: Record<string, boolean>): Promise<string[]> {
  const notes: string[] = [];
  for (const s of orderedStores(env)) {
    const st = (state[s.id] ??= { ok: false, at: 0, ms: 0, error: null, pushedAt: 0, pushed: 0, blobs: 0 });
    const t0 = Date.now();
    try {
      await s.ping(env);
      if (s.init && !inited[s.id]) { await s.init(env); inited[s.id] = true; }
      const h = (hashes[s.id] ??= {});
      const todo: [string, string][] = [];
      for (const [k, v] of entries) { const hv = await hash(v); if (h[k] !== hv) todo.push([k, v]); }
      let batch: [string, string][] = [], bytes = 0, pushed = 0;
      const flush = async () => { if (!batch.length) return; await s.putMany(env, batch); for (const [k, v] of batch) h[k] = await hash(v); pushed += batch.length; batch = []; bytes = 0; };
      for (const row of todo) { if (bytes + row[1].length > MAX_BATCH_BYTES) await flush(); batch.push(row); bytes += row[1].length; }
      await flush();
      st.ok = true; st.error = null; st.at = Date.now(); st.ms = st.at - t0; st.blobs = Object.keys(h).length; if (pushed) { st.pushedAt = st.at; st.pushed = pushed; }
      ok(s.id); notes.push(`${s.id}: ${pushed}/${entries.size} blobs pushed in ${st.ms} ms`);
    } catch (e) { st.ok = false; st.at = Date.now(); st.ms = st.at - t0; st.error = String(e).slice(0, 160); bad(s.id, e); notes.push(`${s.id}: ${st.error}`); }
  }
  return notes;
}
