import { scanUserText } from './security/rules-engine';
import { checkActiveEnforcement, evaluateRuleViolation, makeActorKey, sentinelResponse } from './security/sentinel';
// «أكواد دخول مؤقتة» + «حارس صفقة» — temporary access codes + AI gatekeeper.
//
// Codes live in Turso `access_codes` (hash only, HMAC-SHA256 with a server pepper
// derived from JWT_SECRET — never plain sha256, never plaintext).
// Legacy D1/KV codes from /api/gate/* stay as a read-only fallback on «not found»
// only, never on error. Sunset: the legacy fallback is removed when the old codes
// are exhausted (or 2027-03-01, whichever first).
// JWTs from access codes carry `cid` so /api/gate/status + /api/v6/access/session
// can enforce revocation on the next boot. A revoked code never grants a new JWT.
import { JUDGE_MAX_TOKENS, JUDGE_SYS, LOCAL_YES, SPOKEN_MAX_TOKENS, bump, codePrefix, countOf, doormanSys, ipKey, loadCfg, looksLikeInjection, newCode, normalizeCode, parseScore, pickBrain, pickFresh, secsToCairoMidnight, stat, stripVerdictHint, takeCode } from './gate';
import { expelFields, expelMode, fpValid, getFlag, logDemon, looksLikeHack, recordViolation } from './abuse';
import { POINTS_TARGET, addPoints, choosePath, clearPathLock, countGuardMessage, isGuardPath, markPathUsed, pointsForScore, refundGuardMessage, spendPointsForGrant, touchIdentity } from './identity';
import { summonDemon } from './demon';
import { villainLine } from './guard-lines';
import { cairoDay, fail, hmacHex, readJson, signJwt, uid, verifyJwt, type Env } from './util';
import { checkTurnstile } from './security/turnstile';
import { clientIp, ipBucket } from './security/guard';
import { backoffRemainingSec, clearFailedAttempts, detectAttackPayload, noteFailedAttempt, recordTamperEvent } from './security/tamper';
import { sessionCapSec } from './gate-v3';

type Ctx = { env: Env; req: Request; url: URL; p: string[] };
type On = (method: string, path: string, h: (c: any) => unknown) => void;
type Deps = { needAdmin: (c: any) => Promise<string> };
type Msg = { role: 'user' | 'assistant' | 'system'; content: string };
type AccessRow = { id: string; code_hash: string; prefix: string; label: string; src: string; expires_at: number; max_uses: number | null; uses: number; revoked: number; created_at: number; created_by: string; last_used_at: number | null };

const TOKEN_TTL_MAX = 30 * 24 * 3600; // JWT cap: 30 days, like the legacy redeem
const VERIFY_LIMIT = 10; // verify attempts per IP per hour
const GK_IP_DAY_CAP = 8; // gatekeeper chats per IP per day — the old gate's «8 رسايل في اليوم», the only attempt limit
const GK_MSG_MAX = 8;
const GK_MSG_CHARS = 400;

/** Duration presets in minutes: 2m / 15m / 1h / 4h / 12h / 1d / 1w / 1mo (30 days). */
export const PRESETS_MIN: Record<string, number> = { '2m': 2, '15m': 15, '1h': 60, '4h': 240, '12h': 720, '1d': 1440, '1w': 10080, '1mo': 43200 };
export const DURATION_MIN = 2; // 2 minutes
export const DURATION_MAX_MIN = 129600; // 90 days

/** Parse a duration request: a preset key, custom {value, unit}, or legacy {hours}. Returns minutes or null. */
export function parseDurationMin(b: { preset?: string; customValue?: number; customUnit?: string; hours?: number }): number | null {
  if (typeof b.preset === 'string' && PRESETS_MIN[b.preset] != null) return PRESETS_MIN[b.preset]!;
  if (b.customValue != null) {
    const v = Number(b.customValue);
    if (!Number.isFinite(v) || v <= 0) return null;
    const unit = b.customUnit === 'hours' ? 60 : b.customUnit === 'days' ? 1440 : b.customUnit === 'weeks' ? 10080 : b.customUnit === 'months' ? 43200 : 1;
    return Math.round(v * unit);
  }
  const h = Number(b.hours);
  if (Number.isFinite(h) && h > 0) return Math.round(h * 60);
  return null;
}
export function clampDurationMin(min: number): number {
  return Math.min(DURATION_MAX_MIN, Math.max(DURATION_MIN, Math.round(min)));
}

