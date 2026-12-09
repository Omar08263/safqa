// Guard v2 — هوية لا تُصفَّر + اقتصاد 20 نقطة + قفل المسار.
//
// لماذا وُجدت هذه الوحدة (التشخيص، DESIGN.md §1):
//  - عدّاد الفوز القديم كان يُحذف ذاتيًا عند المنح، والجلسة والتقدم كانا في
//    localStorage فقط، والبصمة كانت مزروعة في التخزين وقابلة للزرع من العميل،
//    وحدود الألعاب اعتمدت على بصمة يرسلها العميل، والـ IP وحده يتغير على
//    شبكات مصر. النتيجة: ملف شخصي جديد = نقاط من الصفر إلى الأبد.
// الحل هنا: هوية = اتحاد (بصمة الجهاز المستقرة ∪ IP)، تُقرأ كـ MAX عبر كل
// الصفوف المرتبطة، وتُكتب على صف البصمة وصف الـ IP وكل الصفوف المرتبطة معًا.
// النقاط رصيد دائم في Turso (دفتر append-only) لا يُصفَّر إلا بالمنح أو
// بخمول 7 أيام. لا جمع بيانات شخصية — البصمة hash مجهول والـ IP مهشّش أصلًا.
import { cairoDay, fail, uid, type Env } from './util';

export const POINTS_TARGET = 20;
export const POINTS_IDLE_TTL_SEC = 7 * 86400;
export const TAMPER_PENALTY = 5;
export const PATH_GRACE_SEC = 300; // 5 minutes to change your mind
export const PATH_TTL_SEC = 86400; // 24h, then the lock expires on its own
export const GK_MSG_CAP = 8; // 8 guard messages per identity per day (kept)

export type GuardPath = 'code' | 'guard' | 'games';
export const GUARD_PATHS: GuardPath[] = ['code', 'guard', 'games'];
export const isGuardPath = (v: unknown): v is GuardPath =>
  typeof v === 'string' && (GUARD_PATHS as string[]).includes(v);

/** Judge score → points: 7→1, 8→2, 9→3, 10→4, below 7 → 0. */
export function pointsForScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  if (score >= 10) return 4;
  if (score >= 9) return 3;
  if (score >= 8) return 2;
  if (score >= 7) return 1;
  return 0;
}

/** Game win → points: wheel 7 (1day prize = 20, instant grant), riddle 7, price 6. */
export function pointsForGame(game: 'wheel' | 'riddle' | 'price', prize?: string): number {
  if (game === 'wheel') return prize === '1day' ? POINTS_TARGET : 7;
  if (game === 'riddle') return 7;
  return 6;
}

export interface IdentityRow {
  id: string;
  kind: string;
  points: number;
  points_updated_at: number;
  path: string | null;
  path_locked_at: number | null;
  path_expires_at: number | null;
  path_grace_until: number | null;
  path_used: number;
  msgs_day: string | null;
  msgs_count: number;
  banned_until: number;
  ban_level: number;
  violations: number;
  created_at: number;
  updated_at: number;
}

export interface Identity {
  fp: string;
  ipHash: string;
  points: number;
  path: GuardPath | null;
  pathExpiresAt: number | null;
  pathGraceUntil: number | null;
  pathUsed: boolean;
  pathHardened: boolean;
  msgsLeft: number;
  msgsUsed: number;
  bannedUntil: number;
  banLevel: number;
  violations: number;
  linkedIds: string[];
}

/** Most recent link edges considered per side, and rows fetched per IN(...) query. */
const LINK_CAP = 100;
const ROW_BATCH = 100;
const fpId = (fp: string) => `fp:${fp}`;
const ipId = (ipHash: string) => `ip:${ipHash}`;
const nowSec = () => Math.floor(Date.now() / 1000);

async function getRow(env: Env, id: string): Promise<IdentityRow | null> {
  try {
    return await env.DB.prepare('SELECT * FROM guard_identities WHERE id=?').bind(id).first<IdentityRow>();
  } catch {
    return null;
  }
}

function upsertStmt(env: Env, row: IdentityRow) {
  return env.DB.prepare(
    'INSERT INTO guard_identities (id, kind, points, points_updated_at, path, path_locked_at, path_expires_at, path_grace_until, path_used, msgs_day, msgs_count, banned_until, ban_level, violations, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET points=excluded.points, points_updated_at=excluded.points_updated_at, path=excluded.path, path_locked_at=excluded.path_locked_at, path_expires_at=excluded.path_expires_at, path_grace_until=excluded.path_grace_until, path_used=excluded.path_used, msgs_day=excluded.msgs_day, msgs_count=excluded.msgs_count, banned_until=excluded.banned_until, ban_level=excluded.ban_level, violations=excluded.violations, updated_at=excluded.updated_at',
  ).bind(row.id, row.kind, row.points, row.points_updated_at, row.path, row.path_locked_at, row.path_expires_at, row.path_grace_until, row.path_used, row.msgs_day, row.msgs_count, row.banned_until, row.ban_level, row.violations, row.created_at, row.updated_at);
}

