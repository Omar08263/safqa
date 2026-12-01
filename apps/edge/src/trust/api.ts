// Routes: verified badges, moderated uploads, strikes & appeals (users) + the Hub queue (owner, 2FA).
import type { Authed } from '../auth';
import { opsLog } from '../autopilot';
import { RULES_VERSION } from '../community';
import { cairoDay, type Env, fail, json, nowIso, parseJ, rateLimit, str } from '../util';
import * as B from './badges';
import { BADGE_TIERS, type BadgeTier, perksFor, PROFILE_THEMES, MIN_AGE_DAYS, MIN_SCORE } from './policy';
import * as U from './uploads';

type Ctx = { env: Env; req: Request; url: URL; p: string[] };
type On = (m: string, path: string, h: (c: Ctx) => unknown) => void;
type Deps = { need: (c: any) => Promise<Authed>; needAdmin: (c: any) => Promise<string>; body: (c: any) => Promise<any>; auth: (env: Env, req: Request) => Promise<Authed | null> };

const PIPELINE = [
  { id: 'a', ar: 'فحص الملف الحقيقي (مش الامتداد)، الحجم والأبعاد، ومسح بيانات الموقع GPS والكاميرا من الصور' },
  { id: 'b', ar: 'الذكاء الاصطناعي بيبص على كل صورة: محتوى غير لائق أو عنف أو ممنوعات، ويقرا النص اللي فيها' },
  { id: 'c', ar: 'مراجعة الكلام والنص اللي في الصور بقوانين المجتمع، وفحص كل رابط ضد التصيّد والنصب' },
  { id: 'd', ar: 'مقارنة السعر المكتوب بأسعار المتاجر الحقيقية عندنا' },
  { id: 'e', ar: 'القرار: ينزل على طول، أو يستنى مراجعة إنسان، أو يترفض والسبب قدامك وتقدر تتظلم' },
];
const LADDER = [
  { level: 1, ar: 'إنذار رسمي' }, { level: 2, ar: 'إيقاف الرفع 3 أيام' }, { level: 3, ar: 'كتم 24 ساعة' }, { level: 4, ar: 'سحب شارة التوثيق ووقف الرفع 30 يوم' },
  { level: 5, ar: 'اقتراح حظر نهائي — بيتنفذ بموافقة المالك بس' },
];