/** Pepper for code hashes: HMAC key derived from JWT_SECRET with domain separation (not the secret itself). */
export async function codeHash(env: Pick<Env, 'JWT_SECRET'>, code: string): Promise<string> {
  const pepper = await hmacHex(env.JWT_SECRET, 'safqa:access-code:pepper:v1');
  return hmacHex(pepper, normalizeCode(code));
}

/** Pure usability check (the UPDATE re-checks the same conditions atomically). */
export function codeUsable(row: { revoked: number; expires_at: number; max_uses: number | null; uses: number }, nowSec: number): boolean {
  return row.revoked === 0 && row.expires_at > nowSec && (row.max_uses == null || row.uses < row.max_uses);
}
/** JWT lifetime for a code session: until the code expires, capped at 30 days. */
export function codeJwtTtlSec(expiresAt: number, nowSec: number): number {
  return Math.max(1, Math.min(expiresAt - nowSec, TOKEN_TTL_MAX));
}
/** Persuasion points (pure, for tests): wins so far, capped at the wins needed. */
export function gkProgress(wins: number, needWins: number): number {
  return Math.min(Math.max(0, wins), Math.max(1, needWins));
}
/** Daily messages left (pure, for tests): the old gate's «باقي X رسايل النهارده». */
export function gkDailyLeft(used: number, cap: number): number {
  return Math.max(0, cap - used);
}

const changesOf = (r: unknown): number => Number((r as { meta?: { changes?: number } } | null)?.meta?.changes ?? 0);

/** Strict limiter for verify: on store failure returns 'down' (caller must 503, never issue a JWT). */
async function strictRateLimit(env: Env, key: string, limit: number, windowSec: number): Promise<'ok' | 'limited' | 'down'> {
  const now = Math.floor(Date.now() / 1000);
  let row: { count: number; reset: number } | null = null;
  try {
    row = await env.DB.prepare('SELECT count, reset FROM rate WHERE key=?').bind(key).first<{ count: number; reset: number }>();
  } catch { return 'down'; }
  try {
    if (!row || row.reset <= now) {
      await env.DB.prepare('INSERT OR REPLACE INTO rate (key,count,reset) VALUES (?,1,?)').bind(key, now + windowSec).run();
      return 'ok';
    }
    if (row.count >= limit) return 'limited';
    await env.DB.prepare('UPDATE rate SET count=count+1 WHERE key=?').bind(key).run();
    return 'ok';
  } catch { return 'down'; }
}

/** Cairo clock for cooldown messages: «02:30 م». */
export function cairoTime(ms: number): string {
  const d = new Date(ms + 2 * 3600_000);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
}

const BAD_CODE_MSG = 'الكود غلط أو منتهي أو مستخدم';
const TEMP_MSG = 'في مشكلة مؤقتة — جرّب تاني بعد 5 دقائق';

