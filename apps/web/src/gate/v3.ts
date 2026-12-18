// Gate v3 client helpers: fast pass for low-risk visitors, invite links (?invite=CODE), honest waitlist.
// Access is TEMPORARY ONLY — every pass carries an expiry the server enforces (/api/gate/status checks iat/exp).
import { EDGE_URL } from '../lib/auth-tokens';
import { solveEdgePow } from '../lib/pow';
import { turnstileToken } from '../lib/turnstile';

const rawFetch: typeof fetch = window.fetch.bind(window);
const WL_KEY = 'safqa.wl.ticket';

export async function post<T>(path: string, body: unknown, timeoutMs = 15_000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await rawFetch(`${EDGE_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string }; message?: string };
    if (!r.ok) throw new Error(j?.error?.message || j?.message || 'جرّب تاني');
    return j;
  } finally { clearTimeout(t); }
}

/** Reads ?invite=CODE once and strips it from the address bar (so it isn't shared by accident or kept in history). */
export function inviteFromUrl(): string | null {
  try {
    const u = new URL(location.href);
    const c = u.searchParams.get('invite');
    if (!c) return null;
    u.searchParams.delete('invite');
    history.replaceState(history.state, '', `${u.pathname}${u.search}${u.hash}`);
    return c.trim().slice(0, 40) || null;
  } catch { return null; }
}

export type FastPass = { ok: boolean; token?: string; ttlMin?: number; expiresAt?: number; reason?: string };
/** Invisible Turnstile + adaptive edge-verified Proof-of-Work fallback (works cleanly on Android WebView & strict browsers). */
export async function tryFastPass(fp: string, onStage?: (s: 'turnstile' | 'server') => void): Promise<FastPass> {
  try {
    onStage?.('turnstile');
    const isApp = /SafqaApp\//i.test(navigator.userAgent);
    // In native WebView Turnstile often challenges; use a snappy probe then seamlessly solve edge PoW.
    const cf = await turnstileToken('fastpass', isApp ? 2800 : 4800).catch(() => '');
    onStage?.('server');
    const pow = cf ? undefined : (await solveEdgePow(5500).catch(() => null)) ?? undefined;
    return await post<FastPass>('/api/v6/access/fastpass', { fp, cf, ...(pow ? { pow } : {}) }, 10_000);
  } catch { return { ok: false, reason: 'network' }; }
}

export type WlView = { ok?: boolean; status?: string; position?: number; ahead?: number; inviteLink?: string; ticket?: string; already?: boolean; optIn?: boolean };
export const wlTicket = {
  get: () => { try { return localStorage.getItem(WL_KEY); } catch { return null; } },
  set: (t: string) => { try { localStorage.setItem(WL_KEY, t); } catch { /* ignore */ } },
  clear: () => { try { localStorage.removeItem(WL_KEY); } catch { /* ignore */ } },
};
export async function joinWaitlist(email: string, optIn: boolean, fp: string): Promise<WlView> {
  const cf = await turnstileToken('gate', 7000).catch(() => '');
  const r = await post<WlView>('/api/v6/access/waitlist', { email, optIn, fp, cf });
  if (r.ticket) wlTicket.set(r.ticket);
  return r;
}
export const waitlistStatus = (ticket: string) => post<WlView>('/api/v6/access/waitlist/status', { ticket });
export const leaveWaitlist = (ticket: string) => post<WlView>('/api/v6/access/waitlist/leave', { ticket });
