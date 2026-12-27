// 30-features wave 1 (docs/features-30.md): follows (#27/#28), store ratings (#14), weekly leaderboard (#7),
// monthly best-deals report (#29), photo search (#10), Egyptian-Arabic voice (#11), share-card image proxy (#9).
// D1 budget rules (5M reads/day free): only PK/indexed LIMIT queries per request; every aggregate is computed at
// most once per TTL and served from the Cache API (free) → KV (free reads) before touching D1.
import * as auth from './auth';
import { CARD_COLS, search, STORE_NAMES, storeInfo, toCard } from './catalog/api';
import { allow } from './security/ratelimit';
import { aiBudgetLeft } from './ai';
import { grantXp } from './community';
import { edgeCacheGet, edgeCachePut } from './infra/state';
import { cairoDay, type Env, fail, nowIso, str } from './util';

type Ctx = { req: Request; env: Env; url: URL; p: string[]; exec: ExecutionContext };
type On = (m: string, path: string, h: (c: Ctx) => Promise<unknown> | unknown) => void;
type Row = Record<string, any>;
type Deps = { need: (c: Ctx) => Promise<auth.Authed>; body: (c: Ctx, max?: number) => Promise<Record<string, any>> };

/** Aggregate cache: Cache API (per colo, free) → KV (global, free reads) → compute. */
export async function agg<T>(env: Env, key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const k = `f30:${key}`;
  const local = await edgeCacheGet<T>(k).catch(() => null);
  if (local) return local;
  const kv = await env.KV.get(k).catch(() => null);
  if (kv) { try { const v = JSON.parse(kv) as T; await edgeCachePut(k, v, Math.min(ttlSec, 300)); return v; } catch { /* recompute */ } }
  const v = await fn();
  await env.KV.put(k, JSON.stringify(v), { expirationTtl: Math.max(60, ttlSec) }).catch(() => undefined);
  await edgeCachePut(k, v, Math.min(ttlSec, 300));
  return v;
}
const bust = (env: Env, key: string) => Promise.all([env.KV.delete(`f30:${key}`).catch(() => undefined), caches.default.delete(`https://cache.safqa.internal/${encodeURIComponent(`f30:${key}`)}`).catch(() => undefined)]);

const LB_STALE = (period: string) => `f30:lb-stale:${period === 'all' ? 'all' : 'week'}`;
/** Last computed leaderboard (KV only, no D1) for when the strict budget throttles the background tier. */
export async function leaderboardStale(env: Env, period: string | null): Promise<string | null> {
  if (period === 'v2') return env.KV.get('f30:lb:v2').catch(() => null);
  const p = period === 'all' ? 'all' : 'week';
  return (await env.KV.get(`f30:lb:${p}`).catch(() => null)) ?? (await env.KV.get(LB_STALE(p)).catch(() => null));
}

const KINDS = new Set(['user', 'store', 'brand']);
export function validTarget(kind: string, target: string): boolean {
  if (!KINDS.has(kind) || !target || target.length > 80) return false;
  if (kind === 'store') return Boolean(STORE_NAMES[target]);
  if (kind === 'user') return /^[A-Za-z0-9_-]{3,64}$/.test(target);
  return /^[\p{L}\p{N} .&'+-]{1,60}$/u.test(target);
}
export const clampStar = (v: unknown) => { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : 0; };
export function monthRange(ym: string): { from: string; to: string } | null {
  const m = /^(20\d\d)-(0[1-9]|1[0-2])$/.exec(ym);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]);
  // Cairo month boundaries (UTC+2; Egypt has no DST in the data we keep since 2024 summers are +3 — off by 1h at most).
  const from = new Date(Date.UTC(y, mo - 1, 1, -2)).toISOString();
  const to = new Date(Date.UTC(mo === 12 ? y + 1 : y, mo === 12 ? 0 : mo, 1, -2)).toISOString();
  return { from, to };
}
export function weekStart(now = Date.now()): string { return new Date(now - 7 * 86400_000).toISOString(); }

