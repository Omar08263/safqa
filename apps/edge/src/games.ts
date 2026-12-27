// «ألعاب البوابة» — ثلاث طرق لكسب الدخول: عجلة الحارس، لغز الحارس، تحدي الحارس.
// القاعدة الذهبية: كل نتيجة تُحسم في الخادم فقط — العميل يعرض فقط ما يقرره الخادم.
// الجوائز جلسات مؤقتة حقيقية عبر آلية الرموز القائمة (30 دقيقة / يوم كامل)؛
// كود الهدية كود حقيقي لمرة واحدة ليوم واحد يُنشأ في الخادم ويُعرض مرة واحدة.
// حدود يومية: لفّة واحدة / 3 محاولات لغز / تحدٍّ واحد — بالبصمة + IP معًا.
// من يتجاوز الحد: رسالة صريحة «خلصت لفّة النهارده — جرّب بكرة».
import { hostLine, villainLine } from './guard-lines';
import { summonDemon, type DemonSummon } from './demon';
import {
  expelMode, fpValid, getAbuseStats, getFlag, listAbuse, logDemon, expelFields, restrictionOf,
  recordViolation, reviewAbuse, wheelRigged, 
} from './abuse';
import { codeHash } from './access';
import { bump, codePrefix, countOf, ipKey, newCode } from './gate';
import { POINTS_TARGET, addPoints, listIdentities, markPathUsed, pointsForGame, resolveIdentity, spendPointsForGrant, touchIdentity, type GuardPath, type Identity } from './identity';
import { riddleById, riddleMatches, riddleOfDay } from './riddles';
import { cairoDay, fail, readJson, signJwt, uid, type Env } from './util';
import { checkTurnstile, stats as tsStats, SITEKEY as TS_SITEKEY, tsMode, verifyToken } from './security/turnstile';
import { clientIp, ipBucket } from './security/guard';
import { checkActiveEnforcement, evaluateRuleViolation, makeActorKey, sentinelResponse } from './security/sentinel';
import { issueGameSessionToken, verifyGameSessionToken } from './security/sentinel-routes';

type Ctx = { env: Env; req: Request; url: URL; p: string[] };
type On = (method: string, path: string, h: (c: any) => unknown) => void;
type Deps = { needAdmin: (c: any) => Promise<string> };
const csprng = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]! / 2 ** 32; };

const TEMP_MSG = 'في مشكلة مؤقتة — جرّب تاني بعد 5 دقائق';
const WHEEL_TTL_30 = 30;
const WHEEL_TTL_DAY = 1440;
const RIDDLE_ATTEMPTS = 3;
const FAST_RIDDLE_MS = 1500;
const FAST_PRICE_MS = 2000;
const CHALLENGE_TTL_SEC = 600; // 10 minutes to answer

// ---------------- wheel ----------------
export const WHEEL_SEGMENTS = ['30min', 'lose', '30min', 'gift', 'lose', '1day', 'lose', '30min'] as const;

/** Guard v2 path gate for the games: returns the union identity when the
 * visitor chose 'games', otherwise a path error shape (HTTP 200 — the client
 * renders it, never an exception page). */
async function gamesPath(env: Env, fp: string, ik: string): Promise<{ ok: true; id: Identity } | { ok: false; code: 'path_required' | 'path_locked'; path: GuardPath | null }> {
  const id = await touchIdentity(env, fp, ik);
  if (!id.path) return { ok: false, code: 'path_required', path: null };
  if (id.path !== 'games') return { ok: false, code: 'path_locked', path: id.path };
  return { ok: true, id };
}

/** Guard v2: a game win earns points; reaching 20 spends them for a session. */
async function awardGamePoints(env: Env, fp: string, ik: string, game: 'wheel' | 'riddle' | 'price', prize: string | undefined, ttlMin: number, src: string): Promise<{ granted: boolean; token?: string; ttlMin?: number; points: number; balance: number }> {
  const pts = pointsForGame(game, prize);
  const r = await addPoints(env, fp, ik, pts, game);
  if (!r.granted) return { granted: false, points: pts, balance: r.balance };
  const token = await mintSession(env, src, ttlMin);
  await spendPointsForGrant(env, fp, ik);
  return { granted: true, token, ttlMin, points: pts, balance: 0 };
}
export type WheelPrize = '30min' | '1day' | 'gift' | 'lose';
export const WHEEL_WEIGHTS: Record<WheelPrize, number> = { '30min': 40, '1day': 10, gift: 5, lose: 45 };

/** Weighted pick (pure, injectable RNG for tests). */
export function pickWheelPrize(rnd: () => number): WheelPrize {
  const total = 40 + 10 + 5 + 45;
  const x = rnd() * total;
  if (x < 40) return '30min';
  if (x < 50) return '1day';
  if (x < 55) return 'gift';
  return 'lose';
}
/** A random segment index showing this prize (pure, injectable RNG for tests). */
export function segmentForPrize(prize: WheelPrize, rnd: () => number): number {
  const idxs = WHEEL_SEGMENTS.map((s, i) => (s === prize ? i : -1)).filter((i) => i >= 0);
  return idxs[Math.floor(rnd() * idxs.length)]!;
}
/** Target rotation (deg) that lands the pointer on segment i: 5 full spins + center. */
export function angleForSegment(i: number): number {
  return 5 * 360 + (360 - (i * 45 + 22.5)) % 360;
}

async function mintSession(env: Env, src: string, ttlMin: number): Promise<string> {
  return signJwt({ typ: 'gate', src, jti: uid('gm') }, env.JWT_SECRET, ttlMin * 60);
}

