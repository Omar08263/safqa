// 🔒 Safqa end-to-end encryption (WebCrypto only, no libraries). Shared by the site and the Hub
// (apps/admin/public/e2e.js is generated from this file with esbuild — edit here).
//
// • Device key: ECDH P-256. The private key is generated NON-EXTRACTABLE and stored as a CryptoKey object in
//   IndexedDB, so not even page JavaScript can export it; it never leaves this browser.
// • Per message: fresh AES-256-GCM content key → encrypts the envelope; the content key is wrapped for every
//   recipient device (and the sender's own devices) with AES-GCM under HKDF-SHA256(ECDH(sender, device)).
// • Franking: envelope carries random fk; commit = HMAC-SHA256(fk, text) goes to the server in clear, so a reported
//   message can be verified without the server ever being able to read unreported ones.
// Limits (said honestly in the UI): no forward secrecy (static keys), server sees metadata.

const te = new TextEncoder();
const td = new TextDecoder();
export const b64u = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]!);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64u = (s: string) => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));

// ---------- IndexedDB key store ----------
const DB = 'safqa-e2e';
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('keys');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function kv(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest) {
  const db = await idb();
  return new Promise<any>((res, rej) => {
    const tx = db.transaction('keys', mode);
    const q = fn(tx.objectStore('keys'));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}

export interface Device { scope: string; id: string | null; pub: string; priv: CryptoKey; fp?: string }
/** Loads (or creates) this browser's device key for a scope ("u:<userId>" or "support"). */
export async function loadDevice(scope: string): Promise<Device> {
  const got = (await kv('readonly', (s) => s.get(scope)).catch(() => null)) as Device | null;
  if (got?.priv && got.pub) return got;
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])) as CryptoKeyPair;
  const pub = b64u(await crypto.subtle.exportKey('raw', pair.publicKey));
  const dev: Device = { scope, id: null, pub, priv: pair.privateKey };
  await kv('readwrite', (s) => s.put(dev, scope));
  return dev;
}
export async function saveDeviceId(dev: Device, id: string, fp?: string) {
  dev.id = id; dev.fp = fp;
  await kv('readwrite', (s) => s.put(dev, dev.scope));
}
export async function forgetDevice(scope: string) { await kv('readwrite', (s) => s.delete(scope)); }

// ---------- crypto ----------
const pubCache = new Map<string, CryptoKey>();
async function importPub(pub: string) {
  let k = pubCache.get(pub);
  if (!k) { k = await crypto.subtle.importKey('raw', unb64u(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []); pubCache.set(pub, k); }
  return k;
}
const kekCache = new Map<string, CryptoKey>();
async function kek(priv: CryptoKey, otherPub: string, conv: string, fromDev: string, toDev: string) {
  const ck = `${otherPub}|${conv}|${fromDev}|${toDev}`;
  const hit = kekCache.get(ck);
  if (hit) return hit;
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPub(otherPub) }, priv, 256);
  const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const k = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(conv), info: te.encode(`safqa-e2e-v1|${fromDev}|${toDev}`) }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  kekCache.set(ck, k);
  return k;
}
export async function hmacB64(key: Uint8Array, text: string) {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, te.encode(text)));
}

/** What travels inside the ciphertext. kind: text | reaction | edit-free. r = reply-to message id, e = emoji. */
export interface Envelope { v: 1; t: string; fk: string; k?: 'text' | 'reaction'; r?: string | null; e?: string }
export interface PeerDevice { id: string; owner: string; pub: string; fp?: string; revoked?: number }
export interface Sealed { iv: string; ct: string; commit: string; wraps: Record<string, { iv: string; k: string }>; dev: string }

export async function seal(me: Device, conv: string, sender: string, targets: PeerDevice[], env: Omit<Envelope, 'v' | 'fk'>): Promise<Sealed> {
  if (!me.id) throw new Error('device not registered');
  const text = env.t.trim().slice(0, 4000);
  const fk = rnd(32);
  const body: Envelope = { v: 1, t: text, fk: b64u(fk), k: env.k ?? 'text', r: env.r ?? null, e: env.e };
  const cek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = rnd(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(`${conv}|${sender}|${me.id}`) }, cek, te.encode(JSON.stringify(body)));
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', cek));
  const wraps: Sealed['wraps'] = {};
  for (const d of targets) {
    if (d.revoked) continue;
    const wiv = rnd(12);
    const k = await kek(me.priv, d.pub, conv, me.id, d.id);
    wraps[d.id] = { iv: b64u(wiv), k: b64u(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: wiv }, k, raw)) };
  }
  raw.fill(0);
  return { iv: b64u(iv), ct: b64u(ct), commit: await hmacB64(fk, text), wraps, dev: me.id };
}

export interface WireMsg { seq: number; id: string; sender: string; dev: string; iv: string; ct: string; wraps: Record<string, { iv: string; k: string }>; commit: string; at: string }
/** Returns the envelope, or null when this device can't open it (sent before this device existed, or tampered). */
export async function open(me: Device, conv: string, m: WireMsg, senderDev: PeerDevice | undefined): Promise<Envelope | null> {
  try {
    if (!me.id || !senderDev) return null;
    const w = m.wraps[me.id];
    if (!w) return null;
    const k = await kek(me.priv, senderDev.pub, conv, m.dev, me.id);
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(w.iv) }, k, unb64u(w.k));
    const cek = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(m.iv), additionalData: te.encode(`${conv}|${m.sender}|${m.dev}`) }, cek, unb64u(m.ct));
    const env = JSON.parse(td.decode(pt)) as Envelope;
    // The commitment must match what we decrypted — otherwise the sender could frank one text and send another.
    if ((await hmacB64(unb64u(env.fk), env.t)) !== m.commit) return null;
    return env;
  } catch {
    return null;
  }
}

/** 60-digit safety number from both parties' device keys (same on both sides; compare it in person or by call). */
export async function safetyNumber(pubsA: string[], pubsB: string[]) {
  const side = async (p: string[]) => new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode([...p].sort().join('|'))));
  const [a, b] = await Promise.all([side(pubsA), side(pubsB)]);
  const [x, y] = [b64u(a), b64u(b)].sort();
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(`${x}|${y}`)));
  let out = '';
  for (let i = 0; i < 24; i += 2) out += String(((h[i]! << 8) | h[i + 1]!) % 100000).padStart(5, '0');
  return out.replace(/(\d{5})(?=\d)/g, '$1 ');
}
