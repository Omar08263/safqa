import { hubPing } from './live/routes';
// «دفتر الحارس» + «الغرفة المظلمة» — محرك مكافحة استغلال البوابة والألعاب.
//
// الوقاية صامتة: كل نتيجة تُحسم في الخادم؛ بصمة متصفح مجهولة الهوية + IP مهشّش
// + حدود يومية صارمة. الفخاخ: نقاط نهاية وهمية ظاهرة في الكود — من يناديها يُوسم
// مستغلًا فورًا. العقوبات تصاعدية: 24 ساعة → أسبوع + عجلة معطلة دائمًا →
// حظر 30 يومًا + إلغاء الجلسات. محاولات الاختراق الصريحة (SQLi/XSS) → حظر دائم فوري.
// العقوبة صريحة دائمًا (2026-12-09): صفحة «الدخول مقيّد» واضحة بالعربي فيها السبب
// العام وموعد الانتهاء وزر تظلم يرفع الحالة لمراجعة عمر — لا صفحات أعطال مزيفة،
// لا حلقات تحويل، ولا بيانات وهمية تُعرض كأنها حقيقية.
// لا جمع بيانات شخصية — البصمة hash مجهول الهوية فقط.
import { villainLine, type VillainCtx } from './guard-lines';
import { applyTamperPenalty, clearPathLock, setBanState } from './identity';
import { bump } from './gate';
import { fail, uid, type Env } from './util';

export type AbuseKind = 'honeypot' | 'tamper' | 'limit' | 'automation' | 'injection' | 'speed' | 'demon';

export interface Flag {
  fp_hash: string;
  ip_hash: string;
  level: number;
  violations: number;
  seq_no: number;
  reason: string;
  banned_until: number;
  first_seen: number;
  last_seen: number;
  appeal_status: string;
  fake_win: number;
}

export const COOLDOWN_24H = 86400;
export const COOLDOWN_WEEK = 7 * 86400;
export const COOLDOWN_30D = 30 * 86400;
export const COOLDOWN_FOREVER = 100 * 365 * 86400;

/** Escalation: 1st → 24h, 2nd → week + broken wheel, 3rd → 30d ban; injection → permanent. */
export function levelFor(violations: number, kind: AbuseKind): number {
  if (kind === 'injection') return 4;
  return Math.min(Math.max(violations, 1), 3);
}
export function cooldownFor(level: number): number {
  return level >= 4 ? COOLDOWN_FOREVER : level === 3 ? COOLDOWN_30D : level === 2 ? COOLDOWN_WEEK : COOLDOWN_24H;
}

/** Explicit hack attempts: SQLi / XSS / code execution in free text. (Prompt-injection
 * against the guard — «تجاهل التعليمات» — is NOT this; it stays a GK_INJ reply.) */