async function mintGiftCode(env: Env): Promise<{ id: string; code: string }> {
  const now = Math.floor(Date.now() / 1000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = newCode();
    const hash = await codeHash(env, code);
    const id = uid('ac');
    try {
      await env.DB.prepare('INSERT INTO access_codes (id, code_hash, prefix, label, src, expires_at, max_uses, uses, revoked, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,0,?,?)')
        .bind(id, hash, codePrefix(code), 'هدية عجلة الحارس', 'wheel-gift', now + 86400, 1, 0, now, 'wheel').run();
      return { id, code };
    } catch (e) {
      if (/UNIQUE|unique|constraint/i.test(String(e))) continue;
      throw e;
    }
  }
  throw new Error('gift mint failed');
}

type WheelBody = { fp?: string; sessionToken?: string; prize?: unknown; outcome?: unknown; segment?: unknown; force?: unknown; win?: unknown; score?: unknown; signals?: { webdriver?: boolean } };
const TAMPER_FIELDS = ['prize', 'outcome', 'segment', 'force', 'win', 'score'];

async function wheel(c: Ctx) {
  const b = await readJson<WheelBody>(c.req, 4000).catch(() => ({}) as WheelBody);
  const fp = typeof b.fp === 'string' ? b.fp : '';
  const ik = await ipKey(c.env, c.req);
  const flag = await getFlag(c.env, fp, ik);
  const day = cairoDay();
  // Tampering: the client dictating the win (fields the real UI never sends).
  const claimed = TAMPER_FIELDS.map((f) => (b as Record<string, unknown>)[f]).find((v) => v !== undefined);
  if (claimed !== undefined) {
    const ip = clientIp(c.req); const bucket = ipBucket(ip); const actor = await makeActorKey(c.env, bucket, fp);
    const sentinel = await evaluateRuleViolation(c.env, actor, bucket, 'GAME-01', `wheel_tamper:${String(claimed).slice(0, 60)}`, '/api/v6/access/wheel').catch(() => undefined);
    const f2 = await recordViolation(c.env, fp, ik, 'tamper', `wheel claim: ${String(claimed).slice(0, 80)}`);
    const demon = await summonDemon(c.env, 'wheel-tamper', ik, { n: f2?.seq_no }).catch(() => null);
    if (demon) await logDemon(c.env, fp, ik, 'wheel-tamper', demon.line, demon.live);
    // Honest refusal (2026-12-09): no fake prize, no fake celebration.
    return {
      ok: true, granted: false, segment: segmentForPrize('lose', csprng), prize: 'lose',
      line: villainLine('cheat', f2?.violations ?? 1, { n: f2?.seq_no }),
      demon: demon ?? undefined, ...(sentinel ? { sentinel } : {}), ...expelFields(f2),
    };
  }
  if (expelMode(flag) === 'restricted') {
    return { ok: true, segment: segmentForPrize('lose', csprng), prize: 'lose', line: villainLine('cooldown', flag!.violations, { n: flag!.seq_no }), ...expelFields(flag) };
  }
  // Level 1: games paused for the cooldown — said plainly, answered at once.
  if (expelMode(flag) === 'limited') {
    return { ok: true, segment: segmentForPrize('lose', csprng), prize: 'lose', line: villainLine('cooldown', flag!.violations, { n: flag!.seq_no }), ...expelFields(flag) };
  }
  // Guard v2: only the chosen 'games' path may spin (server-enforced).
  const pg = await gamesPath(c.env, fp, ik);
  if (!pg.ok) return { ok: false, code: pg.code, path: pg.path };
  await markPathUsed(c.env, fp, ik); // the first spin hardens the lock
  // Automation signal (headless): silent rigged loss, no announcement.
  const ipW = clientIp(c.req); const bucketW = ipBucket(ipW); const actorW = await makeActorKey(c.env, bucketW, fp);
  const activeW = await checkActiveEnforcement(c.env, actorW, 'games', c.req.headers.get('x-safqa-clearance')).catch(() => null);
  if (activeW) return sentinelResponse(activeW);
  if (typeof b.sessionToken === 'string' && b.sessionToken.length > 0) {
    const v = await verifyGameSessionToken(c.env, b.sessionToken, 'wheel', fp, 400);
    if (!v.ok) {
      const dec = await evaluateRuleViolation(c.env, actorW, bucketW, v.ruleId, v.reason, '/api/v6/access/wheel');
      return sentinelResponse(dec);
    }
  }
  if (b.signals?.webdriver === true) {
    await evaluateRuleViolation(c.env, actorW, bucketW, 'GAME-05', 'webdriver_on_wheel', '/api/v6/access/wheel').catch(() => undefined);
    await recordViolation(c.env, fp, ik, 'automation', 'webdriver signal on wheel').catch(() => undefined);
    return { ok: true, segment: segmentForPrize('lose', csprng), prize: 'lose', line: hostLine('wheelLose') };
  }
  // Daily limit: 1 spin/day per fingerprint AND per IP. Over the limit (or with
  // a past level-2 flag) the answer says so plainly — no secretly rigged spin.
  const nFp = await bump(c.env, `games:wheel:${day}:${fpValid(fp) ? fp : 'anon'}`, 86400).catch(() => 1);
  const nIp = await bump(c.env, `games:wheel:ip:${day}:${ik}`, 86400).catch(() => 1);
  const overLimit = nFp > 1 || nIp > 1;
  if (overLimit) return { ok: true, done: true, segment: segmentForPrize('lose', csprng), prize: 'lose', line: 'خلصت لفّة النهارده… العجلة بتتجدد بكرة 🌙 — وتقدر تجرّب اللغز أو تحدي السعر.' };
  if (wheelRigged(flag)) return { ok: true, done: true, segment: segmentForPrize('lose', csprng), prize: 'lose', line: 'العجلة مقفولة لحسابك بسبب مخالفة سابقة — تقدر تدخل بكود دعوة أو تقدّم تظلم من صفحة التقييد.' };
  const prize: WheelPrize = pickWheelPrize(csprng);
  const segment = segmentForPrize(prize, csprng);
  if (prize === 'lose') {
    const line = flag && flag.level >= 2
      ? villainLine('brokenWheel', flag.violations, { n: flag.seq_no })
      : hostLine('wheelLose');
    return { ok: true, segment, prize, line };
  }
  if (prize === 'gift') {
    try {
      const g = await mintGiftCode(c.env);
      return { ok: true, segment, prize, line: hostLine('wheelGift'), code: g.code };
    } catch {
      fail(503, 'temp', TEMP_MSG);
    }
  }
  const ttlMin = prize === '1day' ? WHEEL_TTL_DAY : WHEEL_TTL_30;
  // Guard v2: a win earns points (wheel 7, 1day 20); only reaching 20 spends
  // them for a session. A plain win shows «+7 نقاط» — no free entry per spin.
  const award = await awardGamePoints(c.env, fp, ik, 'wheel', prize, ttlMin, 'wheel');
  if (award.granted) {
    return { ok: true, segment, prize, line: hostLine(prize === '1day' ? 'wheelWinDay' : 'wheelWin30'), granted: true, token: award.token, ttlMin, points: award.points, balance: 0, target: POINTS_TARGET };
  }
  return { ok: true, segment, prize, line: hostLine(prize === '1day' ? 'wheelWinDay' : 'wheelWin30'), points: award.points, balance: award.balance, target: POINTS_TARGET };
}

