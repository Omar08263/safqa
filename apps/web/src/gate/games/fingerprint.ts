// Anonymous browser fingerprint — a hash only, no personal data. Used to tie a
// daily game limit and an abuse flag to one browser (not one account). The value
// is assigned once and never changes afterwards (a later «upgrade» would give
// the same browser a second identity and defeat the daily limits).
const FP_KEY = 'safqa.gfp';

function rawFingerprint(): string {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number; hardwareConcurrency?: number };
    const parts = [
      navigator.userAgent ?? '',
      navigator.language ?? '',
      String(screen?.width ?? 0),
      String(screen?.height ?? 0),
      String(screen?.colorDepth ?? 0),
      String(nav.hardwareConcurrency ?? 0),
      String(nav.deviceMemory ?? 0),
      Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
      String(new Date().getTimezoneOffset()),
    ];
    return parts.join('|');
  } catch { return 'unknown'; }
}

export function fnvHex(s: string): string {
  let h1 = 0x811c9dc5; let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619); h2 = Math.imul(h2 ^ s.charCodeAt(i), 16777619) >>> 0; }
  return `fnv${(h1 >>> 0).toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function stored(): string | null {
  try { return localStorage.getItem(FP_KEY); } catch { return null; }
}

function store(v: string) {
  try { localStorage.setItem(FP_KEY, v); } catch { /* ignore */ }
}

/** Synchronous: the stored hash, or a fresh FNV hash stored for good. */
export function getFingerprint(): string {
  const s = stored();
  if (s) return s;
  const h = fnvHex(rawFingerprint());
  store(h);
  return h;
}

/** Async: the stored hash, or a fresh SHA-256 hash stored for good (first call wins). */
export async function getFingerprintAsync(): Promise<string> {
  const s = stored();
  if (s) return s;
  try {
    const h = await sha256Hex(rawFingerprint());
    store(h);
    return h;
  } catch {
    return getFingerprint();
  }
}
