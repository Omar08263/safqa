/**
 * Google sign-in (OpenID implicit redirect).
 *
 * Web: redirects to accounts.google.com and returns to /auth/callback#id_token=...&state=...
 * Android native app (Capacitor): opens accounts.google.com in Chrome Custom Tabs via
 * SafqaShell.openAuthTab() so Android uses the user's already-signed-in Google account
 * (1-tap account chooser, no isolated WebView login wall). Google returns to the registered
 * https://safqaeg.pages.dev/auth/callback#id_token=...&state=app_..., which hands off via the
 * whitelisted custom scheme safqa://auth/callback#... straight back into the Safqa app.
 */
import { isNativeApp } from './app-mode';
import { sset } from './safe-storage';

export const GOOGLE_CLIENT_ID = String(
  import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '',
);
export const GOOGLE_AUTHORIZE_URL =
  'https://accounts.google.com/o/oauth2/v2/auth';
/** Must match a registered Authorized redirect URI exactly. */
export const SITE_ORIGIN = 'https://safqaeg.pages.dev';
export const GOOGLE_REDIRECT_URI = `${SITE_ORIGIN}/auth/callback`;
export const NATIVE_STATE_PREFIX = 'app_';
export const NATIVE_CALLBACK_SCHEME = 'safqa://auth/callback';
const NATIVE_STATE_TTL_MS = 15 * 60_000;
const CLOCK_SKEW_MS = 60_000;

const STATE_KEY = 'safqa.google.oauth.state';
const NONCE_KEY = 'safqa.google.oauth.nonce';
const NATIVE_META_KEY = 'safqa.google.oauth.native.v1';
const PENDING_KEY = 'safqa.google.oauth.pending';
export const GOOGLE_OAUTH_ERROR_KEY = 'safqa.google.oauth.error';

export type OAuthHashParams = {
  id_token?: string;
  state?: string;
  error?: string;
  error_description?: string;
};

export type GoogleClaims = {
  iss?: string;
  aud?: string;
  exp?: number;
  nbf?: number;
  iat?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
};

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function randomOAuthToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isNativeOAuthState(state: string | undefined | null): boolean {
  return typeof state === 'string' && state.startsWith(NATIVE_STATE_PREFIX) && state.length > NATIVE_STATE_PREFIX.length + 8;
}

/** Whitelisted deep-link builder: only ever produces safqa://auth/callback#<safe-oauth-params>. */
export function buildNativeDeepLinkCallback(hash: string): string | null {
  const parsed = parseOAuthHash(hash);
  if (!parsed || !isNativeOAuthState(parsed.state)) return null;
  const params = new URLSearchParams();
  if (parsed.id_token) params.set('id_token', parsed.id_token);
  if (parsed.state) params.set('state', parsed.state);
  if (parsed.error) params.set('error', parsed.error);
  if (parsed.error_description) params.set('error_description', parsed.error_description);
  return `${NATIVE_CALLBACK_SCHEME}#${params.toString()}`;
}

export function redirectUriForOrigin(origin: string): string {
  const o = origin.replace(/\/$/, '');
  if (!o) return GOOGLE_REDIRECT_URI;
  return `${o}/auth/callback`;
}

export function buildGoogleAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: opts.nonce,
    state: opts.state,
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
}

/** Returns null for hash-router paths like `#/login` or empty hashes. */
export function parseOAuthHash(hash: string): OAuthHashParams | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw || raw.startsWith('/')) return null;
  const params = new URLSearchParams(raw);
  if (!params.has('id_token') && !params.has('error')) return null;
  return {
    id_token: params.get('id_token') ?? undefined,
    state: params.get('state') ?? undefined,
    error: params.get('error') ?? undefined,
    error_description: params.get('error_description') ?? undefined,
  };
}

