// 🔀 Read failover for the public catalog API. Order (first that answers wins):
//   1 d1      — the normal handler (edge-cached), deadline D1_DEADLINE_MS, skipped instantly while the breaker is open
//   2 replica — CatalogReplicaDO (own SQLite + memory), deadline TIER_DEADLINE_MS
//   3 kv      — KV snapshot written by the replica every 3 h (fo:v1:*) or the D1 guard's last-good copy (lg:*)
//   4 static  — JSON files built daily into the Pages site (/fb/v5/*)
//   4b ext    — free external databases (Turso / Neon / Supabase / Upstash), each with its own breaker (failover/ext.ts)
//   4c mirror — read-only static mirrors on jsDelivr / raw GitHub / Hugging Face datasets (FO_MIRRORS)
//   5 client  — the web app's own last-good cache (apps/web/src/lib/fallback.ts)
// Every answer carries `x-safqa-tier` (+ `x-safqa-fallback-ms`) so the status page and tests can see who served it.
import type { Env } from '../util';
import * as Br from './breaker';
import { lastGoodKey } from '../infra/d1guard';
import { takeDirty } from './dirty';
import * as Ext from './ext';
import { tursoReadMode } from '../catalog/shard';

export const D1_DEADLINE_MS = 2500; // 2026-12-02: 900 ms was too tight for multi-query handlers (meta/product) — deadline misses served the stale Nov-25 counter and 503'd brand-new products (no fallback tier has them yet). Frontend allows 8 s; the breaker still skips D1 instantly once open.
export const TURSO_DEADLINE_MS = 6000; // 2026-12-04: Turso is a remote DB (Frankfurt) — multi-query handlers (meta/search) legitimately take 1-3 s cold; the 2.5 s D1-local budget kept falling through to replica/static (229 counter, demo cards). Frontend allows 8 s.
export const TIER_DEADLINE_MS = 1500; // 2026-12-02: 450 ms lost cold replica-DO wakes during the D1 read-quota outage -> meta fell through to the Nov-25 static snapshot (229 products). Frontend allows 8 s; breaker skips D1 instantly while open, so the chain stays fast.
export const EXT_DEADLINE_MS = 900; // external DBs sit late in the chain; a far region (Upstash ~1 s from some PoPs) still gets a fair chance
export const STATIC_ORIGIN = 'https://safqaeg.pages.dev';

const READ_ROUTES = [/^\/api\/v5\/(search|deals|suggest|feed|meta|drops|compare)$/, /^\/api\/v5\/product\/[^/]+$/];
export const isFailoverRead = (method: string, path: string) => method === 'GET' && READ_ROUTES.some((re) => re.test(path));

export function kvKey(path: string, sp: URLSearchParams) {
  const qs = [...sp.entries()].filter(([k, v]) => k !== 't' && k !== '_' && v !== '').sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('&');
  return `fo:v1:${path}?${qs}`.slice(0, 480);
}
/** Responses the replica writes to KV every 3 h: home/deals defaults per category, meta, drops. */
export function KV_SNAPSHOT_ROUTES(cats: string[]): [string, string][] {
  return [
    ['/api/v5/meta', ''], ['/api/v5/drops', ''], ['/api/v5/drops', 'limit=30'],
    ['/api/v5/deals', 'sort=heat&page=0&limit=24'], ['/api/v5/deals', 'sort=heat&page=0&limit=40'], ['/api/v5/deals', 'sort=drop&page=0&limit=24'],
    ['/api/v5/feed', ''],
    ...cats.slice(0, 9).map((c): [string, string] => ['/api/v5/deals', `cat=${c}&sort=heat&page=0&limit=24`]),
  ];
}

export class Deadline extends Error { constructor(ms: number) { super(`timed out after ${ms} ms`); this.name = 'TimeoutError'; } }
export function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Deadline(ms)), ms); })]).finally(() => clearTimeout(t));
}

const replicaStub = (env: Env) => env.REPLICA?.get(env.REPLICA.idFromName('catalog-v1')) as unknown as (import('./replica').CatalogReplicaDO | undefined);
export const replica = replicaStub;

