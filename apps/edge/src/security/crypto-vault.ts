// Safqa Cryptographic Vault — 100% genuine, standards-based Web Crypto API (crypto.subtle).
// • HKDF-SHA256 domain-separated 256-bit key derivation
// • AES-256-GCM authenticated encryption with fresh 96-bit random IV + AAD binding
// • Constant-time HMAC-SHA256 token signing & verification
// • Tamper-evident SHA-256 hash-chained violation audit log
// Zero external dependencies, zero D1 reads/writes.

export type VaultDomain = 'sentinel-state' | 'game-session' | 'clearance-token' | 'audit-chain';

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromB64Url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Constant-time byte comparison — prevents timing side-channel attacks. */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

async function importMasterHkdf(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 8) throw new Error('missing_vault_master_secret');
  const mat = enc.encode(secret + ':v1');
  return crypto.subtle.importKey('raw', mat, 'HKDF', false, ['deriveKey']);
}

const SALT = enc.encode('safqa.crypto.vault.hkdf.salt.2026');

/** Derives a domain-separated 256-bit AES-GCM CryptoKey via HKDF-SHA256. */
export async function deriveAesKey(secret: string, domain: VaultDomain): Promise<CryptoKey> {
  const base = await importMasterHkdf(secret);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: SALT, info: enc.encode('safqa:aes256gcm:' + domain) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Derives a domain-separated 256-bit HMAC-SHA256 CryptoKey via HKDF-SHA256. */
export async function deriveHmacKey(secret: string, domain: VaultDomain): Promise<CryptoKey> {
  const base = await importMasterHkdf(secret);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: SALT, info: enc.encode('safqa:hmac256:' + domain) },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}

/**
 * Encrypts plaintext with AES-256-GCM using a fresh 96-bit random IV and AAD bound to domain + aad.
 * Output format: "v1.<b64url(iv12)>.<b64url(ciphertext+tag16)>"
 */
export async function encryptSealed(
  secret: string,
  domain: VaultDomain,
  plaintext: string,
  aad = '',
): Promise<string> {
  const key = await deriveAesKey(secret, domain);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ad = enc.encode(domain + '|' + aad);
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: ad, tagLength: 128 },
    key,
    enc.encode(plaintext),
  );
  return 'v1.' + toB64Url(iv) + '.' + toB64Url(new Uint8Array(ctBuf));
}

/**
 * Decrypts & authenticates an AES-256-GCM sealed payload.
 * Returns null immediately on ANY 1-bit tamper in ciphertext, tag, IV, domain, or AAD.
 */
export async function decryptSealed(
  secret: string,
  domain: VaultDomain,
  sealed: string,
  aad = '',
): Promise<string | null> {
  try {
    if (!sealed || typeof sealed !== 'string') return null;
    const parts = sealed.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1') return null;
    const iv = fromB64Url(parts[1]!);
    const ct = fromB64Url(parts[2]!);
    if (iv.length !== 12 || ct.length < 16) return null;
    const key = await deriveAesKey(secret, domain);
    const ad = enc.encode(domain + '|' + aad);
    const ptBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: ad, tagLength: 128 },
      key,
      ct,
    );
    return dec.decode(ptBuf);
  } catch {
    return null;
  }
}

/** Signs a payload string using domain-separated HMAC-SHA256 (returns b64url 32-byte MAC). */
export async function signDomainMac(secret: string, domain: VaultDomain, payload: string): Promise<string> {
  const key = await deriveHmacKey(secret, domain);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(domain + '|' + payload));
  return toB64Url(new Uint8Array(sig));
}

/** Verifies a domain-separated HMAC-SHA256 signature in constant time. */
export async function verifyDomainMac(
  secret: string,
  domain: VaultDomain,
  payload: string,
  macB64Url: string,
): Promise<boolean> {
  try {
    if (!macB64Url || typeof macB64Url !== 'string') return false;
    const expected = await signDomainMac(secret, domain, payload);
    return constantTimeEqual(fromB64Url(expected), fromB64Url(macB64Url));
  } catch {
    return false;
  }
}

// ---- Tamper-Evident SHA-256 Hash-Chained Audit Log ----

export const GENESIS_HASH = '0'.repeat(64);

export interface AuditChainEntry {
  at: number;
  actorKey: string;
  ruleId: string;
  action: string;
  detail: string;
  prevHash?: string;
  hash?: string;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(input));
  const bytes = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i]!.toString(16).padStart(2, '0');
  return hex;
}

export async function computeAuditHash(
  prevHash: string,
  entry: Pick<AuditChainEntry, 'at' | 'actorKey' | 'ruleId' | 'action' | 'detail'>,
): Promise<string> {
  const canonical =
    prevHash + '|' + entry.at + '|' + entry.actorKey + '|' + entry.ruleId + '|' + entry.action + '|' + entry.detail;
  return sha256Hex(canonical);
}

/**
 * Verifies a newest-first ring buffer of hash-chained audit entries.
 * Returns { valid: true, checked } if intact, or { valid: false, brokenAtIndex } on any tamper.
 */
export async function verifyAuditChain(
  newestFirst: readonly AuditChainEntry[],
): Promise<{ valid: boolean; checked: number; brokenAtIndex?: number }> {
  const chained = newestFirst.filter((e) => typeof e.hash === 'string' && typeof e.prevHash === 'string');
  if (chained.length === 0) return { valid: true, checked: 0 };
  for (let i = 0; i < chained.length; i++) {
    const cur = chained[i]!;
    const expected = await computeAuditHash(cur.prevHash!, cur);
    if (expected !== cur.hash) {
      return { valid: false, checked: i + 1, brokenAtIndex: i };
    }
    // Check link to older neighbor (i + 1) when present
    if (i + 1 < chained.length) {
      const older = chained[i + 1]!;
      if (cur.prevHash !== older.hash) {
        return { valid: false, checked: i + 1, brokenAtIndex: i };
      }
    }
  }
  return { valid: true, checked: chained.length };
}