async function aiTrack(env: Env, kind: string, ok: boolean) {
  try {
    await env.DB.prepare('INSERT INTO ai_usage (day,kind,calls,fails) VALUES (?,?,1,?) ON CONFLICT(day,kind) DO UPDATE SET calls=calls+1, fails=fails+?').bind(cairoDay(), kind, ok ? 0 : 1, ok ? 0 : 1).run();
  } catch { /* read-only D1: Workers AI's own daily allowance still caps us */ }
}
const ipOf = (c: Ctx) => c.req.headers.get('cf-connecting-ip') ?? '0';
const textOf = (o: unknown): string => typeof o === 'string' ? o : String((o as { response?: unknown; text?: unknown })?.response ?? (o as { text?: unknown })?.text ?? '');
function jsonIn(t: string): Row | null { const m = /\{[\s\S]*\}/.exec(t); if (!m) return null; try { return JSON.parse(m[0]) as Row; } catch { return null; } }
function b64ToBytes(b64: string): Uint8Array {
  let bin: string;
  try { bin = atob(b64); } catch { fail(400, 'invalid_base64', 'بيانات غير صالحة'); }
  const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u;
}

// Image hosts the share-card proxy may fetch (store CDNs we already link to). Anything else → 400.
const IMG_HOSTS = [/\.shopify\.com$/, /\.jumia\.is$/, /\.jumia\.com\.eg$/, /(^|\.)btech\.com$/, /(^|\.)2b\.com\.eg$/, /(^|\.)rayashop\.com$/, /(^|\.)elarabygroup\.com$/, /(^|\.)sigma-computer\.com$/, /(^|\.)noon\.com$/, /(^|\.)nooncdn\.com$/, /(^|\.)media-amazon\.com$/, /(^|\.)ssl-images-amazon\.com$/, /(^|\.)elbadrgroupeg\.store$/, /(^|\.)tradelinestores\.com$/, /(^|\.)compumarts\.com$/, /(^|\.)kimostore\.net$/];
export function imgAllowed(u: string): boolean {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443')) return false;
    const h = x.hostname.toLowerCase();
    return IMG_HOSTS.some((r) => r.test(h)) || Object.values(STORE_NAMES).some(([, , d]) => Boolean(d) && (h === d || h.endsWith(`.${d}`)));
  } catch { return false; }
}

export const REF_XP = { inviter: 50, invitee: 20, monthlyCap: 10 } as const;
export const validRef = (r: string) => /^u_[a-z0-9]{8,40}$/.test(r);

