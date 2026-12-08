// Temporary gate sessions (invite code / AI guard) — client-side expiry tracking.
// Only sessions with a known expiresAt get a countdown + expiry panel: owner
// sessions and legacy tokens (no expiry) never write this meta, so they never
// show the timer. The server remains the authority: the countdown is a display
// and the session is re-validated against /api/gate/status every minute, so an
// admin revoke kicks the session at the next check even before local expiry.
export type TempSession = { exp: number; via: 'code' | 'guard' };
export const SESSION_KEY = 'safqa.gate.session';
export const EXPIRING_SOON_MS = 5 * 60 * 1000; // last 5 minutes: pulse/blink

/** HH:MM:SS, clamped at 00:00:00. Hours may exceed 24 for long codes. */
export function formatHMS(msLeft: number): string {
  const s = Math.max(0, Math.floor(msLeft / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(ss)}`;
}

export function isExpiringSoon(msLeft: number): boolean {
  return msLeft > 0 && msLeft <= EXPIRING_SOON_MS;
}

function ls(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readTempSession(): TempSession | null {
  try {
    const raw = ls()?.getItem(SESSION_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<TempSession>;
    if (typeof o.exp !== 'number' || !Number.isFinite(o.exp)) return null;
    if (o.via !== 'code' && o.via !== 'guard') return null;
    return { exp: o.exp, via: o.via };
  } catch {
    return null;
  }
}

export function writeTempSession(s: TempSession): void {
  try {
    ls()?.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* private mode: no countdown, server still enforces expiry */
  }
}

export function clearTempSession(): void {
  try {
    ls()?.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}
