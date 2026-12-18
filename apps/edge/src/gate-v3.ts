import { hubPing } from './live/routes';
/**
 * 🚪 Gate v3 — progressive trust on top of the invite gate.
 *
 *  • Fast pass: a low-risk visitor (Turnstile ok, normal browser, no abuse history) gets in instantly;
 *    only risky traffic sees the code / guard / games challenge.
 *  • TEMPORARY ONLY (Omar 2026-12-09): every gate pass — fast, code, invite, game, waitlist — ends after the owner's
 *    session length (1h…7d, default 24h). Enforced at the edge from the signed token's iat/exp; «اقفل كل الجلسات» ends all now.
 *  • Invite links: access_codes rows with src='invite*' (owner, member, waitlist) + per-member weekly quota + referral credit.
 *  • Waitlist: honest position number; email kept (sealed) only when the visitor opts in to be notified.
 *  • Live Turnstile mode override (auto/off/monitor/enforce) without a redeploy.
 *
 * Config lives in KV `gate:v3`. Every field has an Arabic label in the Hub (apps/admin/public/gate-v3.js).
 */
import { authenticate } from './auth';
import { codeHash } from './access';
import { expelMode, fpValid, getFlag } from './abuse';
import { bump, codePrefix, countOf, ipKey, newCode, stat } from './gate';
import { getConnection } from './connections';
import { open, seal } from './security/crypto';
import { verifyToken, type TsOutcome } from './security/turnstile';
import { issueChallenge, verifyChallenge } from './security/pow';
import { backoffRemainingSec, clearFailedAttempts, detectAttackPayload, noteFailedAttempt, readTamperHubView, recommendedDifficulty, recordTamperEvent } from './security/tamper';
import { clientIp, ipBucket } from './security/guard';
import { cairoDay, fail, hmacHex, readJson, signJwt, uid, verifyJwt, type Env } from './util';

type Ctx = { env: Env; req: Request; url: URL; p: string[] };
type On = (m: string, path: string, h: (c: Ctx) => unknown) => void;

export const SITE = 'https://safqaeg.pages.dev';
export type Level = 'relaxed' | 'normal' | 'strict';
export type TsOverride = 'auto' | 'off' | 'monitor' | 'enforce';
export interface V3Cfg {
  fastPass: boolean; level: Level; sessionHours: number;
  memberQuota: number; inviteUses: number; inviteDays: number; waitlist: boolean;
  tsMode: TsOverride; sessEpoch: number;
}
export const V3_DEFAULTS: V3Cfg = { fastPass: true, level: 'normal', sessionHours: 24, memberQuota: 3, inviteUses: 5, inviteDays: 7, waitlist: true, tsMode: 'auto', sessEpoch: 0 };
/** Owner-selectable session lengths (hours). 7 days is the hard maximum. */
export const ALLOWED_ORIGINS = new Set([SITE, 'https://safqa-admin.pages.dev']);
export const FAST_DAILY_CAP = 30;
export const SESSION_CHOICES = [1, 6, 24, 72, 168] as const;
export function snapSession(h: unknown, d = 24): number {
  const n = Number(h);
  if (!Number.isFinite(n) || n <= 0) return d;
  return SESSION_CHOICES.reduce((best, c) => (Math.abs(c - n) < Math.abs(best - n) ? c : best), SESSION_CHOICES[0]);
}
const KV_KEY = 'gate:v3';
const clampN = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** Pure: sanitise a (partial) config object, falling back to `base`. */
export function parseV3Cfg(raw: unknown, base: V3Cfg = V3_DEFAULTS): V3Cfg {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  return {
    fastPass: typeof r.fastPass === 'boolean' ? r.fastPass : base.fastPass,
    level: pick(r.level, ['relaxed', 'normal', 'strict'] as const, base.level),
    sessionHours: snapSession(r.sessionHours ?? base.sessionHours, base.sessionHours),
    memberQuota: clampN(r.memberQuota ?? base.memberQuota, 0, 20, base.memberQuota),
    inviteUses: clampN(r.inviteUses ?? base.inviteUses, 1, 100, base.inviteUses),
    inviteDays: clampN(r.inviteDays ?? base.inviteDays, 1, 60, base.inviteDays),
    waitlist: typeof r.waitlist === 'boolean' ? r.waitlist : base.waitlist,
    tsMode: pick(r.tsMode, ['auto', 'off', 'monitor', 'enforce'] as const, base.tsMode),
    sessEpoch: clampN(r.sessEpoch ?? base.sessEpoch, 0, 1e12, base.sessEpoch),
  };
}

