// Cloudflare Turnstile (free) on the abuse-prone forms that spend money or moderator time:
// the gate's AI gatekeeper chat and the restriction-page appeal. Token field: `cf` in the JSON body
// (or header x-safqa-turnstile). Mode (wrangler var TURNSTILE_MODE):
//   off     — never checked
//   monitor — verified when present, outcome counted, request always allowed (default)
//   enforce — missing/invalid token → 403 turnstile_required (siteverify outage → allowed, counted)
// Daily outcome counters: rate table keys ts:<cairo day>:<route>:<outcome> (GET /api/v2/admin/turnstile).
import type { Env } from '../util';
import { checkTurnstileReplay } from './tamper';

export const SITEKEY = '0x4AAAAAAGm4GKdLqWxjHlFl';
export type TsMode = 'off' | 'monitor' | 'enforce';
export type TsOutcome = 'ok' | 'missing' | 'invalid' | 'error' | 'off';
const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const ALLOWED_TS_HOSTS = new Set(['safqaeg.pages.dev', 'safqa-admin.pages.dev', 'localhost', '127.0.0.1']);
const isAllowedTsHost = (h: string) => ALLOWED_TS_HOSTS.has(h) || /^[a-z0-9-]+\.safqaeg\.pages\.dev$/.test(h) || /^[a-z0-9-]+\.safqa-admin\.pages\.dev$/.test(h);

export function tsMode(env: Env): TsMode {
  const m = String((env as unknown as Record<string, unknown>).TURNSTILE_MODE ?? 'monitor');
  return m === 'off' || m === 'enforce' ? m : 'monitor';
}

/** One siteverify call. Never throws. `fetcher` is injectable for tests. */
export async function verifyToken(secret: string | undefined, token: string, ip: string | null, action?: string, fetcher: typeof fetch = fetch): Promise<{ outcome: TsOutcome; codes: string[] }> {
  if (!token) return { outcome: 'missing', codes: [] };
  if (!secret || token.length > 2048) return { outcome: secret ? 'invalid' : 'error', codes: secret ? ['token-too-long'] : ['no-secret'] };
  if (await checkTurnstileReplay(token)) return { outcome: 'invalid', codes: ['token-replayed'] };
  try {
    const form = new FormData();
    form.set('secret', secret); form.set('response', token);
    if (ip) form.set('remoteip', ip);
    const r = await fetcher(VERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(5000) });
    if (!r.ok) return { outcome: 'error', codes: [`http-${r.status}`] };
    const d = (await r.json()) as { success?: boolean; action?: string; hostname?: string; 'error-codes'?: string[] };
    if (!d.success) return { outcome: 'invalid', codes: d['error-codes'] ?? [] };
    if (action && d.action && d.action !== action) return { outcome: 'invalid', codes: ['action-mismatch'] };
    if (d.hostname && !isAllowedTsHost(d.hostname)) return { outcome: 'invalid', codes: ['hostname-mismatch'] };
    return { outcome: 'ok', codes: [] };
  } catch {
    return { outcome: 'error', codes: ['network'] };
  }
}

/** Decide for a request. `allowed=false` only in enforce mode with a missing/invalid token. */
export function decide(mode: TsMode, outcome: TsOutcome): boolean {
  if (mode !== 'enforce') return true;
  return outcome === 'ok' || outcome === 'error'; // a Cloudflare outage must not lock everyone out
}

export const TS_MESSAGE = 'لازم نتأكد إنك مش روبوت الأول — كمّل التحقق اللي ظاهر وجرّب تاني';

/** Verify + count + (in enforce mode) refuse. Returns the outcome; throws an HttpError(403) when refused. */
/** Gate v3: the Hub can override the mode live (KV `gate:v3`.tsMode = off|monitor|enforce; 'auto' = env). Cached 15 s. */
let live: { at: number; mode: TsMode } | null = null;
export async function tsModeLive(env: Env): Promise<TsMode> {
  if (live && Date.now() - live.at < 15_000) return live.mode;
  let mode = tsMode(env);
  try {
    const v = (await env.KV.get('gate:v3', 'json')) as { tsMode?: string } | null;
    if (v?.tsMode === 'off' || v?.tsMode === 'monitor' || v?.tsMode === 'enforce') mode = v.tsMode;
  } catch { /* env default */ }
  live = { at: Date.now(), mode };
  return mode;
}

export async function checkTurnstile(env: Env, req: Request, route: 'gate' | 'appeal', bodyToken: unknown, refuse: (status: number, code: string, msg: string) => never): Promise<TsOutcome> {
  const mode = await tsModeLive(env);
  if (mode === 'off') return 'off';
  const token = (typeof bodyToken === 'string' ? bodyToken : '') || req.headers.get('x-safqa-turnstile') || '';
  const { outcome } = await verifyToken(env.TURNSTILE_SECRET, token, req.headers.get('cf-connecting-ip'), route);
  const day = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
  try { const { bump } = await import('../gate'); await bump(env, `ts:${day}:${route}:${outcome}`, 3 * 86400); } catch { /* counters are best-effort */ }
  if (!decide(mode, outcome)) refuse(403, 'turnstile_required', TS_MESSAGE);
  return outcome;
}

/** Owner view: last 3 days of outcomes per route. */
export async function stats(env: Env): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  try {
    const rows = await env.DB.prepare("SELECT key, count FROM rate WHERE key LIKE 'ts:%' AND reset > ?").bind(Math.floor(Date.now() / 1000)).all<{ key: string; count: number }>();
    for (const r of rows.results) out[r.key.slice(3)] = Number(r.count);
  } catch { /* ignore */ }
  return out;
}
