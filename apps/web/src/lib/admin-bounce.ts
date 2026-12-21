// Google only knows this site as an OAuth redirect URI. The separate admin app
// (Cloudflare Pages) starts Google sign-in with state "admin.<random>"; Google
// returns here, and this forwards only whitelisted OAuth params to the fixed admin
// origin before the site's own Google handler or router can read it. The admin app
// checks state + nonce, and the backend verifies the token signature and allowlist.
const ADMIN_ORIGIN = 'https://safqa-admin.pages.dev';
const ALLOWED_PARAMS = ['id_token', 'state', 'error', 'error_description'] as const;
const h = new URLSearchParams(window.location.hash.slice(1));
if ((h.get('id_token') || h.get('error')) && (h.get('state') ?? '').startsWith('admin.')) {
  const safe = new URLSearchParams();
  for (const k of ALLOWED_PARAMS) {
    const v = h.get(k);
    if (v !== null) safe.set(k, v);
  }
  window.location.replace(`${ADMIN_ORIGIN}/#${safe.toString()}`);
  throw new Error('redirecting to admin');
}
export {};