let cache: { at: number; cfg: V3Cfg } | null = null;
export function _resetV3Cfg() { cache = null; }
export async function loadV3(env: Env): Promise<V3Cfg> {
  if (cache && Date.now() - cache.at < 15_000) return cache.cfg;
  let raw: unknown = null;
  try { raw = await env.KV.get(KV_KEY, 'json'); } catch { /* defaults */ }
  const cfg = parseV3Cfg(raw);
  cache = { at: Date.now(), cfg };
  return cfg;
}
async function saveV3(env: Env, cfg: V3Cfg) { await env.KV.put(KV_KEY, JSON.stringify(cfg)); cache = { at: Date.now(), cfg }; }

// ───────────────────────── risk scoring (pure, defensive only) ─────────────────────────
export interface Signals {
  restricted: boolean; violations: number; ts: TsOutcome; fpOk: boolean;
  ua: string; acceptLang: boolean; attemptsToday: number; hostingAsn: boolean;
}
export const THRESHOLD: Record<Level, number> = { relaxed: 60, normal: 40, strict: 25 };
const AUTOMATION_UA = /headless|phantom|puppeteer|playwright|selenium|webdriver|python-requests|curl\/|wget|httpclient|okhttp|go-http|node-fetch|axios|scrapy/i;
export const HOSTING_ASN = /amazon|aws|google cloud|microsoft|azure|digitalocean|ovh|hetzner|linode|akamai|vultr|oracle|alibaba|tencent|contabo|scaleway|leaseweb|m247|choopa|datacamp/i;

/** 0 (clean) … 100 (block). Each signal is explainable in the Hub; nothing here is hidden from the visitor's appeal path. */
export function riskScore(s: Signals): number {
  if (s.restricted) return 100;
  let r = 10;
  r += Math.min(45, s.violations * 15);
  r += s.ts === 'ok' ? -30 : s.ts === 'invalid' ? 50 : s.ts === 'missing' ? 15 : 0; // 'error'/'off' = neutral (CF outage must not punish people)
  if (!s.acceptLang) r += 15;
  if (!s.ua || AUTOMATION_UA.test(s.ua)) r += 40;
  if (!s.fpOk) r += 25;
  if (s.attemptsToday > 20) r += 60; else if (s.attemptsToday > 5) r += 30;
  if (s.hostingAsn) r += 25;
  return Math.max(0, Math.min(100, r));
}
/** Strict also needs a passing Turnstile (unless Turnstile is switched off or Cloudflare itself errored). */
export function fastDecision(level: Level, s: Signals): { pass: boolean; risk: number } {
  const risk = riskScore(s);
  const tsOk = s.ts === 'ok' || s.ts === 'off' || s.ts === 'error';
  return { risk, pass: risk < THRESHOLD[level] && (level !== 'strict' || tsOk) };
}

// ───────────────────────── session expiry (server-enforced) ─────────────────────────
/** Pure: when does a gate session end? min(token exp, iat + owner's session length). 0 = already over / ended by the Hub. */
export function sessionEndsAt(claims: { iat?: number; exp?: number }, cfg: Pick<V3Cfg, 'sessionHours' | 'sessEpoch'>): number {
  const iat = Number(claims.iat ?? 0);
  if (!iat || iat < cfg.sessEpoch) return 0;
  return Math.min(Number(claims.exp ?? Infinity), iat + cfg.sessionHours * 3600);
}
/** Seconds a new gate token may live: never past the owner's session length. */
export async function sessionCapSec(env: Env): Promise<number> {
  return (await loadV3(env)).sessionHours * 3600;
}

/** Peppered device hash (waitlist only: so typing someone else's email never returns their ticket). */
export async function fpHash(env: Pick<Env, 'JWT_SECRET'>, fp: string): Promise<string> {
  return (await hmacHex(env.JWT_SECRET, `safqa:device:v1:${fp}`)).slice(0, 24);
}