type Served = { res: Response; tier: string };
const jsonRes = (body: string, status: number, tier: string, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=30', 'x-safqa-tier': tier, ...extra } });

// ---- per-tier latency samples (isolate memory) for the status page ----
const samples: Record<string, number[]> = {};
function note(tier: string, ms: number) { const a = (samples[tier] ??= []); a.push(ms); if (a.length > 200) a.shift(); }
export function latency() {
  const q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! : null; };
  return Object.fromEntries(Object.entries(samples).map(([k, a]) => [k, { n: a.length, p50: q(a, 50), p95: q(a, 95) }]));
}
let lastTier: { tier: string; at: number } = { tier: 'd1', at: 0 };
export const servingTier = () => lastTier;

const off = (env: Env, t: string) => Boolean(env.FO_FAULT?.includes(`no${t}`)); // local tests only
async function tierReplica(env: Env, url: URL): Promise<Served | null> {
  if (off(env, 'replica')) return null;
  const stub = replicaStub(env); if (!stub) return null;
  const r = await within(stub.serve(url.pathname, url.search.slice(1)), TIER_DEADLINE_MS);
  return r ? { res: jsonRes(r.body, r.status, 'replica', { 'x-safqa-data-at': r.at }), tier: 'replica' } : null;
}
async function tierKv(env: Env, url: URL): Promise<Served | null> {
  if (off(env, 'kv')) return null;
  const keys = [kvKey(url.pathname, url.searchParams), lastGoodKey(url)].filter(Boolean) as string[];
  for (const k of keys) {
    const v = await within(env.KV.getWithMetadata<{ at: number }>(k, 'text'), TIER_DEADLINE_MS).catch(() => null);
    // Audit 2026-12-03 (C-5.1): never serve a last-good copy older than 24 h as if live —
    // this tier previously had no age bound (up to the 7-day KV TTL).
    if (v?.value && !(v.metadata?.at && Date.now() - v.metadata.at > 24 * 3600_000)) return { res: jsonRes(v.value, 200, 'kv', { 'x-safqa-data-at': new Date(v.metadata?.at ?? 0).toISOString() }), tier: 'kv' };
  }
  return null;
}
async function tierExt(env: Env, url: URL): Promise<Served | null> {
  if (off(env, 'ext')) return null;
  const r = await Ext.readExt(env, url, within, Number(env.FO_EXT_MS) || EXT_DEADLINE_MS);
  return r ? { res: jsonRes(r.body, 200, r.tier, { 'x-safqa-data-at': '' }), tier: r.tier } : null;
}
/** Read-only static mirrors (same file layout as the Pages snapshot): jsDelivr / raw GitHub / Hugging Face datasets. */
async function tierMirror(env: Env, url: URL): Promise<Served | null> {
  const bases = (env.FO_MIRRORS ?? '').split(',').map((x) => x.trim().replace(/\/$/, '')).filter(Boolean); if (!bases.length || off(env, 'mirror')) return null;
  const s = staticPathFor(url); if (!s) return null;
  for (const b of bases) {
    const id = `mirror:${new URL(b).host}`;
    if (!Ext.allow(id)) continue;
    try {
      const r = await within(fetch(`${b}${s.file.replace('/fb/v5', '')}`, { cf: { cacheTtl: 3600, cacheEverything: true } } as RequestInit), TIER_DEADLINE_MS * 2);
      if (!r.ok) throw new Error(`mirror ${r.status}`);
      Ext.ok(id);
      const v = s.pick(await r.json());
      if (v) return { res: jsonRes(JSON.stringify(v), 200, 'mirror', { 'x-safqa-data-at': r.headers.get('last-modified') ?? '' }), tier: 'mirror' };
    } catch (e) { Ext.bad(id, e); }
  }
  return null;
}