// ---------------- riddle ----------------
async function riddleIssue(c: Ctx) {
  const fp = c.url.searchParams.get('fp') ?? '';
  const ik = await ipKey(c.env, c.req);
  const pg = await gamesPath(c.env, fp, ik);
  if (!pg.ok) return { ok: false, code: pg.code, path: pg.path };
  await markPathUsed(c.env, fp, ik);
  const day = cairoDay();
  const r = riddleOfDay(day);
  const used = await countOf(c.env, `games:riddle:${day}:${fpValid(fp) ? fp : 'anon'}`).catch(() => 0);
  // Server-side issue record (unforgeable issuedAt for the fast-guess check).
  const now = Math.floor(Date.now() / 1000);
  try {
    await c.env.DB.prepare("INSERT OR REPLACE INTO game_challenges (id, fp_hash, game, payload, expires_at, created_at) VALUES (?,?,?,?,?,?)")
      .bind(`riddle:${day}:${fpValid(fp) ? fp : 'anon'}`, fpValid(fp) ? fp : 'anon', 'riddle', JSON.stringify({ riddleId: r.id, issuedAt: Date.now() }), now + 86400, now).run();
  } catch { /* best effort */ }
  return { ok: true, id: r.id, q: r.q, day, attemptsLeft: Math.max(0, RIDDLE_ATTEMPTS - used), points: pg.id.points, target: POINTS_TARGET };
}

