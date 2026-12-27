// Safqa edge API — Cloudflare Worker (free tier): D1 + KV + Workers AI.
import * as admin from './admin';
import { agentReply, agents, agentById, aiBudgetLeft, allRules, escalation } from './ai';
import * as auth from './auth';
import type { Authed } from './auth';
import * as C from './community';
import { registerCommunityV2 } from './community-v2';
import { registerCommunitySentinelHook } from './community-guard';
import * as pay from './payments';
import { categoryPass, revertCategoryFixes } from './catalog/catfix';
import { loadSnapshot, maybeRebuildSnapshot, searchSnapshot, storeSnapshot } from './snapshot';
import * as T from './telegram';
import { registerHub, statsCached } from './hub';
import { registerHubSync } from './hub-sync';
import { bustMicro, d1QuotaMessage, isD1Quota, jobKind, startJob } from './jobs';
import { registerOwnerTools } from './owner-tools';
import { registerGate } from './gate';
import { registerAccess } from './access';
import { registerGames } from './games';
import { registerGateV3 } from './gate-v3';
import { registerNamedInvites } from './gate-named';
import { registerShield, shieldScan } from './shield';
import { registerSentinel } from './security/sentinel-routes';
import { evaluateRuleViolation, makeActorKey, sentinelResponse } from './security/sentinel';
import { scanPayloadForAttack } from './security/rules-engine';
import { brainTick, registerBrain } from './brain';
import { opsTick, registerOps } from './ops';
import { autopilotTick, notifyOwner } from './autopilot';
import { tierById } from './tiers';
import * as V5 from './catalog/api';
import { maybeBuildHomeDeals } from './catalog/home-deals';
import { tursoCounts, tursoReadMode } from './catalog/shard';
import { reconcileCounters } from './catalog/counters';
import * as Ingest from './catalog/ingest';
import * as Hunter from './catalog/hunter';
import * as Budget from './infra/budget';
import { installSubreqCounter, resetSubreq, step, summary as subreqSummary } from './infra/subreq';
import { isTursoPrimary, routedDb, tursoBlockedRecently } from './infra/tursodb';
import { ensureState } from './infra/state';
import * as Smart from './catalog/smart';
import { registerSystems } from './systems/api';
import { registerConnections } from './connections-api';
import { registerE2E } from './chat/e2e';
import { registerChatAdmin } from './chat/reports';
import { eventsTick, registerEvents } from './events/events';
import { registerNews } from './news/news';
import * as Mod from './moderation';
export { ChatDO } from './chat/e2e';
export { LiveDealsDO } from './live/do';
import { hubPing, registerHubLive, registerLive } from './live/routes';
import { flushLive, pendingLive } from './live/deals';
import { registerTrust } from './trust/api';
import { agg, leaderboardStale, registerFeatures30 } from './features30';
import { uptimeTick } from './systems/uptime';
import * as Sec from './security/audit';
import * as Bodies from './security/bodies';
import { registerRum } from './rum';
export { RateLimiterDO } from './security/limiter-do';
export { OrgDO } from './org/do';
import { orgTick, registerOrg } from './org/api';
import { registerAgentRoom } from './agent-room/api';
export { CatalogReplicaDO } from './failover/replica';
import * as FO from './failover/tiers';
import * as FOB from './failover/breaker';
import * as ExtT from './failover/ext';
import { clientIp, guard, originAllowed, securityHeaders } from './security/guard';
import * as TwoFA from './security/owner2fa';
import * as Def from './security/defense';
import { API_ROBOTS, _tarpitActive } from './security/threat';
import { purgeGuardData } from './abuse';
import * as SecAgents from './security/agents';
import * as D1G from './infra/d1guard';
import * as Strict from './infra/strict';
import { open as openField } from './security/crypto';
import { cairoDay, type Env, fail, HttpError, json, nowIso, parseJ, rateLimit, readJson, safeDecode, str, timingSafeEqual, uid, } from './util';

type Ctx = { req: Request; env: Env; url: URL; p: string[]; exec: ExecutionContext };
type H = (c: Ctx) => Promise<unknown> | unknown;
const routes: [string, RegExp, H][] = [];
const on = (m: string, path: string, h: H) => routes.push([m, new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, '([^/]+)')}$`), h]);

async function need(c: Ctx): Promise<Authed> {
  const a = await auth.authenticate(c.env, c.req);
  if (!a) fail(401, 'unauthorized', 'سجّل دخول الأول');
  return a as Authed;
}
const OPS_ALLOWED_ROUTES = new Set([
  'POST /api/v2/admin/snapshot',
  'GET /api/v2/owner/failover/export',
]);
const opsSecretOk = (c: Ctx) => {
  const h = c.req.headers.get('x-safqa-ops') ?? '';
  return Boolean(c.env.PUSH_SECRET) && h.length > 0 && timingSafeEqual(h, c.env.PUSH_SECRET);
};
async function needAdmin(c: Ctx): Promise<string> {
  // Scope PUSH_SECRET strictly to automation endpoints; all owner-critical routes require Google OAuth + 2FA.
  if (OPS_ALLOWED_ROUTES.has(`${c.req.method} ${c.url.pathname}`) && opsSecretOk(c)) return 'ops-secret';
  const a = await need(c);
  if (!a.admin) fail(403, 'forbidden', 'للإدارة بس');
  if (!a.user.google_sub) fail(403, 'google_only', 'دخول الإدارة بجوجل بس');
  if (!/^\/api\/v2\/admin\/2fa(\/|$)/.test(c.url.pathname)) await TwoFA.requireSecondFactor(c.env, c.req, a);
  return a.user.email;
}
/** Owner identity without the 2FA pass (used only by the 2FA endpoints themselves). */
async function needOwner(c: Ctx): Promise<Authed> {
  const a = await need(c);
  if (!a.admin || !a.user.google_sub) fail(403, 'forbidden', 'للإدارة بس');
  return a;
}
const body = (c: Ctx, max?: number) => readJson<Record<string, any>>(c.req, max);
registerHub(on, { need, needAdmin, body });
registerHubSync(on, { needAdmin });
registerRum(on, { needAdmin });
registerOwnerTools(on, { needAdmin, body });
registerGate(on, { needAdmin });
registerAccess(on, { needAdmin });
registerGames(on, { needAdmin });
registerGateV3(on, { needAdmin });
registerSentinel(on, { needAdmin });
registerNamedInvites(on, { needAdmin });
registerShield(on, { needAdmin });
registerBrain(on, { needAdmin, body });
registerOps(on, { needAdmin, body });
registerConnections(on, { needAdmin, body });
registerE2E(on, { need, needAdmin, body });
registerChatAdmin(on, { need, needAdmin, body });
registerEvents(on, { needAdmin, body });
registerNews(on, { need, needAdmin, body });
registerTrust(on, { need, needAdmin, body, auth: auth.authenticate });
registerOrg(on as never, { needAdmin: needAdmin as never, body: body as never }); // «🤖 فريق الذكاء الاصطناعي» (src/org)
registerAgentRoom(on as never, { needAdmin: needAdmin as never }); // غرفة مستقلة للوكلاء بدعوات وقبول صريح
registerFeatures30(on, { need, body });
registerCommunityV2(on, { need, needAdmin, body, auth: auth.authenticate });
// Bridge Community v2 real-time guard into Sentinel 30-rule SHA-256 hash-chained audit & Hub telemetry (Zero D1)
registerCommunitySentinelHook(async ({ env, userId, actionKind, guardResult }) => {
  if (guardResult.enforcement === 'allow') return null;
  const cg = guardResult.violation?.ruleId ?? guardResult.restriction?.ruleId ?? 'CG-00';
  const mapRule = (id: string): string => {
    if (id === 'CG-01' || id === 'CG-04') return 'CONT-02'; // hate / harassment / threats
    if (id === 'CG-02' || id === 'CG-03') return 'CONT-03'; // scam / phishing / fraud
    if (id === 'CG-05' || id === 'CG-06') return 'CONT-01'; // flood / spam
    if (id === 'CG-07' || id === 'CG-08') return 'CONT-04'; // PII / illegal content
    if (id === 'CG-09' || id === 'CG-10') return 'CONT-05'; // impersonation / fake discount
    if (id === 'CG-11' || id === 'CG-12') return 'SEC-01';  // media / malicious URL / payload
    return 'ENF-01';
  };
  await evaluateRuleViolation(
    env,
    `community:${userId}`,
    'community',
    mapRule(cg),
    `${cg}:${actionKind}:${guardResult.enforcement}`,
    `/api/v6/community/${actionKind}`,
  ).catch(() => undefined);
  return null;
});
registerLive(on as never); // ⚡ عروض لايف (src/live)
registerHubLive(on as never, needAdmin as never); // 🖥️ Hub live sync socket + early-live head-start setting

// ---------------- meta ----------------
// Health must never 503 on D1 quota: it is the liveness probe every page and monitor calls.
// ok=true means "the Worker answers users" (reads may come from failover tiers); the D1 state
// stays honest in `db` + `d1` fields (the /status budget card shows the same numbers).
const DEFERRED_IDX: [string, string][] = [
  ['catalog_brand_heat', 'CREATE INDEX IF NOT EXISTS catalog_brand_heat ON catalog (brand, heat DESC)'],
  ['catalog_cat_brand_heat', 'CREATE INDEX IF NOT EXISTS catalog_cat_brand_heat ON catalog (category, brand, heat DESC)'],
];
/** Builds at most ONE missing deferred index per call (the cron calls it once a day at 02:0x Cairo). */
async function deferredIndex(env: Env) {
  const have = new Set(((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='catalog'").all<{ name: string }>()).results ?? []).map((r) => r.name));
  const next = DEFERRED_IDX.find(([n]) => !have.has(n));
  if (!next) {
    await env.DB.prepare("INSERT INTO d1_migrations (name, applied_at) SELECT '0020_read_economy_indexes.sql', CURRENT_TIMESTAMP WHERE NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name='0020_read_economy_indexes.sql')").run().catch(() => undefined);
    return null;
  }
  Budget.setJob('migration');
  await env.DB.prepare(next[1]).run();
  console.log('idx built', next[0]);
  return next[0];
}
// 🧮 Strict D1 budget (2026-12-17): honest summary for /api/health and the Hub.
async function budgetSummary(env: Env) {
  const s = await FO.within(Strict.state(env), 1500).catch(() => null);
  if (!s) return null;
  return { system: 'strict-d1', level: s.level, throttled: s.throttled, enforce: s.cfg.enforce, today: { reads: s.used.readsDay, writes: s.used.writesDay }, hour: { reads: s.used.readsHour, writes: s.used.writesHour }, caps: s.caps, pct: s.pct, limits: Strict.LIMIT, backgroundStopsAtPct: s.cfg.bgPct, resetsAt: s.resetsAt, source: s.source };
}
on('GET', '/api/v2/admin/budget', async (c) => {
  await needAdmin(c);
  const [s, rep] = await Promise.all([Strict.state(c.env), Budget.report(c.env).catch(() => null)]);
  return { ok: true, state: s, limits: Strict.LIMIT, defaults: Strict.DEFAULT_CFG, mem: Strict.memStats(), topWrites: (rep?.jobs ?? []).slice(0, 10), topReads: (rep?.reads.jobs ?? []).slice(0, 10) };
});
on('POST', '/api/v2/admin/budget', async (c) => {
  const who = await needAdmin(c);
  const b = (await c.req.json().catch(() => ({}))) as Partial<Strict.StrictCfg> & { reset?: boolean };
  const cfg = await Strict.setCfg(c.env, b.reset ? Strict.DEFAULT_CFG : b);
  await admin.audit(c.env, who, 'budget.cfg', cfg).catch(() => undefined);
  await hubPing(c.env, 'budget');
  return { ok: true, cfg, state: await Strict.state(c.env) };
});
on('GET', '/api/health', async (c) => { const u = await D1G.usage(c.env).catch(() => null); const down = u?.level === 'critical'; const turso = isTursoPrimary(c.env); return { ok: true, db: turso ? (down ? 'turso_down' : 'turso') : down ? 'd1_quota' : u?.level === 'unknown' || !u ? 'unknown' : 'd1', edge: true, ...(turso && tursoBlockedRecently() ? { turso: 'quota_blocked', fallback: 'd1_backup_reads' } : {}), budget: await budgetSummary(c.env), at: nowIso(), ts: Date.now(), v: '7.3.1', ai: (await aiBudgetLeft(c.env).catch(() => 0)) > 0, d1: u ? { readPct: u.readPct, writePct: u.writePct, level: u.level } : null }; });
on('GET', '/api/v2/status', async (c) => ({
  ok: true, snapshot: parseJ((await c.env.DB.prepare("SELECT value FROM settings WHERE key='snapshot_meta'").first<{ value: string }>())?.value, null),
  aiAvailable: (await aiBudgetLeft(c.env).catch(() => 1)) > 0, telegram: T.tgEnabled(c.env) ? `https://t.me/${T.BOT_USERNAME}` : null, models: { chat: c.env.CHAT_MODEL, vision: c.env.VISION_MODEL },
}));
on('GET', '/api/v2/tiers', (c) => pay.tiersPublic(c.env));
on('GET', '/api/v2/rules', () => ({ rules: allRules, escalation, version: C.RULES_VERSION }));
on('GET', '/api/v2/announcements', async (c) => ({ items: (await c.env.DB.prepare('SELECT id,title,body,level,created_at FROM announcements WHERE active=1 ORDER BY created_at DESC LIMIT 5').all()).results }));

