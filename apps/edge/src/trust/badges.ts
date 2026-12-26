// Verified badges. Eligibility is computed per user ON EVENTS (badge page opened, upload published, strike)
// from indexed per-user lookups only, and cached in KV — never by a scheduled scan (D1 rows-read budget).
import type { UserRow } from '../auth';
import { safeFetch } from '../security/outbound';
import { type Env, fail, nowIso, parseJ, uid } from '../util';
import { type BadgeTier, evaluate, perksFor, PROFILE_THEMES } from './policy';

export interface Verification { user_id: string; tier: BadgeTier; status: 'active' | 'revoked'; source: string; score: number; criteria: string; domain: string | null; theme: string | null; granted_at: string | null; revoked_at: string | null; revoke_reason: string | null; appeal_text: string | null; appeal_status: string | null; appeal_at: string | null; updated_at: string }

const EVAL_TTL = 6 * 3600;
const MAP_KEY = 'trust:badges:v1';
let mapMem: { at: number; map: Record<string, { t: BadgeTier; th?: string | null }> } | null = null;

/** userId → active badge, for author cards. One KV read per minute per isolate; rebuilt only when a badge changes. */
export async function badgeMap(env: Env): Promise<Record<string, { t: BadgeTier; th?: string | null }>> {
  if (mapMem && Date.now() - mapMem.at < 60_000) return mapMem.map;
  let map = await env.KV.get<Record<string, { t: BadgeTier; th?: string | null }>>(MAP_KEY, 'json').catch(() => null);
  if (!map) map = await rebuildMap(env).catch(() => ({}));
  mapMem = { at: Date.now(), map };
  return map;
}
async function rebuildMap(env: Env) {
  const rows = (await env.DB.prepare("SELECT user_id, tier, theme FROM verification WHERE status='active' LIMIT 5000").all<{ user_id: string; tier: BadgeTier; theme: string | null }>()).results;
  const map = Object.fromEntries(rows.map((r) => [r.user_id, { t: r.tier, th: r.theme }]));
  await env.KV.put(MAP_KEY, JSON.stringify(map)).catch(() => undefined);
  mapMem = { at: Date.now(), map };
  return map;
}
async function changed(env: Env, userId: string) {
  await env.KV.delete(`trust:eval:${userId}`).catch(() => undefined);
  await rebuildMap(env);
}

export async function getVerification(env: Env, userId: string) {
  return env.DB.prepare('SELECT * FROM verification WHERE user_id=?').bind(userId).first<Verification>();
}
export async function activeTier(env: Env, userId: string): Promise<BadgeTier | null> {
  return (await badgeMap(env))[userId]?.t ?? null;
}

async function inputs(env: Env, u: UserRow) {
  const d90 = new Date(Date.now() - 90 * 86400_000).toISOString();
  const d30 = new Date(Date.now() - 30 * 86400_000).toISOString();
  const [up, pen, st] = await env.DB.batch([
    env.DB.prepare("SELECT SUM(status='published') AS pub, SUM(status='rejected' AND created_at>? AND COALESCE(appeal_status,'')<>'accepted') AS rej FROM uploads WHERE user_id=?").bind(d90, u.id),
    env.DB.prepare("SELECT COUNT(*) AS n FROM penalties WHERE user_id=? AND created_at>? AND COALESCE(appeal_status,'')<>'accepted'").bind(u.id, d30),
    env.DB.prepare("SELECT COUNT(*) AS n FROM upload_strikes WHERE user_id=? AND created_at>? AND action<>'ban_proposal' AND COALESCE(appeal_status,'')<>'accepted'").bind(u.id, d90),
  ]);
  const r0 = (up!.results[0] ?? {}) as { pub: number | null; rej: number | null };
  return {
    contactVerified: Boolean(u.google_sub),
    ageDays: (Date.now() - Date.parse(u.created_at)) / 86400_000,
    xp: Number(u.xp || 0),
    published: Number(r0.pub ?? 0),
    rejected90: Number(r0.rej ?? 0),
    penalties30: Number((pen!.results[0] as { n: number })?.n ?? 0),
    strikes90: Number((st!.results[0] as { n: number })?.n ?? 0),
  };
}