async function upsertRow(env: Env, row: IdentityRow): Promise<void> {
  await upsertStmt(env, row).run();
}

function blankRow(id: string, kind: string, now: number): IdentityRow {
  return {
    id, kind, points: 0, points_updated_at: 0, path: null, path_locked_at: null,
    path_expires_at: null, path_grace_until: null, path_used: 0, msgs_day: null,
    msgs_count: 0, banned_until: 0, ban_level: 0, violations: 0,
    created_at: now, updated_at: now,
  };
}

/** Link a fingerprint to an IP (union-find edge). Never throws. */
export async function linkIdentity(env: Env, fp: string, ipHash: string): Promise<void> {
  if (!fp || !ipHash) return;
  const now = nowSec();
  try {
    await env.DB.prepare('INSERT OR IGNORE INTO identity_links (fp_hash, ip_hash, first_seen, last_seen) VALUES (?,?,?,?)')
      .bind(fp, ipHash, now, now).run();
    await env.DB.prepare('UPDATE identity_links SET last_seen=? WHERE fp_hash=? AND ip_hash=?')
      .bind(now, fp, ipHash).run().catch(() => undefined);
  } catch { /* best effort */ }
}

/** All identity rows linked to this (fp, ip): the fp row, the ip row, and every
 * row reachable through identity_links (one hop each way is enough: every
 * contact links its own fp↔ip pair, so the union is the connected component). */
async function linkedRows(env: Env, fp: string, ipHash: string): Promise<IdentityRow[]> {
  const ids = new Set<string>();
  if (fp) ids.add(fpId(fp));
  if (ipHash) ids.add(ipId(ipHash));
  // 2026-12-09: an IP can be linked to hundreds of fingerprints (carrier-grade NAT). Fetching each linked row with its
  // own query made /riddle, /price-challenge and every gate call take 20 s+ and blow the 50-subrequest budget.
  // Now: the links lookups are capped to the most recent LINK_CAP edges, and all rows come back in IN(...) batches.
  try {
    const byFp = fp
      ? await env.DB.prepare('SELECT ip_hash FROM identity_links WHERE fp_hash=? ORDER BY last_seen DESC LIMIT ?').bind(fp, LINK_CAP).all<{ ip_hash: string }>()
      : { results: [] as { ip_hash: string }[] };
    for (const r of byFp.results ?? []) ids.add(ipId(String(r.ip_hash)));
    const byIp = ipHash
      ? await env.DB.prepare('SELECT fp_hash FROM identity_links WHERE ip_hash=? ORDER BY last_seen DESC LIMIT ?').bind(ipHash, LINK_CAP).all<{ fp_hash: string }>()
      : { results: [] as { fp_hash: string }[] };
    for (const r of byIp.results ?? []) ids.add(fpId(String(r.fp_hash)));
  } catch { /* links down: fall back to the two direct rows */ }
  return rowsByIds(env, [...ids]);
}