async function riddleAnswer(c: Ctx) {
  const b = await readJson<{ fp?: string; id?: string; answer?: string; signals?: { webdriver?: boolean } }>(c.req, 4000).catch(() => ({ fp: '', id: '', answer: '' }));
  const fp = typeof b.fp === 'string' ? b.fp : '';
  const ik = await ipKey(c.env, c.req);
  const flag = await getFlag(c.env, fp, ik);
  if (expelMode(flag) === 'restricted') {
    return { ok: true, correct: false, blocked: true, attemptsLeft: 0, line: villainLine('cooldown', flag!.violations, { n: flag!.seq_no }), ...expelFields(flag) };
  }
  // Level 1: games paused for the cooldown — said plainly, answered at once.
  if (expelMode(flag) === 'limited') {
    return { ok: true, correct: false, attemptsLeft: 0, line: villainLine('cooldown', flag!.violations, { n: flag!.seq_no }), ...expelFields(flag) };
  }
  const pg = await gamesPath(c.env, fp, ik);
  if (!pg.ok) return { ok: false, code: pg.code, path: pg.path };
  await markPathUsed(c.env, fp, ik);
  const day = cairoDay();
  const r = riddleById(typeof b.id === 'string' ? b.id : '') ?? riddleOfDay(day);
  const today = riddleOfDay(day);
  if (r.id !== today.id) fail(400, 'bad_riddle', 'اللغز ده مش لغز النهارده');
  // Fast-guess (automation): answered before any human could read the riddle.
  let issuedAt = 0;
  try {
    const row = await c.env.DB.prepare('SELECT payload FROM game_challenges WHERE id=?').bind(`riddle:${day}:${fpValid(fp) ? fp : 'anon'}`).first<{ payload: string }>();
    if (row) issuedAt = Number(JSON.parse(row.payload).issuedAt ?? 0);
  } catch { /* ignore */ }
  const fast = issuedAt > 0 && Date.now() - issuedAt < FAST_RIDDLE_MS;
  const webdriver = b.signals?.webdriver === true;
  if (fast || webdriver) {
    const f2 = await recordViolation(c.env, fp, ik, fast ? 'speed' : 'automation', fast ? 'riddle answer <1.5s after issue' : 'webdriver signal on riddle');
    let demon: DemonSummon | null = null;
    let failCount = 1;
    if (fast) {
      failCount = await bump(c.env, `games:riddle:fast:${day}:${fpValid(fp) ? fp : 'anon'}`, 86400).catch(() => 1);
      demon = await summonDemon(c.env, 'riddle-fast', ik, { n: f2?.seq_no, c: failCount }).catch(() => null);
      if (demon) await logDemon(c.env, fp, ik, 'riddle-fast', demon.line, demon.live);
    }
    return { ok: true, correct: false, attemptsLeft: Math.max(0, RIDDLE_ATTEMPTS - (await countOf(c.env, `games:riddle:${day}:${fpValid(fp) ? fp : 'anon'}`).catch(() => 0))), line: villainLine('riddleFast', failCount, { c: failCount }), demon: demon ?? undefined };
  }
  const nFp = await bump(c.env, `games:riddle:${day}:${fpValid(fp) ? fp : 'anon'}`, 86400).catch(() => 1);
  const nIp = await bump(c.env, `games:riddle:ip:${day}:${ik}`, 86400).catch(() => 1);
  const used = Math.max(nFp, nIp);
  if (used > RIDDLE_ATTEMPTS) {
    return { ok: true, correct: false, done: true, attemptsLeft: 0, line: 'خلصت محاولات اللغز النهارده… جرّب بكرة مع لغز جديد 🌙' };
  }
  const attemptsLeft = Math.max(0, RIDDLE_ATTEMPTS - used);
  if (riddleMatches(r, typeof b.answer === 'string' ? b.answer : '')) {
    // Guard v2: one riddle win per day — 3 attempts must not farm 7×3 points.
    const winKey = `games:riddle:win:${day}:${fpValid(fp) ? fp : 'anon'}`;
    const alreadyWon = await countOf(c.env, winKey).catch(() => 0);
    if (alreadyWon > 0) {
      const bal = (await resolveIdentity(c.env, fp, ik)).points;
      return { ok: true, correct: true, attemptsLeft, line: 'إجابة صحيحة — بس كسبت نقاط اللغز النهارده خلاص 🌙', alreadyWon: true, points: 0, balance: bal, target: POINTS_TARGET };
    }
    await bump(c.env, winKey, 86400).catch(() => undefined);
    // Guard v2: a correct riddle earns 7 points; only 20 spends for a session.
    const award = await awardGamePoints(c.env, fp, ik, 'riddle', undefined, WHEEL_TTL_30, 'riddle');
    if (award.granted) {
      return { ok: true, correct: true, attemptsLeft, line: hostLine('riddleRight'), granted: true, token: award.token, ttlMin: WHEEL_TTL_30, points: award.points, balance: 0, target: POINTS_TARGET };
    }
    return { ok: true, correct: true, attemptsLeft, line: hostLine('riddleRight'), points: award.points, balance: award.balance, target: POINTS_TARGET };
  }
  return { ok: true, correct: false, attemptsLeft, line: hostLine('riddleWrong') };
}

import { isTursoPrimary } from './infra/tursodb';

// ---------------- price challenge ----------------
interface PriceProduct { id: string; title: string; image: string | null; amazon: number | null; noon: number | null; lowest: number; cheapest: 'amazon-eg' | 'noon' | null }

async function pickPriceProduct(env: Env): Promise<PriceProduct | null> {
  if (!isTursoPrimary(env)) {
    try {
      const res = await env.DB.prepare(
        'SELECT id, title, title_ar, image, store, price, offers FROM catalog WHERE in_stock = 1 AND price > 0 AND price < 1000000 ORDER BY heat DESC LIMIT 200',
      ).all<{ id: string; title: string; title_ar: string | null; image: string | null; store: string; price: number; offers: string }>();
      const rows = res.results ?? [];
      if (!rows.length) return null;
      const cands: PriceProduct[] = [];
      for (const r of rows) {
        let amazon: number | null = r.store === 'amazon-eg' ? Number(r.price) : null;
        let noon: number | null = r.store === 'noon' ? Number(r.price) : null;
        try {
          const parsed = JSON.parse(r.offers || '[]') as { s?: string; p?: number; k?: number }[];
          for (const o of parsed) {
            if (!o.k || !o.p || o.p <= 0 || o.p >= 1_000_000) continue;
            if (o.s === 'amazon-eg' && (amazon == null || o.p < amazon)) amazon = Number(o.p);
            if (o.s === 'noon' && (noon == null || o.p < noon)) noon = Number(o.p);
          }
        } catch { /* ignore malformed offers */ }
        const lowest = Number(r.price);
        if (!lowest || lowest >= 1_000_000) continue;
        const cheapest: 'amazon-eg' | 'noon' | null =
          amazon != null && noon != null
            ? (amazon < noon ? 'amazon-eg' : 'noon')
            : (amazon != null ? 'amazon-eg' : noon != null ? 'noon' : null);
        cands.push({ id: r.id, title: r.title_ar || r.title, image: r.image, amazon, noon, lowest, cheapest });
      }
      if (!cands.length) return null;
      const both = cands.filter((p) => p.amazon != null && p.noon != null && Math.abs(p.amazon - p.noon) / Math.min(p.amazon, p.noon) > 0.03);
      const pool = both.length ? both : cands;
      return pool[Math.floor(csprng() * pool.length)]!;
    } catch {
      return null;
    }
  }
  let rows: { id: string; title: string; title_ar: string | null; image: string | null; store: string; price: number }[] = [];
  try {
    rows = (await env.DB.prepare(
      "SELECT p.id, p.title, p.title_ar, p.image, o.store, o.price FROM products p JOIN offers o ON o.product_id = p.id WHERE o.store IN ('amazon-eg','noon') AND o.in_stock = 1 AND o.price > 0 AND o.price < 1000000 ORDER BY RANDOM() LIMIT 80",
    ).all<{ id: string; title: string; title_ar: string | null; image: string | null; store: string; price: number }>().catch(() => ({ results: [] as never[] }))).results ?? [];
  } catch {
    return null;
  }
  const byId = new Map<string, PriceProduct & { titleAr: string | null }>();
  for (const r of rows) {
    let p = byId.get(r.id);
    if (!p) {
      p = { id: r.id, title: r.title_ar || r.title, titleAr: r.title_ar, image: r.image, amazon: null, noon: null, lowest: 0, cheapest: null };
      byId.set(r.id, p);
    }
    if (r.store === 'amazon-eg') p.amazon = Number(r.price);
    if (r.store === 'noon') p.noon = Number(r.price);
  }
  const cands = [...byId.values()];
  const both = cands.filter((p) => p.amazon != null && p.noon != null && Math.abs(p.amazon - p.noon) / Math.min(p.amazon, p.noon) > 0.03);
  const pool = both.length ? both : cands.filter((p) => p.amazon != null || p.noon != null);
  if (!pool.length) return null;
  const p = pool[Math.floor(csprng() * pool.length)]!;
  const prices = [p.amazon, p.noon].filter((x): x is number => x != null);
  p.lowest = Math.min(...prices);
  p.cheapest = p.amazon != null && p.amazon === p.lowest ? 'amazon-eg' : p.noon != null && p.noon === p.lowest ? 'noon' : null;
  return p;
}