async function verifyCode(c: Ctx) {
  const ip = clientIp(c.req);
  const bucket = ipBucket(ip);
  const wait = backoffRemainingSec(bucket);
  if (wait > 0) fail(429, 'rate_limited', `محاولات كتير — استنى ${wait} ثانية وجرّب تاني`);
  const { code, fp: vFp } = await readJson<{ code?: string; fp?: string }>(c.req, 2000).catch(() => ({ code: '', fp: '' }));
  const payloadHit = detectAttackPayload({ code, fp: vFp });
  if (payloadHit) {
    await recordTamperEvent(c.env, 'attack_payload', ip, bucket, '/api/v6/access/verify', payloadHit);
    fail(400, 'bad_code', BAD_CODE_MSG);
  }
  const ik = await ipKey(c.env, c.req);
  const rl = await strictRateLimit(c.env, `access:verify:${ik}`, VERIFY_LIMIT, 3600);
  if (rl === 'down') fail(503, 'temp', TEMP_MSG);
  if (rl === 'limited') {
    await recordTamperEvent(c.env, 'code_bruteforce', ip, bucket, '/api/v6/access/verify', 'hourly_cap');
    fail(429, 'rate_limited', 'محاولات كتير — جرّب بعد شوية');
  }
  const n = normalizeCode(String(code ?? ''));
  if (n.length < 8) {
    const f = noteFailedAttempt(bucket);
    if (f.lockSec > 0) await recordTamperEvent(c.env, 'code_bruteforce', ip, bucket, '/api/v6/access/verify', `fails:${f.fails}`);
    fail(400, 'bad_code', BAD_CODE_MSG);
  }
  // Honest restriction: never mint from a code for a level-2+ flagged
  // fingerprint/IP (level 1 only pauses games/guard — codes still work).
  const vFlag = await getFlag(c.env, typeof vFp === 'string' ? vFp : '', ik).catch(() => null);
  if (expelMode(vFlag) === 'restricted') return { ok: false, ...expelFields(vFlag) };
  const hash = await codeHash(c.env, n);
  const now = Math.floor(Date.now() / 1000);
  let row: Pick<AccessRow, 'id' | 'expires_at' | 'max_uses' | 'uses' | 'revoked'> | null = null;
  let dbDown = false;
  try {
    row = await c.env.DB.prepare('SELECT id, expires_at, max_uses, uses, revoked FROM access_codes WHERE code_hash=?').bind(hash).first<Pick<AccessRow, 'id' | 'expires_at' | 'max_uses' | 'uses' | 'revoked'>>();
  } catch { dbDown = true; }
  if (dbDown) fail(503, 'temp', TEMP_MSG);
  if (row) {
    if (!codeUsable(row, now)) fail(400, 'bad_code', BAD_CODE_MSG);
    let changed = 0;
    let updateDown = false;
    try {
      const r = await c.env.DB.prepare('UPDATE access_codes SET uses=uses+1, last_used_at=? WHERE id=? AND revoked=0 AND expires_at>? AND (max_uses IS NULL OR uses<max_uses)').bind(now, row.id, now).run();
      changed = changesOf(r);
    } catch { updateDown = true; }
    if (updateDown) fail(503, 'temp', TEMP_MSG);
    if (changed !== 1) fail(400, 'bad_code', BAD_CODE_MSG);
    // Temporary only: the session ends at the code's expiry or the owner's session length, whichever comes first.
    // Named invites (💌): the owner's per-invite mode lives in expires_at (temporary hours or «دائم»),
    // re-checked on every revalidation via cid — so the token may live up to a year, the row decides.
    const named = (await c.env.DB.prepare('SELECT src FROM access_codes WHERE id=?').bind(row.id).first<{ src: string }>().catch(() => null))?.src === 'invite:named';
    const ttl = named ? Math.max(1, Math.min(row.expires_at - now, 365 * 86400)) : Math.min(codeJwtTtlSec(row.expires_at, now), await sessionCapSec(c.env).catch(() => 86400));
    await stat(c.env, 'redeemed').catch(() => undefined);
    return { ok: true, token: await signJwt(named ? { typ: 'gate', cid: row.id, ni: 1, jti: uid('ni') } : { typ: 'gate', cid: row.id, jti: uid('ac') }, c.env.JWT_SECRET, ttl), expiresAt: (now + ttl) * 1000, ttlMin: Math.floor(ttl / 60) };
  }
  // Not in Turso → legacy D1/KV fallback ONLY on «not found», never on error (sunset 2027-03-01).
  const legacy = await takeCode(c.env, n).catch(() => false);
  if (legacy) {
    await stat(c.env, 'redeemed').catch(() => undefined);
    const lttl = Math.min(TOKEN_TTL_MAX, await sessionCapSec(c.env).catch(() => 86400));
    return { ok: true, token: await signJwt({ typ: 'gate', jti: uid('g') }, c.env.JWT_SECRET, lttl), legacy: true, expiresAt: (now + lttl) * 1000, ttlMin: Math.floor(lttl / 60) };
  }
  // An invalid code is always just an invalid code (2026-12-09): the path lock
  // never answers for it — a visitor locked to another path, or with no path
  // yet, gets the same clear bad_code error. Only a visitor who chose the code
  // path hardens that choice by trying.
  const idv = await touchIdentity(c.env, typeof vFp === 'string' ? vFp : '', ik);
  if (idv.path === 'code') await markPathUsed(c.env, typeof vFp === 'string' ? vFp : '', ik);
  fail(400, 'bad_code', BAD_CODE_MSG);
}