/** Static files on Pages: product shards, deals lists, meta, drops (search falls back in the client). */
export function staticPathFor(url: URL): { file: string; pick: (j: any) => unknown } | null {
  const p = url.pathname; const sp = url.searchParams;
  const pm = /^\/api\/v5\/product\/(p[0-9a-f]{2}[^/]*)$/.exec(p);
  if (pm) { const id = pm[1]!; return { file: `/fb/v5/p/${id.slice(1, 3)}.json`, pick: (j: any[]) => j.find((x) => x.id === id) ?? null }; }
  if (p === '/api/v5/meta') return { file: '/fb/v5/meta.json', pick: (j) => j.meta };
  if (p === '/api/v5/drops') return { file: '/fb/v5/meta.json', pick: (j) => j.drops };
  // Store-filtered search must never get the deals list (it ignores the store
  // filter and, from a stale snapshot, linked dead UUID products — live case
  // 2026-12-08, /search?store=kimo). The client tier answers it from the index.
  if (p === '/api/v5/search' && sp.get('store')) return null;
  if (p === '/api/v5/deals' || p === '/api/v5/feed' || (p === '/api/v5/search' && !sp.get('q'))) {
    const sort = ['heat', 'drop', 'price', 'new'].includes(sp.get('sort') ?? '') ? sp.get('sort')! : 'heat';
    const cat = sp.get('cat') || sp.get('category') || 'all'; const page = Number(sp.get('page') ?? 0) || 0; const limit = Math.min(Number(sp.get('limit') ?? 24) || 24, 48);
    // Only real v5 ids may be linked; a stale demo deals.json carries UUID ids.
    return { file: '/fb/v5/deals.json', pick: (j) => { const d = j[cat]?.[sort] ?? j.all?.heat; if (!d) return null; const valid = (d.items ?? []).filter((x: any) => /^p[0-9a-f]{20}$/.test(x?.id ?? '')); if (!valid.length) return null; const items = valid.slice(page * limit, page * limit + limit); return p === '/api/v5/feed' ? { items, personalised: false } : { ...d, items, page, more: valid.length > (page + 1) * limit }; } };
  }
  return null;
}
async function tierStatic(env: Env, url: URL): Promise<Served | null> {
  const s = staticPathFor(url); if (!s || off(env, 'static')) return null;
  const origin = (env.SITE_URL || STATIC_ORIGIN).replace(/\/$/, '');
  const r = await within(fetch(`${origin}${s.file}`, { cf: { cacheTtl: 600, cacheEverything: true } } as RequestInit), TIER_DEADLINE_MS * 2);
  if (!r.ok) return null;
  // Pages `_redirects` serves index.html (200 text/html) for missing paths — that is not a snapshot.
  if (!/json/i.test(r.headers.get('content-type') ?? '')) return null;
  const v = s.pick(await r.json());
  return v ? { res: jsonRes(JSON.stringify(v), 200, 'static', { 'x-safqa-data-at': r.headers.get('last-modified') ?? '' }), tier: 'static' } : null;
}

/**
 * Serve a public read through the tiers. `primary` runs the normal D1 handler.
 * Never throws for D1 problems: returns the first fallback that answers, or a 503 the client turns into its own cache.
 */
