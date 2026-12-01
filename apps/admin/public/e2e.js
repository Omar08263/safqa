// GENERATED from apps/web/src/lib/e2e.ts with esbuild — do not edit by hand.
const te = new TextEncoder();
const td = new TextDecoder();
const b64u = (b) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64u = (s) => {
  const b = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b + "=".repeat((4 - b.length % 4) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const DB = "safqa-e2e";
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("keys");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function kv(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction("keys", mode);
    const q = fn(tx.objectStore("keys"));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
async function loadDevice(scope) {
  const got = await kv("readonly", (s) => s.get(scope)).catch(() => null);
  if (got?.priv && got.pub) return got;
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const pub = b64u(await crypto.subtle.exportKey("raw", pair.publicKey));
  const dev = { scope, id: null, pub, priv: pair.privateKey };
  await kv("readwrite", (s) => s.put(dev, scope));
  return dev;
}
async function saveDeviceId(dev, id, fp) {
  dev.id = id;
  dev.fp = fp;
  await kv("readwrite", (s) => s.put(dev, dev.scope));
}
async function forgetDevice(scope) {
  await kv("readwrite", (s) => s.delete(scope));
}
const pubCache = /* @__PURE__ */ new Map();
async function importPub(pub) {
  let k = pubCache.get(pub);
  if (!k) {
    k = await crypto.subtle.importKey("raw", unb64u(pub), { name: "ECDH", namedCurve: "P-256" }, false, []);
    pubCache.set(pub, k);
  }
  return k;
}
const kekCache = /* @__PURE__ */ new Map();
async function kek(priv, otherPub, conv, fromDev, toDev) {
  const ck = `${otherPub}|${conv}|${fromDev}|${toDev}`;
  const hit = kekCache.get(ck);
  if (hit) return hit;
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: await importPub(otherPub) }, priv, 256);
  const hk = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const k = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: te.encode(conv), info: te.encode(`safqa-e2e-v1|${fromDev}|${toDev}`) }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  kekCache.set(ck, k);
  return k;
}
async function hmacB64(key, text) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, te.encode(text)));
}
async function seal(me, conv, sender, targets, env) {
  if (!me.id) throw new Error("device not registered");
  const text = env.t.trim().slice(0, 4e3);
  const fk = rnd(32);
  const body = { v: 1, t: text, fk: b64u(fk), k: env.k ?? "text", r: env.r ?? null, e: env.e };
  const cek = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = rnd(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode(`${conv}|${sender}|${me.id}`) }, cek, te.encode(JSON.stringify(body)));
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", cek));
  const wraps = {};
  for (const d of targets) {
    if (d.revoked) continue;
    const wiv = rnd(12);
    const k = await kek(me.priv, d.pub, conv, me.id, d.id);
    wraps[d.id] = { iv: b64u(wiv), k: b64u(await crypto.subtle.encrypt({ name: "AES-GCM", iv: wiv }, k, raw)) };
  }
  raw.fill(0);
  return { iv: b64u(iv), ct: b64u(ct), commit: await hmacB64(fk, text), wraps, dev: me.id };
}
async function open(me, conv, m, senderDev) {
  try {
    if (!me.id || !senderDev) return null;
    const w = m.wraps[me.id];
    if (!w) return null;
    const k = await kek(me.priv, senderDev.pub, conv, m.dev, me.id);
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(w.iv) }, k, unb64u(w.k));
    const cek = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(m.iv), additionalData: te.encode(`${conv}|${m.sender}|${m.dev}`) }, cek, unb64u(m.ct));
    const env = JSON.parse(td.decode(pt));
    if (await hmacB64(unb64u(env.fk), env.t) !== m.commit) return null;
    return env;
  } catch {
    return null;
  }
}
async function safetyNumber(pubsA, pubsB) {
  const side = async (p) => new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode([...p].sort().join("|"))));
  const [a, b] = await Promise.all([side(pubsA), side(pubsB)]);
  const [x, y] = [b64u(a), b64u(b)].sort();
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(`${x}|${y}`)));
  let out = "";
  for (let i = 0; i < 24; i += 2) out += String((h[i] << 8 | h[i + 1]) % 1e5).padStart(5, "0");
  return out.replace(/(\d{5})(?=\d)/g, "$1 ");
}
export {
  b64u,
  forgetDevice,
  hmacB64,
  loadDevice,
  open,
  safetyNumber,
  saveDeviceId,
  seal,
  unb64u
};