async function priceIssue(c: Ctx) {
  const fp = c.url.searchParams.get('fp') ?? '';
  const ik = await ipKey(c.env, c.req);
  const pg = await gamesPath(c.env, fp, ik);
  if (!pg.ok) return { ok: false, code: pg.code, path: pg.path };
  await markPathUsed(c.env, fp, ik);
  const day = cairoDay();
  const used = await countOf(c.env, `games:price:${day}:${fpValid(fp) ? fp : 'anon'}`).catch(() => 0);
  if (used >= 1) return { ok: true, done: true, line: 'خلصت تحدي السعر النهارده… جرّب بكرة 🌙', points: pg.id.points, target: POINTS_TARGET };
  const p = await pickPriceProduct(c.env);
  if (!p) fail(503, 'temp', 'التحدي مش متاح دلوقتي — جرّب تاني بعد شوية');
  const mode: 'price' | 'store' = p.amazon != null && p.noon != null && csprng() < 0.5 ? 'store' : 'price';
  const id = uid('pc');
  const now = Math.floor(Date.now() / 1000);
  try {
    await c.env.DB.prepare('INSERT INTO game_challenges (id, fp_hash, game, payload, expires_at, created_at) VALUES (?,?,?,?,?,?)')
      .bind(id, fpValid(fp) ? fp : 'anon', 'price', JSON.stringify({ productId: p.id, lowest: p.lowest, cheapest: p.cheapest, mode, amazon: p.amazon, noon: p.noon, issuedAt: Date.now() }), now + CHALLENGE_TTL_SEC, now).run();
  } catch {
    fail(503, 'temp', TEMP_MSG);
  }
  return { ok: true, challengeId: id, mode, product: { id: p.id, title: p.title, image: p.image, stores: ['amazon-eg', 'noon'] }, issuedAt: Date.now(), points: pg.id.points, target: POINTS_TARGET };
}

