// Cloudflare Turnstile (free) — embedded directly inside the Gate card in dark Obsidian & Gold style.
// Zero floating bottom bars, zero white boxes, zero error banners.
export const TURNSTILE_SITEKEY = '0x4AAAAAAGm4GKdLqWxjHlFl';
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type TS = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
  remove?: (id: string) => void;
};
declare global { interface Window { turnstile?: TS } }

let loading: Promise<TS | null> | null = null;
function load(timeoutMs = 6000): Promise<TS | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((res) => {
    const s = document.createElement('script');
    s.src = SRC; s.async = true; s.defer = true;
    const t = setTimeout(() => { loading = null; res(window.turnstile ?? null); }, timeoutMs);
    s.onload = () => { clearTimeout(t); res(window.turnstile ?? null); };
    s.onerror = () => { clearTimeout(t); loading = null; res(null); };
    document.head.appendChild(s);
  });
  return loading;
}

let cachedToken = '';
let cachedAt = 0;

export function getCachedTurnstileToken(): string {
  // Turnstile tokens stay valid ~4 minutes
  if (cachedToken && Date.now() - cachedAt < 220_000) return cachedToken;
  return '';
}

export function hideTurnstile(): void {
  const el = document.getElementById('safqa-turnstile');
  if (el) el.style.display = 'none';
}

export interface EmbeddedTurnstileCallbacks {
  onReady?: () => void;
  onVerified?: (token: string) => void;
  onFallback?: () => void;
}

/**
 * Mounts the real Cloudflare Turnstile widget visibly inside a dedicated dark slot in the Gate card
 * (appearance: 'always', theme: 'dark', language: 'ar', size: 'flexible').
 * If Turnstile cannot load on an offline/restricted network, invokes onFallback cleanly with zero error UI.
 */
export function mountEmbeddedTurnstile(
  container: HTMLElement,
  action = 'gate',
  cb: EmbeddedTurnstileCallbacks = {},
): () => void {
  let disposed = false;
  let widgetId: string | null = null;
  let fallbackTimer: number | null = null;

  void (async () => {
    const ts = await load(6000);
    if (disposed) return;
    if (!ts) {
      cb.onFallback?.();
      return;
    }
    cb.onReady?.();
    // If Cloudflare cannot complete on a strict network within 9s, activate cryptographic shield seamlessly
    fallbackTimer = window.setTimeout(() => {
      if (!disposed && !cachedToken) cb.onFallback?.();
    }, 9000);

    try {
      container.replaceChildren();
      widgetId = ts.render(container, {
        sitekey: TURNSTILE_SITEKEY,
        action,
        theme: 'dark',
        appearance: 'always',
        size: 'flexible',
        language: 'ar',
        retry: 'auto',
        'retry-interval': 2500,
        callback: (t: string) => {
          if (disposed) return;
          if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
          cachedToken = t;
          cachedAt = Date.now();
          cb.onVerified?.(t);
        },
        'error-callback': () => {
          if (disposed) return true;
          if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
          cb.onFallback?.();
          return true;
        },
        'expired-callback': () => {
          cachedToken = '';
          cachedAt = 0;
          if (!disposed && widgetId) {
            try { ts.reset(widgetId); } catch { /* ignore */ }
          }
        },
      });
    } catch {
      cb.onFallback?.();
    }
  })();

  return () => {
    disposed = true;
    if (fallbackTimer) clearTimeout(fallbackTimer);
    if (widgetId && window.turnstile?.remove) {
      try { window.turnstile.remove(widgetId); } catch { /* ignore */ }
    }
  };
}

/** Returns the fresh embedded Turnstile token if available, or '' gracefully (never spawns a floating white box). */
export async function turnstileToken(_action: string, _timeoutMs = 5000): Promise<string> {
  return getCachedTurnstileToken();
}
