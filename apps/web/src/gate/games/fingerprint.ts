// Guard v2 fingerprint — hardware/browser signals only, recomputed on every
// page load. No localStorage seed, no stored id: a fresh profile (or private
// mode) computes the SAME hash from the same device, so points can no longer
// be reset by opening an incognito window. The hash is one-way (FNV/SHA-256)
// and carries no personal data. Rotation-proof: screen dims enter as
// min/max, never raw width/height. Zoom-proof: no devicePixelRatio (it
// changes with zoom). Node-safe: every probe is guarded, so unit tests and
// SSR fall back to the stable subset.
function canvasHash(): string {
  try {
    if (typeof document === 'undefined') return '';
    const c = document.createElement('canvas');
    c.width = 220; c.height = 30;
    const x = c.getContext('2d');
    if (!x) return '';
    x.textBaseline = 'top';
    x.font = '14px Arial';
    x.fillStyle = '#f60';
    x.fillRect(125, 1, 62, 20);
    x.fillStyle = '#069';
    x.fillText('صفقة 🛡️', 2, 15);
    x.fillStyle = 'rgba(102, 204, 0, 0.7)';
    x.fillText('safqa-guard-v2', 4, 17);
    return c.toDataURL();
  } catch { return ''; }
}

function webglRenderer(): string {
  try {
    if (typeof document === 'undefined') return '';
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl') || c.getContext('experimental-webgl')) as (WebGLRenderingContext & { getExtension: (n: string) => { UNMASKED_RENDERER_WEBGL: number } | null }) | null;
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    let out = '';
    if (ext) {
      const r = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof r === 'string' && r) out = r;
    }
    if (!out) out = String(gl.getParameter(gl.RENDERER) ?? '');
    const lose = gl.getExtension('WEBGL_lose_context') as { loseContext?: () => void } | null;
    lose?.loseContext?.();
    return out;
  } catch { return ''; }
}

function fontWidths(): string {
  try {
    if (typeof document === 'undefined') return '';
    const c = document.createElement('canvas');
    const x = c.getContext('2d');
    if (!x) return '';
    const test = 'mmmmmmmmmmlli';
    return ['monospace', 'serif', 'sans-serif', 'cursive', 'fantasy']
      .map((f) => { x.font = `16px ${f}`; return x.measureText(test).width.toFixed(2); })
      .join(',');
  } catch { return ''; }
}

function rawFingerprint(): string {
  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number; hardwareConcurrency?: number; maxTouchPoints?: number; platform?: string; vendor?: string }) : undefined;
    const scr = typeof screen !== 'undefined' ? screen : undefined;
    const w = Number(scr?.width ?? 0);
    const h = Number(scr?.height ?? 0);
    const parts = [
      nav?.userAgent ?? '',
      nav?.language ?? '',
      nav?.platform ?? '',
      nav?.vendor ?? '',
      // min/max so rotating the phone does not change the hash.
      String(Math.min(w, h)),
      String(Math.max(w, h)),
      String(scr?.colorDepth ?? 0),
      String(nav?.hardwareConcurrency ?? 0),
      String(nav?.deviceMemory ?? 0),
      String(nav?.maxTouchPoints ?? 0),
      Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
      String(new Date().getTimezoneOffset()),
      canvasHash(),
      webglRenderer(),
      fontWidths(),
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

// In-memory memo only (per page load). Nothing is ever written to storage,
// so there is no seed a fresh profile could lose.
let memo: string | null = null;
let memoAsync: Promise<string> | null = null;

/** Synchronous: a fresh FNV hash of this device's signals, every page load. */
export function getFingerprint(): string {
  if (memo) return memo;
  memo = fnvHex(rawFingerprint());
  return memo;
}

/** Async: a SHA-256 hash of the same signals (same device, same identity). */
export async function getFingerprintAsync(): Promise<string> {
  if (memoAsync) return memoAsync;
  memoAsync = (async () => {
    try { return await sha256Hex(rawFingerprint()); } catch { return getFingerprint(); }
  })();
  return memoAsync;
}

/**
 * Private-mode heuristic — a signal only, never enforcement. Chromium caps
 * incognito storage around 120 MB while a normal profile has gigabytes, so a
 * tiny quota is a strong hint. Approximate by design: the guard never acts
 * on it, it only gets a taunt line.
 */
export async function detectPrivateMode(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined') return false;
    const est = await navigator.storage?.estimate?.();
    if (est && typeof est.quota === 'number' && est.quota > 0 && est.quota < 150 * 1024 * 1024) return true;
  } catch { /* ignore */ }
  return false;
}
