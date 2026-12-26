// 🔒 End-to-end encrypted chat (member↔member DMs and member↔support).
//
// Crypto happens only on devices (WebCrypto): each device has an ECDH P-256 key pair whose private key is created
// non-extractable and kept in IndexedDB (web/Hub). Per message the sender makes a fresh AES-256-GCM key, encrypts the
// text, and wraps that key for every device of both members with HKDF(ECDH(sender, device)). The server only ever
// sees: who sent to which conversation, when, sizes, ciphertext, wrapped keys, and a franking commitment.
//
// Message franking (abuse reports without breaking E2E): the plaintext envelope carries a random key fk and the server
// stores commit = HMAC-SHA256(fk, text). A reporter reveals {text, fk}; the server recomputes the HMAC, so a report
// either matches what the sender really sent or is rejected as unverifiable. Moderators never read DMs otherwise.
//
// Honest limits: static ECDH keys (no forward secrecy / ratchet like Signal), the server sees metadata, and trust in a
// device key is on first use unless members compare the safety number shown in the UI.
import { DurableObject } from 'cloudflare:workers';
import { activePenalty } from '../community';
import { slowUntil } from '../moderation';
import { type Env, b64url, b64urlDecode, fail, nowIso, parseJ, rateLimit, str, timingSafeEqual } from '../util';

type On = (m: string, path: string, h: (c: any) => unknown) => void;
const enc = new TextEncoder();
const MAX_CT = 12_000; // base64 chars of ciphertext per message (~8 KB of text)
const MAX_DEVICES = 5;