/** Identity rows for many ids in IN(...) batches (falls back to one-by-one if a batch query fails). */
async function rowsByIds(env: Env, all: string[]): Promise<IdentityRow[]> {
  const rows: IdentityRow[] = [];
  for (let i = 0; i < all.length; i += ROW_BATCH) {
    const chunk = all.slice(i, i + ROW_BATCH);
    try {
      const r = await env.DB.prepare(`SELECT * FROM guard_identities WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<IdentityRow>();
      rows.push(...(r.results ?? []));
    } catch {
      for (const id of chunk) { const row = await getRow(env, id); if (row) rows.push(row); }
    }
  }
  return rows;
}

function livePoints(row: IdentityRow, now: number): number {
  if (row.points_updated_at > 0 && now - row.points_updated_at > POINTS_IDLE_TTL_SEC) return 0;
  return row.points;
}

/** Resolve the union identity for (fp, ipHash). Creates nothing; pure read
 * (plus best-effort link touch by the caller). */
export async function resolveIdentity(env: Env, fp: string, ipHash: string): Promise<Identity> {
  const now = nowSec();
  const day = cairoDay();
  const rows = await linkedRows(env, fp, ipHash);
  let points = 0;
  let path: GuardPath | null = null;
  let pathExpiresAt: number | null = null;
  let pathGraceUntil: number | null = null;
  let pathUsed = false;
  let msgsUsed = 0;
  let bannedUntil = 0;
  let banLevel = 0;
  let violations = 0;
  for (const r of rows) {
    points = Math.max(points, livePoints(r, now));
    if (r.path && isGuardPath(r.path) && r.path_expires_at != null && r.path_expires_at > now) {
      if (!path || (r.path_locked_at ?? 0) > 0) { path = r.path; pathExpiresAt = r.path_expires_at; pathGraceUntil = r.path_grace_until; }
    }
    if (r.path_used === 1) pathUsed = true;
    if (r.msgs_day === day) msgsUsed = Math.max(msgsUsed, r.msgs_count);
  }
  const pathHardened = path != null && (pathUsed || (pathGraceUntil != null && now >= pathGraceUntil));
  // Ban is NOT union state (DESIGN.md §3 — CGNAT protection): points, path
  // and the message cap inherit across the union, but a ban belongs to the
  // fingerprint that earned it — or to an IP only when the IP-level
  // threshold was met. A clean fingerprint that merely shares the IP must
  // not be reported banned, and a banned fingerprint must not export its
  // ban to every IP it was ever seen from. (Enforcement lives in the
  // abuse engine's abuse_flags; this is the identity response + admin view.)
  {
    let directUntil = 0;
    let directLevel = 0;
    let directViolations = 0;
    for (const r of rows) {
      if (r.id !== fpId(fp) && r.id !== ipId(ipHash)) continue;
      directUntil = Math.max(directUntil, r.banned_until);
      directLevel = Math.max(directLevel, r.ban_level);
      directViolations = Math.max(directViolations, r.violations);
    }
    bannedUntil = directUntil;
    banLevel = directLevel;
    violations = directViolations;
  }
  return {
    fp, ipHash, points, path, pathExpiresAt, pathGraceUntil, pathUsed, pathHardened,
    msgsLeft: Math.max(0, GK_MSG_CAP - msgsUsed), msgsUsed,
    bannedUntil, banLevel, violations,
    linkedIds: rows.map((r) => r.id),
  };
}

/** Ensure the fp + ip rows exist and are linked (call on every gate contact). */
export async function touchIdentity(env: Env, fp: string, ipHash: string): Promise<Identity> {
  const now = nowSec();
  if (fp) {
    const id = fpId(fp);
    if (!(await getRow(env, id))) await upsertRow(env, blankRow(id, 'fp', now)).catch(() => undefined);
  }
  if (ipHash) {
    const id = ipId(ipHash);
    if (!(await getRow(env, id))) await upsertRow(env, blankRow(id, 'ip', now)).catch(() => undefined);
  }
  await linkIdentity(env, fp, ipHash);
  return resolveIdentity(env, fp, ipHash);
}

async function writePoints(env: Env, ids: string[], points: number, now: number): Promise<void> {
  // One read + one batched write for the whole linked set (was a read and a write PER row, sequentially).
  const byId = new Map((await rowsByIds(env, ids)).map((r) => [r.id, r]));
  const list = ids.map((id) => {
    const row = byId.get(id) ?? blankRow(id, id.startsWith('ip:') ? 'ip' : 'fp', now);
    row.points = points;
    row.points_updated_at = now;
    row.updated_at = now;
    return row;
  });
  const batch = (env.DB as { batch?: (s: unknown[]) => Promise<unknown> }).batch;
  if (typeof batch === 'function') {
    try {
      for (let i = 0; i < list.length; i += 40) await batch.call(env.DB, list.slice(i, i + 40).map((r) => upsertStmt(env, r)));
      return;
    } catch { /* fall through to one-by-one */ }
  }
  for (const row of list) await upsertRow(env, row).catch(() => undefined);
}

async function ledger(env: Env, fp: string, ipHash: string, delta: number, reason: string, balanceAfter: number): Promise<void> {
  try {
    await env.DB.prepare('INSERT INTO points_ledger (id, fp_hash, ip_hash, delta, reason, balance_after, created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(uid('pl'), fp, ipHash, delta, reason, balanceAfter, nowSec()).run();
  } catch { /* ledger must never break the game */ }
}

/**
 * Add (or deduct, negative delta) points for the union identity. Writes the new
 * balance to EVERY linked row — a stale linked row must never resurrect points
 * a tamper penalty took away. Caps at POINTS_TARGET. Returns the new balance
 * and whether the grant threshold was reached.
 */
export async function addPoints(env: Env, fp: string, ipHash: string, delta: number, reason: string): Promise<{ balance: number; granted: boolean }> {
  const id = await touchIdentity(env, fp, ipHash);
  const now = nowSec();
  const balance = Math.min(POINTS_TARGET, Math.max(0, id.points + delta));
  const ids = new Set<string>([...id.linkedIds, fp ? fpId(fp) : '', ipHash ? ipId(ipHash) : ''].filter(Boolean));
  await writePoints(env, [...ids], balance, now);
  await ledger(env, fp, ipHash, delta, reason, balance);
  return { balance, granted: balance >= POINTS_TARGET };
}

/** Spend the grant: zero the balance on every linked row (ledger 'grant'). */
export async function spendPointsForGrant(env: Env, fp: string, ipHash: string): Promise<number> {
  const id = await resolveIdentity(env, fp, ipHash);
  const now = nowSec();
  const spent = id.points;
  const ids = new Set<string>([...id.linkedIds, fp ? fpId(fp) : '', ipHash ? ipId(ipHash) : ''].filter(Boolean));
  await writePoints(env, [...ids], 0, now);
  await ledger(env, fp, ipHash, -spent, 'grant', 0);
  return spent;
}

/** Tamper penalty: −5 points on top of the existing abuse escalation. */
export async function applyTamperPenalty(env: Env, fp: string, ipHash: string): Promise<number> {
  return (await addPoints(env, fp, ipHash, -TAMPER_PENALTY, 'tamper')).balance;
}

/** Count one guard message for the union identity (8/day). Returns the new count. */
export async function countGuardMessage(env: Env, fp: string, ipHash: string): Promise<number> {
  const id = await touchIdentity(env, fp, ipHash);
  const now = nowSec();
  const day = cairoDay();
  const count = id.msgsUsed + 1;
  const ids = new Set<string>([...id.linkedIds, fp ? fpId(fp) : '', ipHash ? ipId(ipHash) : ''].filter(Boolean));
  for (const rowId of ids) {
    const row = (await getRow(env, rowId)) ?? blankRow(rowId, rowId.startsWith('ip:') ? 'ip' : 'fp', now);
    const wasToday = row.msgs_day === day;
    row.msgs_day = day;
    row.msgs_count = wasToday ? Math.max(row.msgs_count, count) : count;
    row.updated_at = now;
    await upsertRow(env, row).catch(() => undefined);
  }
  return count;
}

/** Refund one counted message (LLM down: the attempt must not consume the cap). */
export async function refundGuardMessage(env: Env, fp: string, ipHash: string): Promise<void> {
  const id = await resolveIdentity(env, fp, ipHash);
  const now = nowSec();
  const day = cairoDay();
  const count = Math.max(0, id.msgsUsed - 1);
  for (const rowId of id.linkedIds) {
    const row = await getRow(env, rowId);
    if (!row || row.msgs_day !== day) continue;
    row.msgs_count = Math.min(row.msgs_count, count);
    row.updated_at = now;
    await upsertRow(env, row).catch(() => undefined);
  }
}

// ---------------- path lock ----------------

/** Choose (or switch within grace) a path. Returns the lock state or a lock error. */
export async function choosePath(env: Env, fp: string, ipHash: string, path: GuardPath): Promise<{ ok: true; path: GuardPath; expiresAt: number; graceUntil: number } | { ok: false; code: 'path_locked'; path: GuardPath }> {
  const id = await touchIdentity(env, fp, ipHash);
  const now = nowSec();
  if (id.path && id.pathExpiresAt != null && id.pathExpiresAt > now && id.pathHardened) {
    return { ok: false, code: 'path_locked', path: id.path };
  }
  const expiresAt = now + PATH_TTL_SEC;
  const graceUntil = now + PATH_GRACE_SEC;
  const ids = new Set<string>([...id.linkedIds, fp ? fpId(fp) : '', ipHash ? ipId(ipHash) : ''].filter(Boolean));
  for (const rowId of ids) {
    const row = (await getRow(env, rowId)) ?? blankRow(rowId, rowId.startsWith('ip:') ? 'ip' : 'fp', now);
    row.path = path;
    row.path_locked_at = now;
    row.path_expires_at = expiresAt;
    row.path_grace_until = graceUntil;
    row.path_used = 0;
    row.updated_at = now;
    await upsertRow(env, row).catch(() => undefined);
  }
  return { ok: true, path, expiresAt, graceUntil };
}

/** Mark the path as used (first action hardens the lock immediately). */
export async function markPathUsed(env: Env, fp: string, ipHash: string): Promise<void> {
  const id = await resolveIdentity(env, fp, ipHash);
  if (!id.path) return;
  const now = nowSec();
  for (const rowId of id.linkedIds) {
    const row = await getRow(env, rowId);
    if (!row || row.path == null) continue;
    row.path_used = 1;
    row.updated_at = now;
    await upsertRow(env, row).catch(() => undefined);
  }
}

/** Enforce the path lock on an action endpoint. Throws fail() when the caller
 * must choose first ('path_required') or chose another path ('path_locked'). */
export function enforcePath(id: Identity, wanted: GuardPath): void {
  if (!id.path) fail(403, 'path_required', 'اختار طريقك الأول — كود، إقناع، أو ألعاب');
  if (id.path !== wanted) fail(403, 'path_locked', `اخترت طريق ${id.path === 'code' ? 'الكود' : id.path === 'guard' ? 'الإقناع' : 'الألعاب'} — الطريق التاني مقفول لحد ما يخلص`);
}

/** Admin: clear the path lock for an identity (fp or ip row id). */
export async function clearPathLock(env: Env, fp: string, ipHash: string): Promise<void> {
  const id = await resolveIdentity(env, fp, ipHash);
  const now = nowSec();
  for (const rowId of id.linkedIds) {
    const row = await getRow(env, rowId);
    if (!row) continue;
    row.path = null;
    row.path_locked_at = null;
    row.path_expires_at = null;
    row.path_grace_until = null;
    row.path_used = 0;
    row.updated_at = now;
    await upsertRow(env, row).catch(() => undefined);
  }
}

/** Mirror the abuse-engine ban state onto the identity rows (admin view).
 *
 * Writes ONLY to the named rows: the fp row, and the ip row only when
 * `mirrorIp` is set. An IP-level ban needs the DESIGN.md §3 threshold
 * (level 3+, or ≥3 distinct violating fingerprints from that IP in 24h),
 * so one fingerprint's tamper never poisons a shared CGNAT / proxy IP —
 * and never every row that fingerprint was ever linked to (the old code
 * wrote the ban to all `linkedIds`, which fused one test tamper into a
 * 7-day ban on two shared egress IPs, 2026-12-08).
 *
 * A ban (level > 0) never lowers a higher ban already on the row; a
 * clear (level 0, bannedUntil 0) writes zeros explicitly. */
export async function setBanState(
  env: Env,
  fp: string,
  ipHash: string,
  ban: { level: number; bannedUntil: number; violations: number },
  opts?: { mirrorIp?: boolean },
): Promise<void> {
  const now = nowSec();
  const ids: string[] = [];
  if (fp) ids.push(fpId(fp));
  if (ipHash && opts?.mirrorIp) ids.push(ipId(ipHash));
  if (!ids.length) return;
  // Ensure the target rows exist (also creates the fp↔ip link).
  await touchIdentity(env, fp, ipHash).catch(() => undefined);
  const clearing = ban.level === 0 && ban.bannedUntil === 0;
  for (const rowId of ids) {
    const row = (await getRow(env, rowId)) ?? blankRow(rowId, rowId.startsWith('ip:') ? 'ip' : 'fp', now);
    if (clearing) {
      row.banned_until = 0;
      row.ban_level = 0;
      row.violations = ban.violations;
    } else {
      row.banned_until = Math.max(row.banned_until ?? 0, ban.bannedUntil);
      row.ban_level = Math.max(row.ban_level ?? 0, ban.level);
      row.violations = Math.max(row.violations ?? 0, ban.violations);
    }
    row.updated_at = now;
    await upsertRow(env, row).catch(() => undefined);
  }
}
export async function listIdentities(env: Env): Promise<{ identities: IdentityRow[]; ledger: { id: string; fp_hash: string; ip_hash: string; delta: number; reason: string; balance_after: number; created_at: number }[] }> {
  const identities = await env.DB.prepare('SELECT * FROM guard_identities ORDER BY updated_at DESC LIMIT 200').all<IdentityRow>().catch(() => ({ results: [] as IdentityRow[] }));
  const ledgerRows = await env.DB.prepare('SELECT id, fp_hash, ip_hash, delta, reason, balance_after, created_at FROM points_ledger ORDER BY created_at DESC LIMIT 100').all<{ id: string; fp_hash: string; ip_hash: string; delta: number; reason: string; balance_after: number; created_at: number }>().catch(() => ({ results: [] }));
  return { identities: identities.results ?? [], ledger: ledgerRows.results ?? [] };
}