/**
 * Re-evaluates one user (cached 6h in KV unless forced by an event). Grants the blue badge automatically when
 * every criterion is met. Revocation is NOT done here — it only happens through a strike/penalty event.
 */
export async function evaluateUser(env: Env, u: UserRow, force = false) {
  const key = `trust:eval:${u.id}`;
  if (!force) {
    const hit = await env.KV.get<ReturnType<typeof evaluate> & { at: string }>(key, 'json').catch(() => null);
    if (hit) return { ...hit, verification: await getVerification(env, u.id) };
  }
  const ev = evaluate(await inputs(env, u));
  let v = await getVerification(env, u.id);
  if (ev.eligible && !v) {
    const at = nowIso();
    await env.DB.prepare("INSERT INTO verification (user_id,tier,status,source,score,criteria,granted_at,updated_at) VALUES (?,'user','active','auto',?,?,?,?)")
      .bind(u.id, ev.score, JSON.stringify(ev.criteria), at, at).run();
    await changed(env, u.id);
    v = await getVerification(env, u.id);
  } else if (v && v.status === 'active') {
    await env.DB.prepare('UPDATE verification SET score=?, criteria=?, updated_at=? WHERE user_id=?').bind(ev.score, JSON.stringify(ev.criteria), nowIso(), u.id).run().catch(() => undefined);
  }
  await env.KV.put(key, JSON.stringify({ ...ev, at: nowIso() }), { expirationTtl: EVAL_TTL }).catch(() => undefined);
  return { ...ev, at: nowIso(), verification: v };
}

export async function revoke(env: Env, userId: string, reason: string, by: string) {
  const v = await getVerification(env, userId);
  if (!v || v.status !== 'active') return false;
  await env.DB.prepare("UPDATE verification SET status='revoked', revoked_at=?, revoke_reason=?, appeal_status=NULL, appeal_text=NULL, source=?, updated_at=? WHERE user_id=?")
    .bind(nowIso(), reason.slice(0, 300), by, nowIso(), userId).run();
  await changed(env, userId);
  return true;
}
export async function grant(env: Env, userId: string, tier: BadgeTier, by: string, domain?: string | null) {
  const at = nowIso();
  await env.DB.prepare(`INSERT INTO verification (user_id,tier,status,source,domain,granted_at,updated_at) VALUES (?,?,'active',?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET tier=excluded.tier, status='active', source=excluded.source, domain=COALESCE(excluded.domain, verification.domain), granted_at=excluded.granted_at, revoked_at=NULL, revoke_reason=NULL, appeal_status=CASE WHEN verification.appeal_status='pending' THEN 'accepted' ELSE verification.appeal_status END, updated_at=excluded.updated_at`)
    .bind(userId, tier, by, domain ?? null, at, at).run();
  await changed(env, userId);
}
export async function appealRevocation(env: Env, userId: string, text: string) {
  const v = await getVerification(env, userId);
  if (!v || v.status !== 'revoked') fail(400, 'not_revoked', 'الشارة مش مسحوبة');
  if (v!.appeal_status === 'pending') fail(409, 'pending', 'عندك تظلم مستني بالفعل');
  if (v!.appeal_status === 'rejected' && v!.appeal_at && Date.now() - Date.parse(v!.appeal_at) < 7 * 86400_000) fail(429, 'wait', 'تقدر تتظلم تاني بعد أسبوع من آخر رفض');
  await env.DB.prepare("UPDATE verification SET appeal_text=?, appeal_status='pending', appeal_at=? WHERE user_id=?").bind(text.slice(0, 1000), nowIso(), userId).run();
}
export async function setTheme(env: Env, userId: string, theme: string) {
  const tier = await activeTier(env, userId);
  if (!tier || !perksFor(tier).customTheme) fail(403, 'not_verified', 'ثيم البروفايل للموثّقين بس');
  if (!PROFILE_THEMES.some((t) => t.id === theme)) fail(400, 'bad_theme', 'ثيم مش معروف');
  await env.DB.prepare('UPDATE verification SET theme=?, updated_at=? WHERE user_id=?').bind(theme, nowIso(), userId).run();
  await changed(env, userId);
}

