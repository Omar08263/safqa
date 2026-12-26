// Verifies Google ID tokens (RS256) against Google's published JWKS.
import { b64urlDecode } from './util';

interface Jwk { kid: string; n: string; e: string; kty: string; alg?: string }
let cache: { keys: Jwk[]; exp: number } | null = null;

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function jwks(forceRefresh = false): Promise<Jwk[]> {
  if (!forceRefresh && cache && cache.exp > Date.now()) return cache.keys;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
    cf: { cacheTtl: forceRefresh ? 0 : 3600 },
    signal: AbortSignal.timeout(8_000),
  } as RequestInit);
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) throw new Error('jwks empty');
  const rawAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
  const maxAge = Number.isFinite(rawAge) ? Math.min(Math.max(rawAge, 60), 86_400) : 3600;
  cache = { keys: body.keys, exp: Date.now() + maxAge * 1000 };
  return body.keys;
}

export interface GoogleClaims {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  aud: string;
  azp?: string;
  iss: string;
  exp: number;
  nbf?: number;
  nonce?: string;
}

export async function verifyGoogleIdToken(
  token: string,
  clientId: string,
  opts: { nonce?: string; now?: number } = {},
): Promise<GoogleClaims> {
  if (typeof token !== 'string' || !clientId) throw new Error('malformed');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed');
  const [h, p, s] = parts;
  if (!h || !p || !s) throw new Error('malformed');

  let header: { alg?: string; kid?: string };
  try { header = JSON.parse(new TextDecoder().decode(b64urlDecode(h))) as { alg?: string; kid?: string }; } catch { throw new Error('malformed'); }
  if (header.alg !== 'RS256' || !header.kid) throw new Error('alg');

  let keys = await jwks(false);
  let jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  // Google rotates signing keys periodically: retry once with a fresh JWKS fetch before rejecting.
  if (!jwk) {
    keys = await jwks(true);
    jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  }
  if (!jwk) throw new Error('unknown kid');

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlDecode(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new Error('signature');

  let c: GoogleClaims;
  try { c = JSON.parse(new TextDecoder().decode(b64urlDecode(p))) as GoogleClaims; } catch { throw new Error('malformed'); }
  const now = opts.now ?? Date.now();
  if (!c.sub || typeof c.sub !== 'string') throw new Error('missing sub');
  if (c.aud !== clientId) throw new Error('audience');
  if (c.azp && c.azp !== clientId) throw new Error('azp');
  if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') throw new Error('issuer');
  if (typeof c.exp !== 'number' || c.exp * 1000 < now - 60_000) throw new Error('expired');
  if (typeof c.nbf === 'number' && c.nbf * 1000 > now + 60_000) throw new Error('not yet valid');
  if (opts.nonce !== undefined) {
    if (!c.nonce || !timingSafeEqual(c.nonce, opts.nonce)) throw new Error('nonce');
  }
  if (!c.email || c.email_verified !== true) throw new Error('email not verified');
  return c;
}
