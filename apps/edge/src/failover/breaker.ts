// 🔀 D1 circuit breaker (per isolate, shared through one KV key so every isolate skips a dead D1 within ~15 s).
//   closed    → D1 serves; 3 consecutive failures/timeouts (or ONE quota error) → open
//   open      → D1 skipped instantly (0 ms added); quota trips stay open until the 00:00 UTC reset (+60 s),
//               other trips for 30 s
//   half-open → after that, ONE request per isolate per 10 s probes D1; success closes, failure re-opens
// An owner-only simulation (KV `fo:sim`, auto-expires ≤ 60 min) forces "open" to test the whole chain in prod.
import type { Env } from '../util';

export type BState = 'closed' | 'open' | 'half-open';
export interface Shared { openUntil: number; reason: string; at: number; sim?: { mode: 'd1_down'; until: number; by: string } | null }

export const D1_QUOTA_RE = /row (read|write) limit|exceeded D1's free tier|D1_ERROR.*(quota|limit)/i;
export const isQuota = (e: unknown) => D1_QUOTA_RE.test(String((e as Error)?.message ?? e));
/** Errors that mean "the database tier is unhealthy" (not a 4xx from our own code). */
export const isDbError = (e: unknown) => {
  const m = String((e as Error)?.message ?? e);
  return isQuota(e) || /D1_|SQLITE_|database|Network connection lost|internal error|timed? ?out|overloaded|storage/i.test(m) || (e as { name?: string })?.name === 'TimeoutError';
};
export const nextUtcMidnight = (now = Date.now()) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };

const KEY = 'fo:state';
const SYNC_MS = 15_000;
const SHORT_OPEN_MS = 30_000;
const PROBE_EVERY_MS = 10_000;
const OPEN_PROBE_MS = 60_000;
const FAILS_TO_OPEN = 3;

const fails: number[] = []; // failure times in the last FAIL_WINDOW_MS (edge-cache hits in between don't reset it)
const FAIL_WINDOW_MS = 30_000;
const b = { fails: 0, openUntil: 0, reason: '', lastProbe: 0, synced: 0, shared: null as Shared | null, trips: 0, lastTripAt: 0, lastCloseAt: 0 };
/** Test hook. */
export function _reset() { fails.length = 0; Object.assign(b, { fails: 0, openUntil: 0, reason: '', lastProbe: 0, synced: 0, shared: null, trips: 0, lastTripAt: 0, lastCloseAt: 0 }); }

async function sync(env: Env, force = false) {
  if (!force && Date.now() - b.synced < SYNC_MS) return;
  b.synced = Date.now();
  try {
    const s = await env.KV.get<Shared>(KEY, 'json');
    b.shared = s;
    if (s && s.openUntil > b.openUntil && s.openUntil > Date.now()) { b.openUntil = s.openUntil; b.reason = s.reason; }
    // A newer shared record that says "closed" (the replica's probe saw D1 healthy) closes this isolate too.
    else if (s && s.openUntil <= Date.now() && b.openUntil > Date.now() && s.at > b.lastTripAt) { b.openUntil = 0; b.reason = ''; fails.length = 0; b.fails = 0; b.lastCloseAt = Date.now(); }
  } catch { /* KV read quota: keep local view */ }
}
export function simActive(): boolean { const s = b.shared?.sim; return Boolean(s && s.until > Date.now()); }

/** Should this request try D1? (cheap: memory, plus ≤1 KV read per isolate per 15 s) */
export async function allow(env: Env): Promise<{ ok: boolean; state: BState; probe: boolean }> {
  await sync(env);
  if (simActive()) return { ok: false, state: 'open', probe: false };
  const now = Date.now();
  if (b.openUntil === 0) return { ok: true, state: 'closed', probe: false };
  // Open: skip D1 instantly, but still let one request per isolate per minute probe it (a reset/upgrade is noticed
  // within ~60 s even if our reset estimate is wrong; a failed probe costs that one request ~50-100 ms).
  if (now < b.openUntil) { if (now - b.lastProbe >= OPEN_PROBE_MS) { b.lastProbe = now; return { ok: true, state: 'open', probe: true }; } return { ok: false, state: 'open', probe: false }; }
  if (now - b.lastProbe >= PROBE_EVERY_MS) { b.lastProbe = now; return { ok: true, state: 'half-open', probe: true }; }
  return { ok: false, state: 'half-open', probe: false };
}
export function state(): BState { if (simActive()) return 'open'; if (!b.openUntil) return 'closed'; return Date.now() < b.openUntil ? 'open' : 'half-open'; }