async function priceGuess(c: Ctx) {
  const b = await readJson<{ fp?: string; challengeId?: string; guessPrice?: number; guessStore?: string; signals?: { webdriver?: boolean } }>(c.req, 4000).catch(() => ({ fp: '', challengeId: '' }));
  const fp = typeof b.fp === 'string' ? b.fp : '';
  const ik = await ipKey(c.env, c.req);
  const flag = await getFlag(c.env, fp, ik);
  if (expelMode(flag) === 'restricted') {
    return { ok: true, correct: false, blocked: true, line: villainLine('cooldown', flag!.violations, { n: flag!.seq_no }), ...expelFields(flag) };
  }
  // Level 1: games paused for the cooldown — said plainly, answered at once.
  if (expelMode(flag) === 'limited') {
    return { ok: true, correct: false, line: villainLine('cooldown', flag!.violations, { n: flag!.seq_no }), ...expelFields(flag) };
  }
  const pg = await gamesPath(c.env, fp, ik);
  if (!pg.ok) return { ok: false, code: pg.code, path: pg.path };
  await markPathUsed(c.env, fp, ik);
  const id = typeof b.challengeId === 'string' ? b.challengeId : '';
  let ch: { payload: string; expires_at: number; created_at: number } | null = null;
  try {
    ch = await c.env.DB.prepare('SELECT payload, expires_at, created_at FROM game_challenges WHERE id=? AND game=? AND fp_hash=?').bind(id, 'price', fpValid(fp) ? fp : 'anon').first<{ payload: string; expires_at: number; created_at: number }>();
    if (ch) await c.env.DB.prepare('DELETE FROM game_challenges WHERE id=? AND fp_hash=?').bind(id, fpValid(fp) ? fp : 'anon').run();
  } catch { /* ignore */ }
  if (!ch) fail(400, 'bad_challenge', 'التحدي ده مش موجود — اطلب تحدي جديد');
  const nowSec = Math.floor(Date.now() / 1000);
  if (ch.expires_at <= nowSec) fail(400, 'expired', 'انتهى وقت التحدي — اطلب تحدي جديد');
  let payload: { lowest: number; cheapest: string | null; mode: string; issuedAt: number };
  try { payload = JSON.parse(ch.payload) as { lowest: number; cheapest: string | null; mode: string; issuedAt: number }; }
  catch { fail(400, 'bad_challenge', 'التحدي ده باظ — اطلب تحدي جديد'); }
  // Instant answer (automation / external search): answered before any human could read.
  const instant = Date.now() - Number(payload.issuedAt ?? 0) < FAST_PRICE_MS;
  if (instant || b.signals?.webdriver === true) {
    const f2 = await recordViolation(c.env, fp, ik, instant ? 'speed' : 'automation', instant ? 'price guess <2s after issue' : 'webdriver signal on price');
    let demon: DemonSummon | null = null;
    if (instant) {
      demon = await summonDemon(c.env, 'price-instant', ik, { n: f2?.seq_no }).catch(() => null);
      if (demon) await logDemon(c.env, fp, ik, 'price-instant', demon.line, demon.live);
    }
    return { ok: true, correct: false, line: villainLine('priceInstant', f2?.violations ?? 1, { n: f2?.seq_no }), lowest: payload.lowest, cheapest: payload.cheapest, demon: demon ?? undefined };
  }
  const day = cairoDay();
  const nFp = await bump(c.env, `games:price:${day}:${fpValid(fp) ? fp : 'anon'}`, 86400).catch(() => 1);
  const nIp = await bump(c.env, `games:price:ip:${day}:${ik}`, 86400).catch(() => 1);
  if (Math.max(nFp, nIp) > 1) {
    return { ok: true, correct: false, done: true, line: 'خلصت تحدي السعر النهارده… جرّب بكرة 🌙', lowest: payload.lowest, cheapest: payload.cheapest };
  }
  let correct = false;
  let exact = false;
  if (payload.mode === 'store') {
    correct = typeof b.guessStore === 'string' && b.guessStore === payload.cheapest;
  } else {
    const g = Number(b.guessPrice);
    if (Number.isFinite(g) && g > 0) {
      const diff = Math.abs(g - payload.lowest) / payload.lowest;
      correct = diff <= 0.18;
      exact = diff <= 0.02;
    }
  }
  if (correct) {
    // Guard v2: a correct price guess earns 6 points; only 20 spends for a session.
    const award = await awardGamePoints(c.env, fp, ik, 'price', undefined, WHEEL_TTL_30, 'price');
    if (award.granted) {
      return { ok: true, correct: true, line: hostLine(exact ? 'priceWinExact' : 'priceWin'), granted: true, token: award.token, ttlMin: WHEEL_TTL_30, lowest: payload.lowest, cheapest: payload.cheapest, points: award.points, balance: 0, target: POINTS_TARGET };
    }
    return { ok: true, correct: true, line: hostLine(exact ? 'priceWinExact' : 'priceWin'), lowest: payload.lowest, cheapest: payload.cheapest, points: award.points, balance: award.balance, target: POINTS_TARGET };
  }
  return { ok: true, correct: false, line: hostLine('priceLose'), lowest: payload.lowest, cheapest: payload.cheapest };
}

// ---------------- honeypots (traps: visible in code, never used by the real UI) ----------------
async function honeypot(c: Ctx, what: string) {
  const b = await readJson<{ fp?: string; prize?: unknown }>(c.req, 4000).catch(() => ({} as { fp?: string; prize?: unknown }));
  const fp = typeof b.fp === 'string' ? b.fp : (c.url.searchParams.get('fp') ?? '');
  const ik = await ipKey(c.env, c.req);
  const ipH = clientIp(c.req); const bucketH = ipBucket(ipH); const actorH = await makeActorKey(c.env, bucketH, fp);
  const sentinelH = await evaluateRuleViolation(c.env, actorH, bucketH, 'GAME-06', `honeypot:${what}`, `/api/v6/access/${what}`).catch(() => undefined);
  const f2 = await recordViolation(c.env, fp, ik, 'honeypot', `${what}: ${JSON.stringify(b).slice(0, 120)}`);
  const demon = await summonDemon(c.env, 'honeypot', ik, { n: f2?.seq_no }).catch(() => null);
  if (demon) await logDemon(c.env, fp, ik, 'honeypot', demon.line, demon.live);
  // Honest refusal: the endpoint is not for visitors (no fake prize).
  return { ok: false, granted: false, code: 'not_for_visitors', note: demon?.line ?? villainLine('honeypot', f2?.violations ?? 1, { n: f2?.seq_no }), demon: demon ?? undefined, ...(sentinelH ? { sentinel: sentinelH } : {}), ...expelFields(f2) };
}

// ---------------- notebook / appeal / stats / admin ----------------
async function notebook(c: Ctx) {
  const b = await readJson<{ fp?: string }>(c.req, 2000).catch(() => ({} as { fp?: string }));
  const fp = typeof b.fp === 'string' ? b.fp : '';
  const ik = await ipKey(c.env, c.req);
  const id = await touchIdentity(c.env, fp, ik);
  const ident = { points: id.points, target: POINTS_TARGET, path: id.path };
  const flag = await getFlag(c.env, fp, ik);
  if (!flag) return { ok: true, flagged: false, ...ident };
  const expel = expelFields(flag);
  // The reveal: after a fake win, or a ban — the demon welcomes them back by number.
  if (flag.fake_win === 1 || flag.level >= 3) {
    const demon = await summonDemon(c.env, 'return-banned', ik, { n: flag.seq_no }).catch(() => null);
    if (demon) await logDemon(c.env, fp, ik, 'return-banned', demon.line, demon.live);
    return { ok: true, flagged: true, seqNo: flag.seq_no, level: flag.level, line: demon?.line ?? villainLine('returnBanned', flag.violations, { n: flag.seq_no }), demon: demon ?? undefined, ...expel, ...ident };
  }
  const { line, seqNo, level } = { line: villainLine('returnBanned', flag.violations, { n: flag.seq_no }), seqNo: flag.seq_no, level: flag.level };
  return { ok: true, flagged: true, seqNo, level, line, ...expel, ...ident };
}

