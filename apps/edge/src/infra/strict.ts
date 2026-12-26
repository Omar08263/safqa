// 🧮 Strict D1 budget (2026-12-17, Omar: «قاعدة جديدة لكن صارمة وبنظام محدد حتى يكفي لآخر الشهر»).
//
// Why: Turso's free plan quota is per account/plan and was gone by Dec 17 (metered 35–110 M row reads/day
// since the Dec 4 move vs 500 M/month). D1 is now the serving database again. D1's Workers Free limits are
// per ACCOUNT per UTC day (reset 00:00 UTC = 02:00 Cairo): 5,000,000 rows read and 100,000 rows written.
// A daily reset means a hard daily budget can never "run out before the month ends".
//
// System (all numbers owner-adjustable from the Hub, stored in KV — never in D1):
//   caps     = readPct / writePct of the real limits (default 70 % → 3.5 M reads, 70 k writes per day)
//   hourly   = cap / 24 × hourMult (default ×2 → 291,666 reads, 5,833 writes per hour) so a spike can't eat the day
//   tiers    = essential (sign-up/login, owner Hub, price push, live deals DO) → never stopped by the budget;
//              normal (catalog, search, public pages) → stops at 100 % of the daily cap or the hourly cap and is
//              then served from the in-memory / last-good copies or an honest 503;
//              background (hunters, cron agents, telemetry, leaderboards) → stops first, at bgPct (default 60 %)
//              of the daily cap or of the hourly cap.
// Usage is the Worker's own metered rows (meta.rows_read / rows_written per statement, persisted in wbudget,
// per day and per hour). Other consumers on the account (wrangler, the db-proxy Worker) are not metered — that
// is what the 30 % head-room is for.
import * as Budget from './budget';
import type { Env } from '../util';

export const LIMIT = { reads: 5_000_000, writes: 100_000 } as const;
export type Tier = 'essential' | 'normal' | 'background';
export interface StrictCfg { readPct: number; writePct: number; bgPct: number; hourMult: number; cacheTtl: number; enforce: boolean }
export const DEFAULT_CFG: StrictCfg = { readPct: 70, writePct: 70, bgPct: 60, hourMult: 2, cacheTtl: 600, enforce: true };
const CFG_KEY = 'budget:strict:v1';

const num = (v: unknown, lo: number, hi: number, dflt: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt; };
export function clampCfg(x: Partial<StrictCfg> | null | undefined, base: StrictCfg = DEFAULT_CFG): StrictCfg {
  const o = x ?? {};
  return {
    readPct: num(o.readPct ?? base.readPct, 10, 90, base.readPct),
    writePct: num(o.writePct ?? base.writePct, 10, 90, base.writePct),
    bgPct: num(o.bgPct ?? base.bgPct, 10, 95, base.bgPct),
    hourMult: num(o.hourMult ?? base.hourMult, 1, 6, base.hourMult),
    cacheTtl: num(o.cacheTtl ?? base.cacheTtl, 60, 3600, base.cacheTtl),
    enforce: typeof o.enforce === 'boolean' ? o.enforce : base.enforce,
  };
}
export function capsOf(cfg: StrictCfg) {
  const readDay = Math.floor((LIMIT.reads * cfg.readPct) / 100), writeDay = Math.floor((LIMIT.writes * cfg.writePct) / 100);
  return { readDay, writeDay, readHour: Math.floor((readDay / 24) * cfg.hourMult), writeHour: Math.floor((writeDay / 24) * cfg.hourMult) };
}

let cfgCache: { at: number; cfg: StrictCfg } | null = null;
export async function getCfg(env: Env): Promise<StrictCfg> {
  if (cfgCache && Date.now() - cfgCache.at < 60_000) return cfgCache.cfg;
  let raw: Partial<StrictCfg> | null = null;
  try { raw = JSON.parse((await env.KV.get(CFG_KEY, { cacheTtl: 60 })) ?? 'null'); } catch { raw = null; }
  const cfg = clampCfg(raw);
  cfgCache = { at: Date.now(), cfg };
  return cfg;
}
export async function setCfg(env: Env, patch: Partial<StrictCfg>): Promise<StrictCfg> {
  const cfg = clampCfg(patch, await getCfg(env));
  await env.KV.put(CFG_KEY, JSON.stringify(cfg));
  cfgCache = { at: Date.now(), cfg };
  stateCache = null;
  return cfg;
}