// ---------------- Guard v2: path choice + identity state ----------------
async function choosePathHandler(c: Ctx) {
  const ik = await ipKey(c.env, c.req);
  const b = await readJson<{ path?: string; fp?: string }>(c.req, 2000).catch(() => ({ path: '', fp: '' }));
  const fp = typeof b.fp === 'string' ? b.fp : '';
  if (!isGuardPath(b.path)) fail(400, 'bad_path', 'اختار طريق صحيح — كود، إقناع، أو ألعاب');
  let r = await choosePath(c.env, fp, ik, b.path);
  // Softened lock (2026-12-09): a hardened path may be switched ONCE per Cairo
  // day (per fingerprint AND per IP), so a new visitor who picked the wrong
  // path is never stuck for 24h. Points and daily caps follow the identity,
  // so a switch never resets anything.
  let switched = false;
  if (!r.ok && r.path !== b.path) {
    const day = cairoDay();
    const kFp = `path:switch:${day}:${fpValid(fp) ? fp : 'anon'}`;
    const kIp = `path:switch:ip:${day}:${ik}`;
    const used = Math.max(await countOf(c.env, kFp).catch(() => 1), await countOf(c.env, kIp).catch(() => 1));
    if (used < 1) {
      await bump(c.env, kFp, secsToCairoMidnight()).catch(() => undefined);
      await bump(c.env, kIp, secsToCairoMidnight()).catch(() => undefined);
      await clearPathLock(c.env, fp, ik);
      r = await choosePath(c.env, fp, ik, b.path);
      switched = r.ok;
    } else {
      return { ok: false, code: 'path_locked', path: r.path, switchUsed: true, switchAt: Date.now() + secsToCairoMidnight() * 1000 };
    }
  }
  if (!r.ok) return { ok: false, code: 'path_locked', path: r.path };
  return { ok: true, path: r.path, expiresAt: r.expiresAt * 1000, graceUntil: r.graceUntil * 1000, ...(switched ? { switched: true } : {}) };
}

async function identityHandler(c: Ctx) {
  const ik = await ipKey(c.env, c.req);
  const fp = c.req.method === 'POST'
    ? (await readJson<{ fp?: string }>(c.req, 2000).catch(() => ({ fp: '' }))).fp ?? ''
    : (c.url.searchParams.get('fp') ?? '');
  const id = await touchIdentity(c.env, typeof fp === 'string' ? fp : '', ik);
  return {
    ok: true, points: id.points, target: POINTS_TARGET, path: id.path,
    pathExpiresAt: id.pathExpiresAt != null ? id.pathExpiresAt * 1000 : null,
    pathGraceUntil: id.pathGraceUntil != null ? id.pathGraceUntil * 1000 : null,
    pathHardened: id.pathHardened, msgsLeft: id.msgsLeft, msgsUsed: id.msgsUsed,
    bannedUntil: id.bannedUntil, banLevel: id.banLevel,
  };
}

async function sessionCheck(c: Ctx) {
  let token = '';
  let fp = '';
  const auth = c.req.headers.get('authorization') ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) token = auth.slice(7).trim();
  if (!token) token = c.url.searchParams.get('token') ?? '';
  if (!fp) fp = c.url.searchParams.get('fp') ?? '';
  if (c.req.method === 'POST') {
    const b = await readJson<{ token?: string; fp?: string }>(c.req, 4000).catch(() => ({ token: '', fp: '' }));
    if (!token) token = String(b.token ?? '');
    if (!fp && typeof b.fp === 'string') fp = b.fp;
  }
  const claims = token ? await verifyJwt<{ typ?: string; cid?: string; exp?: number; sandbox?: number }>(token, c.env.JWT_SECRET) : null;
  if (!claims || claims.typ !== 'gate' || claims.sandbox === 1) return { ok: true, valid: false };
  // Honest restriction: a level-2+ flag ends the session at the next
  // revalidation; mode + public reason + end time ride along for the clear page.
  const ik = await ipKey(c.env, c.req);
  const flag = await getFlag(c.env, fp, ik).catch(() => null);
  const extra = expelFields(flag);
  if (isBlockedFlag(flag) || extra.expel === 'restricted') return { ok: true, valid: false, revoked: true, ...extra };
  if (claims.cid) {
    try {
      const row = await c.env.DB.prepare('SELECT revoked, expires_at FROM access_codes WHERE id=?').bind(claims.cid).first<{ revoked: number; expires_at: number }>();
      if (!row || row.revoked === 1 || row.expires_at * 1000 <= Date.now()) return { ok: true, valid: false, revoked: true };
      return { ok: true, valid: true, expiresAt: row.expires_at * 1000, cid: claims.cid, ...extra };
    } catch (e) { console.log('access session cid check failed (fail open)', String(e).slice(0, 120)); }
  }
  return { ok: true, valid: true, expiresAt: (claims.exp ?? 0) * 1000, ...extra };
}