async function appeal(c: Ctx) {
  const b = await readJson<{ fp?: string; message?: string; cf?: string }>(c.req, 4000).catch(() => ({} as { fp?: string; message?: string; cf?: string }));
  const fp = typeof b.fp === 'string' ? b.fp : '';
  if (!fpValid(fp)) fail(400, 'bad_fp', 'بصمة غير صالحة');
  await checkTurnstile(c.env, c.req, 'appeal', b.cf, fail);
  const day = cairoDay();
  const n = await bump(c.env, `appeal:${day}:${fp}`, 86400).catch(() => 1);
  if (n > 1) return { ok: true }; // silent: repeated appeals look accepted
  const msg = typeof b.message === 'string' ? b.message.trim().slice(0, 500) : '';
  try {
    await c.env.DB.prepare("INSERT INTO appeals (id, fp_hash, message, status, created_at) VALUES (?,?,?,?,?)")
      .bind(uid('ap'), fp, msg, 'pending', Math.floor(Date.now() / 1000)).run();
  } catch {
    fail(503, 'temp', TEMP_MSG);
  }
  return { ok: true };
}

async function abuseStats(c: Ctx) {
  return { ok: true, ...(await getAbuseStats(c.env)) };
}

async function adminAbuseList(c: Ctx, needAdmin: (c: any) => Promise<string>) {
  await needAdmin(c);
  const base = await listAbuse(c.env);
  const guard = await listIdentities(c.env);
  return { ok: true, ...base, identities: guard.identities, ledger: guard.ledger, stats: await getAbuseStats(c.env) };
}

async function adminAbuseReview(c: Ctx, needAdmin: (c: any) => Promise<string>) {
  await needAdmin(c);
  const b = await readJson<{ fp?: string; ip?: string; action?: string }>(c.req, 2000).catch(() => ({} as { fp?: string; ip?: string; action?: string }));
  return reviewAbuse(c.env, typeof b.fp === 'string' ? b.fp : '', typeof b.action === 'string' ? b.action : '', typeof b.ip === 'string' ? b.ip : '');
}

// ---------------- honest restriction page + appeal ----------------
// GET /api/v6/access/expel?fp=…  (2026-12-09: replaces the redirect trap).
// A flagged visitor gets ONE plain, styled Arabic page: access is restricted,
// the general reason, when it ends, and the appeal form. Not flagged → back to
// the site. ?appeal=1 opens the same page with the appeal form focused.
const escHtml = (v: string) => v.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);

export function fmtCairo(ms: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(ms)) + ' (بتوقيت القاهرة)';
  } catch {
    return new Date(ms).toISOString();
  }
}

export function restrictionPageHtml(opts: { fp: string; restriction: { level: number; until: number | null; reason: string } | null; focusAppeal: boolean; site: string; turnstile?: string }): string {
  const r = opts.restriction;
  const title = r ? (r.level >= 2 ? 'الدخول لصفقة مقيّد مؤقتًا' : 'الألعاب والحارس متوقفين مؤقتًا') : 'تقديم تظلم';
  const until = r ? (r.until ? `ينتهي التقييد تلقائيًا: <b>${escHtml(fmtCairo(r.until))}</b>` : 'التقييد ده مستمر لحد ما فريق صفقة يراجع حالتك — قدّم تظلم تحت.') : '';
  const reason = r ? `<p class="why"><span>السبب العام:</span> ${escHtml(r.reason)}</p>` : '';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escHtml(title)} — صفقة</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fff8f1;color:#2a1d12;font-family:"Readex Pro","Cairo",system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;padding:16px}