export function registerTrust(on: On, d: Deps) {
  // ---------- public ----------
  on('GET', '/api/v2/trust/info', () => ({
    tiers: BADGE_TIERS, themes: PROFILE_THEMES, pipeline: PIPELINE, ladder: LADDER, minAgeDays: MIN_AGE_DAYS, minScore: MIN_SCORE,
    perks: { none: perksFor(null), user: perksFor('user'), store: perksFor('store'), official: perksFor('official') },
    storage: 'Cloudflare KV (free tier) — R2 needs a payment card on this account, so files are compressed in the browser first.',
  }));
  on('GET', '/api/v2/trust/map', async (c) => json({ badges: await B.badgeMap(c.env) }, 200, { 'cache-control': 'public, max-age=60' }));

  // ---------- me ----------
  on('GET', '/api/v2/trust/me', async (c) => {
    const a = await d.need(c);
    const ev = await B.evaluateUser(c.env, a.user, c.url.searchParams.get('fresh') === '1');
    const v = ev.verification ?? null;
    const tier = v?.status === 'active' ? v.tier : null;
    const [strikes, uploads, claims] = await c.env.DB.batch([
      c.env.DB.prepare("SELECT id, level, action, until, reason, appeal_status, created_at FROM upload_strikes WHERE user_id=? AND action<>'ban_proposal' ORDER BY created_at DESC LIMIT 10").bind(a.user.id),
      c.env.DB.prepare('SELECT id, kind, title, price, status, reason, steps, post_id, appeal_status, created_at FROM uploads WHERE user_id=? ORDER BY created_at DESC LIMIT 15').bind(a.user.id),
      c.env.DB.prepare('SELECT domain, token, status, method, checked_at FROM store_claims WHERE user_id=? ORDER BY created_at DESC LIMIT 3').bind(a.user.id),
    ]);
    return {
      eligible: ev.eligible, score: ev.score, criteria: ev.criteria, evaluatedAt: ev.at,
      verification: B.publicVerification(v), tier, perks: perksFor(tier),
      strikes: strikes!.results, claims: claims!.results,
      uploads: (uploads!.results as Record<string, any>[]).map((u) => ({ ...u, steps: parseJ(u.steps, []) })),
    };
  });
  on('POST', '/api/v2/trust/theme', async (c) => { const a = await d.need(c); await B.setTheme(c.env, a.user.id, str((await d.body(c)).theme, 20)); return { ok: true }; });
  on('POST', '/api/v2/trust/appeal', async (c) => {
    const a = await d.need(c);
    const text = str((await d.body(c)).text, 1000);
    if (text.length < 10) fail(400, 'short', 'اكتب سبب التظلم (10 حروف على الأقل)');
    await B.appealRevocation(c.env, a.user.id, text);
    return { ok: true, message: 'التظلم وصل للإدارة ✅' };
  });
  on('POST', '/api/v2/trust/store/start', async (c) => { const a = await d.need(c); return B.startStoreClaim(c.env, a.user, str((await d.body(c)).domain, 140)); });
  on('POST', '/api/v2/trust/store/check', async (c) => { const a = await d.need(c); return B.checkStoreClaim(c.env, a.user, str((await d.body(c)).domain, 140)); });

  // ---------- uploads ----------
  on('POST', '/api/v2/uploads', async (c) => {
    const a = await d.need(c);
    if (a.user.rules_version !== RULES_VERSION) fail(428, 'rules_required', 'لازم توافق على قوانين المجتمع الأول ⚖️');
    const { tier, perks } = await U.uploadGate(c.env, a);
    if (!(await rateLimit(c.env, `upl:${a.user.id}:${cairoDay()}`, perks.uploadsPerDay, 86400))) fail(429, 'daily_uploads', `وصلت لحد الرفع اليومي (${perks.uploadsPerDay}). الموثّقين حدهم أعلى.`);
    const inp = await U.parseUploadForm(c.req);
    const r = await U.runPipeline(c.env, a, inp, tier);
    const saved = await U.commitUpload(c.env, a, inp, tier, r);
    return json({ ok: r.decision.status !== 'rejected', id: saved.id, status: r.decision.status, reason: r.decision.reason, rules: r.decision.rules, steps: r.steps, postId: saved.postId, strike: saved.strike }, r.decision.status === 'rejected' ? 422 : 200);
  });
  on('POST', '/api/v2/uploads/:id/appeal', async (c) => {
    const a = await d.need(c);
    const text = str((await d.body(c)).text, 1000);
    if (text.length < 10) fail(400, 'short', 'اكتب سبب التظلم (10 حروف على الأقل)');
    const r = await c.env.DB.prepare("UPDATE uploads SET appeal_text=?, appeal_status='pending', appeal_at=? WHERE id=? AND user_id=? AND status='rejected' AND appeal_status IS NULL").bind(text, nowIso(), c.p[0], a.user.id).run();
    if (!r.meta.changes) fail(400, 'cannot_appeal', 'مينفعش تتظلم على ده (يمكن اتظلمت قبل كده)');
    return { ok: true, message: 'التظلم وصل — هيتراجع من إنسان ✅' };
  });
  on('POST', '/api/v2/uploads/strikes/:id/appeal', async (c) => {
    const a = await d.need(c);
    const text = str((await d.body(c)).text, 1000);
    if (text.length < 10) fail(400, 'short', 'اكتب سبب التظلم (10 حروف على الأقل)');
    const r = await c.env.DB.prepare("UPDATE upload_strikes SET appeal_text=?, appeal_status='pending', appeal_at=? WHERE id=? AND user_id=? AND action<>'ban_proposal' AND appeal_status IS NULL").bind(text, nowIso(), c.p[0], a.user.id).run();
    if (!r.meta.changes) fail(400, 'cannot_appeal', 'مينفعش تتظلم على ده');
    return { ok: true, message: 'التظلم وصل ✅' };
  });
  on('GET', '/api/v2/uploads/media/:id', async (c) => {
    const r = await c.env.KV.getWithMetadata<{ type: string; up: string }>(`umedia:${c.p[0]}`, 'arrayBuffer');
    if (!r.value) fail(404, 'not_found', 'File not found');
    const up = await c.env.DB.prepare('SELECT status, user_id FROM uploads WHERE id=?').bind(r.metadata?.up ?? '').first<{ status: string; user_id: string }>();
    let pub = up?.status === 'published';
    if (!pub) {
      const a = await d.auth(c.env, c.req).catch(() => null);
      if (!a || !(a.admin || a.user.id === up?.user_id)) fail(404, 'not_found', 'File not found');
    }
    return new Response(r.value, { headers: { 'content-type': r.metadata?.type ?? 'application/octet-stream', 'cache-control': pub ? 'public, max-age=86400' : 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cross-origin-resource-policy': 'cross-origin' } });
  });

  // ---------- Hub (owner + 2FA) ----------
  on('GET', '/api/v2/admin/trust', async (c) => {
    await d.needAdmin(c);
    const q = (sql: string, ...b: unknown[]) => c.env.DB.prepare(sql).bind(...b);
    const [held, upAppeals, stAppeals, badgeAppeals, bans, verified, recent, counts] = await c.env.DB.batch([
      q("SELECT u.*, us.name AS user_name FROM uploads u LEFT JOIN users us ON us.id=u.user_id WHERE u.status='held' ORDER BY u.priority DESC, u.created_at ASC LIMIT 40"),
      q("SELECT u.*, us.name AS user_name FROM uploads u LEFT JOIN users us ON us.id=u.user_id WHERE u.appeal_status='pending' ORDER BY u.appeal_at ASC LIMIT 40"),
      q("SELECT s.*, us.name AS user_name FROM upload_strikes s LEFT JOIN users us ON us.id=s.user_id WHERE s.appeal_status='pending' ORDER BY s.appeal_at ASC LIMIT 40"),
      q("SELECT v.*, us.name AS user_name FROM verification v LEFT JOIN users us ON us.id=v.user_id WHERE v.appeal_status='pending' LIMIT 40"),
      q("SELECT p.id, p.at AS created_at, p.user_id, p.reason, p.ref, us.name AS user_name FROM mod_proposals p LEFT JOIN users us ON us.id=p.user_id WHERE p.status='pending' AND p.action='ban' AND p.ref LIKE 'up_%' LIMIT 20"),
      q("SELECT v.user_id, v.tier, v.status, v.source, v.score, v.domain, v.granted_at, v.revoked_at, v.revoke_reason, us.name AS user_name FROM verification v LEFT JOIN users us ON us.id=v.user_id ORDER BY v.updated_at DESC LIMIT 60"),
      q("SELECT u.id, u.user_id, u.kind, u.title, u.status, u.reason, u.decided_by, u.created_at, us.name AS user_name FROM uploads u LEFT JOIN users us ON us.id=u.user_id ORDER BY u.created_at DESC LIMIT 30"),
      q("SELECT (SELECT COUNT(*) FROM uploads WHERE status='held') AS held, (SELECT COUNT(*) FROM verification WHERE status='active') AS verified, (SELECT COUNT(*) FROM uploads WHERE created_at>?) AS uploads24, (SELECT COUNT(*) FROM uploads WHERE status='rejected' AND created_at>?) AS rejected24", new Date(Date.now() - 86400_000).toISOString(), new Date(Date.now() - 86400_000).toISOString()),
    ]);
    const steps = (rows: Record<string, any>[]) => rows.map((r) => ({ ...r, steps: parseJ(r.steps, []), media: parseJ(r.media, []) }));
    return { held: steps(held!.results as any), uploadAppeals: steps(upAppeals!.results as any), strikeAppeals: stAppeals!.results, badgeAppeals: badgeAppeals!.results, banProposals: bans!.results, verified: verified!.results, recent: recent!.results, counts: counts!.results[0] ?? {} };
  });
  on('GET', '/api/v2/admin/trust/media/:id', async (c) => {
    await d.needAdmin(c);
    const r = await c.env.KV.getWithMetadata<{ type: string }>(`umedia:${c.p[0]}`, 'arrayBuffer');
    if (!r.value) fail(404, 'not_found', 'الملف مش موجود');
    return new Response(r.value, { headers: { 'content-type': r.metadata?.type ?? 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
  });
  on('POST', '/api/v2/admin/trust/uploads/:id', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c);
    const r = await U.decideHeld(c.env, who, c.p[0]!, Boolean(b.approve), str(b.note, 300));
    await opsLog(c.env, who, 'trust', `${b.approve ? '✅ موافقة' : '⛔ رفض'} على رفع ${c.p[0]}`, { note: b.note }, 'info').catch(() => undefined);
    return r;
  });
  on('POST', '/api/v2/admin/trust/strikes/:id', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c);
    const s = await c.env.DB.prepare('SELECT * FROM upload_strikes WHERE id=?').bind(c.p[0]).first<Record<string, any>>();
    if (!s) fail(404, 'not_found', 'مش موجود');
    if (s!.appeal_status !== 'pending') return { ok: true, already: s!.appeal_status };
    const accept = Boolean(b.accept);
    await c.env.DB.prepare('UPDATE upload_strikes SET appeal_status=? WHERE id=?').bind(accept ? 'accepted' : 'rejected', s!.id).run();
    if (accept) {
      // undo what this strike did
      if (s!.action === 'mute' && s!.upload_id) await c.env.DB.prepare("UPDATE penalties SET appeal_status='accepted', appeal_reply=? WHERE user_id=? AND content_id=? AND source='upload-strike'").bind(str(b.note, 300) || 'التظلم اتقبل', s!.user_id, s!.upload_id).run();
      if (s!.upload_id) await c.env.DB.prepare("UPDATE mod_proposals SET status='rejected', decided_by=?, decided_at=?, result='strike appeal accepted' WHERE status='pending' AND user_id=? AND ref=?").bind(who, nowIso(), s!.user_id, s!.upload_id).run().catch(() => undefined);
      if (s!.action === 'revoke') { const v = await B.getVerification(c.env, s!.user_id); if (v && v.status === 'revoked') await B.grant(c.env, s!.user_id, v.tier, `owner:${who}`); }
      await c.env.KV.delete(`trust:eval:${s!.user_id}`).catch(() => undefined);
    }
    await opsLog(c.env, who, 'trust', `${accept ? 'قبول' : 'رفض'} تظلم إنذار رفع (${s!.action})`, { id: s!.id }, 'info').catch(() => undefined);
    return { ok: true };
  });
  on('POST', '/api/v2/admin/trust/badges/:userId', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c);
    const userId = c.p[0]!;
    const action = str(b.action, 20);
    if (action === 'grant') {
      const tier = (['user', 'store', 'official'] as BadgeTier[]).find((t) => t === b.tier) ?? 'user';
      const exists = await c.env.DB.prepare('SELECT id FROM users WHERE id=?').bind(userId).first();
      if (!exists) fail(404, 'no_user', 'العضو مش موجود');
      await B.grant(c.env, userId, tier, `owner:${who}`, b.domain ? B.normDomain(str(b.domain, 140)) : null);
    } else if (action === 'revoke') await B.revoke(c.env, userId, str(b.reason, 300) || 'قرار الإدارة', `owner:${who}`);
    else if (action === 'appeal-accept') { const v = await B.getVerification(c.env, userId); if (v) await B.grant(c.env, userId, v.tier, `owner:${who}`); }
    else if (action === 'appeal-reject') await c.env.DB.prepare("UPDATE verification SET appeal_status='rejected', updated_at=? WHERE user_id=?").bind(nowIso(), userId).run();
    else fail(400, 'bad_action', 'إجراء مش معروف');
    await opsLog(c.env, who, 'trust', `شارة التوثيق: ${action} لـ ${userId}`, { tier: b.tier, reason: b.reason }, 'info').catch(() => undefined);
    return { ok: true };
  });
}