// ───────────────────────── invites ─────────────────────────
export const inviteLink = (code: string) => `${SITE}/?invite=${encodeURIComponent(code)}`;
async function createInvite(env: Env, o: { src: string; label: string; maxUses: number; days: number; by: string }) {
  const code = newCode();
  const id = uid('ac');
  const now = Math.floor(Date.now() / 1000);
  const exp = now + o.days * 86400;
  await env.DB.prepare('INSERT INTO access_codes (id, code_hash, prefix, label, src, expires_at, max_uses, uses, revoked, created_at, created_by) VALUES (?,?,?,?,?,?,?,0,0,?,?)')
    .bind(id, await codeHash(env, code), codePrefix(code), o.label.slice(0, 60), o.src, exp, o.maxUses, now, o.by.slice(0, 80)).run();
  return { id, code, link: inviteLink(code), expiresAt: exp * 1000, maxUses: o.maxUses };
}

// ───────────────────────── waitlist ─────────────────────────
let wlReady = false;
async function ensureWaitlist(env: Env) {
  if (wlReady) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS gate_waitlist (
    id TEXT PRIMARY KEY, email_hash TEXT NOT NULL UNIQUE, email_sealed TEXT, opt_in INTEGER NOT NULL DEFAULT 0,
    fp_hash TEXT, status TEXT NOT NULL DEFAULT 'waiting', created_at INTEGER NOT NULL,
    invited_at INTEGER, code_id TEXT, code_sealed TEXT, emailed_at INTEGER)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS gate_waitlist_status ON gate_waitlist (status, created_at)').run();
  wlReady = true;
}
export function normEmail(e: unknown): string | null {
  const s = typeof e === 'string' ? e.trim().toLowerCase() : '';
  return s.length <= 120 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(s) ? s : null;
}
export function maskEmail(e: string): string {
  const [u, d] = e.split('@');
  if (!d) return '•••';
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`;
}
const emailHash = async (env: Env, e: string) => hmacHex(await hmacHex(env.JWT_SECRET, 'safqa:waitlist:pepper:v1'), e);
type WlRow = { id: string; email_sealed: string | null; opt_in: number; fp_hash: string | null; status: string; created_at: number; invited_at: number | null; code_sealed: string | null; emailed_at: number | null };
async function position(env: Env, row: Pick<WlRow, 'id' | 'created_at'>): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM gate_waitlist WHERE status='waiting' AND (created_at < ? OR (created_at = ? AND id <= ?))")
    .bind(row.created_at, row.created_at, row.id).first<{ n: number }>();
  return Number(r?.n ?? 0);
}
async function wlView(env: Env, row: WlRow) {
  const base = { status: row.status, joinedAt: row.created_at * 1000, optIn: row.opt_in === 1 };
  if (row.status === 'waiting') {
    const pos = await position(env, row);
    return { ...base, position: pos, ahead: Math.max(0, pos - 1) };
  }
  if (row.status === 'invited' && row.code_sealed) {
    try { return { ...base, inviteLink: inviteLink(await open(env.FIELD_KEYS, `wl:${row.id}`, row.code_sealed)) }; } catch { /* fallthrough */ }
  }
  return base;
}
async function sendInviteEmail(env: Env, to: string, link: string): Promise<boolean> {
  const c = await getConnection(env, 'email').catch(() => null);
  if (!c || c.conn.provider !== 'resend' || !c.conn.from) return false;
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.8">
    <h2>دورك جه في صفقة 🎉</h2><p>سجّلت في قائمة الانتظار وطلبت نبلغك. دي دعوتك الشخصية — بتشتغل مرة واحدة، والدخول نفسه مؤقت وبينتهي بعد مدة:</p>
    <p><a href="${link}" style="background:#d4a017;color:#111;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:bold">افتح صفقة</a></p>
    <p style="color:#777;font-size:13px">وصلتك الرسالة دي لأنك اخترت تتبلّغ وقت التسجيل. مش هنبعتلك تاني. لو ماكنتش انت، تجاهلها.</p></div>`;
  const r = await c.call({ path: '/emails', method: 'POST', json: { from: c.conn.from, to: [to], subject: 'دعوتك لصفقة جاهزة', html } }).catch(() => null);
  return Boolean(r?.ok);
}

// ───────────────────────── routes ─────────────────────────
const secsToMidnight = () => 86400 - ((Math.floor(Date.now() / 1000) + 7200) % 86400) + 60;

