// Safe Web Storage helpers (zero dependencies).
// Never throw in Safari Private Mode, blocked iframes, quota-exceeded WebViews, or non-DOM contexts.
export function sget(key: string): string | null {
  try { return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null; } catch { return null; }
}
export function sset(key: string, value: string): boolean {
  try { if (typeof window === 'undefined') return false; window.localStorage.setItem(key, value); return true; } catch { return false; }
}
export function sdel(key: string): void {
  try { if (typeof window !== 'undefined') window.localStorage.removeItem(key); } catch { /* blocked */ }
}
export function sgetJson<T>(key: string, fallback: T): T {
  const raw = sget(key);
  if (raw == null) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}
export function ssetJson(key: string, value: unknown): boolean {
  try { return sset(key, JSON.stringify(value)); } catch { return false; }
}
export function sgetSession(key: string): string | null {
  try { return typeof window !== 'undefined' ? window.sessionStorage.getItem(key) : null; } catch { return null; }
}
export function ssetSession(key: string, value: string): boolean {
  try { if (typeof window === 'undefined') return false; window.sessionStorage.setItem(key, value); return true; } catch { return false; }
}
export function sdelSession(key: string): void {
  try { if (typeof window !== 'undefined') window.sessionStorage.removeItem(key); } catch { /* blocked */ }
}
