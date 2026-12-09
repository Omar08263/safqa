// Trusted Types default policy — must be the FIRST module evaluated (main.tsx imports it first).
// With `require-trusted-types-for 'script'` every DOM-XSS sink (innerHTML, script src, Worker URL,
// service worker register…) goes through here:
//   HTML       → DOMPurify (SVG/MathML kept, scripts and event handlers removed)
//   Script URL → same origin, blob: (Web Workers), and the hosts already allowed by the CSP script-src
//   Script     → refused (no eval-style strings; the CSP has no 'unsafe-eval' either)
// Browsers without Trusted Types (Firefox/Safari today) skip this file; nothing changes for them.
import DOMPurify from 'dompurify';

const SCRIPT_HOSTS = new Set(['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'challenges.cloudflare.com']);

export function allowScriptUrl(url: string, base = location.href): boolean {
  try {
    const u = new URL(url, base);
    if (u.protocol === 'blob:') return true;
    if (u.origin === new URL(base).origin) return true;
    return u.protocol === 'https:' && SCRIPT_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

type TTFactory = { createPolicy: (name: string, rules: Record<string, (s: string) => string | null>) => unknown };
const tt = (globalThis as unknown as { trustedTypes?: TTFactory }).trustedTypes;
if (tt && typeof tt.createPolicy === 'function') {
  try {
    tt.createPolicy('default', {
      createHTML: (s: string) => DOMPurify.sanitize(s, { USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true } }) as unknown as string,
      createScriptURL: (s: string) => {
        if (allowScriptUrl(s)) return s;
        console.warn('[trusted-types] blocked script URL', s.slice(0, 120));
        return null;
      },
      createScript: () => null,
    });
  } catch {
    /* a default policy already exists (hot reload) */
  }
}