// ---------- store / brand verification by domain proof ----------
export function normDomain(raw: string) {
  const d = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]!.replace(/\.$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) || d.length > 120) fail(400, 'bad_domain', 'اكتب الدومين صح، زي mystore.com');
  return d;
}
export async function startStoreClaim(env: Env, u: UserRow, rawDomain: string) {
  if (!u.google_sub) fail(403, 'contact', 'لازم تدخل بحساب Google الأول (إيميل متأكد منه)');
  const domain = normDomain(rawDomain);
  const taken = await env.DB.prepare("SELECT user_id FROM verification WHERE domain=? AND status='active' AND tier='store'").bind(domain).first<{ user_id: string }>();
  if (taken && taken.user_id !== u.id) fail(409, 'taken', 'الدومين ده متوثّق لحساب تاني');
  const existing = await env.DB.prepare("SELECT * FROM store_claims WHERE user_id=? AND domain=? AND status='pending'").bind(u.id, domain).first<{ id: string; token: string }>();
  const token = existing?.token ?? `safqa-verify=${uid('').replace(/[^a-z0-9]/gi, '').slice(0, 24)}`;
  if (!existing) await env.DB.prepare("INSERT INTO store_claims (id,user_id,domain,token,status,created_at) VALUES (?,?,?,?,'pending',?)").bind(uid('sc_'), u.id, domain, token, nowIso()).run();
  return { domain, token, dns: { type: 'TXT', name: domain, value: token }, file: { url: `https://${domain}/.well-known/safqa-verify.txt`, content: token } };
}
async function dnsTxt(domain: string): Promise<string[]> {
  const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=TXT`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8_000) }).catch(() => null);
  if (!r?.ok) return [];
  const j = (await r.json().catch(() => null)) as { Answer?: { data: string }[] } | null;
  return (j?.Answer ?? []).map((a) => a.data.replace(/^"|"$/g, '').replace(/"\s*"/g, ''));
}
export async function checkStoreClaim(env: Env, u: UserRow, rawDomain: string) {
  const domain = normDomain(rawDomain);
  const claim = await env.DB.prepare("SELECT * FROM store_claims WHERE user_id=? AND domain=? ORDER BY created_at DESC LIMIT 1").bind(u.id, domain).first<{ id: string; token: string; status: string }>();
  if (!claim) fail(404, 'no_claim', 'ابدأ طلب التوثيق الأول');
  let method: string | null = null;
  if ((await dnsTxt(domain)).some((t) => t.trim() === claim!.token)) method = 'dns';
  if (!method) {
    const r = await safeFetch(`https://${domain}/.well-known/safqa-verify.txt`, { headers: { 'user-agent': 'SafqaBot/1.0 (+https://safqaeg.pages.dev/bot) store-verification' } });
    const body = r?.ok ? (await r.text().catch(() => '')).slice(0, 500) : '';
    if (body.split(/\s+/).includes(claim!.token)) method = 'file';
  }
  await env.DB.prepare('UPDATE store_claims SET status=?, method=?, checked_at=? WHERE id=?').bind(method ? 'verified' : 'pending', method, nowIso(), claim!.id).run();
  if (!method) return { ok: false, message: 'لسه مش لاقيين الكود. ضيف سجل TXT أو الملف، واستنى شوية لو لسه مغيّر الـ DNS، وجرّب تاني.' };
  await grant(env, u.id, 'store', 'auto:domain', domain);
  return { ok: true, method, message: `اتوثّق المتجر ✅ (${method === 'dns' ? 'سجل DNS' : 'ملف على الموقع'})` };
}

export function publicVerification(v: Verification | null) {
  if (!v) return null;
  return { tier: v.tier, status: v.status, source: v.source, score: v.score, domain: v.domain, theme: v.theme, grantedAt: v.granted_at, revokedAt: v.revoked_at, revokeReason: v.revoke_reason, appealStatus: v.appeal_status, criteria: parseJ(v.criteria, []) };
}
