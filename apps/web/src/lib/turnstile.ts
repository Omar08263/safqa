// Cloudflare Turnstile (free) for the gate's AI gatekeeper chat. Loaded only when the chat is used.
// Invisible for most people (appearance: interaction-only); shows a small check only when Cloudflare
// needs one. The server decides (monitor → enforce, apps/edge/src/security/turnstile.ts); here we just
// fetch a fresh single-use token per message and never block the UI if Turnstile can't load.
export const TURNSTILE_SITEKEY = '0x4AAAAAAGm4GKdLqWxjHlFl';
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type TS = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
};
declare global { interface Window { turnstile?: TS } }

let loading: Promise<TS | null> | null = null;
function load(): Promise<TS | null> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((res) => {
    const s = document.createElement('script');
    s.src = SRC; s.async = true; s.defer = true;
    s.onload = () => res(window.turnstile ?? null);
    s.onerror = () => { loading = null; res(null); };
    document.head.appendChild(s);
    setTimeout(() => res(window.turnstile ?? null), 10_000);
  });
  return loading;
}

let widget: string | null = null;
let pending: ((t: string) => void) | null = null;

function host(): HTMLElement {
  let el = document.getElementById('safqa-turnstile');
  if (!el) {
    el = document.createElement('div');
    el.id = 'safqa-turnstile';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'تحقق إنك مش روبوت');
    el.style.cssText = 'position:fixed;inset-inline:0;bottom:max(12px,env(safe-area-inset-bottom));display:flex;justify-content:center;z-index:2147483600;pointer-events:none';
    document.body.appendChild(el);
  }
  return el;
}

/** A fresh token, or '' after `timeoutMs` (the server's mode decides what '' means). */
export async function turnstileToken(action: string, timeoutMs = 12_000): Promise<string> {
  try {
    const ts = await load();
    if (!ts) return '';
    return await new Promise<string>((res) => {
      const done = (t: string) => { pending = null; res(t); };
      const timer = setTimeout(() => done(''), timeoutMs);
      pending = (t) => { clearTimeout(timer); done(t); };
      if (!widget) {
        const box = host();
        const inner = document.createElement('div');
        inner.style.pointerEvents = 'auto';
        box.appendChild(inner);
        widget = ts.render(inner, {
          sitekey: TURNSTILE_SITEKEY, action, execution: 'execute', appearance: 'interaction-only', language: 'ar',
          callback: (t: string) => pending?.(t), 'error-callback': () => { pending?.(''); return true; }, 'expired-callback': () => undefined,
        });
      } else ts.reset(widget);
      ts.execute(widget);
    });
  } catch {
    return '';
  }
}