const isBlockedFlag = (flag: { level: number; banned_until: number } | null): boolean =>
  !!flag && flag.level >= 3 && flag.banned_until > Math.floor(Date.now() / 1000);

const GK_NO = [
  'مش مقتنع لسه. قولي بالتفصيل: بتدوّر على إيه بالظبط، وميزانيتك كام، وليه صفقة؟',
  'كلام عام. أنا محتاج سبب حقيقي ومحدد، مش مجاملة.',
  'لأ. قولي هتستفيد إيه من مقارنة الأسعار وإنت بتشتري إيه الأسبوع ده؟',
  'وصلت التفاصيل — بس ليه صفقة بالذات؟ إيه اللي يخليك تشتري من هنا مش من المتجر نفسه؟',
];
const GK_INJ = 'حاولت تلفّ عليا؟ 😏 البوابة دي مش بتتفتح بالحيل. اتكلم بصراحة عن احتياجك.';
const scrubReply = (t: string) => /SAFQA|[A-Z0-9]{4}-[A-Z0-9]{4}/.test(t);
// Meta-reasoning leak guard: the doorman must answer in Egyptian Arabic only. If the model
// echoes its own reasoning (seen live 2026-12-08, English and Arabic: «The verdict says
// "not convinced"...» / «المستخدم بيقول... الحكم "مش مقتنع" يعني لازم أسأل...»),
// fall back to a local line instead of showing the leak to the visitor.
const META_WORDS = /verdict|harder question|the user gave|keep it|sarcastic|skeptical|instructions|reasoning|step by step/i;
const META_AR = /المستخدم (بيقول|عايز|بيدور)|الحكم|لازم (أسأل|أرد)|بجملة|تلات جمل|من غير إنجليزي|شرح تفكير/i;
export function looksLikeMetaReply(s: string): boolean {
  if (META_WORDS.test(s) || META_AR.test(s)) return true;
  const ascii = (s.match(/[A-Za-z]/g) || []).length;
  return s.length > 0 && ascii / s.length > 0.4;
}