/** D1 answered. `probe` = this request was the half-open/open probe (closes the breaker). */
export function success(probe = false) {
  if (b.openUntil && (probe || Date.now() >= b.openUntil)) { b.openUntil = 0; b.reason = ''; b.lastCloseAt = Date.now(); fails.length = 0; }
  b.fails = fails.length;
}
/** Record a D1 failure. Returns true when this call opened the breaker. */
export function failure(env: Env, e: unknown, exec?: { waitUntil(p: Promise<unknown>): void }): boolean {
  const quota = isQuota(e);
  const now0 = Date.now(); fails.push(now0); while (fails.length && fails[0]! < now0 - FAIL_WINDOW_MS) fails.shift();
  b.fails = fails.length;
  if (!quota && fails.length < FAILS_TO_OPEN && !b.openUntil) return false;
  const until = quota ? nextUtcMidnight() + 60_000 : Date.now() + SHORT_OPEN_MS;
  const wasOpen = b.openUntil > Date.now();
  b.openUntil = Math.max(until, wasOpen ? b.openUntil : 0); b.reason = quota ? 'd1_quota' : `d1_error: ${String((e as Error)?.message ?? e).slice(0, 80)}`;
  b.trips++; b.lastTripAt = Date.now(); b.lastProbe = Date.now();
  // Share quota trips (long) with every isolate; short trips stay local (cheap, KV has 1k writes/day).
  if (quota && !wasOpen) {
    const p = (async () => {
      const cur = await env.KV.get<Shared>(KEY, 'json').catch(() => null);
      if (cur && cur.openUntil >= b.openUntil) return;
      await env.KV.put(KEY, JSON.stringify({ ...(cur ?? {}), openUntil: b.openUntil, reason: b.reason, at: Date.now() } satisfies Shared), { expirationTtl: 2 * 86400 });
    })().catch(() => undefined);
    if (exec) exec.waitUntil(p);
  }
  return !wasOpen;
}
/** Owner-only simulation (prod test): D1 treated as down for `minutes` (1–60). */
export async function simulate(env: Env, minutes: number, by: string) {
  const cur = (await env.KV.get<Shared>(KEY, 'json').catch(() => null)) ?? { openUntil: 0, reason: '', at: 0 };
  const sim = minutes > 0 ? { mode: 'd1_down' as const, until: Date.now() + Math.min(60, Math.max(1, minutes)) * 60_000, by } : null;
  const next: Shared = { ...cur, sim, at: Date.now() };
  await env.KV.put(KEY, JSON.stringify(next), { expirationTtl: 2 * 86400 });
  b.shared = next; b.synced = Date.now();
  return next;
}
/** Clear a shared trip after D1 recovered (called by the replica's health probe). */
export async function clearShared(env: Env) {
  const cur = await env.KV.get<Shared>(KEY, 'json').catch(() => null);
  if (cur && cur.openUntil > Date.now()) await env.KV.put(KEY, JSON.stringify({ ...cur, openUntil: 0, reason: '', at: Date.now() }), { expirationTtl: 2 * 86400 }).catch(() => undefined);
  success();
}
export async function snapshot(env: Env) {
  await sync(env, true);
  return { state: state(), reason: simActive() ? 'simulated (owner test)' : b.reason || null, openUntil: b.openUntil ? new Date(b.openUntil).toISOString() : null, sim: b.shared?.sim && b.shared.sim.until > Date.now() ? { until: new Date(b.shared.sim.until).toISOString(), by: b.shared.sim.by } : null, isolate: { fails: b.fails, trips: b.trips, lastTripAt: b.lastTripAt ? new Date(b.lastTripAt).toISOString() : null, lastCloseAt: b.lastCloseAt ? new Date(b.lastCloseAt).toISOString() : null } };
}