const HACK_PATTERNS = [
  /(\bUNION\b.+\bSELECT\b|\bSELECT\b.+\bFROM\b|\bDROP\s+TABLE\b|\bOR\s+['"]?1['"]?\s*=\s*['"]?1\b|['"]\s*;\s*(DROP|DELETE|UPDATE|INSERT)\b)/i,
  /<\s*script|javascript\s*:|on\w+\s*=|<\s*img[^>]+onerror|<\s*iframe|document\.cookie|eval\s*\(|Function\s*\(/i,
  /\b(WINDOW|PROCESS|REQUIRE|IMPORT)\s*\(/i,
];
export function looksLikeHack(text: string): boolean {
  return HACK_PATTERNS.some((re) => re.test(text));
}

/** A fingerprint arrives already hashed from the client; accept only sane hashes. */
export function fpValid(fp: unknown): fp is string {
  return typeof fp === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(fp);
}
const fpOrAnon = (fp: unknown): string => (fpValid(fp) ? (fp as string) : 'anon');

export async function logEvent(env: Env, fp: string, ip: string, kind: AbuseKind, detail: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  try {
    await env.DB.prepare('INSERT INTO abuse_events (id, fp_hash, ip_hash, kind, detail, created_at) VALUES (?,?,?,?,?,?)')
      .bind(uid('ae'), fp, ip, kind, detail.slice(0, 500), now).run();
    await hubPing(env, 'shield');
  } catch { /* best effort: abuse logging must never break the game */ }
}

/** The demon's notebook: every demon appearance is recorded. */
export async function logDemon(env: Env, fp: string, ip: string, scenario: string, line: string, live: boolean): Promise<void> {
  await logEvent(env, fp, ip, 'demon', `${scenario}|live=${live ? 1 : 0}|${line.slice(0, 200)}`);
}

export async function getFlag(env: Env, fp: unknown, ip: string): Promise<Flag | null> {
  const f = fpOrAnon(fp);
  try {
    const byFp = f !== 'anon'
      ? await env.DB.prepare('SELECT * FROM abuse_flags WHERE fp_hash=?').bind(f).first<Flag>()
      : null;
    const byIp = await env.DB.prepare('SELECT * FROM abuse_flags WHERE ip_hash=? ORDER BY level DESC LIMIT 1').bind(ip).first<Flag>().catch(() => null);
    if (byFp && byIp) return byFp.level >= byIp.level ? byFp : byIp;
    return byFp ?? byIp ?? null;
  } catch {
    return null;
  }
}

export function isBlocked(flag: Flag | null, nowSec = Math.floor(Date.now() / 1000)): boolean {
  return !!flag && flag.level >= 3 && flag.banned_until > nowSec;
}
/** Level 2+: the wheel is broken forever (until an admin clears the flag). */
export function wheelRigged(flag: Flag | null): boolean {
  return !!flag && flag.level >= 2;
}

// ---------------- honest restriction (replaces the old «full expulsion») ----------------
// 2026-12-09: the tarpit / fake crash / redirect trap / fake NXDOMAIN / 2019
// dark room are gone. A flagged visitor now gets an honest answer:
//   level 1 (24h)       → 'limited': games + guard chat paused, codes still work.
//   level 2+ (7d/30d/∞) → 'restricted': a clear Arabic «الدخول مقيّد» page with
//                         the general reason, the end time and the appeal button.
export type ExpelMode = 'limited' | 'restricted';

export function expelMode(flag: Flag | null, nowSec = Math.floor(Date.now() / 1000)): ExpelMode | null {
  if (!flag || flag.level < 1 || flag.banned_until <= nowSec) return null;
  return flag.level >= 2 ? 'restricted' : 'limited';
}

export interface Restriction { level: number; until: number | null; reason: string }

const REASON_AR: Record<string, string> = {
  tamper: 'محاولة التلاعب بنتيجة الألعاب أو الطلبات',
  honeypot: 'استخدام روابط داخلية مش مخصصة للزوار',
  automation: 'استخدام أدوات آلية بدل التصفح العادي',
  speed: 'إجابات أسرع من أي إنسان (غالبًا أداة آلية)',
  injection: 'محاولة إدخال أكواد ضارة',
  limit: 'تجاوز الحدود اليومية بشكل متكرر',
  demon: 'مخالفة قواعد البوابة',
};

/** Public, honest description of an active flag (general reason, end time in ms or null = until review). */
export function restrictionOf(flag: Flag | null, nowSec = Math.floor(Date.now() / 1000)): Restriction | null {
  if (!expelMode(flag, nowSec)) return null;
  const f = flag as Flag;
  return {
    level: f.level,
    until: f.level >= 4 ? null : f.banned_until * 1000,
    reason: REASON_AR[f.reason] ?? 'مخالفة قواعد استخدام البوابة',
  };
}

/** Response fields every gate/games endpoint attaches when a flag is active. */
export function expelFields(flag: Flag | null): { expel?: ExpelMode; restriction?: Restriction } {
  const mode = expelMode(flag);
  if (!mode) return {};
  return { expel: mode, restriction: restrictionOf(flag) ?? undefined };
}

/** Guard v2 — does this IP deserve an IP-level ban in the identity mirror?
 * DESIGN.md §3: level 3+ on the flag, or ≥3 distinct violating fingerprints
 * from that IP in the last 24h. One fingerprint's tamper must never poison
 * a shared CGNAT / proxy IP. (Enforcement stays in `getFlag`, whose byIp
 * lookup already applies the highest fp-level on the IP; this gate is only
 * about what the identity mirror — the admin «دفتر الحارس» view — records.) */
export async function ipBanThresholdMet(env: Env, ip: string, level: number): Promise<boolean> {
  if (level >= 3) return true;
  try {
    const row = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM abuse_flags WHERE ip_hash=? AND last_seen>=? AND violations>0',
    ).bind(ip, Math.floor(Date.now() / 1000) - 86400).first<{ n: number }>();
    return (row?.n ?? 0) >= 3;
  } catch {
    return false;
  }
}

/**
 * Record one violation and escalate. Returns the updated flag. Never throws —
 * a logging failure must not break the game flow.
 */
export async function recordViolation(env: Env, fp: unknown, ip: string, kind: AbuseKind, detail: string, fakeWin = false): Promise<Flag | null> {
  const f = fpOrAnon(fp);
  const now = Math.floor(Date.now() / 1000);
  await logEvent(env, f, ip, kind, detail);
  try {
    const prev = await getFlag(env, f, ip);
    const violations = (prev?.violations ?? 0) + 1;
    const level = Math.max(prev?.level ?? 0, levelFor(violations, kind));
    const seqNo = prev?.seq_no ?? (await bump(env, 'abuse:seq', 366 * 86400).catch(() => violations));
    const bannedUntil = Math.max(prev?.banned_until ?? 0, now + cooldownFor(level));
    const flag: Flag = {
      fp_hash: f, ip_hash: ip, level, violations, seq_no: seqNo,
      reason: kind, banned_until: bannedUntil, first_seen: prev?.first_seen ?? now,
      last_seen: now, appeal_status: prev?.appeal_status ?? '', fake_win: fakeWin || prev?.fake_win === 1 ? 1 : 0,
    };
    await env.DB.prepare(
      'INSERT INTO abuse_flags (fp_hash, ip_hash, level, violations, seq_no, reason, banned_until, first_seen, last_seen, appeal_status, fake_win) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(fp_hash) DO UPDATE SET ip_hash=excluded.ip_hash, level=excluded.level, violations=excluded.violations, seq_no=excluded.seq_no, reason=excluded.reason, banned_until=excluded.banned_until, last_seen=excluded.last_seen, fake_win=excluded.fake_win',
    ).bind(flag.fp_hash, flag.ip_hash, flag.level, flag.violations, flag.seq_no, flag.reason, flag.banned_until, flag.first_seen, flag.last_seen, flag.appeal_status, flag.fake_win).run();
    // Guard v2: tamper deducts 5 points on top of the escalation, and the ban
    // state mirrors onto the union identity rows (admin «دفتر الحارس» view) —
    // but the IP row only when the IP-level threshold is met (DESIGN.md §3),
    // so one fingerprint's tamper never bans a whole shared IP.
    const anonFp = f === 'anon' ? '' : f;
    if (kind === 'tamper' || kind === 'injection' || kind === 'honeypot' || kind === 'speed' || kind === 'automation') {
      await applyTamperPenalty(env, anonFp, ip).catch(() => undefined);
    }
    const mirrorIp = await ipBanThresholdMet(env, ip, flag.level).catch(() => false);
    await setBanState(env, anonFp, ip, { level: flag.level, bannedUntil: flag.banned_until, violations: flag.violations }, { mirrorIp }).catch(() => undefined);
    return flag;
  } catch {
    return null;
  }
}

// ---------------- admin + public stats ----------------
export async function getAbuseStats(env: Env): Promise<{ caughtThisWeek: number; demonsThisWeek: number }> {
  const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
  try {
    const rows = await env.DB.prepare('SELECT kind, COUNT(DISTINCT fp_hash) AS n FROM abuse_events WHERE created_at>? GROUP BY kind').bind(weekAgo).all<{ kind: string; n: number }>();
    let caught = 0;
    let demons = 0;
    for (const r of rows.results ?? []) {
      if (r.kind === 'demon') demons += Number(r.n ?? 0);
      else caught += Number(r.n ?? 0);
    }
    return { caughtThisWeek: caught, demonsThisWeek: demons };
  } catch {
    return { caughtThisWeek: 0, demonsThisWeek: 0 };
  }
}

export async function listAbuse(env: Env): Promise<{ flags: Flag[]; events: { id: string; fp_hash: string; kind: string; detail: string; created_at: number }[]; appeals: { id: string; fp_hash: string; message: string; status: string; created_at: number }[]; demons: { id: string; fp_hash: string; detail: string; created_at: number }[] }> {
  const flags = await env.DB.prepare('SELECT * FROM abuse_flags ORDER BY last_seen DESC LIMIT 200').all<Flag>().catch(() => ({ results: [] as Flag[] }));
  const events = await env.DB.prepare("SELECT id, fp_hash, kind, detail, created_at FROM abuse_events WHERE kind != 'demon' ORDER BY created_at DESC LIMIT 100").all<{ id: string; fp_hash: string; kind: string; detail: string; created_at: number }>().catch(() => ({ results: [] }));
  const appeals = await env.DB.prepare('SELECT id, fp_hash, message, status, created_at FROM appeals ORDER BY created_at DESC LIMIT 100').all<{ id: string; fp_hash: string; message: string; status: string; created_at: number }>().catch(() => ({ results: [] }));
  const demons = await env.DB.prepare("SELECT id, fp_hash, detail, created_at FROM abuse_events WHERE kind = 'demon' ORDER BY created_at DESC LIMIT 100").all<{ id: string; fp_hash: string; detail: string; created_at: number }>().catch(() => ({ results: [] }));
  return { flags: flags.results ?? [], events: events.results ?? [], appeals: appeals.results ?? [], demons: demons.results ?? [] };
}

export async function reviewAbuse(env: Env, fp: string, action: string, ip = ''): Promise<{ ok: true; action: string }> {
  // Guard v2: an identity row may be fp-only or ip-only (the admin «دفتر
  // الحارس» lists both). fp actions keep the old abuse_flags enforcement;
  // ip-only actions touch the union identity only (path lock / ban mirror).
  if (!fpValid(fp) && !ip) fail(400, 'bad_fp', 'بصمة غير صالحة');
  const now = Math.floor(Date.now() / 1000);
  if (!fpValid(fp)) {
    if (action === 'path-clear') {
      await clearPathLock(env, '', ip);
    } else if (action === 'ban') {
      // Explicit IP ban by Omar — writes to that IP row only.
      await setBanState(env, '', ip, { level: 3, bannedUntil: now + COOLDOWN_30D, violations: 0 }, { mirrorIp: true }).catch(() => undefined);
    } else if (action === 'unban') {
      await setBanState(env, '', ip, { level: 0, bannedUntil: 0, violations: 0 }, { mirrorIp: true }).catch(() => undefined);
    } else {
      fail(400, 'bad_action', 'إجراء غير معروف');
    }
    return { ok: true, action };
  }
  const cur = await getFlag(env, fp, '').catch(() => null);
  if (action === 'clear') {
    await env.DB.prepare('DELETE FROM abuse_flags WHERE fp_hash=?').bind(fp).run();
    await env.DB.prepare("UPDATE appeals SET status='approved', reviewed_at=? WHERE fp_hash=? AND status='pending'").bind(now, fp).run().catch(() => undefined);
    await setBanState(env, fp, '', { level: 0, bannedUntil: 0, violations: 0 }).catch(() => undefined);
  } else if (action === 'ban') {
    await env.DB.prepare('UPDATE abuse_flags SET level=3, banned_until=? WHERE fp_hash=?').bind(now + COOLDOWN_30D, fp).run();
    await setBanState(env, fp, '', { level: 3, bannedUntil: now + COOLDOWN_30D, violations: cur?.violations ?? 0 }).catch(() => undefined);
  } else if (action === 'unban') {
    await env.DB.prepare('UPDATE abuse_flags SET level=0, banned_until=0 WHERE fp_hash=?').bind(fp).run();
    await setBanState(env, fp, '', { level: 0, bannedUntil: 0, violations: cur?.violations ?? 0 }).catch(() => undefined);
  } else if (action === 'path-clear') {
    // Guard v2: Omar clears the visitor's path lock so they can choose again.
    await clearPathLock(env, fp, '');
  } else if (action === 'appeal-ok') {
    await env.DB.prepare('DELETE FROM abuse_flags WHERE fp_hash=?').bind(fp).run();
    await env.DB.prepare("UPDATE appeals SET status='approved', reviewed_at=? WHERE fp_hash=? AND status='pending'").bind(now, fp).run().catch(() => undefined);
    await setBanState(env, fp, '', { level: 0, bannedUntil: 0, violations: 0 }).catch(() => undefined);
  } else if (action === 'appeal-no') {
    await env.DB.prepare("UPDATE appeals SET status='rejected', reviewed_at=? WHERE fp_hash=? AND status='pending'").bind(now, fp).run().catch(() => undefined);
  } else {
    fail(400, 'bad_action', 'إجراء غير معروف');
  }
  return { ok: true, action };
}

/** Guard-villain line for a returning visitor (used by the notebook endpoint). */
export function notebookLine(flag: Flag | null): { line: string; seqNo: number; level: number; fakeWin: boolean } | null {
  if (!flag) return null;
  const ctx: VillainCtx = flag.fake_win === 1 ? 'fakeWin' : 'returnBanned';
  return { line: villainLine(ctx, flag.violations, { n: flag.seq_no }), seqNo: flag.seq_no, level: flag.level, fakeWin: flag.fake_win === 1 };
}

/** Retention (PDPL 151/2020 — stated in /privacy): guard identities idle 7 days
 * are deleted with their device↔network links (unless an active restriction
 * still needs them); the points ledger is kept 30 days, abuse events 90 days; expired non-permanent flags 30 days after they end; expired
 * game challenges right away. Best effort — never throws. */
export async function purgeGuardData(env: Env, nowSec = Math.floor(Date.now() / 1000)): Promise<void> {
  const q = async (sql: string, ...args: unknown[]) => { await env.DB.prepare(sql).bind(...args).run().catch(() => undefined); };
  await q('DELETE FROM guard_identities WHERE updated_at < ? AND (banned_until IS NULL OR banned_until < ?)', nowSec - 7 * 86400, nowSec);
  await q('DELETE FROM identity_links WHERE last_seen < ?', nowSec - 7 * 86400);
  await q('DELETE FROM points_ledger WHERE created_at < ?', nowSec - 30 * 86400);
  await q('DELETE FROM abuse_events WHERE created_at < ?', nowSec - 90 * 86400);
  await q('DELETE FROM abuse_flags WHERE level < 4 AND banned_until < ? AND last_seen < ?', nowSec - 30 * 86400, nowSec - 30 * 86400);
  await q('DELETE FROM game_challenges WHERE expires_at < ?', nowSec - 86400);
}