export function registerGateV3(on: On, d: { needAdmin: (c: Ctx) => Promise<unknown> }) {
  /** Adaptive Proof-of-Work challenge (zero D1 reads): seamless fallback when Turnstile is blocked/unavailable (e.g. Android WebView). */
  const issuePow = async (c: Ctx) => {
    const ip = clientIp(c.req);
    const bucket = ipBucket(ip);
    const wait = backoffRemainingSec(bucket);
    if (wait > 0) fail(429, 'rate_backoff', `استنى ${wait} ثانية وجرّب تاني`);
    const ik = await ipKey(c.env, c.req);
    const diff = recommendedDifficulty(bucket);
    const challenge = await issueChallenge(c.env.JWT_SECRET, ik, diff);
    return { ok: true, challenge };
  };
  on('GET', '/api/v6/access/challenge', issuePow);
  on('POST', '/api/v6/access/challenge', issuePow);

  /** Fast pass for low-risk visitors. Never throws for a "no": the client simply shows the normal challenge. */
  on('POST', '/api/v6/access/fastpass', async (c) => {
    const cfg = await loadV3(c.env);
    if (!cfg.fastPass) return { ok: false, reason: 'off' };
    const t0 = Date.now();
    const ip = clientIp(c.req);
    const bucket = ipBucket(ip);
    const wait = backoffRemainingSec(bucket);
    if (wait > 0) return { ok: false, reason: 'rate' };
    // 1) Request integrity: JSON POST from the site's own origin only.
    const origin = c.req.headers.get('origin') ?? '';
    const ctype = c.req.headers.get('content-type') ?? '';
    if (!ALLOWED_ORIGINS.has(origin) || !ctype.includes('application/json')) {
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        await recordTamperEvent(c.env, 'origin_spoof', ip, bucket, '/api/v6/access/fastpass', origin);
      }
      await stat(c.env, 'fast_integrity');
      return { ok: false, reason: 'integrity' };
    }
    const b = await readJson<{ fp?: string; cf?: string; pow?: unknown }>(c.req).catch(() => ({} as { fp?: string; cf?: string; pow?: unknown }));
    const badPayload = detectAttackPayload(b);
    if (badPayload) {
      await recordTamperEvent(c.env, 'attack_payload', ip, bucket, '/api/v6/access/fastpass', badPayload);
      return { ok: false, reason: 'integrity' };
    }
    if (!fpValid(b.fp)) return { ok: false, reason: 'integrity' };
    const ik = await ipKey(c.env, c.req);
    const day = cairoDay();
    const attempts = await bump(c.env, `g3:fp:${day}:${ik}`, secsToMidnight()).catch(() => 0);
    // 2) Rate limit: a hard daily cap per (hashed) IP before any token is minted.
    if (attempts > FAST_DAILY_CAP) return { ok: false, reason: 'rate' };
    const flag = await getFlag(c.env, b.fp, ik).catch(() => null);
    const restricted = Boolean(expelMode(flag));
    let ts: TsOutcome = 'off';
    let verifiedVia: 'turnstile' | 'pow' | 'off' = 'off';
    if (cfg.tsMode !== 'off') {
      const tsRes = await verifyToken(c.env.TURNSTILE_SECRET, typeof b.cf === 'string' ? b.cf : '', c.req.headers.get('cf-connecting-ip'), 'fastpass');
      ts = tsRes.outcome;
      if (tsRes.codes.includes('token-replayed')) {
        await recordTamperEvent(c.env, 'turnstile_replay', ip, bucket, '/api/v6/access/fastpass', 'replayed_cf');
      }
      if (ts === 'ok') {
        verifiedVia = 'turnstile';
      } else if (b.pow) {
        // Layer 1 cryptographic Proof-of-Work fallback (zero D1 reads): protects native app & strict browsers cleanly.
        const minDiff = recommendedDifficulty(bucket);
        const powRes = await verifyChallenge(c.env.JWT_SECRET, ik, b.pow, minDiff);
        if (powRes.ok) {
          ts = 'ok';
          verifiedVia = 'pow';
        } else if (powRes.reason === 'pow_forged' || powRes.reason === 'pow_replayed' || powRes.reason === 'inhuman_timing' || powRes.reason === 'pow_expired') {
          await recordTamperEvent(c.env, powRes.reason, ip, bucket, '/api/v6/access/fastpass', `diff>=${minDiff}`);
        }
      }
    }
    bump(c.env, `ts:${day}:fast:${verifiedVia === 'pow' ? 'pow' : ts}`, 3 * 86400).catch(() => 0);
    const asOrg = String((c.req as unknown as { cf?: { asOrganization?: string } }).cf?.asOrganization ?? '');
    const sig: Signals = {
      restricted, violations: Number(flag?.violations ?? 0), ts, fpOk: fpValid(b.fp),
      ua: c.req.headers.get('user-agent') ?? '', acceptLang: Boolean(c.req.headers.get('accept-language')),
      attemptsToday: attempts, hostingAsn: HOSTING_ASN.test(asOrg),
    };
    // 3) Turnstile or edge-verified PoW must pass (unless Turnstile is switched off in the Hub).
    if (cfg.tsMode !== 'off' && ts !== 'ok') {
      noteFailedAttempt(bucket);
      await stat(c.env, 'fast_challenge');
      return { ok: false, reason: `ts_${ts}` };
    }
    const { pass, risk } = fastDecision(cfg.level, sig);
    if (!pass) { await stat(c.env, 'fast_challenge'); return { ok: false, reason: restricted ? 'restricted' : 'challenge', risk }; }
    clearFailedAttempts(bucket);
    await stat(c.env, 'fast_ok');
    const ttl = cfg.sessionHours * 3600;
    // 4) Signed session bound to this device: the fp hash rides in the JWT and /api/gate/status re-checks it.
    const token = await signJwt({ typ: 'gate', src: 'fast', fph: await fpHash(c.env, String(b.fp)), jti: uid('fp') }, c.env.JWT_SECRET, ttl);
    return { ok: true, token, ttlMin: ttl / 60, expiresAt: Date.now() + ttl * 1000, risk, checks: { integrity: true, rate: attempts, turnstile: verifiedVia === 'pow' ? 'pow' : ts, bound: true }, serverMs: Date.now() - t0 };
  });

  // ── waitlist (public) ──
  on('POST', '/api/v6/access/waitlist', async (c) => {
    const cfg = await loadV3(c.env);
    if (!cfg.waitlist) fail(403, 'waitlist_closed', 'قائمة الانتظار مقفولة دلوقتي');
    const b = await readJson<{ email?: string; optIn?: boolean; fp?: string; cf?: string }>(c.req);
    const email = normEmail(b.email);
    if (!email) fail(400, 'bad_email', 'اكتب إيميل صحيح');
    const ik = await ipKey(c.env, c.req);
    if (await bump(c.env, `g3:wl:${cairoDay()}:${ik}`, secsToMidnight()) > 5) fail(429, 'rate', 'محاولات كتير النهارده — جرّب بكرة');
    if (cfg.tsMode !== 'off') {
      const { outcome } = await verifyToken(c.env.TURNSTILE_SECRET, typeof b.cf === 'string' ? b.cf : '', c.req.headers.get('cf-connecting-ip'), 'gate');
      bump(c.env, `ts:${cairoDay()}:waitlist:${outcome}`, 3 * 86400).catch(() => 0);
      if (cfg.tsMode === 'enforce' && outcome !== 'ok' && outcome !== 'error') fail(403, 'turnstile_required', 'كمّل التحقق إنك مش روبوت وجرّب تاني');
    }
    await ensureWaitlist(c.env);
    const eh = await emailHash(c.env, email!);
    const fph = fpValid(b.fp) ? await fpHash(c.env, b.fp) : null;
    const existing = await c.env.DB.prepare('SELECT * FROM gate_waitlist WHERE email_hash=?').bind(eh).first<WlRow>();
    if (existing && existing.status !== 'left') {
      const view = await wlView(c.env, existing);
      // Only the device that signed up gets the ticket back (so typing someone else's email reveals nothing but a position).
      const mine = Boolean(fph && existing.fp_hash === fph);
      return { ok: true, already: true, ...(mine ? { ...view, ticket: await signJwt({ typ: 'wl', wid: existing.id }, c.env.JWT_SECRET, 180 * 86400) } : { status: existing.status, position: 'position' in view ? view.position : undefined }) };
    }
    const id = existing?.id ?? uid('wl');
    const now = Math.floor(Date.now() / 1000);
    const sealed = b.optIn === true ? await seal(c.env.FIELD_KEYS, `wl:${id}`, email!) : null;
    if (existing) {
      await c.env.DB.prepare("UPDATE gate_waitlist SET status='waiting', email_sealed=?, opt_in=?, fp_hash=?, created_at=?, invited_at=NULL, code_id=NULL, code_sealed=NULL WHERE id=?").bind(sealed, sealed ? 1 : 0, fph, now, id).run();
    } else {
      await c.env.DB.prepare("INSERT INTO gate_waitlist (id, email_hash, email_sealed, opt_in, fp_hash, status, created_at) VALUES (?,?,?,?,?,'waiting',?)").bind(id, eh, sealed, sealed ? 1 : 0, fph, now).run();
    }
    await stat(c.env, 'wl_join');
    const row = await c.env.DB.prepare('SELECT * FROM gate_waitlist WHERE id=?').bind(id).first<WlRow>();
    return { ok: true, ...(await wlView(c.env, row!)), ticket: await signJwt({ typ: 'wl', wid: id }, c.env.JWT_SECRET, 180 * 86400) };
  });

  const ticketRow = async (c: Ctx, t: unknown): Promise<WlRow> => {
    const cl = typeof t === 'string' ? await verifyJwt<{ typ?: string; wid?: string }>(t, c.env.JWT_SECRET) : null;
    if (!cl || cl.typ !== 'wl' || !cl.wid) fail(401, 'bad_ticket', 'التذكرة دي مش صالحة');
    await ensureWaitlist(c.env);
    const row = await c.env.DB.prepare('SELECT * FROM gate_waitlist WHERE id=?').bind(cl!.wid).first<WlRow>();
    if (!row) fail(404, 'not_found', 'مش لاقيين تسجيلك');
    return row!;
  };
  on('POST', '/api/v6/access/waitlist/status', async (c) => {
    const b = await readJson<{ ticket?: string }>(c.req);
    return { ok: true, ...(await wlView(c.env, await ticketRow(c, b.ticket))) };
  });
  /** The visitor leaves the list: we stop contacting them and drop the sealed email immediately. */
  on('POST', '/api/v6/access/waitlist/leave', async (c) => {
    const b = await readJson<{ ticket?: string }>(c.req);
    const row = await ticketRow(c, b.ticket);
    await c.env.DB.prepare("UPDATE gate_waitlist SET status='left', email_sealed=NULL, opt_in=0 WHERE id=?").bind(row.id).run();
    return { ok: true, status: 'left' };
  });

  // ── member invites (signed-in users) ──
  on('GET', '/api/v6/invites', async (c) => {
    const a = await authenticate(c.env, c.req);
    if (!a) fail(401, 'auth', 'سجّل دخول الأول');
    const cfg = await loadV3(c.env);
    const rows = await c.env.DB.prepare("SELECT id, prefix, uses, max_uses, expires_at, revoked, created_at FROM access_codes WHERE src='invite:user' AND created_by=? ORDER BY created_at DESC LIMIT 50").bind(a!.user.id).all();
    const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
    const list = rows.results as Array<{ uses: number; created_at: number }>;
    return { ok: true, quota: cfg.memberQuota, usedThisWeek: list.filter((r) => r.created_at > weekAgo).length, credit: list.reduce((s, r) => s + Number(r.uses || 0), 0), invites: list };
  });
  on('POST', '/api/v6/invites', async (c) => {
    const a = await authenticate(c.env, c.req);
    if (!a) fail(401, 'auth', 'سجّل دخول الأول');
    const cfg = await loadV3(c.env);
    const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
    const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM access_codes WHERE src='invite:user' AND created_by=? AND created_at > ?").bind(a!.user.id, weekAgo).first<{ n: number }>();
    if (Number(n?.n ?? 0) >= cfg.memberQuota) fail(429, 'quota', `استخدمت دعواتك الأسبوع ده (${cfg.memberQuota}) — تتجدد بعد 7 أيام`);
    const inv = await createInvite(c.env, { src: 'invite:user', label: 'دعوة عضو', maxUses: Math.min(cfg.inviteUses, 3), days: cfg.inviteDays, by: a!.user.id });
    await stat(c.env, 'invite_member');
    return { ok: true, ...inv };
  });

  // ── Hub ──
  on('GET', '/api/v2/admin/gate3', async (c) => {
    await d.needAdmin(c);
    const cfg = await loadV3(c.env);
    const days: Array<Record<string, number | string>> = [];
    for (let i = 6; i >= 0; i--) {
      const day = new Date(Date.now() + 7200_000 - i * 86400_000).toISOString().slice(0, 10);
      const row: Record<string, number | string> = { day };
      for (const f of ['fast_ok', 'fast_challenge', 'redeemed', 'wl_join', 'invite_member']) row[f] = await countOf(c.env, `gate:st:${day}:${f}`).catch(() => 0);
      days.push(row);
    }
    const ts: Record<string, number> = {};
    try {
      const rows = await c.env.DB.prepare("SELECT key, count FROM rate WHERE key LIKE 'ts:%' AND reset > ?").bind(Math.floor(Date.now() / 1000)).all<{ key: string; count: number }>();
      for (const r of rows.results) { const [, , route, outcome] = r.key.split(':'); ts[`${route}:${outcome}`] = (ts[`${route}:${outcome}`] ?? 0) + Number(r.count); }
    } catch { /* ignore */ }
    return { ok: true, cfg, defaults: V3_DEFAULTS, sessionChoices: SESSION_CHOICES, envTsMode: c.env.TURNSTILE_MODE ?? 'monitor', days, ts, tsAdvice: tsAdvice(ts) };
  });
  on('POST', '/api/v2/admin/gate3', async (c) => {
    await d.needAdmin(c);
    const b = await readJson<Record<string, unknown>>(c.req);
    const cur = await loadV3(c.env);
    const next = parseV3Cfg({ ...b, sessEpoch: cur.sessEpoch }, cur);
    if (b.endAllSessions === true) next.sessEpoch = Math.floor(Date.now() / 1000);
    await saveV3(c.env, next);
    await hubPing(c.env, 'gate3');
    return { ok: true, cfg: next };
  });
  on('GET', '/api/v2/admin/invites', async (c) => {
    await d.needAdmin(c);
    const rows = await c.env.DB.prepare("SELECT id, prefix, label, src, created_by, uses, max_uses, expires_at, revoked, created_at, last_used_at FROM access_codes WHERE src LIKE 'invite%' ORDER BY created_at DESC LIMIT 100").all();
    const top = await c.env.DB.prepare("SELECT a.created_by AS uid, u.email AS email, COUNT(*) AS invites, SUM(a.uses) AS joined FROM access_codes a LEFT JOIN users u ON u.id = a.created_by WHERE a.src='invite:user' GROUP BY a.created_by ORDER BY joined DESC LIMIT 10").all<{ uid: string; email: string | null; invites: number; joined: number }>().catch(() => ({ results: [] as Array<{ uid: string; email: string | null; invites: number; joined: number }> }));
    return { ok: true, invites: rows.results, topInviters: top.results.map((t: { uid: string; email: string | null; invites: number; joined: number }) => ({ who: t.email ? maskEmail(t.email) : t.uid.slice(0, 8), invites: Number(t.invites), joined: Number(t.joined || 0) })) };
  });
  on('POST', '/api/v2/admin/invites', async (c) => {
    await d.needAdmin(c);
    const cfg = await loadV3(c.env);
    const b = await readJson<{ label?: string; maxUses?: number; days?: number }>(c.req);
    const inv = await createInvite(c.env, { src: 'invite', label: (b.label || 'دعوة من عمر').toString(), maxUses: clampN(b.maxUses ?? cfg.inviteUses, 1, 500, cfg.inviteUses), days: clampN(b.days ?? cfg.inviteDays, 1, 90, cfg.inviteDays), by: 'owner' });
    return { ok: true, ...inv };
  });
  on('POST', '/api/v2/admin/invites/revoke', async (c) => {
    await d.needAdmin(c);
    const b = await readJson<{ id?: string }>(c.req);
    const r = await c.env.DB.prepare("UPDATE access_codes SET revoked=1 WHERE id=? AND src LIKE 'invite%'").bind(String(b.id ?? '')).run();
    return { ok: true, changed: Number(r.meta?.changes ?? 0) };
  });
  on('GET', '/api/v2/admin/waitlist', async (c) => {
    await d.needAdmin(c);
    await ensureWaitlist(c.env);
    const counts = await c.env.DB.prepare('SELECT status, COUNT(*) AS n, SUM(opt_in) AS opt FROM gate_waitlist GROUP BY status').all<{ status: string; n: number; opt: number }>();
    const rows = await c.env.DB.prepare("SELECT * FROM gate_waitlist WHERE status IN ('waiting','invited') ORDER BY CASE status WHEN 'waiting' THEN 0 ELSE 1 END, created_at ASC LIMIT 60").all<WlRow>();
    let pos = 0;
    const list = [];
    for (const r of rows.results) {
      let who = 'بدون إيميل (ما طلبش يتبلّغ)';
      if (r.email_sealed) { try { who = maskEmail(await open(c.env.FIELD_KEYS, `wl:${r.id}`, r.email_sealed)); } catch { who = '•••'; } }
      list.push({ id: r.id, who, optIn: r.opt_in === 1, status: r.status, position: r.status === 'waiting' ? ++pos : null, joinedAt: r.created_at * 1000, invitedAt: r.invited_at ? r.invited_at * 1000 : null, emailed: Boolean(r.emailed_at) });
    }
    const email = await getConnection(c.env, 'email').catch(() => null);
    return { ok: true, counts: counts.results, list, emailReady: Boolean(email && email.conn.provider === 'resend' && email.conn.from) };
  });
  /** Invite the first N waiting people: single-use links; email only to those who opted in (if an email connection exists). */
  on('POST', '/api/v2/admin/waitlist/invite', async (c) => {
    await d.needAdmin(c);
    await ensureWaitlist(c.env);
    const cfg = await loadV3(c.env);
    const b = await readJson<{ count?: number; ids?: string[] }>(c.req);
    const ids = Array.isArray(b.ids) ? b.ids.slice(0, 20).map(String) : null;
    const rows = ids
      ? (await c.env.DB.prepare(`SELECT * FROM gate_waitlist WHERE status='waiting' AND id IN (${ids.map(() => '?').join(',') || "''"})`).bind(...ids).all<WlRow>()).results
      : (await c.env.DB.prepare("SELECT * FROM gate_waitlist WHERE status='waiting' ORDER BY created_at ASC, id ASC LIMIT ?").bind(clampN(b.count ?? 1, 1, 20, 1)).all<WlRow>()).results;
    const out: Array<{ id: string; link: string; emailed: boolean }> = [];
    for (const r of rows) {
      const inv = await createInvite(c.env, { src: 'invite:waitlist', label: 'قائمة الانتظار', maxUses: 1, days: cfg.inviteDays, by: 'waitlist' });
      const now = Math.floor(Date.now() / 1000);
      let emailed = false;
      if (r.opt_in === 1 && r.email_sealed) {
        try { emailed = await sendInviteEmail(c.env, await open(c.env.FIELD_KEYS, `wl:${r.id}`, r.email_sealed), inv.link); } catch { emailed = false; }
      }
      await c.env.DB.prepare("UPDATE gate_waitlist SET status='invited', invited_at=?, code_id=?, code_sealed=?, emailed_at=? WHERE id=? AND status='waiting'")
        .bind(now, inv.id, await seal(c.env.FIELD_KEYS, `wl:${r.id}`, inv.code), emailed ? now : null, r.id).run();
      out.push({ id: r.id, link: inv.link, emailed });
    }
    return { ok: true, invited: out.length, emailed: out.filter((o) => o.emailed).length, results: out };
  });
  /** Hub defensive tamper events & pending ban approvals (KV-only, zero D1 reads). */
  on('GET', '/api/v2/admin/security/tamper', async (c) => {
    await d.needAdmin(c);
    return { ok: true, ...(await readTamperHubView(c.env)) };
  });
}

/** Honest recommendation for flipping Turnstile to enforce: enough traffic, and almost everyone already passes. */
export function tsAdvice(ts: Record<string, number>): { safe: boolean; okPct: number; total: number; note: string } {
  let ok = 0, bad = 0;
  for (const [k, n] of Object.entries(ts)) { const o = k.split(':')[1]; if (o === 'ok') ok += n; else if (o === 'missing' || o === 'invalid') bad += n; }
  const total = ok + bad;
  const okPct = total ? Math.round((ok / total) * 100) : 0;
  if (total < 50) return { safe: false, okPct, total, note: `لسه البيانات قليلة (${total} تحقق في آخر 3 أيام) — خلّيه على المراقبة لحد ما يعدّي 50` };
  if (okPct >= 90) return { safe: true, okPct, total, note: `${okPct}% من الزوار بيعدّوا التحقق — آمن تفعّل الإجبار` };
  return { safe: false, okPct, total, note: `${okPct}% بس بيعدّوا — الإجبار هيقفل على ناس حقيقية، استنى` };
}