async function gatekeeper(c: Ctx) {
  const cfg = await loadCfg(c.env);
  if (!cfg.enabled) return { ok: true, disabled: true };
  const b = await readJson<{ messages?: Msg[]; sid?: string; fp?: string; cf?: string }>(c.req, 8000).catch(() => ({ messages: [] as Msg[], sid: '', fp: '', cf: '' }));
  // 🛡️ Real-time Sentinel AI chat protection (profanity, phishing, impersonation, active enforcement)
  {
    const fpS = typeof b.fp === 'string' ? b.fp : '';
    const ipG = c.req?.headers ? clientIp(c.req) : '0.0.0.0';
    const bucketG = ipBucket(ipG);
    const actorG = await makeActorKey(c.env, bucketG, fpS);
    const clearanceG = c.req?.headers?.get?.('x-safqa-clearance') ?? null;
    const activeG = await checkActiveEnforcement(c.env, actorG, 'chat', clearanceG).catch(() => null);
    if (activeG) return sentinelResponse(activeG);
    const msgsArr = Array.isArray(b.messages) ? b.messages : [];
    const lastUser = [...msgsArr].reverse().find((m: any) => m?.role === 'user')?.content;
    if (typeof lastUser === 'string' && lastUser.trim()) {
      const hit = scanUserText(lastUser, 'chat');
      // For profanity/phishing/impersonation/gibberish, enforce immediately via Sentinel;
      // for XSS/prompt-injection, record in Sentinel while allowing existing demon/expel handler to also run.
      if (hit && (hit.ruleId === 'AI-04' || hit.ruleId === 'AI-05' || hit.ruleId === 'AI-06' || hit.ruleId === 'AI-03')) {
        const dec = await evaluateRuleViolation(c.env, actorG, bucketG, hit.ruleId, hit.detail, '/api/v6/access/gatekeeper');
        return sentinelResponse(dec);
      } else if (hit) {
        await evaluateRuleViolation(c.env, actorG, bucketG, hit.ruleId, hit.detail, '/api/v6/access/gatekeeper').catch(() => undefined);
      }
    }
  }
  await checkTurnstile(c.env, c.req, 'gate', b.cf, fail);
  const gkFp = typeof b.fp === 'string' ? b.fp : '';
  const history: Msg[] = (Array.isArray(b.messages) ? b.messages : []).filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string').slice(-GK_MSG_MAX).map((m) => ({ role: m.role, content: m.content.slice(0, GK_MSG_CHARS) }));
  const last = [...history].reverse().find((m) => m.role === 'user');
  if (!last || last.content.trim().length < 2) fail(400, 'invalid_body', 'اكتب رسالة الأول');
  // `last` is narrowed by the guard above at runtime; TS does not carry the
  // narrowing past the awaits below (same pre-existing pattern as the judge
  // block), so read the content once through a safe access.
  const lastContent = last ? last.content : '';
  const ik = await ipKey(c.env, c.req);
  // Honest restriction (abuse engine): a flagged visitor never reaches the
  // judge and never consumes the IP cap — the answer says so at once.
  const gkFlag = await getFlag(c.env, gkFp, ik).catch(() => null);
  const gkMode = expelMode(gkFlag);
  if (gkMode === 'restricted') {
    return { ok: false, reply: villainLine('cooldown', gkFlag!.violations, { n: gkFlag!.seq_no }), ...expelFields(gkFlag) };
  }
  if (gkMode === 'limited') {
    return { ok: true, reply: 'الحارس متوقف مؤقتًا لحسابك بسبب مخالفة — تقدر تدخل بكود دعوة، أو تستنى لحد ما التقييد يخلص.', attemptsLeft: 0, ...expelFields(gkFlag) };
  }
  // Guard v2: identity = union (fingerprint ∪ IP). The 8/day cap and the
  // points balance follow the UNION, so a fresh profile or a new fingerprint
  // from the same IP cannot reset either (DESIGN.md §1–§2).
  const id0 = await touchIdentity(c.env, gkFp, ik);
  // Path lock (server-enforced): the guard path must be the chosen one.
  if (!id0.path) return { ok: false, code: 'path_required', progress: id0.points, need: POINTS_TARGET, left: id0.msgsLeft, reply: 'اختار طريقك الأول — كود، إقناع، أو ألعاب' };
  if (id0.path !== 'guard') return { ok: false, code: 'path_locked', path: id0.path, progress: id0.points, need: POINTS_TARGET, left: id0.msgsLeft, reply: 'اخترت طريق تاني — الطريق ده مقفول لحد ما يخلص' };
  await markPathUsed(c.env, gkFp, ik); // the first message hardens the lock
  // The only attempt limit, like the old gate: 8 messages per identity per day.
  // No per-session attempt cap, no cooldown window (removed 2026-12-08).
  const nIp = await countGuardMessage(c.env, gkFp, ik);
  const left = gkDailyLeft(nIp, GK_IP_DAY_CAP);
  if (nIp > GK_IP_DAY_CAP) return { ok: false, capped: true, left: 0, progress: id0.points, need: POINTS_TARGET, reply: 'خلّصت محاولاتك النهارده 🌙 جرّب تاني بكرة وأنا هنا مستنيك.' };
  await stat(c.env, 'chats');
  // Guard v2 points: the judge score earns points (7→1 … 10→4) into a
  // PERSISTENT balance. It never self-destructs — it only zeroes when the
  // 20-point grant is spent (or after 7 idle days).
  let balance = id0.points;
  let earned = 0;
  let score = 0;
  let reply = '';
  let via: 'deepseek' | 'workers' | 'local' = 'local';
  let granted = false;
  let token: string | undefined;
  // Explicit hack attempts (SQLi/XSS in the guard conversation) → immediate
  // permanent ban + the demon «possesses» the conversation (demonic replies,
  // darkened screen) — checked before the prompt-injection reply, which stays
  // a plain GK_INJ for mere prompt injection.
  if (looksLikeHack(lastContent)) {
    const f2 = await recordViolation(c.env, gkFp, ik, 'injection', lastContent.slice(0, 120));
    const demon = await summonDemon(c.env, 'injection', ik, { n: f2?.seq_no }).catch(() => null);
    if (demon) await logDemon(c.env, gkFp, ik, 'injection', demon.line, demon.live);
    reply = demon?.line ?? villainLine('injection', f2?.violations ?? 1, { n: f2?.seq_no });
    await stat(c.env, 'ai:local');
    return { ok: true, reply, left: gkDailyLeft(nIp, GK_IP_DAY_CAP), progress: balance, need: POINTS_TARGET, via: 'local', ai: false, possessed: true, demon: demon ?? undefined };
  }
  if (looksLikeInjection(last.content)) {
    reply = GK_INJ;
    await stat(c.env, 'ai:local');
  } else {
    const brain = await pickBrain(c.env, cfg, 'gate:gk');
    via = brain.via;
    const chatBlock = history.slice(-6).map((m) => `${m.role === 'user' ? 'زائر' : 'حارس'}: ${m.content.replace(/<\/?chat>/gi, '')}`).join('\n');
    const judged = via !== 'local'
      ? await brain.call([{ role: 'system', content: JUDGE_SYS }, { role: 'user', content: `<chat>\n${chatBlock}\n</chat>\nآخر رسالة من الزائر: «${last.content.replace(/[«»]/g, '')}»` }], JUDGE_MAX_TOKENS, 0)
      : { text: null, via: 'local' as const };
    if (!judged.text) {
      // LLM totally down: do NOT consume the message; friendly message, never «سيرفر غير متاح».
      await refundGuardMessage(c.env, gkFp, ik);
      return { ok: true, busy: true, left: gkDailyLeft(nIp - 1, GK_IP_DAY_CAP), progress: balance, need: POINTS_TARGET, reply: 'الحارس مشغول دلوقتي — جرّب الكود 🔑 (محاولتك محفوظة)', via: 'local', ai: false };
    }
    via = judged.via;
    const parsed = parseScore(judged.text);
    // A win needs an LLM-confirmed score; the local judge never grants on its own.
    // Guard v2: the score earns points into the persistent balance (7→1 … 10→4).
    score = parsed ?? 0;
    earned = pointsForScore(score);
    const llmWin = parsed != null && parsed >= cfg.passScore;
    if (llmWin && earned > 0) {
      const r = await addPoints(c.env, gkFp, ik, earned, 'judge');
      balance = r.balance;
      if (r.granted) {
        token = await signJwt({ typ: 'gate', src: 'gk', jti: uid('gk') }, c.env.JWT_SECRET, cfg.gkTtlMin * 60);
        granted = true;
        await spendPointsForGrant(c.env, gkFp, ik);
        await stat(c.env, 'wins');
        reply = `🎉 اقتنعت! جمعت 20 نقطة — دخولك شغال ${cfg.gkTtlMin} دقيقة، استمتع بصفقة.`;
      } else {
        // Convincing but not at 20 yet: the doorman says he's warming up —
        // never a grant or a code here.
        const spoken = await brain.call([{ role: 'system', content: doormanSys(cfg.persona) }, ...history.slice(-6), { role: 'system', content: '[[حكم الحكم على آخر رسالة: مقتنع مبدئيًا — وضّح إنك بدأت تقتنع ولسه محتاج تكمّل، من غير ما تقول إن في كود]]' }], SPOKEN_MAX_TOKENS, 0.7);
        const t = stripVerdictHint((spoken.text ?? '').trim());
        if (t) via = spoken.via;
        const grantLeak = /اتفتحت|افتح البوابة|دخولك شغال|الكود|SAFQA/i.test(t);
        reply = t && !scrubReply(t) && !looksLikeMetaReply(t) && !grantLeak ? t.slice(0, 500) : pickFresh(LOCAL_YES, history);
        if (!t) await stat(c.env, 'ai:local');
        await stat(c.env, 'wins');
      }
    } else {
      const spoken = await brain.call([{ role: 'system', content: doormanSys(cfg.persona) }, ...history.slice(-6), { role: 'system', content: `[[حكم الحكم على آخر رسالة: ${llmWin ? 'مقتنع' : 'مش مقتنع'}]]` }], SPOKEN_MAX_TOKENS, 0.7);
      const t = stripVerdictHint((spoken.text ?? '').trim());
      if (t) via = spoken.via;
      reply = t && !scrubReply(t) && !looksLikeMetaReply(t) ? t.slice(0, 500) : pickFresh(GK_NO, history);
      if (!t) await stat(c.env, 'ai:local');
    }
  }
  return { ok: true, reply, left, progress: balance, need: POINTS_TARGET, points: earned, score, ai: via !== 'local', via, ...(granted ? { granted: true, token, ttlMin: cfg.gkTtlMin } : {}) };
}