export function registerFeatures30(on: On, d: Deps) {
  // ---------- #26 referral invites with perks (XP → rank/badges). Anti-abuse: new accounts only (≤7 days),
  // one claim per account, per-IP daily cap, inviter capped at 10 rewarded invites a month. No cash, ever.
  on('GET', '/api/v6/referral/mine', async (c) => {
    const a = await d.need(c);
    const [total, month] = await Promise.all([c.env.KV.get(`ref:total:${a.user.id}`), c.env.KV.get(`ref:m:${a.user.id}:${cairoDay().slice(0, 7)}`)]);
    return { code: a.user.id, total: Number(total ?? 0), month: Number(month ?? 0), cap: REF_XP.monthlyCap, perks: REF_XP };
  });
  on('POST', '/api/v6/referral/claim', async (c) => {
    const a = await d.need(c);
    const b = await d.body(c, 500); const ref = str(b.ref, 60);
    if (!validRef(ref) || ref === a.user.id) fail(400, 'invalid', 'كود الدعوة مش صحيح');
    if (Date.now() - Date.parse(a.user.created_at) > 7 * 86400_000) return { ok: false, reason: 'old_account' };
    if (!(await allow(c.env, 'RL_WRITE', `refclaim:${a.user.id}`))) fail(429, 'slow_down', 'استنى شوية');
    if (await c.env.KV.get(`ref:by:${a.user.id}`)) return { ok: false, reason: 'already' };
    const inviter = await c.env.DB.prepare('SELECT id FROM users WHERE id=?').bind(ref).first<{ id: string }>();
    if (!inviter) fail(404, 'not_found', 'صاحب الدعوة مش موجود');
    const ipKey = `ref:ip:${ipOf(c)}:${cairoDay()}`; const ipN = Number((await c.env.KV.get(ipKey)) ?? 0);
    if (ipN >= 3) return { ok: false, reason: 'ip_cap' };
    const mKey = `ref:m:${ref}:${cairoDay().slice(0, 7)}`; const mN = Number((await c.env.KV.get(mKey)) ?? 0);
    await c.env.KV.put(`ref:by:${a.user.id}`, JSON.stringify({ ref, at: nowIso() })); // permanent, not user-editable (user_kv is client-synced)
    await c.env.KV.put(ipKey, String(ipN + 1), { expirationTtl: 86400 * 2 });
    await grantXp(c.env, a.user.id, REF_XP.invitee, `referral_joined:${ref}`);
    const rewarded = mN < REF_XP.monthlyCap;
    if (rewarded) {
      await grantXp(c.env, ref, REF_XP.inviter, `referral:${a.user.id}`);
      await c.env.KV.put(mKey, String(mN + 1), { expirationTtl: 86400 * 40 });
      const t = Number((await c.env.KV.get(`ref:total:${ref}`)) ?? 0); await c.env.KV.put(`ref:total:${ref}`, String(t + 1));
    }
    return { ok: true, inviteeXp: REF_XP.invitee, inviterRewarded: rewarded };
  });

  // ---------- #27 / #28 follows ----------
  on('POST', '/api/v6/follow', async (c) => {
    const a = await d.need(c);
    if (!(await allow(c.env, 'RL_WRITE', `follow:${a.user.id}`))) fail(429, 'slow_down', 'استنى شوية');
    const b = await d.body(c, 2000);
    const kind = str(b.kind, 10), target = str(b.target, 80).trim();
    if (!validTarget(kind, target)) fail(400, 'invalid', 'مش متاح للمتابعة');
    if (kind === 'user' && target === a.user.id) fail(400, 'self', 'مينفعش تتابع نفسك');
    const has = await c.env.DB.prepare('SELECT 1 FROM follows WHERE user_id=? AND kind=? AND target=?').bind(a.user.id, kind, target).first();
    if (has) await c.env.DB.prepare('DELETE FROM follows WHERE user_id=? AND kind=? AND target=?').bind(a.user.id, kind, target).run();
    else {
      const n = (await c.env.DB.prepare('SELECT COUNT(*) n FROM follows WHERE user_id=?').bind(a.user.id).first<{ n: number }>())?.n ?? 0;
      if (n >= 200) fail(400, 'limit', 'وصلت لأقصى عدد متابعات (200)');
      await c.env.DB.prepare('INSERT OR IGNORE INTO follows (user_id,kind,target,at) VALUES (?,?,?,?)').bind(a.user.id, kind, target, nowIso()).run();
    }
    await bust(c.env, `fc:${kind}:${target}`);
    return { following: !has };
  });
  on('GET', '/api/v6/follows', async (c) => {
    const a = await d.need(c);
    const rows = (await c.env.DB.prepare('SELECT kind,target,at FROM follows WHERE user_id=? ORDER BY at DESC LIMIT 200').bind(a.user.id).all<Row>()).results;
    return { items: rows.map((r) => ({ kind: r.kind, target: r.target, at: r.at, label: r.kind === 'store' ? storeInfo(r.target).nameAr : r.target })) };
  });
  on('GET', '/api/v6/follow/count', async (c) => {
    const kind = str(c.url.searchParams.get('kind') ?? '', 10), target = str(c.url.searchParams.get('target') ?? '', 80);
    if (!validTarget(kind, target)) fail(400, 'invalid', 'غلط');
    const followers = await agg(c.env, `fc:${kind}:${target}`, 600, async () => (await c.env.DB.prepare('SELECT COUNT(*) n FROM follows WHERE kind=? AND target=?').bind(kind, target).first<{ n: number }>())?.n ?? 0);
    const following = kind === 'user' ? await agg(c.env, `fg:${target}`, 600, async () => (await c.env.DB.prepare("SELECT COUNT(*) n FROM follows WHERE user_id=? AND kind='user'").bind(target).first<{ n: number }>())?.n ?? 0) : null;
    return { followers, following };
  });
  /** Batched follower counts for every target of one kind (stores page: 1 request instead of one per store).
   *  One index range read on follows(kind,target), cached 10 min in KV + edge cache. Follow/unfollow does not
   *  bust this key; counts are display-only and may lag by up to the TTL. */
  on('GET', '/api/v6/follow/counts', async (c) => {
    const kind = str(c.url.searchParams.get('kind') ?? '', 10);
    if (!KINDS.has(kind)) fail(400, 'invalid', 'غلط');
    const counts = await agg(c.env, `fcs:${kind}`, 600, async () => {
      const rows = (await c.env.DB.prepare('SELECT target, COUNT(*) n FROM follows WHERE kind=? GROUP BY target').bind(kind).all<Row>()).results;
      return Object.fromEntries(rows.map((r) => [String(r.target), Number(r.n)]));
    });
    return { kind, counts };
  });
  /** Deals from followed stores/brands: ≤6 follows × 6 indexed rows each. */
  on('GET', '/api/v6/following/feed', async (c) => {
    const a = await d.need(c);
    const f = (await c.env.DB.prepare("SELECT kind,target FROM follows WHERE user_id=? AND kind IN ('store','brand') ORDER BY at DESC LIMIT 6").bind(a.user.id).all<Row>()).results;
    const groups = [];
    for (const x of f) {
      if (x.kind === 'store') {
        const rows = (await c.env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE store=? AND in_stock=1 ORDER BY heat DESC LIMIT 6`).bind(x.target).all<Row>()).results;
        groups.push({ kind: 'store', target: x.target, label: storeInfo(x.target).nameAr, items: rows.map(toCard) });
      } else {
        const r = await search(c.env, new URLSearchParams({ q: x.target, limit: '6', instock: '1' }));
        groups.push({ kind: 'brand', target: x.target, label: x.target, items: r.items.filter((p: Row) => String(p.brand ?? '').toLowerCase() === String(x.target).toLowerCase() || String(p.titleEn ?? '').toLowerCase().includes(String(x.target).toLowerCase())).slice(0, 6) });
      }
    }
    return { groups };
  });

  // ---------- #14 store ratings ----------
  on('GET', '/api/v6/stores/ratings', async (c) => agg(c.env, 'store-ratings', 3600, async () => {
    const rows = (await c.env.DB.prepare("SELECT store, COUNT(*) n, AVG(delivery) d, AVG(returns) r, AVG(service) s FROM store_ratings WHERE status='visible' GROUP BY store").all<Row>()).results;
    return { items: rows.map((r) => ({ store: r.store, n: r.n, delivery: Math.round(r.d * 10) / 10, returns: Math.round(r.r * 10) / 10, service: Math.round(r.s * 10) / 10 })), at: nowIso() };
  }));
  on('GET', '/api/v6/stores/:id/ratings', async (c) => {
    const id = c.p[0]!; if (!STORE_NAMES[id]) fail(404, 'not_found', 'متجر مش معروف');
    return agg(c.env, `store-rev:${id}`, 900, async () => {
      const rows = (await c.env.DB.prepare("SELECT user_id,delivery,returns,service,text,at FROM store_ratings WHERE store=? AND status='visible' ORDER BY at DESC LIMIT 30").bind(id).all<Row>()).results;
      return { items: rows.map((r) => ({ delivery: r.delivery, returns: r.returns, service: r.service, text: r.text, at: r.at, by: r.user_id })) };
    });
  });
  on('POST', '/api/v6/stores/:id/rate', async (c) => {
    const a = await d.need(c);
    const id = c.p[0]!; if (!STORE_NAMES[id]) fail(404, 'not_found', 'متجر مش معروف');
    if (!(await allow(c.env, 'RL_WRITE', `srate:${a.user.id}`))) fail(429, 'slow_down', 'استنى شوية');
    const b = await d.body(c, 4000);
    const dl = clampStar(b.delivery), rt = clampStar(b.returns), sv = clampStar(b.service);
    if (!dl || !rt || !sv) fail(400, 'invalid', 'اختار من 1 لـ 5 نجوم في كل بند');
    const text = str(b.text ?? '', 500).trim();
    if (/https?:\/\/|wa\.me|\+?\d{10,}/i.test(text)) fail(400, 'invalid', 'من غير روابط أو أرقام تليفونات');
    await c.env.DB.prepare("INSERT INTO store_ratings (store,user_id,delivery,returns,service,text,status,at) VALUES (?,?,?,?,?,?,'visible',?) ON CONFLICT(store,user_id) DO UPDATE SET delivery=excluded.delivery, returns=excluded.returns, service=excluded.service, text=excluded.text, at=excluded.at").bind(id, a.user.id, dl, rt, sv, text || null, nowIso()).run();
    await Promise.all([bust(c.env, 'store-ratings'), bust(c.env, `store-rev:${id}`)]);
    return { ok: true };
  });

  // ---------- #7 leaderboards ----------
  on('GET', '/api/v6/leaderboard', async (c) => {
    const period = c.url.searchParams.get('period') === 'all' ? 'all' : 'week';
    let fresh = false;
    const out = await agg(c.env, `lb:${period}`, 3600, async () => {
      fresh = true;
      if (period === 'all') {
        const rows = (await c.env.DB.prepare('SELECT id,name,picture,handle,tier,tier_until,xp,badges,created_at FROM users ORDER BY xp DESC LIMIT 20').all<auth.UserRow>()).results;
        return { period, items: rows.map((r, i) => ({ rank: i + 1, points: r.xp, member: auth.memberCard(r) })), at: nowIso() };
      }
      const top = (await c.env.DB.prepare('SELECT user_id, SUM(amount) pts FROM xp_log WHERE at>=? GROUP BY user_id HAVING pts>0 ORDER BY pts DESC LIMIT 20').bind(weekStart()).all<Row>()).results;
      const items = [];
      for (const [i, t] of top.entries()) {
        const u = await c.env.DB.prepare('SELECT id,name,picture,handle,tier,tier_until,xp,badges,created_at FROM users WHERE id=?').bind(t.user_id).first<auth.UserRow>();
        if (u) items.push({ rank: i + 1, points: t.pts, member: auth.memberCard(u) });
      }
      return { period, items, from: weekStart(), at: nowIso() };
    });
    // Keep a 30-day stale copy (also backfill on KV hit if missing) so the page still shows real ranking during budget stops.
    if (fresh) await c.env.KV.put(LB_STALE(period), JSON.stringify(out), { expirationTtl: 30 * 86400 }).catch(() => undefined);
    else if (!(await c.env.KV.get(LB_STALE(period)).catch(() => null))) await c.env.KV.put(LB_STALE(period), JSON.stringify(out), { expirationTtl: 30 * 86400 }).catch(() => undefined);
    return out;
  });

  // ---------- #29 monthly best-deals report ----------
  on('GET', '/api/v6/report/:ym', async (c) => {
    const ym = c.p[0]!; const r = monthRange(ym); if (!r) fail(400, 'invalid', 'الشهر لازم يبقى YYYY-MM');
    const current = ym === new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 7);
    if (r!.from > nowIso()) fail(400, 'future', 'الشهر ده لسه مجاش');
    return agg(c.env, `report:${ym}`, current ? 6 * 3600 : 30 * 86400, async () => {
      // Biggest real drop per product this month (drops_at index), then card rows by PK.
      const top = (await c.env.DB.prepare('SELECT product_id, MAX(pct) pct, MIN(new) low, MAX(old) old, COUNT(*) n FROM drops WHERE at>=? AND at<? AND pct>=5 AND pct<=90 GROUP BY product_id ORDER BY pct DESC LIMIT 24').bind(r!.from, r!.to).all<Row>()).results;
      const stats = await c.env.DB.prepare('SELECT COUNT(*) n, COUNT(DISTINCT product_id) p, AVG(pct) avg FROM drops WHERE at>=? AND at<? AND pct>=5 AND pct<=90').bind(r!.from, r!.to).first<Row>();
      const items = [];
      for (const t of top) {
        const p = await c.env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE id=?`).bind(t.product_id).first<Row>();
        if (p) items.push({ pct: Math.round(t.pct), old: t.old, low: t.low, drops: t.n, product: toCard(p) });
      }
      return { month: ym, partial: current, drops: stats?.n ?? 0, products: stats?.p ?? 0, avgPct: stats?.avg ? Math.round(stats.avg) : 0, items, at: nowIso() };
    });
  });

  // ---------- #10 photo search (Workers AI vision → catalog search) ----------
  on('POST', '/api/v6/lens/photo', async (c) => {
    if (!(await allow(c.env, 'RL_WRITE', `lens:${ipOf(c)}`))) fail(429, 'slow_down', 'استنى دقيقة');
    const b = await d.body(c, 1_600_000);
    const img = str(b.image ?? '', 1_500_000).replace(/^data:[^,]+,/, '');
    const mime = /^image\/(jpeg|png|webp)$/.test(String(b.mime)) ? String(b.mime) : 'image/jpeg';
    if (img.length < 200) fail(400, 'invalid', 'ارفع صورة واضحة للمنتج');
    if ((await aiBudgetLeft(c.env).catch(() => 1)) <= 0) fail(503, 'ai_quota', 'حد الذكاء الاصطناعي اليومي خلص — جرّب بكرة أو اكتب اسم المنتج');
    const prompt = 'You identify consumer products in photos for an Egyptian price-comparison site. Return ONLY JSON: {"product": true|false, "brand": string|null, "model": string|null, "query_en": "short English search query: brand + model + type", "query_ar": "same in Arabic", "type": "phone|laptop|tv|headphones|appliance|...", "confidence": 0..1}. If no product is visible set product=false. Do not invent model numbers you cannot read.';
    let out: Row | null = null;
    try {
      const r = await c.env.AI.run(c.env.VISION_MODEL as keyof AiModels, { messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mime};base64,${img}` } }] }], max_tokens: 200, temperature: 0 } as never);
      out = jsonIn(textOf(r));
      await aiTrack(c.env, 'lens', Boolean(out));
    } catch { await aiTrack(c.env, 'lens', false); }
    if (!out) fail(502, 'ai_failed', 'مقدرناش نقرا الصورة — جرّب صورة أوضح');
    if (out!.product === false) return { found: false, guess: null, items: [] };
    const q = str(out!.query_en || [out!.brand, out!.model].filter(Boolean).join(' ') || '', 100);
    const res = q ? await search(c.env, new URLSearchParams({ q, limit: '12', sort: 'relevance' })) : { items: [] };
    let items = res.items;
    if (!items.length && out!.query_ar) items = (await search(c.env, new URLSearchParams({ q: str(out!.query_ar, 100), limit: '12' }))).items;
    items = [...items].sort((x: Row, y: Row) => (x.lowestPriceEgp ?? 9e9) - (y.lowestPriceEgp ?? 9e9));
    return { found: true, guess: { brand: out!.brand ?? null, model: out!.model ?? null, queryEn: q, queryAr: out!.query_ar ?? null, confidence: Number(out!.confidence ?? 0) }, items };
  });

  // ---------- #11 Egyptian-Arabic voice search (Whisper) for browsers without SpeechRecognition ----------
  on('POST', '/api/v6/voice', async (c) => {
    if (!(await allow(c.env, 'RL_WRITE', `voice:${ipOf(c)}`))) fail(429, 'slow_down', 'استنى دقيقة');
    const len = Number(c.req.headers.get('content-length') ?? 0);
    if (len > 2_000_000) fail(413, 'too_big', 'التسجيل طويل — 30 ثانية كفاية');
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (buf.length < 1000 || buf.length > 2_000_000) fail(400, 'invalid', 'التسجيل فاضي أو طويل');
    if ((await aiBudgetLeft(c.env).catch(() => 1)) <= 0) fail(503, 'ai_quota', 'حد الذكاء الاصطناعي اليومي خلص — اكتب اللي عايزه');
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    try {
      const r = (await c.env.AI.run('@cf/openai/whisper-large-v3-turbo' as keyof AiModels, { audio: btoa(s), language: 'ar', task: 'transcribe', vad_filter: true } as never)) as { text?: string };
      await aiTrack(c.env, 'voice', Boolean(r?.text));
      return { text: str(r?.text ?? '', 300).trim() };
    } catch { await aiTrack(c.env, 'voice', false); fail(502, 'ai_failed', 'مقدرناش نسمع التسجيل — جرّب تاني'); }
  });

  // ---------- #9 share-card image proxy (CORS-clean bytes so the browser canvas can export a PNG) ----------
  on('GET', '/api/v6/img', async (c) => {
    let cur = c.url.searchParams.get('u') ?? '';
    if (!imgAllowed(cur)) fail(400, 'invalid', 'host not allowed');
    const key = new Request(`https://cache.safqa.internal/img/${encodeURIComponent(cur)}`);
    const hit = await caches.default.match(key).catch(() => undefined); if (hit) return hit;
    let r: Response | null = null;
    for (let hops = 0; hops < 4; hops++) {
      r = await fetch(cur, { redirect: 'manual', signal: AbortSignal.timeout(8_000), headers: { 'user-agent': 'SafqaBot/1.0 (+https://safqaeg.pages.dev/about; share-card image)', accept: 'image/*' }, cf: { cacheTtl: 86400 } } as RequestInit);
      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.get('location');
        if (!loc) fail(502, 'bad_image', 'image unavailable');
        const next = new URL(loc!, cur).toString();
        if (!imgAllowed(next)) fail(400, 'invalid', 'redirect host not allowed');
        cur = next;
        continue;
      }
      break;
    }
    if (!r) fail(502, 'bad_image', 'image unavailable');
    const type = r!.headers.get('content-type') ?? '';
    if (!r!.ok || !/^image\/(jpeg|png|webp|gif|avif)/.test(type)) fail(502, 'bad_image', 'image unavailable');
    const cl = Number(r!.headers.get('content-length') ?? 0);
    if (cl > 4_000_000) fail(413, 'too_big', 'too big');
    const bytes = await r!.arrayBuffer(); if (bytes.byteLength > 4_000_000) fail(413, 'too_big', 'too big');
    const res = new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' } });
    c.exec.waitUntil(caches.default.put(key, res.clone()).catch(() => undefined));
    return res;
  });
}
export { b64ToBytes };