// ---------------- catalog (latest snapshot) ----------------
on('GET', '/api/v2/snapshot', async (c) => (await loadSnapshot(c.env)) ?? fail(404, 'no_snapshot', 'لسه مفيش أسعار'));
on('GET', '/api/products/search', async (c) => searchSnapshot((await loadSnapshot(c.env)) ?? fail(404, 'no_snapshot', 'no data'), c.url.searchParams));
on('GET', '/api/products/:id', async (c) => { const sn = await loadSnapshot(c.env); return sn?.products[c.p[0]!]?.detail ?? sn?.all.find((x) => x.id === c.p[0]) ?? fail(404, 'not_found', 'Product not found'); });
on('POST', '/api/v2/admin/snapshot', async (c) => {
  const who = await needAdmin(c);
  const snap = await body(c, 8_000_000);
  // A stale external push (the retired daily script) must never replace a newer live build.
  const built = await c.env.KV.get('snapshot:built').catch(() => null);
  if (built && Date.parse(String((snap as { recordedAt?: string }).recordedAt ?? '')) < Date.parse(built)) return { ok: true, skipped: 'older_than_live_snapshot', live: built };
  const r = await storeSnapshot(c.env, snap as never);
  const tgN = T.tgEnabled(c.env) ? await T.processPriceDrops(c.env, r.drops) : 0;
  // In-app alerts for watchers (and Telegram for linked accounts) on their watched items.
  let watchN = 0;
  for (const d of r.drops) {
    const ws = (await c.env.DB.prepare('SELECT w.user_id, w.target, t.chat_id FROM watchlist w LEFT JOIN tg_links t ON t.user_id=w.user_id AND t.subscribed=1 WHERE w.product_id=?').bind(d.id).all<{ user_id: string; target: number | null; chat_id: string | null }>()).results;
    for (const w of ws) {
      const hit = w.target != null && d.price <= w.target;
      await c.env.DB.prepare('INSERT INTO alerts (id,user_id,type,title,body,product_id,read,created_at) VALUES (?,?,?,?,?,?,0,?)')
        .bind(uid('al_'), w.user_id, hit ? 'target_hit' : 'price_drop', hit ? `🎯 ${d.title} وصل للسعر اللي عايزه` : `📉 ${d.title} نزل ${Math.round(d.pct)}%`, `من ${Math.round(d.old)} لـ ${Math.round(d.price)} جنيه في ${d.store ?? ''}`, d.id, nowIso()).run();
      if (w.chat_id) await T.enqueue(c.env, w.chat_id, `${hit ? '🎯' : '📉'} <b>${d.title}</b> في قايمة متابعتك ${hit ? 'وصل للسعر اللي حددته!' : `نزل ${Math.round(d.pct)}%`}\n💸 ${Math.round(d.old)} ← <b>${Math.round(d.price)} ج</b>`, [[{ text: '🛒 افتح', url: `${c.env.SITE_URL}/product/${d.id}` }]]);
      watchN++;
    }
  }
  c.exec.waitUntil(T.drainOutbox(c.env));
  return { ok: true, products: r.products, drops: r.drops.length, telegramQueued: tgN, watchAlerts: watchN, by: who === 'ops-secret' ? 'refresh' : 'admin' };
});

// ---------------- auth (same contract as the static demo / Node API) ----------------
/** Hidden honeypot fields on the sign-in/up forms: people never see them, form-filling bots fill them. */
async function formTrap(c: Ctx, b: Record<string, unknown>, form: string) {
  const hp = ['website', 'hp_url', 'fax'].map((k) => b[k]).find((x) => typeof x === 'string' && x.trim());
  if (!hp) return;
  const ip = clientIp(c.req);
  Sec.secEvent('form_trap', ip, { path: `/api/auth/${form}`, detail: String(hp).slice(0, 80) });
  await Def.strike(c.env, ip, 40, `form-trap:${form}`, { path: `/api/auth/${form}`, ua: c.req.headers.get('user-agent') ?? '' });
  fail(form === 'login' ? 401 : 400, form === 'login' ? 'invalid_credentials' : 'invalid_body', form === 'login' ? 'الإيميل أو الباسورد غلط' : 'البيانات مش صحيحة'); // look like a normal failure
}
on('POST', '/api/auth/register', async (c) => {
  if (!(await rateLimit(c.env, `reg:${c.req.headers.get('cf-connecting-ip')}`, 10, 3600))) fail(429, 'rate_limited', 'محاولات كتير');
  const b = await body(c);
  await formTrap(c, b, 'register');
  return auth.register(c.env, b);
});
on('POST', '/api/auth/login', async (c) => {
  if (!(await rateLimit(c.env, `login:${c.req.headers.get('cf-connecting-ip')}`, 20, 600))) fail(429, 'rate_limited', 'محاولات كتير — استنى 10 دقايق');
  const b = await body(c);
  await formTrap(c, b, 'login');
  return auth.login(c.env, b, clientIp(c.req));
});
on('POST', '/api/auth/google', async (c) => {
  if (!(await rateLimit(c.env, `gauth:${clientIp(c.req) ?? 'anon'}`, 20, 600))) fail(429, 'rate_limited', 'محاولات كتير — استنى 10 دقايق');
  return auth.google(c.env, await body(c), clientIp(c.req));
});
on('POST', '/api/auth/refresh', async (c) => {
  if (!(await rateLimit(c.env, `refresh:${clientIp(c.req) ?? 'anon'}`, 60, 600))) fail(429, 'rate_limited', 'محاولات كتير — استنى 10 دقايق');
  return auth.refresh(c.env, await body(c), clientIp(c.req));
});
on('POST', '/api/auth/logout', async (c) => auth.logout(c.env, await body(c)));
on('POST', '/api/auth/forgot', async () => ({ ok: true, demoCode: null, message: 'لو حسابك متسجل بإيميل Gmail، ادخل بزرار «المواصلة باستخدام Google» بنفس الإيميل وغيّر الباسورد من حسابي.' }));
on('GET', '/api/auth/me', async (c) => auth.publicUser((await need(c)).user, c.env));
on('PATCH', '/api/auth/me', async (c) => {
  const a = await need(c);
  const b = await body(c);
  const name = str(b.name, 60);
  await c.env.DB.prepare('UPDATE users SET name=COALESCE(?,name), locale=COALESCE(?,locale), bio=COALESCE(?,bio), city=COALESCE(?,city) WHERE id=?')
    .bind(name.length >= 2 ? name : null, b.locale === 'en' || b.locale === 'ar' ? b.locale : null, typeof b.bio === 'string' ? str(b.bio, 300) : null, typeof b.city === 'string' ? str(b.city, 60) : null, a.user.id).run();
  return auth.publicUser((await auth.getUser(c.env, a.user.id))!, c.env);
});
on('POST', '/api/auth/password', async (c) => auth.changePassword(c.env, (await need(c)).user, await body(c)));
on('POST', '/api/auth/logout-all', async (c) => {
  const a = await need(c);
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(a.user.id), c.env.DB.prepare('UPDATE users SET token_version=token_version+1 WHERE id=?').bind(a.user.id)]);
  return { ok: true };
});
on('DELETE', '/api/auth/me', async (c) => { await deleteAccount(c.env, (await need(c)).user.id); return { ok: true }; });

