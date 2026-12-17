// 🛡️ D1 usage guard. Free tier (per account, resets 00:00 UTC = 02:00 Cairo): 5,000,000 rows read, 100,000 rows written.
// Nov 25–Dec 1 2026 the read quota ran out every afternoon and every data endpoint failed until the reset.
// Levels:  ok < 60% ≤ warn (owner alerted) < 80% ≤ throttle (non-essential background jobs stop) < 95% ≤ critical
// (public read endpoints are answered from the last-good KV copy without touching D1).
// Source: Worker-metered rows (D1 meta.rows_read / rows_written) and, when CF_ANALYTICS_TOKEN is set, Cloudflare's
// account-wide analytics; the higher of the two wins.
import type { Env } from '../util';
import * as Budget from './budget';
import { sget, sput } from './state';
import { isTursoPrimary, tursoBlockedRecently } from './tursodb';
import * as Strict from './strict';

export const READ_CAP = 5_000_000;
export const WRITE_CAP = Budget.CAP;
export type Level = 'ok' | 'warn' | 'throttle' | 'critical' | 'unknown';
export interface Usage { day: string; reads: number; writes: number; readPct: number; writePct: number; pct: number; level: Level; source: 'metered' | 'analytics'; at: string }

export const levelOf = (pct: number, exhausted = false): Level => (exhausted || pct >= 95 ? 'critical' : pct >= 80 ? 'throttle' : pct >= 60 ? 'warn' : 'ok');

let cache: { at: number; u: Usage } | null = null;
let gql: { at: number; day: string; reads: number; writes: number } | null = null;

async function analytics(env: Env, day: string) {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return null;
  if (gql && gql.day === day && Date.now() - gql.at < 5 * 60_000) return gql;
  try {
    const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST', headers: { authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query($a:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){d1AnalyticsAdaptiveGroups(limit:10,filter:{date:$d}){sum{rowsRead rowsWritten}}}}}', variables: { a: env.CF_ACCOUNT_ID, d: day } }),
      signal: AbortSignal.timeout(5000),
    });
    const j = (await r.json()) as { data?: { viewer?: { accounts?: { d1AnalyticsAdaptiveGroups?: { sum: { rowsRead: number; rowsWritten: number } }[] }[] } } };
    const g = j.data?.viewer?.accounts?.[0]?.d1AnalyticsAdaptiveGroups ?? [];
    gql = { at: Date.now(), day, reads: g.reduce((s, x) => s + (x.sum.rowsRead || 0), 0), writes: g.reduce((s, x) => s + (x.sum.rowsWritten || 0), 0) };
    return gql;
  } catch { return null; }
}

// D1 said "quota gone" somewhere: share it with every isolate via KV (≤2 KV writes/day), so the level is
// critical everywhere (last-good served, background stopped, status shows 100%) even where no query failed yet.
const exKey = (day: string) => `d1guard:ex:${day}`;
let marked: string | null = null;
export async function markExhausted(env: Env, e: unknown) {
  Budget.noteLimit(e);
  const kind = /read/i.test(String((e as Error)?.message ?? e)) ? 'read' : 'write', day = Budget.day();
  if (marked === `${day}:${kind}`) return;
  marked = `${day}:${kind}`; cache = null;
  const cur = await env.KV.get(exKey(day)).catch(() => null);
  if (cur?.includes(kind)) return;
  await env.KV.put(exKey(day), cur ? `${cur},${kind}` : kind, { expirationTtl: 26 * 3600 });
}
async function sharedExhausted(env: Env, day: string) {
  try { return (await env.KV.get(exKey(day), { cacheTtl: 60 })) ?? ''; } catch { return ''; }
}

/** Today's usage + guard level. Cached 60 s per isolate; never throws.
 *  Turso-primary (permanent architecture): the level reflects the SERVING
 *  database (Turso) — D1's quota is a silent-backup detail and must never
 *  throttle background jobs, force last-good serving, or show as the site's
 *  budget. D1 numbers stay in the payload as information only. */