/** Request tier from method + path. Owner/auth/DO-only paths are essential; hunter pushes and telemetry are background. */
export function tierOf(method: string, path: string): Tier {
  if (/^\/api\/(auth|gate)\//.test(path) || path === '/api/health' || path === '/api/v5/health') return 'essential';
  if (/^\/api\/v2\/(admin|hub|owner)(\/|$)/.test(path) || /^\/api\/v6\/(hub|access|shield|invite-card)(\/|$)/.test(path)) return 'essential';
  if (/^\/api\/v5\/(hunter\/)?live-deals(\/|$)/.test(path)) return 'essential'; // Durable Object, no D1 rows
  if (path === '/api/v2/csp-report') return 'essential'; // in-memory secEvent only, no D1 rows
  if (method === 'GET' && (path === '/api/v2/news' || path === '/api/v2/events/active' || path === '/api/v5/home-top' || path === '/api/v5/home-deals')) return 'essential'; // KV/Cache-only (home-deals gates D1 rebuild on allow('background'))
  if (/^\/api\/v2\/me$|^\/api\/v5\/me(\/|$)/.test(path) && method !== 'GET') return 'essential';
  if (/^\/api\/v5\/hunter\//.test(path)) return 'background';
  if (/^\/api\/v2\/(telemetry|rum|sec\/beacon|leaderboard)(\/|$)/.test(path) || /^\/api\/v6\/(leaderboard|room-signal)(\/|$)/.test(path) || path === '/api/v5/observe') return 'background';
  return 'normal';
}

export interface StrictState {
  day: string; hour: string; cfg: StrictCfg; caps: ReturnType<typeof capsOf>;
  used: { readsDay: number; writesDay: number; readsHour: number; writesHour: number };
  pct: { readsDay: number; writesDay: number; readsHour: number; writesHour: number; day: number; hour: number };
  level: 'ok' | 'background_stopped' | 'normal_limited' | 'essential_only';
  throttled: Tier[]; resetsAt: string; source: 'metered';
}
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
export function evaluate(cfg: StrictCfg, used: StrictState['used'], exhausted = false): Pick<StrictState, 'pct' | 'level' | 'throttled'> & { caps: ReturnType<typeof capsOf> } {
  const caps = capsOf(cfg);
  const p = { readsDay: pct(used.readsDay, caps.readDay), writesDay: pct(used.writesDay, caps.writeDay), readsHour: pct(used.readsHour, caps.readHour), writesHour: pct(used.writesHour, caps.writeHour), day: 0, hour: 0 };
  p.day = Math.max(p.readsDay, p.writesDay); p.hour = Math.max(p.readsHour, p.writesHour);
  const throttled: Tier[] = [];
  if (exhausted || p.day >= cfg.bgPct || p.hour >= cfg.bgPct) throttled.push('background');
  if (exhausted || p.day >= 100 || p.hour >= 100) throttled.push('normal');
  const level = exhausted ? 'essential_only' : throttled.includes('normal') ? 'normal_limited' : throttled.length ? 'background_stopped' : 'ok';
  return { caps, pct: p, level, throttled };
}

let stateCache: { at: number; s: StrictState } | null = null;
/** Current budget state. Cached 30 s per isolate (one cheap wbudget PK lookup per minute at most). Never throws. */
export async function state(env: Env): Promise<StrictState> {
  if (stateCache && Date.now() - stateCache.at < 30_000) return stateCache.s;
  const cfg = await getCfg(env);
  const [writesDay, readsDay, hour] = await Promise.all([Budget.usedToday(env).catch(() => 0), Budget.readsToday(env).catch(() => 0), Budget.hourToday(env).catch(() => ({ reads: 0, writes: 0 }))]);
  const used = { readsDay, writesDay, readsHour: hour.reads, writesHour: hour.writes };
  const ev = evaluate(cfg, used, Budget.exhausted() || Budget.readsExhausted());
  const d = Budget.day(); const resets = new Date(d + 'T00:00:00Z'); resets.setUTCDate(resets.getUTCDate() + 1);
  const s: StrictState = { day: d, hour: Budget.hourKey(), cfg, caps: ev.caps, used, pct: ev.pct, level: ev.level, throttled: ev.throttled, resetsAt: resets.toISOString(), source: 'metered' };
  stateCache = { at: Date.now(), s };
  return s;
}
/** May work of this tier touch D1 right now? Essential always may (D1 itself is the last word). */
export async function allow(env: Env, tier: Tier): Promise<boolean> {
  if (tier === 'essential') return true;
  const s = await state(env);
  if (!s.cfg.enforce) return true;
  return !s.throttled.includes(tier);
}
export const _resetStrict = () => { cfgCache = null; stateCache = null; };

// ---------- in-memory cache for public normal-tier GETs (no KV writes, no D1 rows on a hit) ----------
// workers.dev has no Cache API, so this is per isolate; it still absorbs repeat hits (home lists, search)
// and is the first answer when the normal tier is throttled.
const PUBLIC_GET = /^\/api\/(v5\/(meta|deals|drops|search|suggest|home-deals|home-top|product|compare|radar|seasons|wars|coupons|feed|live|amazon)|v2\/(config|rules|tiers|announcements|status|changelog|snapshot|leaderboard)|v6\/(stores|status|systems|sitemap|card|following|follows)|products\/)/;
const mem = new Map<string, { at: number; body: string; ct: string }>();
let memBytes = 0;
const MEM_MAX = 6_000_000;
export function memKey(req: Request, url: URL): string | null {
  if (req.method !== 'GET' || !PUBLIC_GET.test(url.pathname)) return null;
  if (req.headers.get('authorization') || /(^|;\s*)(sfq|safqa|session|sid)[^=]*=/i.test(req.headers.get('cookie') ?? '')) return null;
  const qs = [...url.searchParams.entries()].filter(([k]) => k !== 't' && k !== '_').sort().map(([k, v]) => k + '=' + v).join('&');
  return url.pathname + '?' + qs;
}
export function memGet(key: string, ttlMs: number): { body: string; ct: string; at: number } | null {
  const e = mem.get(key);
  if (!e) return null;
  if (Date.now() - e.at > ttlMs) return null;
  return e;
}
export function memPut(key: string, body: string, ct: string) {
  if (body.length > 1_000_000) return;
  const old = mem.get(key); if (old) memBytes -= old.body.length;
  mem.set(key, { at: Date.now(), body, ct }); memBytes += body.length;
  for (const [k, v] of mem) { if (memBytes <= MEM_MAX) break; mem.delete(k); memBytes -= v.body.length; }
}
export const memStats = () => ({ entries: mem.size, bytes: memBytes });
export const _clearMem = () => { mem.clear(); memBytes = 0; };