export async function serveRead(env: Env, exec: ExecutionContext, url: URL, primary: () => Promise<Response>): Promise<Response> {
  const t0 = Date.now();
  // Full-move (2026-12-04): when Turso catalog reads are ON, the primary handler is
  // Turso-backed (search/product/meta read Turso; the rest routes via infra/tursodb),
  // so a dead D1 quota must NOT skip it in favour of the stale replica. Run primary
  // first; only a real failure falls through to the backup tiers below.
  let tursoTried = false;
  if ((await tursoReadMode(env).catch(() => 'off' as const)) === 'on') {
    tursoTried = true;
    try {
      const res = await within(primary(), TURSO_DEADLINE_MS);
      if (res.status < 500) { note('turso', Date.now() - t0); lastTier = { tier: 'turso', at: Date.now() }; const h = new Headers(res.headers); h.set('x-safqa-tier', 'turso'); return new Response(res.body, { status: res.status, headers: h }); }
    } catch (e) { if (!Br.isDbError(e) && !(e instanceof Deadline)) throw e; }
  }
  // Turso-primary already ran the handler above — re-running it via the D1 breaker
  // path only doubles the wait (2.5 s + 2.5 s) before the same fallback tiers.
  const gate = tursoTried ? { ok: false, state: 'open' as const, probe: false } : await Br.allow(env);
  let why = tursoTried ? 'turso-primary-failed' : gate.state === 'open' ? 'breaker-open' : 'half-open-wait';
  if (gate.ok) {
    try {
      const res = await within(primary(), D1_DEADLINE_MS);
      if (res.status < 500) { Br.success(gate.probe); if (gate.probe) exec.waitUntil(Br.clearShared(env).catch(() => undefined)); note('d1', Date.now() - t0); lastTier = { tier: 'd1', at: Date.now() }; const h = new Headers(res.headers); h.set('x-safqa-tier', gate.probe ? 'd1-probe' : 'd1'); return new Response(res.body, { status: res.status, headers: h }); }
      const body = await res.clone().text();
      if (!/d1_quota|internal|unavailable/.test(body)) return res; // a real 5xx unrelated to the DB: pass through
      Br.failure(env, new Error(/d1_quota/.test(body) ? "exceeded D1's free tier (via 503)" : 'D1_ERROR 5xx'), exec); why = 'd1-5xx';
    } catch (e) {
      if (!Br.isDbError(e) && !(e instanceof Deadline)) throw e; // our own bug / HttpError: let the normal error path answer
      Br.failure(env, e, exec); why = e instanceof Deadline ? 'd1-timeout' : Br.isQuota(e) ? 'd1-quota' : 'd1-error';
    }
  }
  const tFall = Date.now();
  for (const [name, fn] of [['replica', tierReplica], ['kv', tierKv], ['static', tierStatic], ['ext', tierExt], ['mirror', tierMirror]] as const) {
    const ts = Date.now();
    try {
      const s = await fn(env, url);
      if (s) {
        note(s.tier, Date.now() - ts); lastTier = { tier: s.tier, at: Date.now() };
        const h = new Headers(s.res.headers); h.set('x-safqa-fallback', why); h.set('x-safqa-fallback-ms', String(Date.now() - tFall)); h.set('x-safqa-total-ms', String(Date.now() - t0));
        return new Response(s.res.body, { status: s.res.status, headers: h });
      }
    } catch (e) { console.log('failover tier', name, String(e).slice(0, 120)); }
  }
  lastTier = { tier: 'none', at: Date.now() };
  return new Response(JSON.stringify({ error: { code: 'd1_unavailable', message: 'قاعدة البيانات مش متاحة دلوقتي — بنعرض آخر نسخة محفوظة عندك.' } }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8', 'retry-after': '60', 'x-safqa-tier': 'none', 'x-safqa-fallback': why } });
}

// ---------------- writes ----------------
async function keyOf(kind: string, payload: unknown) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${kind}|${JSON.stringify(payload)}`));
  return Array.from(new Uint8Array(d).slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
}
/** Run a write; if D1 is known-down or fails with a DB error, queue it (idempotent key) for replay after recovery. */
export async function writeOrQueue<T>(env: Env, exec: ExecutionContext | undefined, kind: string, payload: unknown, run: () => Promise<T>, queuedBody: Record<string, unknown> = {}): Promise<T | Record<string, unknown>> {
  const gate = await Br.allow(env);
  if (gate.ok) {
    try { const r = await run(); Br.success(gate.probe); return r; }
    catch (e) { if (!Br.isDbError(e)) throw e; Br.failure(env, e, exec); }
  }
  const stub = replicaStub(env);
  if (!stub) throw new Error("D1 unavailable and no replica (exceeded D1's free tier)");
  const q = await within(stub.enqueue(await keyOf(kind, payload), kind, payload), TIER_DEADLINE_MS * 2);
  return { ...queuedBody, queued: q.queued, queueSize: q.size, message: 'اتسجّل وهيتحفظ أول ما قاعدة البيانات ترجع' };
}
/** Push ids changed in this isolate to the replica (one RPC). */
export async function flushDirty(env: Env) {
  const ids = takeDirty(); if (!ids.length) return 0;
  const stub = replicaStub(env); if (!stub) return 0;
  await stub.markDirty(ids).catch(() => undefined);
  return ids.length;
}

// ---------------- local fault injection (tests / `wrangler dev --var FO_FAULT:d1_quota`; never set in prod) ----------------
export const QUOTA_MSG = "D1_ERROR: Your account has exceeded D1's free tier row read limit for today. The limit resets at 00:00 UTC.";
export function faultDb(db: D1Database, fault: string | undefined): D1Database {
  if (!fault) return db;
  if (!/d1_/.test(fault)) return db;
  const boom = async () => { if (fault.includes('d1_slow')) { await new Promise((r) => setTimeout(r, 5000)); } throw new Error(fault.includes('d1_slow') ? 'D1_ERROR: timed out' : QUOTA_MSG); };
  const stmt = { bind: () => stmt, first: boom, all: boom, run: boom, raw: boom };
  return { prepare: () => stmt, batch: boom, exec: boom, dump: boom, withSession: () => ({ prepare: () => stmt, batch: boom }) } as unknown as D1Database;
}