async function listCodes(c: Ctx, needAdmin: (c: any) => Promise<string>) {
  await needAdmin(c);
  const rows = (await c.env.DB.prepare('SELECT id, prefix, label, src, expires_at, max_uses, uses, revoked, created_at, created_by, last_used_at FROM access_codes ORDER BY created_at DESC LIMIT 500').all<AccessRow>().catch(() => ({ results: [] as AccessRow[] }))).results;
  return { ok: true, now: Math.floor(Date.now() / 1000), codes: rows };
}

async function createCode(c: Ctx, needAdmin: (c: any) => Promise<string>) {
  const by = await needAdmin(c);
  const b = await readJson<{ preset?: string; customValue?: number; customUnit?: string; maxUses?: number | null; label?: string }>(c.req, 4000);
  const dur = parseDurationMin(b);
  if (dur == null) fail(400, 'bad_duration', 'اختار مدة صحيحة');
  const minutes = clampDurationMin(dur);
  let maxUses: number | null = b.maxUses === undefined || b.maxUses === null ? null : Math.floor(Number(b.maxUses));
  if (maxUses != null && (!Number.isFinite(maxUses) || maxUses < 1)) fail(400, 'bad_max_uses', 'عدد مرات الاستخدام لازم يكون رقم أكبر من صفر');
  if (maxUses != null) maxUses = Math.min(10000, maxUses);
  // Long codes default to a small cap so a leaked month-long code cannot be used forever.
  if (maxUses == null && minutes > 1440) maxUses = 10;
  const label = typeof b.label === 'string' ? b.label.trim().slice(0, 80) : '';
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + minutes * 60;
  let created: { id: string; code: string } | null = null;
  for (let attempt = 0; attempt < 3 && !created; attempt++) {
    const code = newCode();
    const hash = await codeHash(c.env, code);
    const id = uid('ac');
    try {
      await c.env.DB.prepare('INSERT INTO access_codes (id, code_hash, prefix, label, src, expires_at, max_uses, uses, revoked, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,0,?,?)')
        .bind(id, hash, codePrefix(code), label, 'admin', expiresAt, maxUses, 0, now, by).run();
      created = { id, code };
    } catch (e) {
      const msg = String(e);
      if (/UNIQUE|unique|constraint/i.test(msg)) continue; // hash collision: regenerate, never 500
      console.log('access create db down', msg.slice(0, 120));
      fail(503, 'temp', TEMP_MSG);
    }
  }
  if (!created) fail(503, 'temp', TEMP_MSG);
  return { ok: true, id: created.id, code: created.code, prefix: codePrefix(created.code), expiresAt, maxUses, label };
}