export async function usage(env: Env): Promise<Usage> {
  if (cache && Date.now() - cache.at < 60_000 && cache.u.day === Budget.day()) return cache.u;
  const day = Budget.day();
  if (isTursoPrimary(env)) {
    let tursoOk = false;
    try { await env.DB.prepare('SELECT key FROM settings LIMIT 1').first(); tursoOk = true; } catch { /* serving DB down */ }
    // A quota-blocked Turso answered via the D1 backup copy is still a down serving DB.
    if (tursoBlockedRecently()) tursoOk = false;
    const [mw, mr] = await Promise.all([Budget.usedToday(env).catch(() => 0), Budget.readsToday(env).catch(() => 0)]);
    // Honest percentages (2026-12-07): D1 is a silent backup now, but its metered numbers are
    // displayed as information on /status — a hardcoded 0% next to 29M/5M reads was false data.
    // The level still reflects the SERVING database (Turso), never the backup's quota.
    const readPct = Math.round((mr / READ_CAP) * 1000) / 10, writePct = Math.round((mw / WRITE_CAP) * 1000) / 10;
    const u: Usage = { day, reads: mr, writes: mw, readPct, writePct, pct: Math.max(readPct, writePct), level: tursoOk ? 'ok' : 'critical', source: 'metered', at: new Date().toISOString() };
    cache = { at: Date.now(), u };
    return u;
  }
  // The usage queries themselves hit D1: a quota error there latches "exhausted" for this isolate.
  // Audit 2026-12-03 (C-2): a metering failure must read as "unknown", never as 0% usage —
  // health derived db:'d1' from level ok and edgeUp trusted a dead D1.
  let meterFailed = false;
  const miss = (e: unknown) => { Budget.noteLimit(e); meterFailed = true; return 0; };
  const [mw, mr, an, ex] = await Promise.all([Budget.usedToday(env).catch(miss), Budget.readsToday(env).catch(miss), analytics(env, day), sharedExhausted(env, day)]);
  // Metering starts at the first deploy of the day; when D1 itself reports the quota gone, report it as 100% (not 0%).
  const rEx = Budget.readsExhausted() || ex.includes('read'), wEx = Budget.exhausted() || ex.includes('write');
  const reads = rEx ? READ_CAP : Math.max(mr, an?.reads ?? 0), writes = wEx ? WRITE_CAP : Math.max(mw, an?.writes ?? 0);
  const readPct = Math.round((reads / READ_CAP) * 1000) / 10, writePct = Math.round((writes / WRITE_CAP) * 1000) / 10;
  const pct = Math.max(readPct, writePct);
  const u: Usage = { day, reads, writes, readPct, writePct, pct, level: meterFailed && !an && !rEx && !wEx ? 'unknown' : levelOf(pct, rEx || wEx), source: an ? 'analytics' : 'metered', at: new Date().toISOString() };
  cache = { at: Date.now(), u };
  return u;
}
/** Non-essential background jobs (ingest, recrawl, smart, brain, autopilot) run only below 80%. */
export async function backgroundAllowed(env: Env) { const u = await usage(env); return (u.level === 'ok' || u.level === 'warn') && (await Strict.allow(env, 'background').catch(() => true)); }
export const fmt = (n: number) => n.toLocaleString('en');

/** One owner alert per level per UTC day (60% warn, 80% throttle, 95% critical). */
export async function alertIfNeeded(env: Env, notify: (env: Env, html: string) => Promise<unknown>) {
  const u = await usage(env);
  if (u.level === 'ok') return null;
  const key = `d1guard:alert:${u.day}:${u.level}`;
  if (await sget(env, key).catch(() => null)) return null;
  const head = u.level === 'warn' ? '⚠️ استهلاك قاعدة البيانات عدّى 60%' : u.level === 'throttle' ? '🟠 استهلاك قاعدة البيانات عدّى 80% — وقفت المهام الخلفية غير الضرورية' : '🔴 قاعدة البيانات قربت تخلص (95%) — الموقع بيرد من النسخة المحفوظة';
  const html = `<b>${head}</b>\nقراءة: ${fmt(u.reads)} / ${fmt(READ_CAP)} (${u.readPct}%)\nكتابة: ${fmt(u.writes)} / ${fmt(WRITE_CAP)} (${u.writePct}%)\nبيتجدد الساعة 2:00 بالليل بتوقيت القاهرة.`;
  await notify(env, html).catch(() => 0);
  await sput(env, key, '1', 26 * 3600).catch(() => undefined);
  return u.level;
}

// ---------- last-good copies of public read endpoints (KV: 1k writes/day → at most one write per key per 30 min) ----------
export const LAST_GOOD = new Set(['/api/v5/meta', '/api/v5/deals', '/api/v5/drops', '/api/v5/live', '/api/v2/config', '/api/v5/health', '/api/v6/systems']);
// /api/v6/status is deliberately NOT here: it reads only KV, and a frozen copy would show a stale D1 budget.
const MAX_KEYS_PER_PATH = 6;
const seen = new Map<string, number>();
const keyCount = new Map<string, Set<string>>();
export function lastGoodKey(url: URL): string | null {
  if (!LAST_GOOD.has(url.pathname)) return null;
  const qs = [...url.searchParams.entries()].filter(([k]) => k !== 't' && k !== '_').sort().map(([k, v]) => `${k}=${v}`).join('&');
  const full = `lg:${url.pathname}?${qs}`;
  // Audit 2026-12-03 (C-5.5): a plain 400-char slice let two different long queries
  // collide on one key (one body served for the other). Suffix a short hash when truncating.
  if (full.length <= 400) return full;
  let h = 0; for (let i = 0; i < full.length; i++) h = (h * 31 + full.charCodeAt(i)) >>> 0;
  return `${full.slice(0, 390)}#${h.toString(36)}`;
}
export async function saveLastGood(env: Env, key: string, body: string) {
  const now = Date.now();
  if ((seen.get(key) ?? 0) > now - 30 * 60_000) return;
  const path = key.split('?')[0]!; const set = keyCount.get(path) ?? new Set<string>();
  if (!set.has(key) && set.size >= MAX_KEYS_PER_PATH) return; // only the few hot variants (home/hot lists), not every query
  set.add(key); keyCount.set(path, set); seen.set(key, now);
  if (body.length > 900_000) return;
  try {
    const cur = await env.KV.getWithMetadata<{ at: number }>(key, 'text');
    if (cur.metadata?.at && cur.metadata.at > now - 25 * 60_000) return; // another isolate saved it recently
    await env.KV.put(key, body, { metadata: { at: now }, expirationTtl: 7 * 86400 });
  } catch { /* KV write quota: best effort */ }
}
export async function readLastGood(env: Env, key: string): Promise<{ body: string; at: number } | null> {
  try {
    const r = await env.KV.getWithMetadata<{ at: number }>(key, 'text');
    return r.value ? { body: r.value, at: r.metadata?.at ?? 0 } : null;
  } catch { return null; }
}