async function hmac(secret: string | Uint8Array, data: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', typeof secret === 'string' ? enc.encode(secret) : secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}
export async function convId(a: string, b: string, kind: 'dm' | 'support') {
  if (kind === 'support') return `sup_${(await hmac('safqa-conv', a)).slice(0, 22)}`;
  const [x, y] = [a, b].sort();
  return `dm_${(await hmac('safqa-conv', `${x}|${y}`)).slice(0, 22)}`;
}
export async function fingerprint(pubB64: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', b64urlDecode(pubB64)));
  return Array.from(h.slice(0, 15), (x) => x.toString().padStart(3, '0')).join('').replace(/(\d{5})(?=\d)/g, '$1 ');
}

// ---------------- Durable Object: one per conversation ----------------
export class ChatDO extends DurableObject<Env> {
  private ready = false;
  private lastFlush = 0;
  private unflushed = 0;
  private init() {
    if (this.ready) return;
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS msgs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, sender TEXT, dev TEXT, iv TEXT, ct TEXT, wraps TEXT, commit_ TEXT, at TEXT, hidden INTEGER DEFAULT 0)`);
    this.ready = true;
  }
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const who = req.headers.get('x-who') ?? '';
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], [who]);
    pair[1].serializeAttachment({ who });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    // Only ephemeral typing signals travel client→server over the socket; messages go through the authenticated POST.
    if (typeof msg !== 'string' || msg.length > 200) return;
    const who = (ws.deserializeAttachment() as { who: string } | null)?.who ?? '';
    if (msg === 'ping') { ws.send('{"t":"pong"}'); return; }
    if (/^read:\d{1,9}$/.test(msg)) { const seq = Number(msg.slice(5)); if (who) await this.ctx.storage.put(`read:${who}`, seq); for (const s of this.ctx.getWebSockets()) if (s !== ws) try { s.send(JSON.stringify({ t: 'read', who, seq })); } catch { /* closed */ } return; }
    if (msg === 'typing') for (const s of this.ctx.getWebSockets()) if (s !== ws) try { s.send(JSON.stringify({ t: 'typing', who })); } catch { /* closed */ }
  }
  async webSocketClose(ws: WebSocket, code: number) { try { ws.close(code, 'bye'); } catch { /* already closed */ } }

  async post(m: { id: string; sender: string; dev: string; iv: string; ct: string; wraps: string; commit: string }) {
    this.init();
    const at = nowIso();
    this.ctx.storage.sql.exec('INSERT INTO msgs (id,sender,dev,iv,ct,wraps,commit_,at) VALUES (?,?,?,?,?,?,?,?)', m.id, m.sender, m.dev, m.iv, m.ct, m.wraps, m.commit, at);
    const seq = Number(this.ctx.storage.sql.exec('SELECT last_insert_rowid() AS s').one().s);
    const out = { t: 'msg', m: { seq, id: m.id, sender: m.sender, dev: m.dev, iv: m.iv, ct: m.ct, wraps: parseJ(m.wraps, {}), commit: m.commit, at } };
    const s = JSON.stringify(out);
    for (const ws of this.ctx.getWebSockets()) try { ws.send(s); } catch { /* closed */ }
    this.unflushed++;
    const flush = Date.now() - this.lastFlush > 600_000;
    if (flush) { this.lastFlush = Date.now(); }
    const n = this.unflushed; if (flush) this.unflushed = 0;
    return { seq, at, flush, n, live: this.ctx.getWebSockets().length };
  }
  async history(after: number, limit = 80) {
    this.init();
    const rows = after
      ? this.ctx.storage.sql.exec('SELECT * FROM msgs WHERE seq > ? AND hidden=0 ORDER BY seq LIMIT ?', after, limit).toArray()
      : this.ctx.storage.sql.exec('SELECT * FROM (SELECT * FROM msgs WHERE hidden=0 ORDER BY seq DESC LIMIT ?) ORDER BY seq', limit).toArray();
    return rows.map((r) => ({ seq: r.seq, id: r.id, sender: r.sender, dev: r.dev, iv: r.iv, ct: r.ct, wraps: parseJ(String(r.wraps), {}), commit: r.commit_, at: r.at }));
  }
  async one(id: string) {
    this.init();
    const r = this.ctx.storage.sql.exec('SELECT sender, commit_, at FROM msgs WHERE id=?', id).toArray()[0];
    return r ? { sender: String(r.sender), commit: String(r.commit_), at: String(r.at) } : null;
  }
  async hide(id: string) { this.init(); this.ctx.storage.sql.exec('UPDATE msgs SET hidden=1 WHERE id=?', id); for (const ws of this.ctx.getWebSockets()) try { ws.send(JSON.stringify({ t: 'hide', id })); } catch { /* closed */ } return true; }
  async reads() { const m = await this.ctx.storage.list<number>({ prefix: 'read:' }); return Object.fromEntries([...m].map(([k, v]) => [k.slice(5), v])); }
  async count() { this.init(); return Number(this.ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM msgs').one().n); }
}

// ---------------- HTTP API ----------------
type Deps = { need: (c: any) => Promise<{ user: { id: string; name: string }; admin: boolean }>; needAdmin: (c: any) => Promise<string>; body: (c: any, max?: number) => Promise<Record<string, any>> };

const stub = (env: Env, conv: string) => {
  const ns = (env as unknown as { CHAT_DO?: DurableObjectNamespace<ChatDO> }).CHAT_DO;
  if (!ns) fail(503, 'chat_off', 'الدردشة المشفّرة لسه مش متفعّلة');
  return ns!.get(ns!.idFromName(conv));
};
async function ticket(env: Env, who: string, conv: string) {
  const exp = Date.now() + 120_000;
  return `${exp}.${await hmac(env.JWT_SECRET, `e2e|${who}|${conv}|${exp}`)}`;
}
async function ticketOk(env: Env, t: string, who: string, conv: string) {
  const [exp, sig] = t.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return timingSafeEqual(sig, await hmac(env.JWT_SECRET, `e2e|${who}|${conv}|${exp}`));
}

export function registerE2E(on: On, d: Deps) {
  /** The caller's identity in a conversation: their user id, or 'support' for the owner acting as support from the Hub. */
  async function member(c: any, conv: string, asSupport: boolean) {
    const row = await c.env.DB.prepare('SELECT * FROM e2e_convs WHERE id=?').bind(conv).first<Record<string, any>>();
    if (!row) fail(404, 'no_conv', 'المحادثة مش موجودة');
    if (asSupport) { await d.needAdmin(c); if (row.b !== 'support') fail(403, 'forbidden', 'مش محادثة دعم'); return { who: 'support', row }; }
    const a = await d.need(c);
    if (row.a !== a.user.id && row.b !== a.user.id) fail(403, 'forbidden', 'مش مسموح');
    return { who: a.user.id, row, user: a.user };
  }
  const supportFlag = (c: any) => c.url.searchParams.get('as') === 'support';

  // Device keys (public part only).
  on('POST', '/api/v2/e2e/devices', async (c) => {
    const support = supportFlag(c);
    const owner = support ? (await d.needAdmin(c), 'support') : (await d.need(c)).user.id;
    const b = await d.body(c, 4000);
    const pub = str(b.pub, 120);
    let raw: Uint8Array;
    try { raw = b64urlDecode(pub); } catch { fail(400, 'bad_key', 'مفتاح غير صالح'); }
    if (raw!.length !== 65 || raw![0] !== 4) fail(400, 'bad_key', 'لازم مفتاح P-256 عام (65 بايت)');
    try { await crypto.subtle.importKey('raw', raw!, { name: 'ECDH', namedCurve: 'P-256' }, true, []); } catch { fail(400, 'bad_key', 'المفتاح مش على المنحنى P-256'); }
    if (!(await rateLimit(c.env, `e2edev:${owner}`, 10, 86400))) fail(429, 'rate_limited', 'أجهزة كتير النهارده');
    const existing = await c.env.DB.prepare('SELECT id FROM e2e_devices WHERE owner=? AND pub=? AND revoked=0').bind(owner, pub).first<{ id: string }>();
    if (existing) return { ok: true, id: existing.id, fp: await fingerprint(pub) };
    const live = (await c.env.DB.prepare('SELECT id FROM e2e_devices WHERE owner=? AND revoked=0 ORDER BY created_at').bind(owner).all<{ id: string }>()).results;
    if (live.length >= MAX_DEVICES) await c.env.DB.prepare('UPDATE e2e_devices SET revoked=1 WHERE id=?').bind(live[0]!.id).run(); // oldest device rotates out
    const id = `dv_${b64url(crypto.getRandomValues(new Uint8Array(9)))}`;
    const fp = await fingerprint(pub);
    await c.env.DB.prepare('INSERT INTO e2e_devices (id,owner,pub,label,fp,created_at) VALUES (?,?,?,?,?,?)').bind(id, owner, pub, str(b.label, 60) || null, fp, nowIso()).run();
    return { ok: true, id, fp };
  });
  on('DELETE', '/api/v2/e2e/devices/:id', async (c) => {
    const owner = supportFlag(c) ? (await d.needAdmin(c), 'support') : (await d.need(c)).user.id;
    await c.env.DB.prepare('UPDATE e2e_devices SET revoked=1 WHERE id=? AND owner=?').bind(c.p[0], owner).run();
    return { ok: true };
  });

  // Conversations.
  on('POST', '/api/v2/e2e/convs', async (c) => {
    const a = await d.need(c);
    const b = await d.body(c, 2000);
    const withId = str(b.with, 80);
    const kind = withId === 'support' ? 'support' : 'dm';
    if (kind === 'dm') {
      if (withId === a.user.id) fail(400, 'self', 'مينفعش تكلم نفسك');
      const other = await c.env.DB.prepare('SELECT id FROM users WHERE id=? OR handle=?').bind(withId, withId.replace(/^@/, '')).first<{ id: string }>();
      if (!other) fail(404, 'not_found', 'العضو مش موجود');
      const id = await convId(a.user.id, other!.id, 'dm');
      await c.env.DB.prepare("INSERT OR IGNORE INTO e2e_convs (id,kind,a,b,created_at) VALUES (?, 'dm', ?, ?, ?)").bind(id, a.user.id, other!.id, nowIso()).run();
      return { id, kind };
    }
    const id = await convId(a.user.id, 'support', 'support');
    await c.env.DB.prepare("INSERT OR IGNORE INTO e2e_convs (id,kind,a,b,created_at) VALUES (?, 'support', ?, 'support', ?)").bind(id, a.user.id, nowIso()).run();
    return { id, kind };
  });
  on('GET', '/api/v2/e2e/convs', async (c) => {
    if (supportFlag(c)) {
      await d.needAdmin(c);
      const rows = (await c.env.DB.prepare("SELECT c.*, u.name, u.handle FROM e2e_convs c LEFT JOIN users u ON u.id=c.a WHERE c.b='support' ORDER BY COALESCE(c.last_at,c.created_at) DESC LIMIT 100").all()).results;
      return { items: rows };
    }
    const a = await d.need(c);
    const rows = (await c.env.DB.prepare("SELECT c.*, u.name AS other_name, u.handle AS other_handle, u.picture AS other_picture FROM e2e_convs c LEFT JOIN users u ON u.id = (CASE WHEN c.a=? THEN c.b ELSE c.a END) WHERE c.a=? OR c.b=? ORDER BY COALESCE(c.last_at,c.created_at) DESC LIMIT 100").bind(a.user.id, a.user.id, a.user.id).all()).results;
    return { me: a.user.id, items: rows };
  });
  on('GET', '/api/v2/e2e/convs/:id', async (c) => {
    const conv = c.p[0]!;
    const { who, row } = await member(c, conv, supportFlag(c));
    const devs = (await c.env.DB.prepare(`SELECT id, owner, pub, fp, label, revoked FROM e2e_devices WHERE owner IN (?, ?) ORDER BY revoked, created_at DESC LIMIT 40`).bind(row.a, row.b).all<Record<string, string>>()).results;
    const other = who === row.a ? row.b : row.a;
    const otherUser = other === 'support' ? { id: 'support', name: 'دعم صفقة' } : await c.env.DB.prepare('SELECT id,name,handle,picture FROM users WHERE id=?').bind(other).first();
    return { id: conv, kind: row.kind, me: who, a: row.a, b: row.b, other: otherUser, devices: devs, ws: `/api/v2/e2e/ws/${conv}?t=${encodeURIComponent(await ticket(c.env, who, conv))}&w=${encodeURIComponent(who)}` };
  });
  on('GET', '/api/v2/e2e/convs/:id/messages', async (c) => {
    const conv = c.p[0]!;
    await member(c, conv, supportFlag(c));
    const st = stub(c.env, conv);
    const [items, reads] = await Promise.all([st.history(Number(c.url.searchParams.get('after') ?? 0) || 0), st.reads()]);
    return { items, reads };
  });
  on('POST', '/api/v2/e2e/convs/:id/messages', async (c) => {
    const conv = c.p[0]!;
    const { who, row } = await member(c, conv, supportFlag(c));
    if (who !== 'support') {
      const pen = await activePenalty(c.env, who);
      if (pen) fail(403, 'muted', `عليك ${pen.action === 'ban' ? 'حظر' : 'كتم'} لحد ${pen.until} — تقدر تتظلم من صفحة القوانين`);
      const slow = await slowUntil(c.env, who);
      if (slow && !(await rateLimit(c.env, `e2eslow:${who}`, 1, 60))) fail(429, 'slow', 'عليك تبطيء مؤقت: رسالة واحدة في الدقيقة');
    }
    if (!(await rateLimit(c.env, `e2e:${who}`, 30, 60))) fail(429, 'flood', 'براحة شوية — رسايل كتير ورا بعض');
    const b = await d.body(c, 64_000);
    const ct = str(b.ct, MAX_CT + 10);
    const iv = str(b.iv, 24);
    const commit = str(b.commit, 64);
    const dev = str(b.dev, 40);
    if (!ct || ct.length > MAX_CT || iv.length < 16 || commit.length < 40) fail(400, 'bad_msg', 'رسالة مشفّرة غير صالحة');
    const wraps = b.wraps && typeof b.wraps === 'object' ? b.wraps as Record<string, { iv: string; k: string }> : {};
    const keys = Object.keys(wraps);
    if (!keys.length || keys.length > MAX_DEVICES * 2) fail(400, 'bad_wraps', 'مفاتيح التغليف ناقصة');
    const clean: Record<string, { iv: string; k: string }> = {};
    for (const k of keys) clean[str(k, 40)] = { iv: str(wraps[k]?.iv, 24), k: str(wraps[k]?.k, 120) };
    const own = await c.env.DB.prepare('SELECT 1 FROM e2e_devices WHERE id=? AND owner=? AND revoked=0').bind(dev, who).first();
    if (!own) fail(400, 'bad_device', 'جهازك مش متسجّل — افتح الدردشة تاني');
    const id = `em_${b64url(crypto.getRandomValues(new Uint8Array(12)))}`;
    const r = await stub(c.env, conv).post({ id, sender: who, dev, iv, ct, wraps: JSON.stringify(clean), commit });
    if (r.flush || !row.last_at) await c.env.DB.prepare('UPDATE e2e_convs SET last_at=?, msgs=msgs+? WHERE id=?').bind(r.at, Math.max(1, r.n), conv).run();
    return { ok: true, id, seq: r.seq, at: r.at };
  });
  on('POST', '/api/v2/e2e/ws-ticket/:id', async (c) => {
    const conv = c.p[0]!;
    const { who } = await member(c, conv, supportFlag(c));
    return { ws: `/api/v2/e2e/ws/${conv}?t=${encodeURIComponent(await ticket(c.env, who, conv))}&w=${encodeURIComponent(who)}` };
  });
  on('GET', '/api/v2/e2e/ws/:id', async (c) => {
    const conv = c.p[0]!;
    if (c.req.headers.get('upgrade') !== 'websocket') fail(426, 'upgrade', 'websocket only');
    const who = str(c.url.searchParams.get('w'), 80);
    if (!(await ticketOk(c.env, str(c.url.searchParams.get('t'), 200), who, conv))) fail(401, 'bad_ticket', 'التذكرة انتهت');
    const h = new Headers(c.req.headers); h.set('x-who', who);
    return stub(c.env, conv).fetch(new Request(c.req.url, { headers: h }));
  });

  // Abuse report for an E2E message: reporter reveals the plaintext + franking key; server checks the commitment.
  on('POST', '/api/v2/e2e/report', async (c) => {
    const b = await d.body(c, 16_000);
    const conv = str(b.conv, 60);
    const { who, row } = await member(c, conv, false);
    if (!(await rateLimit(c.env, `e2erep:${who}`, 10, 3600))) fail(429, 'rate_limited', 'بلاغات كتير — استنى شوية');
    const msgId = str(b.msgId, 60);
    const text = str(b.text, 4000);
    const fk = str(b.fk, 64);
    const m = await stub(c.env, conv).one(msgId);
    if (!m) fail(404, 'no_msg', 'الرسالة مش موجودة');
    if (m!.sender === who) fail(400, 'self', 'مينفعش تبلّغ عن رسالتك');
    let verified = 0;
    try { verified = timingSafeEqual(await hmac(b64urlDecode(fk), text), m!.commit) ? 1 : 0; } catch { verified = 0; }
    const id = `rp_${b64url(crypto.getRandomValues(new Uint8Array(9)))}`;
    await c.env.DB.prepare('INSERT INTO chat_reports (id,at,reporter,target,where_,ref,text,verified,reason,status) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(id, nowIso(), who, m!.sender, row.kind === 'support' ? 'support' : 'dm', `${conv}/${msgId}`, text, verified, str(b.reason, 300) || null, 'open').run();
    c.exec.waitUntil(import('./reports').then((r) => r.triageReport(c.env, id)).catch((e) => console.log('triage', String(e))));
    return { ok: true, id, verified: Boolean(verified), note: verified ? 'البلاغ اتأكد إنه مطابق للرسالة الأصلية ووصل لوكيل الإشراف' : 'النص مش مطابق للرسالة المشفّرة الأصلية، البلاغ اتسجّل كغير مؤكد' };
  });
}