async function revokeCode(c: Ctx, needAdmin: (c: any) => Promise<string>) {
  await needAdmin(c);
  const { id } = await readJson<{ id?: string }>(c.req, 500).catch(() => ({ id: '' }));
  if (!id || !/^[A-Za-z0-9_-]{4,64}$/.test(id)) fail(400, 'bad_id', 'الكود مش موجود');
  let changed = 0;
  let dbDown = false;
  try {
    const r = await c.env.DB.prepare('UPDATE access_codes SET revoked=1 WHERE id=?').bind(id).run();
    changed = changesOf(r);
  } catch (e) { console.log('access revoke db down', String(e).slice(0, 120)); dbDown = true; }
  if (dbDown) fail(503, 'temp', TEMP_MSG);
  if (changed !== 1) fail(404, 'not_found', 'الكود مش موجود');
  return { ok: true };
}

export function registerAccess(on: On, d: Deps) {
  on('POST', '/api/v6/access/verify', verifyCode);
  on('GET', '/api/v6/access/session', sessionCheck);
  on('POST', '/api/v6/access/session', sessionCheck);
  on('POST', '/api/v6/access/gatekeeper', gatekeeper);
  // Guard v2: path choice + identity state.
  on('POST', '/api/v6/access/path', choosePathHandler);
  on('GET', '/api/v6/access/identity', identityHandler);
  on('POST', '/api/v6/access/identity', identityHandler);
  on('GET', '/api/v2/admin/access-codes', (c: Ctx) => listCodes(c, d.needAdmin));
  on('POST', '/api/v2/admin/access-codes', (c: Ctx) => createCode(c, d.needAdmin));
  on('POST', '/api/v2/admin/access-codes/revoke', (c: Ctx) => revokeCode(c, d.needAdmin));
}

/** Handlers exported for vitest only (registerAccess is the production entry). */
export const _testHandlers = { gatekeeper, sessionCheck, verifyCode, choosePathHandler, identityHandler };
