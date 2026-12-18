// Cloudflare Turnstile (free) with dark theme & clean lifecycle.
// Never leaves an orphaned widget on screen after success or timeout.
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
function load(timeoutMs = 5000): Promise<TS | null> {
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

let widget: string | null = null;
let pending: ((t: string) => void) | null = null;

function host(show: boolean): HTMLElement {
  let el = document.getElementById('safqa-turnstile');
  if (!el) {
    el = document.createElement('div');
    el.id = 'safqa-turnstile';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'تحقق إنك مش روبوت');
    el.style.cssText = 'position:fixed;inset-inline:0;bottom:max(14px,env(safe-area-inset-bottom));display:none;justify-content:center;z-index:2147483600;pointer-events:none';
    document.body.appendChild(el);
  }
  el.style.display = show ? 'flex' : 'none';
  return el;
}

export function hideTurnstile(): void {
  const el = document.getElementById('safqa-turnstile');
  if (el) el.style.display = 'none';
}

/** A fresh single-use token, or '' after timeoutMs (cleans up UI so nothing lingers). */
export async function turnstileToken(action: string, timeoutMs = 8000): Promise<string> {
  try {
    const ts = await load(Math.min(timeoutMs, 5000));
    if (!ts) return '';
    return await new Promise<string>((res) => {
      let settled = false;
      const done = (t: string) => {
        if (settled) return;
        settled = true;
        pending = null;
        hideTurnstile();
        res(t);
      };
      const timer = setTimeout(() => done(''), timeoutMs);
      pending = (t) => { clearTimeout(timer); done(t); };
      const box = host(true);
      if (!widget) {
        const inner = document.createElement('div');
        inner.style.cssText = 'pointer-events:auto;border-radius:12px;overflow:hidden';
        box.replaceChildren(inner);
        widget = ts.render(inner, {
          sitekey: TURNSTILE_SITEKEY,
          action,
          theme: 'dark',
          execution: 'execute',
          appearance: 'interaction-only',
          language: 'ar',
          retry: 'auto',
          'retry-interval': 2000,
          callback: (t: string) => pending?.(t),
          'error-callback': () => { pending?.(''); return true; },
          'expired-callback': () => { pending?.(''); },
        });
      } else {
        ts.reset(widget);
      }
      ts.execute(widget);
    });
  } catch {
    hideTurnstile();
    return '';
  }
}