/** Permanent account deletion (the user's own request, or the audit-test cleanup below). */
async function deleteAccount(env: Env, id: string): Promise<void> {
  await env.DB.batch(['sessions', 'watchlist', 'alerts', 'user_kv', 'xp_log', 'group_members'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id=?`).bind(id)).concat([
    env.DB.prepare("UPDATE posts SET text='[محذوف]', attachments='[]', status='deleted' WHERE author_id=?").bind(id),
    env.DB.prepare("UPDATE comments SET text='[محذوف]', status='deleted' WHERE author_id=?").bind(id),
    env.DB.prepare("UPDATE messages SET text='[محذوف]', status='deleted' WHERE author_id=?").bind(id),
    env.DB.prepare('DELETE FROM reviews WHERE author_id=?').bind(id),
    env.DB.prepare('UPDATE tg_links SET user_id=NULL WHERE user_id=?').bind(id),
    env.DB.prepare('DELETE FROM users WHERE id=?').bind(id),
  ]));
  // Privacy policy (2026-12-09): the smart-notification interest model and follows go too. Separate, tolerant
  // statements — a table that is not migrated on some database must never make account deletion fail.
  for (const t of ['notif_prefs', 'follows']) await env.DB.prepare(`DELETE FROM ${t} WHERE user_id=?`).bind(id).run().catch(() => undefined);
}

// ---------------- watchlist / alerts / settings (synced) ----------------
async function cardOf(env: Env, id: string) {
  if (/^p[0-9a-f]{20}$/.test(id)) { const r = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(id).first<Record<string, any>>(); return r ? V5.toCard(r) : null; }
  const s = await loadSnapshot(env);
  return s?.all.find((p) => p.id === id) ?? s?.products[id]?.detail ?? null;
}
on('GET', '/api/watchlist', async (c) => {
  const a = await need(c);
  const rows = (await c.env.DB.prepare('SELECT * FROM watchlist WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(a.user.id).all<Record<string, any>>()).results;
  const items = [];
  for (const r of rows) {
    const product = await cardOf(c.env, r.product_id);
    if (product) items.push({ id: r.id, targetPriceEgp: r.target, createdAt: r.created_at, product });
  }
  return { items };
});
on('POST', '/api/watchlist', async (c) => {
  const a = await need(c);
  const b = await body(c);
  const product = await cardOf(c.env, str(b.productId, 80));
  if (!product) fail(404, 'not_found', 'Product not found');
  const limit = tierById(auth.effectiveTier(a.user))?.limits.watchlist ?? 10;
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM watchlist WHERE user_id=?').bind(a.user.id).first<{ n: number }>();
  const existing = await c.env.DB.prepare('SELECT * FROM watchlist WHERE user_id=? AND product_id=?').bind(a.user.id, b.productId).first<Record<string, any>>();
  if (existing) return { id: existing.id, targetPriceEgp: existing.target, createdAt: existing.created_at, product };
  if ((n?.n ?? 0) >= limit) fail(402, 'tier_limit', `باقتك بتسمح بـ ${limit} منتج في المراقبة — رقّي باقتك عشان تتابع أكتر 🥈👑💎`);
  const id = uid('w_');
  await c.env.DB.prepare('INSERT INTO watchlist (id,user_id,product_id,target,created_at) VALUES (?,?,?,?,?)').bind(id, a.user.id, b.productId, b.targetPriceEgp ?? null, nowIso()).run();
  return json({ id, targetPriceEgp: b.targetPriceEgp ?? null, createdAt: nowIso(), product }, 201);
});
on('PATCH', '/api/watchlist/:id', async (c) => {
  const a = await need(c);
  const b = await body(c);
  await c.env.DB.prepare('UPDATE watchlist SET target=? WHERE id=? AND user_id=?').bind(b.targetPriceEgp ?? null, c.p[0], a.user.id).run();
  const r = await c.env.DB.prepare('SELECT * FROM watchlist WHERE id=? AND user_id=?').bind(c.p[0], a.user.id).first<Record<string, any>>();
  if (!r) fail(404, 'not_found', 'Not in your watchlist');
  return { id: r!.id, targetPriceEgp: r!.target, createdAt: r!.created_at, product: await cardOf(c.env, r!.product_id) };
});
on('DELETE', '/api/watchlist/:id', async (c) => {
  const a = await need(c);
  await c.env.DB.prepare('DELETE FROM watchlist WHERE id=? AND user_id=?').bind(c.p[0], a.user.id).run();
  return { ok: true };
});
on('GET', '/api/alerts', async (c) => {
  const a = await need(c);
  const rows = (await c.env.DB.prepare('SELECT * FROM alerts WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(a.user.id).all<Record<string, any>>()).results;
  return { items: rows.map((r) => ({ id: r.id, type: r.type, title: r.title, body: r.body, read: Boolean(r.read), createdAt: r.created_at, productId: r.product_id })) };
});
on('POST', '/api/alerts/:id/read', async (c) => {
  const a = await need(c);
  await c.env.DB.prepare('UPDATE alerts SET read=1 WHERE id=? AND user_id=?').bind(c.p[0], a.user.id).run();
  return { ok: true };
});
const defaultSettings = { channels: { webpush: true, email: false, telegram: false }, minDropPct: 5, quietHours: null };
on('GET', '/api/alerts/settings', async (c) => {
  const a = await need(c);
  const linked = await c.env.DB.prepare('SELECT chat_id FROM tg_links WHERE user_id=?').bind(a.user.id).first<{ chat_id: string }>();
  return { ...defaultSettings, ...parseJ(a.user.settings, {}), telegramChatId: linked?.chat_id ?? null, expoPushToken: null, hasWebPush: false };
});
on('PATCH', '/api/alerts/settings', async (c) => {
  const a = await need(c);
  const next = { ...parseJ(a.user.settings, {}), ...(await body(c)) };
  delete (next as Record<string, unknown>).telegramChatId;
  await c.env.DB.prepare('UPDATE users SET settings=? WHERE id=?').bind(JSON.stringify(next).slice(0, 8000), a.user.id).run();
  return { ...defaultSettings, ...next, telegramChatId: null, expoPushToken: null, hasWebPush: false };
});
on('POST', '/api/alerts/test', async (c) => {
  const a = await need(c);
  const alert = { id: uid('al_'), type: 'price_drop', title: 'تجربة تنبيه من صفقة 🔔', body: 'التنبيهات شغالة ومتزامنة بين الموقع والتطبيق.', read: false, createdAt: nowIso(), productId: null };
  await c.env.DB.prepare('INSERT INTO alerts (id,user_id,type,title,body,read,created_at) VALUES (?,?,?,?,?,0,?)').bind(alert.id, a.user.id, alert.type, alert.title, alert.body, alert.createdAt).run();
  return alert;
});
on('POST', '/api/push/:x', () => ({ ok: true }));

// ---------------- generic per-user sync (prefs, collections, profile extras…) ----------------
on('GET', '/api/v2/sync', async (c) => {
  const a = await need(c);
  const rows = (await c.env.DB.prepare('SELECT key, value, updated_at FROM user_kv WHERE user_id=?').bind(a.user.id).all<{ key: string; value: string; updated_at: string }>()).results;
  return { items: Object.fromEntries(rows.map((r) => [r.key, { value: parseJ(r.value, null), updatedAt: r.updated_at }])) };
});
on('PUT', '/api/v2/sync/:key', async (c) => {
  const a = await need(c);
  const key = c.p[0]!.slice(0, 60);
  const b = await body(c, 70_000);
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM user_kv WHERE user_id=?').bind(a.user.id).first<{ n: number }>();
  if ((n?.n ?? 0) >= 60) fail(413, 'too_many_keys', 'Sync limit');
  const at = str(b.updatedAt, 40) || nowIso();
  const cur = await c.env.DB.prepare('SELECT updated_at FROM user_kv WHERE user_id=? AND key=?').bind(a.user.id, key).first<{ updated_at: string }>();
  if (cur && cur.updated_at > at) return { ok: false, conflict: true, updatedAt: cur.updated_at }; // last write wins
  await c.env.DB.prepare('INSERT OR REPLACE INTO user_kv (user_id,key,value,updated_at) VALUES (?,?,?,?)').bind(a.user.id, key, JSON.stringify(b.value ?? null), at).run();
  return { ok: true, updatedAt: at };
});
on('GET', '/api/v2/me', async (c) => {
  const a = await need(c);
  const pen = (await c.env.DB.prepare('SELECT * FROM penalties WHERE user_id=? ORDER BY created_at DESC LIMIT 30').bind(a.user.id).all()).results;
  const tgl = await c.env.DB.prepare('SELECT chat_id FROM tg_links WHERE user_id=?').bind(a.user.id).first();
  return { user: auth.publicUser(a.user, c.env), rank: C.rankOf(a.user.xp), ranks: C.ranks, penalties: pen, telegramLinked: Boolean(tgl), xpLog: (await c.env.DB.prepare('SELECT amount, reason, at FROM xp_log WHERE user_id=? ORDER BY id DESC LIMIT 30').bind(a.user.id).all()).results };
});

// ---------------- rules & moderation ----------------
on('POST', '/api/v2/rules/accept', async (c) => {
  const a = await need(c);
  const first = !a.user.rules_version;
  await c.env.DB.prepare('UPDATE users SET rules_version=? WHERE id=?').bind(C.RULES_VERSION, a.user.id).run();
  if (first) { await C.grantXp(c.env, a.user.id, C.XP.rules, 'rules'); await C.grantBadge(c.env, a.user, 'law-abiding'); }
  return { ok: true, version: C.RULES_VERSION };
});
on('GET', '/api/v2/moderation/log', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT p.id, p.rules, p.action, p.until, p.points, p.agent_id, p.where_, p.source, p.created_at, p.appeal_status, p.appeal_reply, u.handle FROM penalties p LEFT JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 50').all<Record<string, any>>()).results;
  return { items: rows.map((r) => ({ ...r, rules: parseJ(r.rules, []), member: r.handle ? `@${String(r.handle).slice(0, 3)}•••` : 'عضو' })) };
});
on('POST', '/api/v2/moderation/appeals', async (c) => {
  const a = await need(c);
  const b = await body(c);
  const r = await c.env.DB.prepare("UPDATE penalties SET appeal_text=?, appeal_status='pending', appeal_at=? WHERE id=? AND user_id=? AND appeal_status IS NULL").bind(str(b.text, 1000), nowIso(), str(b.penaltyId, 60), a.user.id).run();
  if (!r.meta.changes) fail(400, 'cannot_appeal', 'مينفعش تتظلم على العقوبة دي (أو اتظلمت قبل كده)');
  c.exec.waitUntil(new Promise((res) => setTimeout(res, 21_000)).then(() => C.judgeAppeals(c.env)).catch((e) => console.log('judgeAppeals', String(e).slice(0, 120))));
  return { ok: true, messageAr: '⚖️ التظلم وصل للقاضية سلمى (🤖 وكيلة ذكية) وهتحكم فيه خلال دقيقة.' };
});
on('POST', '/api/v2/moderation/check', async (c) => {
  const a = await need(c);
  const b = await body(c);
  const r = await C.enforce(c.env, a, str(b.text, 4000), str(b.where, 20) || 'community', Array.isArray(b.files) ? b.files : [], str(b.contentId, 60) || 'external');
  return r ? { ok: false, ...r } : { ok: true };
});

// ---------------- media uploads (KV, small files; R2 isn't enabled on the free account) ----------------
on('POST', '/api/v2/media', async (c) => {
  const a = await need(c);
  const type = (c.req.headers.get('content-type') ?? '').split(';')[0]!;
  if (!/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm)|application\/pdf)$/.test(type)) fail(415, 'unsupported', 'نوع الملف مش مسموح (صور، فيديو mp4/webm، PDF)');
  const max = type.startsWith('video/') ? 12_000_000 : 3_000_000;
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength > max) fail(413, 'too_large', `أقصى حجم ${Math.round(max / 1e6)} ميجا`);
  if (!(await rateLimit(c.env, `kvw:${cairoDay()}`, 700, 86400))) fail(429, 'daily_cap', 'وصلنا للحد اليومي للرفع المجاني — جرّب بكرة');
  if (!(await rateLimit(c.env, `up:${a.user.id}`, 30, 86400))) fail(429, 'rate_limited', 'رفعت ملفات كتير النهارده');
  const id = uid('f_');
  const name = str(c.url.searchParams.get('name'), 120) || 'file';
  await c.env.KV.put(`media:${id}`, buf, { expirationTtl: 365 * 86400, metadata: { type, name } });
  await c.env.DB.prepare('INSERT INTO media (id,user_id,name,type,size,created_at) VALUES (?,?,?,?,?,?)').bind(id, a.user.id, name, type, buf.byteLength, nowIso()).run();
  return { id, name, type, size: buf.byteLength, url: `/api/v2/media/${id}` };
});
on('GET', '/api/v2/media/:id', async (c) => {
  const r = await c.env.KV.getWithMetadata<{ type: string }>(`media:${c.p[0]}`, 'arrayBuffer');
  if (!r.value) fail(404, 'not_found', 'File not found');
  return new Response(r.value, { headers: { 'content-type': r.metadata?.type ?? 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } });
});

// ---------------- community ----------------
on('GET', '/api/v2/community/feed', async (c) => {
  await C.ensureSeed(c.env);
  const g = c.url.searchParams.get('group');
  const before = c.url.searchParams.get('before') ?? '9999';
  const posts = (await c.env.DB.prepare(`SELECT * FROM posts WHERE status='visible' AND created_at < ? ${g ? 'AND group_id=?' : ''} ORDER BY pinned DESC, created_at DESC LIMIT 30`).bind(before, ...(g ? [g] : [])).all<Record<string, any>>()).results;
  const ids = posts.map((p) => p.id);
  const comments = ids.length ? (await c.env.DB.prepare(`SELECT * FROM comments WHERE status='visible' AND post_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at LIMIT 500`).bind(...ids).all<Record<string, any>>()).results : [];
  const authors = await C.authorsFor(c.env, [...posts.map((p) => p.author_id), ...comments.map((x) => x.author_id)]);
  const groups = (await c.env.DB.prepare('SELECT g.*, (SELECT COUNT(*) FROM group_members m WHERE m.group_id=g.id) AS members FROM groups_ g').all()).results;
  return {
    groups, authors,
    posts: posts.map((p) => ({ id: p.id, authorId: p.author_id, groupId: p.group_id, text: p.text, attachments: parseJ(p.attachments, []), productId: p.product_id, kind: p.kind, reactions: parseJ(p.reactions, {}), pinned: Boolean(p.pinned), warned: p.warned, at: p.created_at,
      comments: comments.filter((x) => x.post_id === p.id).map((x) => ({ id: x.id, authorId: x.author_id, text: x.text, attachments: parseJ(x.attachments, []), reactions: parseJ(x.reactions, {}), at: x.created_at, warned: x.warned })) })),
  };
});
async function requireRules(a: Authed) {
  if (a.user.rules_version !== C.RULES_VERSION) fail(428, 'rules_required', 'لازم توافق على قوانين المجتمع الأول ⚖️');
}
on('POST', '/api/v2/community/posts', async (c) => {
  const a = await need(c);
  await requireRules(a);
  const b = await body(c);
  const text = str(b.text, 4000);
  const attachments = C.cleanAttachments(b.attachments);
  if (!text && !attachments.length) fail(400, 'empty', 'اكتب حاجة');
  const id = uid('p_');
  const verdict = await C.enforce(c.env, a, text, 'community', attachments, id);
  if (verdict?.blocked) return json({ ok: false, ...verdict }, 422);
  await C.ensureSeed(c.env);
  await c.env.DB.prepare('INSERT INTO posts (id,author_id,group_id,text,attachments,product_id,kind,warned,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(id, a.user.id, str(b.groupId, 40) || 'general', text, JSON.stringify(attachments), str(b.productId, 80) || null, b.kind === 'deal' ? 'deal' : 'post', verdict ? verdict.penalty.rules.join(',') : null, nowIso()).run();
  await C.grantXp(c.env, a.user.id, C.XP.post, 'post');
  await C.grantBadge(c.env, a.user, 'first-post');
  if (attachments.some((x) => x.type.startsWith('image/'))) await C.grantBadge(c.env, a.user, 'photographer');
  // The group host agent replies to questions with a real AI answer.
  if (/[?؟]/.test(text)) c.exec.waitUntil((async () => {
    const g = await c.env.DB.prepare('SELECT host FROM groups_ WHERE id=?').bind(str(b.groupId, 40) || 'general').first<{ host: string }>();
    const ans = await agentReply(c.env, g?.host ?? 'hoda', text, { where: 'تعليق على منشور في مجتمع صفقة', userName: a.user.name });
    await c.env.DB.prepare('INSERT INTO comments (id,post_id,author_id,text,agent_id,created_at) VALUES (?,?,?,?,?,?)').bind(uid('c_'), id, `agent:${ans.agentId}`, ans.text, ans.agentId, nowIso()).run();
  })().catch((e) => console.log('post agentReply', String(e).slice(0, 120))));
  return { ok: true, id, warning: verdict?.penalty ?? null };
});
on('POST', '/api/v2/community/posts/:id/comments', async (c) => {
  const a = await need(c);
  await requireRules(a);
  const b = await body(c);
  const text = str(b.text, 2000);
  if (!text) fail(400, 'empty', 'اكتب تعليق');
  const id = uid('c_');
  const verdict = await C.enforce(c.env, a, text, 'community', [], id);
  if (verdict?.blocked) return json({ ok: false, ...verdict }, 422);
  await c.env.DB.prepare('INSERT INTO comments (id,post_id,author_id,text,attachments,warned,created_at) VALUES (?,?,?,?,?,?,?)').bind(id, c.p[0], a.user.id, text, JSON.stringify(C.cleanAttachments(b.attachments)), verdict ? verdict.penalty.rules.join(',') : null, nowIso()).run();
  await C.grantXp(c.env, a.user.id, C.XP.comment, 'comment');
  const mention = text.match(/@([a-z]+)/i)?.[1]?.toLowerCase();
  if (mention && agentById(mention)) c.exec.waitUntil((async () => {
    const ans = await agentReply(c.env, mention, text, { where: 'رد على تعليق في مجتمع صفقة', userName: a.user.name });
    await c.env.DB.prepare('INSERT INTO comments (id,post_id,author_id,text,agent_id,created_at) VALUES (?,?,?,?,?,?)').bind(uid('c_'), c.p[0], `agent:${ans.agentId}`, ans.text, ans.agentId, nowIso()).run();
  })().catch((e) => console.log('comment agentReply', String(e).slice(0, 120))));
  return { ok: true, id, warning: verdict?.penalty ?? null };
});
on('DELETE', '/api/v2/community/posts/:id', async (c) => {
  const a = await need(c);
  await c.env.DB.prepare("UPDATE posts SET status='deleted' WHERE id=? AND author_id=?").bind(c.p[0], a.user.id).run();
  return { ok: true };
});
on('POST', '/api/v2/community/react', async (c) => {
  const a = await need(c);
  const b = await body(c);
  const table = { post: 'posts', comment: 'comments', message: 'messages' }[str(b.type, 10)];
  const emoji = str(b.emoji, 8);
  if (!table || !emoji) fail(400, 'invalid', 'invalid');
  const row = await c.env.DB.prepare(`SELECT reactions, author_id FROM ${table} WHERE id=?`).bind(str(b.id, 60)).first<{ reactions: string; author_id: string }>();
  if (!row) fail(404, 'not_found', 'مش موجود');
  const r = C.toggle(parseJ(row!.reactions, {}), emoji, a.user.id);
  const targetId = str(b.id, 60);
  await c.env.DB.prepare(`UPDATE ${table} SET reactions=? WHERE id=?`).bind(JSON.stringify(r), targetId).run();
  if (row!.author_id !== a.user.id && !row!.author_id.startsWith('agent:') && r[emoji]?.includes(a.user.id)) {
    const xpKey = `rxp:${a.user.id}:${str(b.type, 10)}:${targetId}`;
    const already = await c.env.KV.get(xpKey).catch(() => null);
    if (!already) {
      await c.env.KV.put(xpKey, '1', { expirationTtl: 30 * 86400 }).catch(() => undefined);
      await C.grantXp(c.env, row!.author_id, C.XP.reactionReceived, 'reaction');
    }
  }
  return { ok: true, reactions: r };
});
on('POST', '/api/v2/groups', async (c) => {
  const a = await need(c);
  await requireRules(a);
  if (auth.effectiveTier(a.user) === 'free' && a.user.xp < 150) fail(402, 'tier_limit', 'إنشاء جروب متاح من رتبة «صياد عروض» أو الباقة الفضية 🥈');
  const b = await body(c);
  const name = str(b.name, 40);
  if (name.length < 3) fail(400, 'invalid', 'اسم الجروب قصير');
  const v = await C.enforce(c.env, a, `${name} ${str(b.desc, 200)}`, 'community', [], 'group');
  if (v?.blocked) return json({ ok: false, ...v }, 422);
  const id = uid('g_');
  await c.env.DB.prepare('INSERT INTO groups_ (id,name,name_en,descr,emoji,color,host,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, name, name, str(b.desc, 200), str(b.emoji, 8) || '👥', str(b.color, 10) || '#0ea5e9', 'karim', a.user.id, nowIso()).run();
  await c.env.DB.prepare('INSERT INTO group_members (group_id,user_id,at) VALUES (?,?,?)').bind(id, a.user.id, nowIso()).run();
  return { ok: true, id };
});
on('POST', '/api/v2/groups/:id/join', async (c) => {
  const a = await need(c);
  const r = await c.env.DB.prepare('INSERT OR IGNORE INTO group_members (group_id,user_id,at) VALUES (?,?,?)').bind(c.p[0], a.user.id, nowIso()).run();
  if (!r.meta.changes) await c.env.DB.prepare('DELETE FROM group_members WHERE group_id=? AND user_id=?').bind(c.p[0], a.user.id).run();
  return { ok: true, joined: Boolean(r.meta.changes) };
});
on('GET', '/api/v2/leaderboard', async (c) => agg(c.env, 'lb:v2', 1800, async () => {
  const rows = (await c.env.DB.prepare('SELECT id,name,picture,handle,tier,tier_until,xp,badges,created_at FROM users ORDER BY xp DESC LIMIT 50').all<auth.UserRow>()).results;
  return { items: rows.map((r) => ({ ...auth.memberCard(r), rank: C.rankOf(r.xp) })), ranks: C.ranks };
}));
on('GET', '/api/v2/members/:id', async (c) => {
  const u = await auth.getUser(c.env, c.p[0]!);
  if (!u) fail(404, 'not_found', 'العضو مش موجود');
  return { ...auth.memberCard(u!), bio: u!.bio, city: u!.city, rank: C.rankOf(u!.xp), posts: (await c.env.DB.prepare("SELECT id,text,created_at FROM posts WHERE author_id=? AND status='visible' ORDER BY created_at DESC LIMIT 10").bind(u!.id).all()).results };
});

// ---------------- chat (rooms + DMs, polling) ----------------
on('GET', '/api/v2/chat/rooms', async (c) => {
  await C.ensureSeed(c.env);
  const rooms = (await c.env.DB.prepare("SELECT r.*, (SELECT COUNT(*) FROM messages m WHERE m.room_id=r.id AND m.created_at > ?) AS today FROM rooms r WHERE kind='room'").bind(new Date(Date.now() - 86400_000).toISOString()).all()).results;
  return { rooms };
});
on('POST', '/api/v2/chat/dm/:userId', async (c) => {
  const a = await need(c);
  const other = await auth.getUser(c.env, c.p[0]!);
  if (!other || other.id === a.user.id) fail(404, 'not_found', 'العضو مش موجود');
  const id = `dm:${[a.user.id, other!.id].sort().join('|')}`;
  await c.env.DB.prepare("INSERT OR IGNORE INTO rooms (id,name,kind,created_at) VALUES (?,?, 'dm', ?)").bind(id, 'رسائل خاصة', nowIso()).run();
  return { id, with: auth.memberCard(other!) };
});
on('GET', '/api/v2/chat/dms', async (c) => {
  const a = await need(c);
  const rows = (await c.env.DB.prepare("SELECT id FROM rooms WHERE kind='dm' AND id LIKE ? LIMIT 100").bind(`%${a.user.id}%`).all<{ id: string }>()).results;
  const others = rows.map((r) => r.id.slice(3).split('|').find((x) => x !== a.user.id)!);
  return { items: rows.map((r, i) => ({ id: r.id, with: others[i] })), authors: await C.authorsFor(c.env, others) };
});
async function canRead(c: Ctx, room: string): Promise<Authed | null> {
  if (!room.startsWith('dm:')) return auth.authenticate(c.env, c.req);
  const a = await need(c);
  if (!room.slice(3).split('|').includes(a.user.id)) fail(403, 'forbidden', 'مش مسموح');
  return a;
}
on('GET', '/api/v2/chat/rooms/:id/messages', async (c) => {
  const room = safeDecode(c.p[0]!);
  await canRead(c, room);
  const after = Number(c.url.searchParams.get('after') ?? 0);
  const rows = (await c.env.DB.prepare(after ? "SELECT * FROM messages WHERE room_id=? AND seq>? AND status='visible' ORDER BY seq LIMIT 100" : "SELECT * FROM (SELECT * FROM messages WHERE room_id=? AND status='visible' ORDER BY seq DESC LIMIT 60) ORDER BY seq").bind(...(after ? [room, after] : [room])).all<Record<string, any>>()).results;
  return {
    messages: rows.map((m) => ({ id: m.id, seq: m.seq, authorId: m.author_id, text: m.text, attachments: parseJ(m.attachments, []), reactions: parseJ(m.reactions, {}), productId: m.product_id, agentId: m.agent_id, ai: Boolean(m.agent_id), system: Boolean(m.system), at: m.created_at })),
    authors: await C.authorsFor(c.env, rows.map((m) => m.author_id)),
    pollMs: 4000,
  };
});
on('POST', '/api/v2/chat/rooms/:id/messages', async (c) => {
  const room = safeDecode(c.p[0]!);
  const a = (await canRead(c, room)) ?? (await need(c));
  await requireRules(a);
  if (!(await rateLimit(c.env, `chat:${a.user.id}`, 8, 30))) fail(429, 'flood', 'براحة شوية — رسايل كتير ورا بعض (المادة 3.3)');
  const b = await body(c);
  const text = str(b.text, 2000);
  const attachments = C.cleanAttachments(b.attachments);
  if (!text && !attachments.length) fail(400, 'empty', 'اكتب رسالة');
  const slow = await Mod.slowUntil(c.env, a.user.id);
  if (slow && !(await rateLimit(c.env, `chatslow:${a.user.id}`, 1, 60))) fail(429, 'slow', 'عليك تبطيء مؤقت: رسالة واحدة في الدقيقة');
  if (!room.startsWith('dm:')) {
    // 🛡️ حارس: spam/scam links are removed before anything is published (public rooms are AI-moderated, not E2E).
    const scan = Mod.scanLinks(text);
    if (scan.spam || scan.scam) {
      const out = await Mod.applyAuto(c.env, { userId: a.user.id, action: scan.scam ? 'mute' : 'remove_link', minutes: scan.scam ? 60 : 0, reason: scan.reasons.join('، ') || 'رابط سبام', evidence: text.slice(0, 200), where: 'chat', agent: 'hares' });
      return json({ ok: false, blocked: true, penalty: { id: out.penaltyId, action: out.action, until: out.until, rules: ['2.3'], reasons: scan.reasons, points: 1, totalPoints: 0, agentId: 'hares', source: 'heuristic', messageAr: out.messageAr, appeal: out.appeal } }, 422);
    }
  }
  const verdict = await C.enforce(c.env, a, text, 'chat', attachments, 'msg');
  if (verdict?.blocked) {
    if (!room.startsWith('dm:') && verdict.penalty.points > 0) await C.insertMessage(c.env, room, `agent:${verdict.penalty.agentId}`, `${verdict.penalty.messageAr.split(':')[0]}: عضو اتعاقب — ${verdict.penalty.rules.map((r) => `المادة ${r}`).join('، ')} ⚖️`, [], null, verdict.penalty.agentId);
    return json({ ok: false, ...verdict }, 422);
  }
  const m = await C.insertMessage(c.env, room, a.user.id, text, attachments, str(b.productId, 80) || null, null);
  await C.grantXp(c.env, a.user.id, C.XP.chat, 'chat');
  if (verdict) await C.insertMessage(c.env, room, `agent:${verdict.penalty.agentId}`, verdict.penalty.messageAr, [], null, verdict.penalty.agentId);
  if (!room.startsWith('dm:')) c.exec.waitUntil(C.maybeAgentChat(c.env, room, text, a.user.name).catch((e) => console.log('agent chat', String(e))));
  return { ok: true, ...m, warning: verdict?.penalty ?? null };
});

// ---------------- reviews ----------------
on('GET', '/api/v2/reviews', async (c) => {
  const pid = str(c.url.searchParams.get('productId'), 80);
  const rows = (await c.env.DB.prepare("SELECT * FROM reviews WHERE product_id=? AND status='visible' ORDER BY created_at DESC LIMIT 100").bind(pid).all<Record<string, any>>()).results;
  return { items: rows.map((r) => ({ id: r.id, productId: r.product_id, authorId: r.author_id, stars: r.stars, title: r.title, text: r.text, pros: r.pros, cons: r.cons, attachments: parseJ(r.attachments, []), helpful: parseJ(r.helpful, []), verified: Boolean(r.verified), at: r.created_at })), authors: await C.authorsFor(c.env, rows.map((r) => r.author_id)) };
});
on('POST', '/api/v2/reviews', async (c) => {
  const a = await need(c);
  await requireRules(a);
  const b = await body(c);
  const text = str(b.text, 3000);
  const stars = Math.min(5, Math.max(1, Math.round(Number(b.stars) || 0)));
  if (text.length < 10) fail(400, 'too_short', 'اكتب تقييم 10 حروف على الأقل');
  const id = uid('rv_');
  const v = await C.enforce(c.env, a, `${str(b.title, 120)} ${text} ${str(b.pros, 300)} ${str(b.cons, 300)}`, 'review', [], id);
  if (v?.blocked) return json({ ok: false, ...v }, 422);
  const att = C.cleanAttachments(b.attachments);
  const productId = str(b.productId, 80);
  const watched = await c.env.DB.prepare('SELECT 1 FROM watchlist WHERE user_id=? AND product_id=?').bind(a.user.id, productId).first();
  const prevReview = await c.env.DB.prepare('SELECT 1 FROM reviews WHERE author_id=? AND product_id=? LIMIT 1').bind(a.user.id, productId).first().catch(() => null);
  await c.env.DB.prepare('INSERT OR REPLACE INTO reviews (id,product_id,author_id,stars,title,text,pros,cons,attachments,verified,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, productId, a.user.id, stars, str(b.title, 120), text, str(b.pros, 300), str(b.cons, 300), JSON.stringify(att), watched ? 1 : 0, nowIso()).run();
  if (!prevReview) {
    await C.grantXp(c.env, a.user.id, C.XP.review + (att.length ? C.XP.reviewMedia : 0), 'review');
    await C.grantBadge(c.env, a.user, 'reviewer');
  }
  return { ok: true, id };
});
on('POST', '/api/v2/reviews/:id/helpful', async (c) => {
  const a = await need(c);
  const r = await c.env.DB.prepare('SELECT helpful FROM reviews WHERE id=?').bind(c.p[0]).first<{ helpful: string }>();
  if (!r) fail(404, 'not_found', 'مش موجود');
  const h = parseJ<string[]>(r!.helpful, []);
  const next = h.includes(a.user.id) ? h.filter((x) => x !== a.user.id) : [...h, a.user.id];
  await c.env.DB.prepare('UPDATE reviews SET helpful=? WHERE id=?').bind(JSON.stringify(next), c.p[0]).run();
  return { ok: true, helpful: next.length };
});

// ---------------- agents ----------------
on('GET', '/api/v2/agents', async (c) => {
  const cfg = (await c.env.DB.prepare('SELECT * FROM agent_config').all<Record<string, any>>()).results;
  const stats = (await c.env.DB.prepare('SELECT agent_id, COUNT(*) AS n, SUM(fallback) AS offline FROM agent_logs WHERE at > ? GROUP BY agent_id').bind(new Date(Date.now() - 86400_000).toISOString()).all<Record<string, any>>()).results;
  return {
    aiAvailable: (await aiBudgetLeft(c.env)) > 0, model: c.env.CHAT_MODEL,
    items: agents.map((a) => { const k = cfg.find((x) => x.id === a.id); const s = stats.find((x) => x.agent_id === a.id); return { id: a.id, name: a.name, team: a.team, title: a.title, enabled: k ? Boolean(k.enabled) : true, mood: k?.mood ?? null, actions24h: s?.n ?? 0, offline24h: s?.offline ?? 0 }; }),
  };
});
on('POST', '/api/v2/agents/:id/ask', async (c) => {
  const a = await auth.authenticate(c.env, c.req);
  const who = a?.user.id ?? `ip:${c.req.headers.get('cf-connecting-ip')}`;
  await C.askLimit(c.env, who, a ? auth.effectiveTier(a.user) : 'free');
  const b = await body(c);
  const msg = str(b.message, 1200);
  if (msg.length < 2) fail(400, 'invalid_body', 'اكتب سؤالك');
  const history = Array.isArray(b.history) ? b.history.slice(-6).map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: str(m.content, 1000) })) : [];
  return agentReply(c.env, c.p[0]!, msg, { where: str(b.where, 80) || 'صفحة الوكيل في موقع صفقة', userName: a?.user.name, history });
});
// The old /api/chat contract (assistant page) now answers with a real agent.
on('POST', '/api/chat', async (c) => {
  const a = await auth.authenticate(c.env, c.req);
  await C.askLimit(c.env, a?.user.id ?? `ip:${c.req.headers.get('cf-connecting-ip')}`, a ? auth.effectiveTier(a.user) : 'free');
  const b = await body(c);
  const msg = str(b.message, 1200);
  if (msg.length < 2) fail(400, 'invalid_body', 'Say what you want');
  const ans = await agentReply(c.env, 'saqr', msg, { where: 'المساعد الذكي في صفقة', userName: a?.user.name });
  const snap = await loadSnapshot(c.env);
  return { reply: ans.text, provider: ans.ai ? `workers-ai:${ans.model}` : 'offline', ai: ans.ai, agentId: ans.agentId, products: ans.productIds.map((id) => snap?.products[id]?.detail).filter(Boolean) };
});

// ---------------- payments & codes ----------------
on('POST', '/api/v2/codes/check', async (c) => pay.checkCode(c.env, await need(c), await body(c)));
on('POST', '/api/v2/codes/redeem', async (c) => pay.redeemUpgrade(c.env, await need(c), await body(c)));
on('POST', '/api/v2/payments', async (c) => {
  const a = await need(c);
  const b = await body(c);
  if (b.test === true && opsSecretOk(c)) a.admin = true;
  return pay.createPayment(c.env, a, b);
});
on('GET', '/api/v2/payments/mine', async (c) => {
  const a = await need(c);
  return { items: (await c.env.DB.prepare('SELECT * FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT 20').bind(a.user.id).all<Record<string, unknown>>()).results.map((p) => pay.paymentOut(c.env, p)) };
});
on('POST', '/api/v2/payments/:id/receipt', async (c) => pay.submitReceipt(c.env, await need(c), c.p[0]!, await body(c, 2_400_000)));

// ---------------- telegram ----------------
on('POST', '/api/v2/telegram/webhook', async (c) => {
  if (!T.tgEnabled(c.env)) fail(404, 'disabled', 'Telegram is not configured');
  const got = c.req.headers.get('x-telegram-bot-api-secret-token') ?? '';
  const want = await T.webhookSecret(c.env);
  if (!want || !timingSafeEqual(got, want)) fail(401, 'bad_secret', 'nope');
  const u = await body(c, 200_000);
  c.exec.waitUntil(T.handleUpdate(c.env, u).catch((e) => console.log('tg update', String(e))));
  return { ok: true };
});
on('POST', '/api/v2/telegram/link', async (c) => {
  if (!T.tgEnabled(c.env)) fail(404, 'disabled', 'Telegram is not configured');
  return T.createLinkCode(c.env, (await need(c)).user.id);
});

// ---------------- admin ----------------
on('GET', '/api/v2/admin/whoami', async (c) => ({ admin: await needAdmin(c) }));
// 🔀 DB failover (docs/db-failover.md): status is public (no secrets); simulate/sync/export are owner-only.
on('GET', '/api/v6/failover', async (c) => {
  const wantOv = c.url.searchParams.get('ov') === '1';
  if (wantOv) await needAdmin(c);
  return failoverStatus(c.env, wantOv);
});
on('POST', '/api/v2/owner/failover/simulate', async (c) => {
  const who = await needAdmin(c);
  const b = (await readJson(c.req).catch(() => ({}))) as { minutes?: number };
  const s = await FOB.simulate(c.env, Number(b.minutes ?? 10) || 0, who);
  return { ok: true, sim: s.sim ? { until: new Date(s.sim.until).toISOString() } : null };
});
on('POST', '/api/v2/owner/category-fix/revert', async (c) => { await needAdmin(c); return revertCategoryFixes(c.env); });
on('POST', '/api/v2/owner/failover/sync', async (c) => { await needAdmin(c); const b = (await readJson(c.req).catch(() => ({}))) as { full?: boolean; kv?: boolean }; const r = FO.replica(c.env); if (!r) fail(501, 'no_replica', 'replica not bound'); const bb = b as { ext?: boolean; extAll?: boolean }; if (bb.ext || bb.extAll) return r!.extSync({ all: Boolean(bb.extAll) }); return r!.tick({ forceFull: Boolean(b.full), forceKv: Boolean(b.kv) }); });
on('GET', '/api/v2/owner/failover/export', async (c) => { await needAdmin(c); const r = FO.replica(c.env); if (!r) fail(501, 'no_replica', 'replica not bound'); return (await r!.exportPart(c.url.searchParams.get('part') ?? '', c.url.searchParams.get('b') ?? '')) ?? fail(404, 'empty', 'replica has no data yet'); });
async function failoverStatus(env: Env, withOv = false) {
  const rep = FO.replica(env);
  const [breaker, replica, queueTier, extS] = await Promise.all([FOB.snapshot(env), rep ? FO.within(rep.status(), 800).catch(() => null) : null, Promise.resolve(FO.servingTier()), rep ? FO.within(rep.extStatus(), 800).catch(() => null) : null]);
  const ext = ExtT.STORES.map((s) => ({ id: s.id, label: s.label, free: s.free, configured: s.configured(env), order: ExtT.orderedStores(env).findIndex((o) => o.id === s.id) + 1 || null, health: extS?.providers?.[s.id] ?? null, breaker: ExtT.breakers()[s.id] ?? null }));
  // Full-move (2026-12-04): with Turso catalog reads ON, the primary handler serves
  // from Turso — the D1 breaker no longer decides who answers.
  const tmode = await tursoReadMode(env).catch(() => 'off' as const);
  const serving = tmode === 'on' ? 'turso' : breaker.state === 'closed' ? 'd1' : (replica && 'products' in replica && replica.products > 0) ? 'replica' : 'kv/static';
  const turso = tmode !== 'off' ? await tursoCounts(env).catch(() => null) : null;
  // Phase C: Neon overflow queue counts — only on ?ov=1 so plain status polls never wake Neon.
  const overflow = withOv ? await (async () => { try { const { ovConfigured, ovMode, ovStats } = await import('./catalog/neon-overflow'); return ovConfigured(env) ? { configured: true, mode: ovMode(env), ...(await FO.within(ovStats(env), 4000)) } : { configured: false, mode: ovMode(env) }; } catch (e) { console.log('ovStats error', String(e).slice(0, 160)); return { configured: true, error: 'unavailable' }; } })() : undefined;
  return { serving, turso, breaker, replica, ...(overflow ? { overflow } : {}), lastServed: { tier: queueTier.tier, at: queueTier.at ? new Date(queueTier.at).toISOString() : null }, latencyMs: FO.latency(), ext, mirrors: (env.FO_MIRRORS ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((u) => { try { return new URL(u).host; } catch { return u; } }), tiers: ['d1', 'replica', 'kv', 'static', ...ExtT.orderedStores(env).map((x) => x.id), ...(env.FO_MIRRORS ? ['mirror'] : []), 'client'], deadlines: { d1: FO.D1_DEADLINE_MS, tier: FO.TIER_DEADLINE_MS } };
}
on('GET', '/api/v2/admin/stats', async (c) => { await needAdmin(c); return statsCached(c.env); });
on('GET', '/api/v2/admin/payments', async (c) => { await needAdmin(c); return admin.listPayments(c.env, c.url.searchParams.get('status') ?? 'all'); });
on('GET', '/api/v2/admin/payments/:id/receipt', async (c) => {
  await needAdmin(c);
  const r = await c.env.KV.getWithMetadata<{ mime: string }>(`receipt:${c.p[0]}`);
  if (!r.value) fail(404, 'not_found', 'الإيصال اتمسح أو مش موجود');
  return { mime: r.metadata?.mime ?? 'image/jpeg', data: await openField(c.env.FIELD_KEYS, 'receipt', r.value!) };
});
on('POST', '/api/v2/admin/payments/:id/:action', async (c) => {
  const who = await needAdmin(c);
  if (c.p[1] === 'reverify') return pay.reverify(c.env, c.p[0]!);
  const act = c.p[1] as 'approve' | 'reject' | 'revoke';
  if (!['approve', 'reject', 'revoke'].includes(act)) fail(400, 'invalid', 'invalid');
  const r = await pay.decidePayment(c.env, who, c.p[0]!, act, str((await body(c)).note, 300));
  await admin.audit(c.env, who, `payment.${act}`, { id: c.p[0] });
  return r;
});
on('DELETE', '/api/v2/admin/payments/:id', async (c) => {
  const who = await needAdmin(c);
  const p = await c.env.DB.prepare('SELECT user_id, code FROM payments WHERE id=?').bind(c.p[0]).first<{ user_id: string; code: string | null }>();
  await c.env.KV.delete(`receipt:${c.p[0]}`);
  await c.env.DB.prepare('DELETE FROM payments WHERE id=?').bind(c.p[0]).run();
  await c.env.DB.prepare('DELETE FROM code_redemptions WHERE payment_id=?').bind(c.p[0]).run();
  await admin.audit(c.env, who, 'payment.delete', { id: c.p[0], user: p?.user_id });
  return { ok: true };
});
on('GET', '/api/v2/admin/members', async (c) => {
  await needAdmin(c);
  const q = `%${str(c.url.searchParams.get('q'), 80)}%`;
  const rows = (await c.env.DB.prepare('SELECT id,email,name,picture,handle,tier,tier_until,tier_status,xp,badges,created_at,last_seen,google_sub IS NOT NULL AS google FROM users WHERE email LIKE ? OR name LIKE ? ORDER BY created_at DESC LIMIT 100').bind(q, q).all<Record<string, any>>()).results;
  return { items: rows.map((r) => ({ ...r, tier: auth.effectiveTier(r as auth.UserRow), badges: parseJ(r.badges, []), rank: C.rankOf(r.xp) })) };
});
on('POST', '/api/v2/admin/members/:id/tier', async (c) => { const who = await needAdmin(c); const b = await body(c); return admin.runAction(c.env, who, 'set_tier', { user: c.p[0], tier: b.tier, days: b.days }); });
on('POST', '/api/v2/admin/members/:id/penalty', async (c) => {
  const who = await needAdmin(c);
  const b = await body(c);
  const action = ['warning', 'mute', 'ban', 'clear'].includes(b.action) ? b.action : 'warning';
  if (action === 'clear') await c.env.DB.prepare("UPDATE penalties SET appeal_status='accepted', appeal_reply='اتشالت بواسطة الإدارة' WHERE user_id=? AND until > ?").bind(c.p[0], nowIso()).run();
  else await c.env.DB.prepare('INSERT INTO penalties (id,user_id,rules,action,until,points,reason,agent_id,where_,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(uid('pen_'), c.p[0], JSON.stringify([str(b.rule, 6) || '1.2']), action, action === 'warning' ? null : new Date(Date.now() + (Number(b.minutes) || 60) * 60_000).toISOString(), 0, str(b.reason, 300) || 'قرار الإدارة', 'nabil', 'admin', 'admin', nowIso()).run();
  await admin.audit(c.env, who, `member.${action}`, { id: c.p[0] });
  return { ok: true };
});
on('GET', '/api/v2/admin/codes', async (c) => { await needAdmin(c); return { items: (await c.env.DB.prepare('SELECT * FROM codes ORDER BY created_at DESC LIMIT 200').all<Record<string, any>>()).results.map((r) => ({ ...r, tiers: parseJ(r.tiers, []), active: Boolean(r.active) })) }; });
on('POST', '/api/v2/admin/codes', async (c) => admin.upsertCode(c.env, await needAdmin(c), await body(c)));
on('DELETE', '/api/v2/admin/codes/:code', async (c) => { const who = await needAdmin(c); await c.env.DB.prepare('DELETE FROM codes WHERE code=?').bind(safeDecode(c.p[0]!)).run(); await admin.audit(c.env, who, 'code.delete', { code: c.p[0] }); return { ok: true }; });
on('GET', '/api/v2/admin/moderation', async (c) => {
  await needAdmin(c);
  const rows = (await c.env.DB.prepare('SELECT p.*, u.name AS user_name, u.email AS user_email FROM penalties p LEFT JOIN users u ON u.id=p.user_id ORDER BY (p.appeal_status=\'pending\') DESC, p.created_at DESC LIMIT 100').all<Record<string, any>>()).results;
  return { items: rows.map((r) => ({ ...r, rules: parseJ(r.rules, []) })) };
});
on('POST', '/api/v2/admin/moderation/:id/appeal', async (c) => {
  const who = await needAdmin(c);
  const b = await body(c);
  await c.env.DB.prepare('UPDATE penalties SET appeal_status=?, appeal_reply=? WHERE id=?').bind(b.accept ? 'accepted' : 'rejected', str(b.reply, 500) || (b.accept ? 'اتقبل بقرار الإدارة' : 'اترفض بقرار الإدارة'), c.p[0]).run();
  await admin.audit(c.env, who, 'appeal.decide', { id: c.p[0], accept: b.accept });
  return { ok: true };
});
on('POST', '/api/v2/admin/moderation/judge', async (c) => { await needAdmin(c); return { judged: await C.judgeAppeals(c.env) }; });
on('GET', '/api/v2/admin/content', async (c) => {
  await needAdmin(c);
  const t = { posts: 'posts', comments: 'comments', messages: 'messages', reviews: 'reviews' }[c.url.searchParams.get('type') ?? 'posts'] ?? 'posts';
  const rows = (await c.env.DB.prepare(`SELECT * FROM ${t} ORDER BY created_at DESC LIMIT 100`).all<Record<string, any>>()).results;
  return { items: rows, authors: await C.authorsFor(c.env, rows.map((r) => r.author_id)) };
});
on('POST', '/api/v2/admin/content/:type/:id/:status', async (c) => {
  const who = await needAdmin(c);
  const t = { post: 'posts', comment: 'comments', message: 'messages', review: 'reviews' }[c.p[0]!];
  if (!t || !['visible', 'hidden'].includes(c.p[2]!)) fail(400, 'invalid', 'invalid');
  await c.env.DB.prepare(`UPDATE ${t} SET status=? WHERE id=?`).bind(c.p[2], c.p[1]).run();
  await admin.audit(c.env, who, `content.${c.p[2]}`, { t, id: c.p[1] });
  return { ok: true };
});
on('POST', '/api/v2/admin/posts/:id/pin', async (c) => { await needAdmin(c); await c.env.DB.prepare('UPDATE posts SET pinned=1-pinned WHERE id=?').bind(c.p[0]).run(); return { ok: true }; });
on('GET', '/api/v2/admin/agents', async (c) => {
  await needAdmin(c);
  const cfg = (await c.env.DB.prepare('SELECT * FROM agent_config').all<Record<string, any>>()).results;
  const usage = (await c.env.DB.prepare('SELECT * FROM ai_usage ORDER BY day DESC LIMIT 60').all()).results;
  return { items: agents.map((a) => ({ ...a, config: cfg.find((x) => x.id === a.id) ?? null })), usage, budget: Number(c.env.AI_DAILY_CALL_BUDGET), left: await aiBudgetLeft(c.env), models: { chat: c.env.CHAT_MODEL, fallback: c.env.CHAT_FALLBACK_MODEL, vision: c.env.VISION_MODEL } };
});
on('POST', '/api/v2/admin/agents/:id', async (c) => admin.runAction(c.env, await needAdmin(c), 'set_agent', { ...(await body(c)), id: c.p[0] }));
on('GET', '/api/v2/admin/agents/logs', async (c) => { await needAdmin(c); const id = c.url.searchParams.get('agent'); return { items: (await c.env.DB.prepare(`SELECT * FROM agent_logs ${id ? 'WHERE agent_id=?' : ''} ORDER BY id DESC LIMIT 100`).bind(...(id ? [id] : [])).all()).results }; });
on('POST', '/api/v2/admin/agents/:id/test', async (c) => { await needAdmin(c); return agentReply(c.env, c.p[0]!, str((await body(c)).message, 1000), { where: 'اختبار من لوحة الإدارة' }); });
on('GET', '/api/v2/admin/announcements', async (c) => { await needAdmin(c); return { items: (await c.env.DB.prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50').all()).results }; });
on('POST', '/api/v2/admin/announcements', async (c) => {
  const who = await needAdmin(c);
  const b = await body(c);
  await admin.runAction(c.env, who, 'announce', b);
  if (b.telegram && T.tgEnabled(c.env)) {
    const subs = (await c.env.DB.prepare('SELECT chat_id FROM tg_links WHERE subscribed=1').all<{ chat_id: string }>()).results;
    for (const s of subs) await T.enqueue(c.env, s.chat_id, `📣 <b>${str(b.title, 120)}</b>\n\n${str(b.body, 1000)}`);
    c.exec.waitUntil(T.drainOutbox(c.env));
  }
  return { ok: true };
});
on('POST', '/api/v2/admin/announcements/:id/toggle', async (c) => { await needAdmin(c); await c.env.DB.prepare('UPDATE announcements SET active=1-active WHERE id=?').bind(c.p[0]).run(); return { ok: true }; });
on('GET', '/api/v2/admin/settings', async (c) => { await needAdmin(c); return { items: (await c.env.DB.prepare('SELECT * FROM settings').all()).results, telegram: T.tgEnabled(c.env), pay: pay.payInfo(c.env), audit: (await c.env.DB.prepare('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 50').all()).results }; });
on('POST', '/api/v2/admin/ops', async (c) => admin.opsChat(c.env, await needAdmin(c), await body(c)));
on('POST', '/api/v2/admin/ops/confirm', async (c) => { const who = await needAdmin(c); const b = await body(c); return admin.runAction(c.env, who, str(b.name, 40), b.args ?? {}); });
on('POST', '/api/v2/admin/telegram/setup', async (c) => {
  await needAdmin(c);
  if (!T.tgEnabled(c.env)) fail(400, 'disabled', 'TELEGRAM_BOT_TOKEN مش متسجل');
  const url = `${c.url.origin}/api/v2/telegram/webhook`;
  const r1 = await T.tg(c.env, 'setWebhook', { url, secret_token: await T.webhookSecret(c.env), allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
  const r2 = await T.tg(c.env, 'setMyCommands', { commands: [
    { command: 'start', description: 'اشترك في تنبيهات العروض' }, { command: 'deals', description: 'أحسن العروض دلوقتي' }, { command: 'search', description: 'دوّر على منتج وسعره' },
    { command: 'settings', description: 'الأقسام ونسبة النزول' }, { command: 'digest', description: 'ملخص النهارده' }, { command: 'link', description: 'اربط حسابك في صفقة' }, { command: 'stop', description: 'وقف التنبيهات' } ] });
  const r3 = await T.tg(c.env, 'setMyDescription', { description: '🔥 صفقة — بنقارن أسعار الإلكترونيات في مصر ونبعتلك العروض الحقيقية أول ما الأسعار تنزل. ردود بوكلاء ذكاء اصطناعي 🤖' });
  const r4 = await T.tg(c.env, 'setMyShortDescription', { short_description: 'عروض وأسعار حقيقية من متاجر مصر 🇪🇬🔥' });
  return { webhook: r1.ok, commands: r2.ok, description: r3.ok && r4.ok, url };
});
on('POST', '/api/v2/admin/telegram/digest', async (c) => { await needAdmin(c); const n = await T.queueDigests(c.env); c.exec.waitUntil(T.drainOutbox(c.env)); return { queued: n }; });

V5.register(on, auth.authenticate);
Smart.registerSmart(on, auth.authenticate);
registerSystems(on, { needAdmin, me: async (env, req) => { const a = await auth.authenticate(env, req).catch(() => null); if (!a) fail(401, 'auth', 'سجّل دخول الأول'); return a!.user.id; } });
Hunter.registerHunter(on);

// ---------------- security: owner 2FA, intrusion log, bans, CSP reports ----------------
on('GET', '/api/v2/admin/2fa', async (c) => TwoFA.status(c.env, await needOwner(c)));
on('POST', '/api/v2/admin/2fa/setup', async (c) => { return TwoFA.setup(c.env, await needOwner(c)); });
on('POST', '/api/v2/admin/2fa/enable', async (c) => { const a = await needOwner(c); const r = await TwoFA.enable(c.env, clientIp(c.req), a, str((await body(c)).code, 12)); await admin.audit(c.env, a.user.email, 'security.2fa_on', {}).catch(() => undefined); return r; });
on('POST', '/api/v2/admin/2fa/verify', async (c) => TwoFA.verify(c.env, clientIp(c.req), await needOwner(c), str((await body(c)).code, 12)));
on('POST', '/api/v2/admin/2fa/disable', async (c) => { const a = await needOwner(c); await TwoFA.requireSecondFactor(c.env, c.req, a); const r = await TwoFA.disable(c.env, clientIp(c.req), a, str((await body(c)).code, 12)); await admin.audit(c.env, a.user.email, 'security.2fa_off', {}).catch(() => undefined); return r; });
on('GET', '/api/v2/admin/security', async (c) => {
  await needAdmin(c);
  const ev = await Sec.listSec(c.env, 200);
  const bans = ((await c.env.KV.get('sec:bans', 'json').catch(() => null)) as Record<string, number> | null) ?? {};
  return {
    ...ev, bans: Object.entries(bans).filter(([, t]) => t > Date.now()).map(([ip, until]) => ({ ip, until: new Date(until).toISOString() })),
    layers: {
      rateLimitBindings: ['RL_IP', 'RL_AUTH', 'RL_WRITE', 'RL_NONCE', 'RL_OTP'].filter((k) => Boolean((c.env as unknown as Record<string, unknown>)[k])),
      strictLimiter: Boolean(c.env.RL_DO), fieldEncryption: Boolean(c.env.FIELD_KEYS), signing: c.env.SIGNING_MODE ?? 'monitor', signingKey: Boolean(c.env.SIGNING_KEYS),
      accessTokenMinutes: auth.ACCESS_TTL / 60, telegramAlerts: T.tgEnabled(c.env),
    },
    rules: Sec.RULES,
  };
});
on('POST', '/api/v2/admin/security/ban', async (c) => {
  const who = await needAdmin(c);
  const b = await body(c);
  const ip = str(b.ip, 64);
  if (!/^[0-9a-f:.]{3,60}(\/64)?$/i.test(ip)) fail(400, 'invalid_ip', 'IP مش صحيح');
  const minutes = Math.min(7 * 1440, Math.max(5, Number(b.minutes) || 60));
  await Sec.ban(c.env, ip, minutes, b.unban !== true);
  if (b.unban === true) await Def.release(c.env, ip);
  await admin.audit(c.env, who, b.unban === true ? 'security.unban' : 'security.ban', { ip, minutes }).catch(() => undefined);
  return { ok: true };
});
on('GET', '/api/v2/admin/security/live', async (c) => {
  await needAdmin(c);
  const live = await Def.liveView(c.env);
  return { ...live, tarpitsActive: _tarpitActive(), agents: await SecAgents.agentsView(c.env), at: Date.now() };
});
on('POST', '/api/v2/admin/security/agents/run', async (c) => {
  const who = await needAdmin(c);
  const id = str((await body(c)).id, 40);
  const r = await SecAgents.runOne(c.env, id, true);
  await admin.audit(c.env, who, 'security.agent_run', { id }).catch(() => undefined);
  return r;
});
// Site honeypots (Pages Functions on safqaeg.pages.dev) report hits here with a shared secret.
on('POST', '/api/v2/sec/beacon', async (c) => {
  const secret = c.req.headers.get('x-safqa-trap') ?? '';
  if (!c.env.TRAP_SECRET || !timingSafeEqual(secret, c.env.TRAP_SECRET)) fail(401, 'bad_secret', 'no');
  const b = await body(c, 4000);
  const ip = str(b.ip, 64);
  if (!/^[0-9a-f:.]{3,64}$/i.test(ip)) fail(400, 'invalid_ip', 'bad ip');
  const path = str(b.path, 160);
  Sec.secEvent('trap_hit', ip, { path: `site:${path}`, detail: `${str(b.kind, 30)} · ${str(b.ua, 80)}` });
  const until = await Def.strike(c.env, ip, 100, `site-trap:${str(b.kind, 30) || 'decoy'}`, { path: `site:${path}`, ua: str(b.ua, 160) });
  return { ok: true, banned: Boolean(until) };
});
on('GET', '/robots.txt', async () => new Response(API_ROBOTS, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } }));
on('GET', '/.well-known/security.txt', async () => new Response('Contact: https://github.com/Omar08263/safqa/security/advisories/new\nExpires: 2027-11-25T00:00:00.000Z\nPreferred-Languages: ar, en\nPolicy: https://github.com/Omar08263/safqa/blob/main/SECURITY.md\nCanonical: https://safqa-api.safqaeg.workers.dev/.well-known/security.txt\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } }));
on('POST', '/api/v2/csp-report', async (c) => {
  const b = await body(c, 16_000).catch(() => ({}) as Record<string, any>);
  const r = (b['csp-report'] ?? (Array.isArray(b) ? b[0]?.body : b.body) ?? b) as Record<string, unknown>;
  // Trusted Types runs report-only (apps/web/public/_headers): keep 1 in 20 of those so a busy day can't flood the log.
  const dir = String(r['violated-directive'] ?? r.effectiveDirective ?? '');
  if (dir.startsWith('require-trusted-types-for') && Math.random() >= 0.05) return new Response(null, { status: 204 });
  Sec.secEvent('csp_report', clientIp(c.req), { path: str(r['document-uri'] ?? r.documentURL, 120), detail: `${str(r['violated-directive'] ?? r.effectiveDirective, 60)} ${str(r['blocked-uri'] ?? r.blockedURL, 160)}` });
  return new Response(null, { status: 204 });
});

// ---------------- runtime ----------------
function cors(env: Env, req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const ok = Boolean(origin) && originAllowed(env, origin);
  return {
    ...(ok ? { 'access-control-allow-origin': origin } : {}), // disallowed origins get no CORS grant at all
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'authorization,content-type,x-safqa-ops,x-safqa-2fa,x-safqa-ts,x-safqa-nonce,x-safqa-sig,x-safqa-client,x-safqa-gate,x-safqa-fp,x-safqa-clearance',
    'access-control-max-age': '86400',
    'access-control-expose-headers': 'server-timing,retry-after,etag,x-safqa-sentinel,x-safqa-sentinel-action,x-safqa-rule',
    ...(ok ? { 'timing-allow-origin': origin } : {}),
    vary: 'origin',
  };
}

export default {
  async fetch(req: Request, rawEnv: Env, exec: ExecutionContext): Promise<Response> {
    const env: Env = { ...rawEnv, DB: Budget.metered(routedDb({ ...rawEnv, DB: FO.faultDb(rawEnv.DB, rawEnv.FO_FAULT) })) }; // every write is metered against the daily budget; DB routes D1<->Turso per DB_PRIMARY (infra/tursodb.ts)
    Budget.setJob('api');
    const ch = cors(env, req);
    if (req.method === 'OPTIONS') {
      const p = new URL(req.url).pathname;
      if (p === '/mcp' || p === '/a2a') {
        return new Response(null, {
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, POST, OPTIONS',
            'access-control-allow-headers': 'content-type, authorization, mcp-protocol-version, mcp-session-id',
            'access-control-max-age': '86400',
          },
        });
      }
      return new Response(null, { status: 204, headers: ch });
    }
    const url = new URL(req.url);
    if (url.pathname === '/' ) return json({ name: 'Safqa edge API', ok: true, docs: 'https://github.com/Omar08263/safqa/blob/main/docs/backend.md' }, 200, { ...ch, ...securityHeaders('/') });
    const flush = () => { if (Sec.shouldFlush()) exec.waitUntil(Sec.flushSec(env).catch(() => 0)); };
    const sh = securityHeaders(url.pathname);
    const lgKey = req.method === 'GET' ? D1G.lastGoodKey(url) : null;
    const lastGood = async (why: string, maxAgeMs = Infinity) => {
      if (!lgKey) return null;
      const lg = await D1G.readLastGood(env, lgKey);
      // Age bound (2026-12-03): an unbounded last-good froze the pre-fix meta (amazon/noon
      // chips at 0) for hours at critical quota — the short-circuit below never let a fresh
      // replica body replace it. Stale copies fall through to the failover tiers instead.
      if (!lg || Date.now() - lg.at > maxAgeMs) return null;
      return new Response(lg.body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-safqa-cache': `last-good; ${why}; at=${new Date(lg.at).toISOString()}`, 'x-safqa-tier': 'kv-lastgood', ...ch, ...sh } });
    };
    try {
      const blocked = await guard(env, req, url, ch);
      if (blocked) { flush(); return blocked; }
      // 🛡️ after the existing guard/honeypot traps (they keep their own behaviour), scan what's left.
      const shielded = await shieldScan(env, req, url, exec, ch).catch(() => null);
      if (shielded) return shielded;
      for (const [m, re, h] of routes) {
        if (m !== req.method) continue;
        const match = url.pathname.match(re);
        if (!match) continue;
        const t0 = Date.now();
        // 🧮 Strict budget gate (2026-12-17): normal = cache-first and stops at the daily/hourly cap,
        // background stops first (bgPct); essential (auth, owner Hub, price push, live DO) is never stopped here.
        const sTier = (url.pathname.startsWith('/api/v6/sentinel/') || url.pathname.startsWith('/api/v6/community/') || url.pathname.startsWith('/api/v6/hub/sync') || url.pathname === '/api/v6/access/wheel/session' || url.pathname === '/api/v6/access/verify-human') ? 'essential' : Strict.tierOf(req.method, url.pathname);
        const memK = sTier === 'normal' ? Strict.memKey(req, url) : null;
        if (sTier !== 'essential') {
          const st = await FO.within(Strict.state(env), 400).catch(() => null);
          const memResp = (hit: { body: string; ct: string; at: number }, why: string) => new Response(hit.body, { status: 200, headers: { 'content-type': hit.ct, 'cache-control': 'no-store', 'x-safqa-cache': why + '; at=' + new Date(hit.at).toISOString(), 'x-safqa-tier': 'mem', ...ch, ...sh } });
          if (memK && st) { const hit = Strict.memGet(memK, st.cfg.cacheTtl * 1000); if (hit) { flush(); return memResp(hit, 'mem'); } }
          if (st?.cfg.enforce && st.throttled.includes(sTier)) {
            if (memK) { const stale = Strict.memGet(memK, 12 * 3600_000); if (stale) { flush(); return memResp(stale, 'mem-stale; budget'); } }
            const lg = await lastGood('budget', 12 * 3600_000).catch(() => null); if (lg) { flush(); return lg; }
            // 2026-12-17 (increment 4 follow-up): search is not a last-good route, so a budget throttle
            // answered 503 and the site fell back to the D1-only static index — shard stores showed
            // «0 نتيجة» (amazon-eg/azzam) or 1 (noon) in zg-smoke. The replica DO merges the shard
            // exactly like the primary and reads no D1 rows, so serve catalog reads from it instead.
            if (FO.isFailoverRead(req.method, url.pathname)) {
              const rep = FO.replica(env);
              const rr = rep ? await FO.within(rep.serve(url.pathname, url.search.slice(1)), 1500).catch(() => null) : null;
              if (rr && rr.status === 200) {
                flush();
                return new Response(rr.body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-safqa-tier': 'replica', 'x-safqa-cache': 'replica; budget', 'x-safqa-data-at': rr.at, ...sh, ...ch } });
              }
            }
            // Leaderboard (background tier): show the last real ranking from KV (its own «at» says when) instead of an empty page.
            if (req.method === 'GET' && url.pathname === '/api/v6/leaderboard') { const s = await leaderboardStale(env, url.searchParams.get('period')).catch(() => null); if (s) { flush(); return new Response(s, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-safqa-cache': 'stale; budget', ...ch, ...sh } }); } }
            if (req.method === 'GET' && url.pathname === '/api/v2/leaderboard') { const s = await leaderboardStale(env, 'v2').catch(() => null); if (s) { flush(); return new Response(s, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-safqa-cache': 'stale; budget', ...ch, ...sh } }); } }
            flush();
            const retry = sTier === 'background' ? 1800 : 600;
            return json({ error: { code: 'budget_limited', tier: sTier, message: 'صفقة بتوفّر في قاعدة البيانات دلوقتي — جرّب كمان شوية' } }, 503, { ...ch, ...sh, 'retry-after': String(retry) });
          }
        }
        let out: unknown;
        // 🧾 Wave 2: every write body is schema-checked (valibot) before its handler runs — security/bodies.ts.
        // Runs before ?async=1 as well so background owner commands cannot bypass body screening.
        if (env.BODY_SCREEN !== 'off' && req.method !== 'GET') {
          const sc = await Bodies.screenRequest(req, url.pathname);
          if (sc.fail) {
            Sec.secEvent('bad_body', clientIp(req), { path: url.pathname, detail: sc.fail.issue });
            if (env.BODY_SCREEN !== 'monitor') fail(400, sc.fail.code, `البيانات اللي اتبعتت مش صحيحة — ${sc.fail.issue}`);
          }
        }
        const jk = req.method === 'POST' && url.searchParams.get('async') === '1' ? jobKind(url.pathname) : null;
        if (jk) {
          // Long owner command: check auth now (fast 401/403), answer 202 + job id at once, run the handler in the background.
          await needAdmin({ req, env, url, p: match.slice(1), exec });
          const text = await req.text();
          const job = startJob(env, exec, jk[1], jk[2], url.pathname, async (progress) => {
            const jr = new Request(req.url, { method: req.method, headers: req.headers, body: text || undefined });
            const r = await h({ req: jr, env, url, p: match.slice(1), exec, progress } as Ctx);
            if (Budget.hasPending()) await Budget.flush(env).catch(() => undefined);
            return r instanceof Response ? await r.json().catch(() => null) : r;
          });
          bustMicro();
          out = json({ accepted: true, jobId: job.id, kind: job.kind, label: job.label, status: job.status, poll: `/api/v2/hub/jobs/${job.id}` }, 202);
        } else {
          // 🛡️ D1 guard: at ≥95% of the daily quota, public lists come from the last-good copy (no D1 rows read).
          // Bound 12 h (audit 2026-12-03, F-3): at critical quota there is no fresher D1 data, and
          // last-good now holds D1 bodies only — strictly more complete than replica aggregates.
          // The old 10-min bound flipped the counter to the replica's subset count minutes after
          // quota death. 12 h still caps any pre-deploy body freeze.
          if (lgKey && FOB.state() === 'closed' && (await FO.within(D1G.usage(env), 300).catch(() => ({ level: 'unknown' }))).level === 'critical') { const lg = await lastGood('d1-budget', 12 * 3600_000); if (lg) { flush(); return lg; } }
          if (FO.isFailoverRead(req.method, url.pathname)) {
            // 🔀 D1 → replica DO → KV snapshot → static Pages snapshot; breaker skips a dead D1 instantly.
            out = await FO.serveRead(env, exec, url, async () => { const o = await h({ req, env, url, p: match.slice(1), exec }); return o instanceof Response ? o : json(o); });
          } else out = await h({ req, env, url, p: match.slice(1), exec });
          exec.waitUntil(FO.flushDirty(env).catch(() => 0));
          if (req.method !== 'GET' && /^\/api\/v2\/(hub|admin|owner)/.test(url.pathname)) { bustMicro(); Strict._clearMem(); } // admin read caches never outlive a write
        }
        if (out instanceof Response && out.status === 101) return out; // websocket upgrade (E2E chat) passes through untouched
        if (pendingLive()) exec.waitUntil(flushLive(env).then(() => undefined).catch((e) => console.log('flushLive', String(e).slice(0, 120)))); // ⚡ drops seen by refresh-on-view etc.
        if (Budget.hasPending()) exec.waitUntil(Budget.flush(env).catch(() => undefined));
        const res = out instanceof Response ? out : json(out);
        // Only primary (D1) bodies may become last-good (2026-12-03, audit F-3): saving a
        // replica-tier body poisoned the copy — the replica holds a subset (23,431 cards vs
        // 36,030 catalog), so once D1 quota died the short-circuit served the replica's
        // undercount as "last good" and the counter regressed. Replica is a fallback tier;
        // it must never overwrite the last complete D1 snapshot.
        // Audit C-5.2/C-5.3: never save event-stream bodies (SSE text later served as JSON),
        // and never save a meta body whose shard timed out ("shard":null undercounts).
        if (lgKey && res.status === 200 && !(res.headers.get('content-type') ?? '').includes('text/event-stream')) { const tier = res.headers.get('x-safqa-tier'); if (!tier || tier === 'd1' || tier === 'd1-probe') { const copy = res.clone(); exec.waitUntil(copy.text().then((t) => (url.pathname === '/api/v5/meta' && t.includes('"shard":null') ? undefined : D1G.saveLastGood(env, lgKey, t))).catch(() => undefined)); } }
        if (memK && res.status === 200 && !res.headers.get('set-cookie') && (res.headers.get('content-type') ?? '').includes('application/json')) { const ct = res.headers.get('content-type') ?? 'application/json; charset=utf-8'; const copy = res.clone(); exec.waitUntil(copy.text().then((t) => Strict.memPut(memK, t, ct)).catch(() => undefined)); }
        const headers = new Headers(res.headers);
        headers.set('server-timing', `app;dur=${Date.now() - t0}`);
        for (const [k, v] of Object.entries(sh)) if (!headers.has(k)) headers.set(k, v);
        for (const [k, v] of Object.entries(ch)) headers.set(k, v);
        flush();
        return new Response(res.body, { status: res.status, headers });
      }
      const pts = Def.note404(clientIp(req));
      if (pts) { Sec.secEvent('path_scan', clientIp(req), { path: url.pathname }); exec.waitUntil(Def.strike(env, clientIp(req), pts, 'rapid-404', { path: url.pathname, ua: req.headers.get('user-agent') ?? '' }).catch(() => 0)); }
      flush();
      return json({ error: { code: 'not_found', message: 'No such route' } }, 404, { ...ch, ...sh });
    } catch (e) {
      if (e instanceof HttpError) {
        const ip = clientIp(req);
        const p = url.pathname;
        if (e.status === 401 && p.startsWith('/api/auth/') && !['invalid_credentials', 'invalid_refresh'].includes(e.code)) Sec.secEvent('auth_fail', ip, { path: p, detail: e.code });
        else if (e.status === 401 && e.code === 'bad_secret') Sec.secEvent('webhook_forged', ip, { path: p });
        else if (e.status === 403 && /^\/api\/v2\/(admin|hub|owner)/.test(p) && e.code !== 'otp_required') Sec.secEvent('admin_denied', ip, { path: p, detail: e.code });
        else if (e.status === 429) Sec.secEvent('rate_limited', ip, { path: p, detail: e.code });
        flush();
        return json({ error: { code: e.code, message: e.message } }, e.status, { ...ch, ...sh });
      }
      if (isD1Quota(e)) exec.waitUntil(D1G.markExhausted(env, e).catch(() => undefined));
      // Audit 2026-12-03 (B-11): the exception path previously served last-good of ANY age
      // (up to the 7-day KV TTL) as a fresh 200. Bound it to 24 h: older than that, the
      // failover tiers / error path are more honest than day-old prices presented as live.
      if (lgKey) { const lg = await lastGood(isD1Quota(e) ? 'd1-quota' : 'error', 24 * 3600_000).catch(() => null); if (lg) { console.log('served last-good', url.pathname, String(e).slice(0, 200)); flush(); return lg; } }
      if (isD1Quota(e)) {
        flush();
        // Turso-only (Omar 2026-12-04): D1 is a silent backup — its quota never
        // reaches the owner or any user. Neutral wording only (failover tiers
        // still match /unavailable/ and degrade to the replica as before).
        if (isTursoPrimary(env)) return json({ error: { code: 'unavailable', message: 'حصلت مشكلة مؤقتة — جرّب تاني' } }, 503, { ...ch, ...sh, 'retry-after': '300' });
        // d1/dual rollback modes only: the free D1 daily row quota ran out: say so (and when it resets) instead of a generic 500 that looks like a frozen Hub.
        return json({ error: { code: 'd1_quota', message: d1QuotaMessage(String(e)) } }, 503, { ...ch, ...sh, 'retry-after': '300' });
      }
      console.log('error', req.method, url.pathname, String((e as Error).stack ?? e).slice(0, 600)); // server log only, never in the response
      return json({ error: { code: 'internal', message: 'حصلت مشكلة — جرّب تاني' } }, 500, { ...ch, ...sh });
    }
  },
  async scheduled(ev: ScheduledController, rawEnv: Env, exec: ExecutionContext) {
    installSubreqCounter(); resetSubreq();
    const env: Env = { ...rawEnv, DB: Budget.metered(routedDb(rawEnv)) };
    const d = new Date(ev.scheduledTime);
    const cairoH = (d.getUTCHours() + 2) % 24;
    if (ev.cron === '2,17,32,47 * * * *') {
      // العقل الرئيسي: sense → diagnose → safe fixes → verify → proposals/issue drafts (own invocation budget).
      // AWAITED, not exec.waitUntil (2026-12-09): waitUntil work is cancelled ~30 s after the handler returns, and since
      // the Turso move the brain's sensing takes longer than that — it was silently cut before saving (last tick
      // 2026-12-08 08:02 Cairo while every invocation still reported "success"). A cron handler may run for minutes.
      if (!(await D1G.backgroundAllowed(env))) { console.log('d1guard: brain skipped'); return; }
      // Strict budget (2026-12-17): on D1 the brain senses once an hour (:02), not every 15 min — it read ~3.2 M rows/day.
      if (!isTursoPrimary(env) && d.getUTCMinutes() > 10) { console.log('strict: brain hourly only'); return; }
      Budget.setJob('brain'); await brainTick(env).catch((e) => console.log('brain', String(e)));
      await flushLive(env).catch(() => null);
      await Budget.flush(env, true);
      console.log(subreqSummary('cron-brain'));
      return;
    }
    if (ev.cron === '1,21,41 * * * *') {
      // 🟢 نبض صفقة فقط (2026-12-07): uptime probes run in their OWN invocation with a fresh
      // 50-subrequest budget. They used to run last inside the */10 handler, after ingest/recrawl/
      // smart/autopilot/home-deals had eaten the budget — every probe then threw instantly
      // ("Too many subrequests", ms=0) and /status showed the whole site DOWN while it was up.
      exec.waitUntil((async () => { Budget.setJob('cron-uptime'); await uptimeTick(env, d).catch((e) => console.log('uptime', String(e))); await Budget.flush(env, true); })());
      // 🛠️ فريق التشغيل (src/ops): one due agent per tick, awaited (an AI call can outlive waitUntil's 30 s), in this
      // light invocation — the brain's own tick uses most of its 50 subrequests on Turso queries.
      const opsBgOk = await D1G.backgroundAllowed(env);
      if (opsBgOk) {
        Budget.setJob('ops'); await opsTick(env).catch((e) => console.log('ops', String(e)));
        // Mobile-app snapshot (/api/v2/snapshot): rebuilt from the live catalog every 6 h (KV-gated; other ticks cost one KV read).
        Budget.setJob('snapshot'); await step('snapshot', 24, () => maybeRebuildSnapshot(env).catch((e) => console.log('snapshot', String(e).slice(0, 200))));
      } else { console.log('d1guard: ops/snapshot skipped'); }
      await flushLive(env).catch(() => null);
      await Budget.flush(env, true);
      console.log(subreqSummary('cron-ops'));
      return;
    }
    if (ev.cron === '5-55/10 * * * *') {
      // v5 ingestion agents: new arrivals + rotating price sweep, then adaptive recrawl, then smart notifications.
      exec.waitUntil((async () => {
        await ensureState(env);
        if (!(await D1G.backgroundAllowed(env))) { console.log('d1guard: ingest/recrawl/smart skipped'); await Budget.flush(env, true); return; }
        // Nightly heat tiers (Phase 0): recomputed once a day (~03:00 Cairo) from real drop history.
        if (cairoH === 3 && d.getUTCMinutes() < 10) { Budget.setJob('tiers'); await V5.computeTiers(env).catch((e) => console.log('tiers', String(e))); }
        Budget.setJob('ingest'); await Ingest.ingestTick(env).catch((e) => console.log('ingest', String(e)));
        Budget.setJob('recrawl'); await Ingest.adaptiveRecrawl(env, 3).catch((e) => console.log('recrawl', String(e)));
        Budget.setJob('smart'); await Smart.smartTick(env, d).catch((e) => console.log('smart', String(e)));
        // Summary counters reconcile (2026-12-03): internally gated to once per 6 h;
        // no-ops until migration 0017 + seed land. Corrects delta drift from one exact scan.
        Budget.setJob('counters'); await reconcileCounters(env).catch(() => false);
        await flushLive(env).catch(() => null); // ⚡ feed-poller/recrawl drops → live sockets
        await FO.flushDirty(env).catch(() => 0);
        await Budget.flush(env, true);
        console.log(subreqSummary('cron-ingest'));
      })());
      return;
    }
    // 🔀 Replica tick, independent of D1 health: probe, replay queued writes, incremental sync, KV snapshot.
    // (A separate cron for it was tried 2026-12-09 and refused: the Free plan allows 5 cron triggers per ACCOUNT.)
    exec.waitUntil((async () => { const r = FO.replica(rawEnv); if (r) { const st = await r.tick().catch((e) => ({ error: String(e) })); console.log('replica', JSON.stringify(st).slice(0, 400)); const ex = await r.extSync().catch((e) => ({ error: String(e) })); console.log('ext', JSON.stringify(ex).slice(0, 500)); } })());
    // Housekeeping tick (*/10). Every job runs through step(): a job whose estimated cost no longer fits in the
    // remaining subrequest budget is skipped (and logged) instead of dying half-way with "Too many subrequests".
    // Cheapest/most important first; the open-ended recrawl goes last and takes whatever is left.
    exec.waitUntil((async () => {
      Budget.setJob('cron');
      await step('sec', 3, () => Sec.flushSec(env).catch(() => 0));
      await step('appeals', 4, () => C.judgeAppeals(env).catch(() => 0));
      if (d.getUTCMinutes() < 10) {
        await step('retention', 9, async () => {
          await env.DB.prepare("UPDATE users SET tier='free', tier_until=NULL WHERE tier<>'free' AND tier_until < ?").bind(nowIso()).run();
          await env.DB.prepare('DELETE FROM ai_cache WHERE exp < ?').bind(Date.now()).run();
          await env.DB.prepare('DELETE FROM rate WHERE reset < ?').bind(Math.floor(Date.now() / 1000)).run();
          await env.DB.prepare('DELETE FROM sessions WHERE exp < ?').bind(Date.now()).run();
          // Rotated refresh tokens are kept 14 days for reuse detection; intrusion log 30 days. (Fails harmlessly before migration 0009.)
          await env.DB.prepare('DELETE FROM sessions WHERE rotated_at IS NOT NULL AND rotated_at < ?').bind(Date.now() - 14 * 86400_000).run().catch(() => undefined);
          await env.DB.prepare('DELETE FROM sec_events WHERE at < ?').bind(Date.now() - 30 * 86400_000).run().catch(() => undefined);
          // Guard data retention (stated in /privacy): once a day at ~04:00 Cairo.
          if (cairoH === 4) await purgeGuardData(env).catch(() => undefined);
        });
      }
      // Deferred D1 indexes (migration 0020, ~27k rows written each): one per day right after the 02:00 Cairo reset.
      if (!isTursoPrimary(env) && d.getUTCHours() === 0 && d.getUTCMinutes() < 10) await step('idx', 3, () => deferredIndex(env).catch((e) => console.log('idx', String(e).slice(0, 160))));
      if (T.tgEnabled(env) && cairoH === 9 && d.getUTCMinutes() >= 30 && d.getUTCMinutes() < 40) await step('digests', 6, () => T.queueDigests(env));
      await step('events', 6, () => eventsTick(env, d.getTime()).catch((e) => console.log('events', String(e))));
      const bgOk = await D1G.backgroundAllowed(env);
      // Phase C: Neon overflow trickle-replay — runs FIRST after the bg gate (2026-12-04): late placement starved it.
      const evenSlot = Math.floor(d.getUTCMinutes() / 10) % 2 === 0; // autopilot (~33 fetches) and the overflow drain (~15) alternate ticks so catfix / home-deals / recrawl / org stop being starved by the 50-subrequest cap
      if (bgOk && !evenSlot) {
        await step('overflow', 8, () => Hunter.drainOverflow(env, 4).catch((e) => console.log('overflow drain', String(e))));
        Budget.setJob('cron');
      }
      await step('d1alert', 3, () => D1G.alertIfNeeded(env, notifyOwner).catch((e) => console.log('d1guard alert', String(e))));
      if (bgOk && evenSlot) await step('autopilot', 10, () => autopilotTick(env, d).catch((e) => console.log('autopilot', String(e))));
      // Homepage real-deals snapshot (2026-12-06): rebuild at most every ~14 min (KV-gated inside).
      if (bgOk) await step('catfix', 5, () => categoryPass(env).then((r) => { if (r) console.log('catfix', JSON.stringify(r)); }).catch((e) => console.log('catfix', String(e).slice(0, 160))));
      if (bgOk) await step('home-deals', 8, () => maybeBuildHomeDeals(env).catch((e) => console.log('home-deals', String(e))));
      if (bgOk && d.getUTCMinutes() % 30 < 10) await step('org', 4, () => orgTick(rawEnv)); // AI organisation heartbeat (the OrgDO also self-schedules)
      await step('outbox', 3, () => T.drainOutbox(env));
      // adaptiveRecrawl already runs in the dedicated 5-55/10 cron invocation — removed duplicate call here.
      await flushLive(env).catch(() => null);
      await FO.flushDirty(env).catch(() => 0);
      await Budget.flush(env, true);
      console.log(subreqSummary('cron-10'));
    })());
  },
};