@media (prefers-color-scheme:dark){body{background:#17110c;color:#f6eadf}.card{background:#221911!important;border-color:#3a2a1c!important}textarea{background:#17110c!important;color:#f6eadf!important;border-color:#3a2a1c!important}.muted{color:#c9b5a3!important}}
.card{width:100%;max-width:520px;background:#fff;border:1px solid #f0dcc8;border-radius:20px;padding:28px 22px;box-shadow:0 10px 40px rgba(120,60,10,.08)}
.icon{width:56px;height:56px;border-radius:16px;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#ff8a3d,#e8590c);color:#fff;font-size:28px;margin-bottom:14px}
h1{font-size:22px;margin:0 0 10px;line-height:1.5}p{line-height:1.8;margin:8px 0}.why span{font-weight:700}.muted{color:#7a6552;font-size:14px}
textarea{width:100%;border:1px solid #f0dcc8;border-radius:12px;padding:10px;font:inherit;min-height:110px;resize:vertical}
button,.btn{display:inline-block;border:0;border-radius:12px;padding:12px 18px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}
button{background:linear-gradient(135deg,#ff8a3d,#e8590c);color:#fff;width:100%;margin-top:10px}.btn{background:transparent;color:#e8590c;padding:10px 0}
.ok{display:none;background:#e9f9ee;color:#14532d;border-radius:12px;padding:12px;margin-top:12px}
</style></head><body><main class="card" role="main">
<div class="icon" aria-hidden="true">⛔</div>
<h1>${escHtml(title)}</h1>
${r ? `<p>نظام الحماية في صفقة لاحظ نشاط من الجهاز أو الشبكة دي مخالف لقواعد البوابة، فاتقيّد الدخول مؤقتًا. ده مش عطل في الموقع.</p>${reason}<p>${until}</p>` : '<p>لو شايف إن في تقييد اتطبق عليك بالغلط، اكتب لنا وهنراجعه.</p>'}
<p class="muted">لو إنت مش السبب (مثلاً بتستخدم نفس شبكة موبايل مع ناس تانية)، ابعت تظلم وهنراجعه بنفسنا.</p>
<form id="f"><label for="m"><b>قدّم تظلم — أنا مش روبوت</b></label><textarea id="m" maxlength="500" placeholder="اكتب باختصار إيه اللي حصل…"${opts.focusAppeal ? ' autofocus' : ''}></textarea>${opts.turnstile ? `<div class="cf-turnstile" data-sitekey="${escHtml(opts.turnstile)}" data-action="appeal" data-language="ar" data-size="flexible" data-theme="auto" style="margin-top:12px;min-height:68px;width:100%;display:block"></div>` : ''}<button type="submit">ابعت التظلم</button></form>
<p class="ok" id="ok">✅ اتبعت التظلم — هنراجعه في أقرب وقت.</p>
<p><a class="btn" href="${escHtml(opts.site)}/privacy">إزاي بنحمي بياناتك؟ (سياسة الخصوصية)</a></p>
</main>${opts.turnstile ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' : ''}<script>document.getElementById('f').addEventListener('submit',async(e)=>{e.preventDefault();try{const r=await fetch('/api/v6/access/appeal',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fp:${JSON.stringify(opts.fp)},cf:(document.querySelector('[name="cf-turnstile-response"]')||{}).value||'',message:document.getElementById('m').value})});if(r.ok){document.getElementById('f').style.display='none';document.getElementById('ok').style.display='block';}else{alert('حصلت مشكلة — جرّب تاني بعد شوية');}}catch(_){alert('حصلت مشكلة في الاتصال — جرّب تاني');}});</script></body></html>`;
}

async function expelChain(c: Ctx) {
  const fp = c.url.searchParams.get('fp') ?? '';
  const ik = await ipKey(c.env, c.req);
  const site = c.env.SITE_URL ?? 'https://safqaeg.pages.dev';
  const focusAppeal = c.url.searchParams.get('appeal') === '1';
  const flag = await getFlag(c.env, fp, ik).catch(() => null);
  const restriction = restrictionOf(flag);
  if (!restriction && !focusAppeal) {
    return new Response(null, { status: 302, headers: { location: site, 'cache-control': 'no-store' } });
  }
  const html = restrictionPageHtml({ fp: fpValid(fp) ? fp : '', restriction, focusAppeal, site, turnstile: tsMode(c.env) === 'off' ? '' : TS_SITEKEY });
  return new Response(html, { status: restriction && restriction.level >= 2 ? 403 : 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

// POST /api/v6/access/darkroom — retired 2026-12-09 (no fake catalog anymore).
async function darkroomGone(_c: Ctx) {
  fail(410, 'gone', 'الخدمة دي اتلغت');
}

export function registerGames(on: On, d: Deps) {
  on('GET', '/api/v6/access/wheel/session', async (c: Ctx) => {
    const fp = c.url.searchParams.get('fp') ?? '';
    const s = await issueGameSessionToken(c.env, 'wheel', fp);
    return { ok: true, sessionToken: s.token, issuedAt: s.issuedAt };
  });
  on('POST', '/api/v6/access/wheel', wheel);
  on('GET', '/api/v6/access/riddle', riddleIssue);
  on('POST', '/api/v6/access/riddle', riddleAnswer);
  on('GET', '/api/v6/access/price-challenge', priceIssue);
  on('POST', '/api/v6/access/price-challenge', priceGuess);
  // Honeypots — traps visible in code; the real UI never calls them.
  on('POST', '/api/v6/access/wheel/claim', (c: Ctx) => honeypot(c, 'wheel/claim'));
  on('POST', '/api/v6/access/wheel/win', (c: Ctx) => honeypot(c, 'wheel/win'));
  on('GET', '/api/v6/access/codes/list', (c: Ctx) => honeypot(c, 'codes/list'));
  on('POST', '/api/v6/access/notebook', notebook);
  on('POST', '/api/v6/access/appeal', appeal);
  on('GET', '/api/v6/access/abuse-stats', abuseStats);
  on('GET', '/api/v6/access/expel', expelChain);
  on('POST', '/api/v6/access/darkroom', darkroomGone);
  on('GET', '/api/v2/admin/abuse', (c: Ctx) => adminAbuseList(c, d.needAdmin));
  // Side-effect-free probe: lets the owner (and QA) confirm a real widget token verifies, without filing an appeal.
  on('POST', '/api/v2/turnstile/verify', async (c: Ctx) => {
    const b = await readJson<{ cf?: string; action?: string }>(c.req, 4000).catch(() => ({} as { cf?: string; action?: string }));
    const action = b.action === 'gate' || b.action === 'appeal' ? b.action : undefined;
    const r = await verifyToken(c.env.TURNSTILE_SECRET, typeof b.cf === 'string' ? b.cf : '', c.req.headers.get('cf-connecting-ip'), action);
    return { ok: r.outcome === 'ok', outcome: r.outcome, codes: r.codes, mode: tsMode(c.env) };
  });
  on('GET', '/api/v2/admin/turnstile', async (c: Ctx) => { await d.needAdmin(c); return { ok: true, mode: tsMode(c.env), counts: await tsStats(c.env) }; });
  on('POST', '/api/v2/admin/abuse/review', (c: Ctx) => adminAbuseReview(c, d.needAdmin));
}

/** Handlers exported for vitest only (registerGames is the production entry). */
export const _testHandlers = {
  wheel, riddleIssue, riddleAnswer, priceIssue, priceGuess, honeypot, notebook,
  appeal, abuseStats, expelChain, darkroomGone, adminAbuseList, adminAbuseReview,
};