function decodeJwtPart(part: string): Record<string, unknown> | null {
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function decodeJwtPayload(credential: string): GoogleClaims | null {
  const parts = credential.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  return decodeJwtPart(parts[1]) as GoogleClaims | null;
}

export function verifyGoogleIdToken(
  credential: string,
  opts: { clientId: string; nonce: string; now?: number },
): { ok: true; claims: GoogleClaims } | { ok: false; error: string } {
  const parts = credential.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2])
    return { ok: false, error: 'invalid_token' };
  const header = decodeJwtPart(parts[0]);
  if (!header || header.alg !== 'RS256')
    return { ok: false, error: 'invalid_token' };
  const claims = decodeJwtPart(parts[1]) as GoogleClaims | null;
  if (!claims) return { ok: false, error: 'invalid_token' };
  const iss = String(claims.iss || '');
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com')
    return { ok: false, error: 'invalid_issuer' };
  if (!opts.clientId || claims.aud !== opts.clientId)
    return { ok: false, error: 'invalid_audience' };
  const now = opts.now ?? Date.now();
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now)
    return { ok: false, error: 'expired' };
  if (typeof claims.nbf === 'number' && claims.nbf * 1000 > now + CLOCK_SKEW_MS)
    return { ok: false, error: 'invalid_token' };
  if (!opts.nonce || !claims.nonce || !safeEqual(claims.nonce, opts.nonce))
    return { ok: false, error: 'invalid_nonce' };
  const email = String(claims.email || '').toLowerCase();
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  if (!email || !verified)
    return { ok: false, error: 'unverified_email' };
  return { ok: true, claims };
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function local(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function saveStateAndNonce(state: string, nonce: string): void {
  try {
    const s = storage();
    s?.setItem(STATE_KEY, state);
    s?.setItem(NONCE_KEY, nonce);
  } catch { /* sessionStorage blocked or full */ }
  // Also persist in localStorage with a short TTL so Android WebView backgrounding during Chrome Custom Tabs never loses state/nonce.
  try {
    local()?.setItem(NATIVE_META_KEY, JSON.stringify({ state, nonce, at: Date.now() }));
  } catch { /* localStorage blocked or full */ }
}

function readAndClearStateAndNonce(): { state: string | null; nonce: string | null } {
  const s = storage();
  let state = s?.getItem(STATE_KEY) ?? null;
  let nonce = s?.getItem(NONCE_KEY) ?? null;
  s?.removeItem(STATE_KEY);
  s?.removeItem(NONCE_KEY);
  const l = local();
  const raw = l?.getItem(NATIVE_META_KEY) ?? null;
  l?.removeItem(NATIVE_META_KEY);
  if ((!state || !nonce) && raw) {
    try {
      const parsed = JSON.parse(raw) as { state?: string; nonce?: string; at?: number };
      if (parsed.state && parsed.nonce && typeof parsed.at === 'number' && Date.now() - parsed.at < NATIVE_STATE_TTL_MS) {
        state = state || parsed.state;
        nonce = nonce || parsed.nonce;
      }
    } catch { /* ignore corrupt backup */ }
  }
  return { state, nonce };
}

/**
 * If Chrome Custom Tabs landed on https://safqaeg.pages.dev/auth/callback#...&state=app_...,
 * return the whitelisted safqa://auth/callback#... deep link so the browser hands back to the Android app.
 */
export function getNativeDeepLinkHandoff(): string | null {
  if (isNativeApp) return null;
  return buildNativeDeepLinkCallback(window.location.hash);
}

/** Read `#id_token=...` (or a previously stashed pending hash) and clear the URL. */
export function captureGoogleRedirectFromLocation(): boolean {
  const store = storage();
  const fromUrl = parseOAuthHash(window.location.hash);
  // When Chrome Custom Tabs finishes OAuth for the native app, do NOT consume the token in Chrome.
  if (fromUrl && !isNativeApp && isNativeOAuthState(fromUrl.state)) return false;
  let parsed = fromUrl;
  if (!parsed && store) {
    const stashed = store.getItem(PENDING_KEY);
    if (stashed) {
      try {
        const asJson = JSON.parse(stashed) as OAuthHashParams | string;
        parsed =
          typeof asJson === 'string'
            ? parseOAuthHash(asJson)
            : parseOAuthHashParams(asJson);
      } catch {
        parsed = parseOAuthHash(stashed);
      }
    }
  }
  if (!parsed) return false;
  store?.setItem(PENDING_KEY, JSON.stringify(parsed));
  if (fromUrl) {
    const next = `${window.location.pathname}${window.location.search}` || '/';
    window.history.replaceState(null, '', next);
  }
  return true;
}

function parseOAuthHashParams(value: OAuthHashParams): OAuthHashParams | null {
  if (!value.id_token && !value.error) return null;
  return value;
}

export function startGoogleRedirectLogin(
  origin = window.location.origin,
): void {
  if (!GOOGLE_CLIENT_ID) throw new Error('Google Client ID is not configured');
  const rawState = randomOAuthToken();
  const state = isNativeApp ? `${NATIVE_STATE_PREFIX}${rawState}` : rawState;
  const nonce = randomOAuthToken();
  saveStateAndNonce(state, nonce);
  storage()?.removeItem(GOOGLE_OAUTH_ERROR_KEY);
  const url = buildGoogleAuthorizeUrl({
    clientId: GOOGLE_CLIENT_ID,
    redirectUri: isNativeApp ? GOOGLE_REDIRECT_URI : redirectUriForOrigin(origin),
    state,
    nonce,
  });
  if (isNativeApp) {
    const cap = (window as unknown as {
      Capacitor?: { Plugins?: { SafqaShell?: { openAuthTab?: (opts: { url: string }) => Promise<void> } } };
    }).Capacitor;
    const openAuthTab = cap?.Plugins?.SafqaShell?.openAuthTab;
    if (typeof openAuthTab === 'function') {
      void openAuthTab({ url }).catch(() => window.location.assign(url));
      return;
    }
  }
  window.location.assign(url);
}

export type GoogleRedirectResult =
  | { ok: true; credential: string; claims: GoogleClaims }
  | { ok: false; error: string }
  | null;

export function consumeGoogleRedirectResult(opts?: {
  clientId?: string;
  now?: number;
}): GoogleRedirectResult {
  const store = storage();
  if (!store) return null;
  const raw = store.getItem(PENDING_KEY);
  if (!raw) return null;
  store.removeItem(PENDING_KEY);
  let parsed: OAuthHashParams | null = null;
  try {
    const asJson = JSON.parse(raw) as OAuthHashParams | string;
    parsed =
      typeof asJson === 'string'
        ? parseOAuthHash(asJson)
        : parseOAuthHashParams(asJson);
  } catch {
    parsed = parseOAuthHash(raw);
  }
  const { state: expectedState, nonce: expectedNonce } = readAndClearStateAndNonce();
  if (!parsed) return { ok: false, error: 'invalid_callback' };
  if (parsed.error)
    return { ok: false, error: parsed.error_description || parsed.error };
  if (!parsed.id_token) return { ok: false, error: 'missing_token' };
  if (!expectedState || !parsed.state || !safeEqual(parsed.state, expectedState))
    return { ok: false, error: 'invalid_state' };
  const verified = verifyGoogleIdToken(parsed.id_token, {
    clientId: opts?.clientId || GOOGLE_CLIENT_ID,
    nonce: expectedNonce || '',
    now: opts?.now,
  });
  if (!verified.ok) return verified;
  return { ok: true, credential: parsed.id_token, claims: verified.claims };
}

/** After the demo API is installed, turn a verified redirect into a local session. */
export async function completeGoogleRedirectLogin(): Promise<
  { ok: true } | { ok: false; error: string } | null
> {
  const result = consumeGoogleRedirectResult();
  if (!result) return null;
  if (!result.ok) {
    storage()?.setItem(GOOGLE_OAUTH_ERROR_KEY, result.error);
    return result;
  }
  try {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: result.credential }),
    });
    const data = (await res.json().catch(() => null)) as {
      accessToken?: string;
      refreshToken?: string;
      picture?: string | null;
      error?: { message?: string };
    } | null;
    if (!res.ok || !data?.accessToken || !data?.refreshToken) {
      const message = data?.error?.message || 'google_login_failed';
      storage()?.setItem(GOOGLE_OAUTH_ERROR_KEY, message);
      return { ok: false, error: message };
    }
    sset('safqa.access', data.accessToken);
    sset('safqa.refresh', data.refreshToken);
    const pic = safeHttpsUrl(data.picture) ?? safeHttpsUrl(result.claims.picture);
    if (pic) sset('safqa.googlePicture', pic);
    storage()?.removeItem(GOOGLE_OAUTH_ERROR_KEY);
    return { ok: true };
  } catch {
    storage()?.setItem(GOOGLE_OAUTH_ERROR_KEY, 'network');
    return { ok: false, error: 'network' };
  }
}
