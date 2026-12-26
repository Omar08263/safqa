// 🎉 Occasions / events: Ramadan, Eid, الجمعة البيضا, back-to-school, 11.11, national days, custom.
// Each event: start/end window, theme overlay + special effect, banner, featured deals, an opt-in-only notification
// campaign, auto activate/deactivate on the 10-minute cron, and a private preview link.
//
// D1 budget: the site never reads D1 for events. The public endpoint serves a KV document (rebuilt only when an
// event changes or a window opens/closes) behind the edge cache. The cron reads one small KV schedule doc and only
// touches D1 when a transition is actually due.
import { audit } from '../admin';
import { loadSnapshot } from '../snapshot';
import { type Env, fail, nowIso, parseJ, str, uid } from '../util';

type On = (m: string, path: string, h: (c: any) => unknown) => void;
type Deps = { needAdmin: (c: any) => Promise<string>; body: (c: any, max?: number) => Promise<Record<string, any>> };

export const EFFECTS = ['none', 'lanterns', 'crescent', 'confetti', 'stars', 'sparkles', 'balloons', 'flags', 'books', 'tags', 'snow'] as const;
export const ARTS = ['none', 'lantern', 'crescent', 'gift', 'tag', 'flag', 'books', 'sheep', 'tree', 'bolt'] as const;
export interface Theme { accent: string; accent2: string; effect: (typeof EFFECTS)[number]; intensity: 1 | 2 | 3; tint: boolean; sound: boolean }
export interface Banner { title: string; subtitle: string; cta: string; href: string; art: (typeof ARTS)[number] }
export interface Deals { ids: string[]; query: string; max: number }
export interface Campaign { enabled: boolean; auto: boolean; title: string; body: string; sentAt?: string | null; sent?: number }

export const PRESETS: Record<string, { ar: string; theme: Theme; banner: Banner; dates: string; deals: Partial<Deals> }> = {
  ramadan: { ar: 'رمضان', dates: 'بيبدأ تقريبًا 8 فبراير 2027 (حسب رؤية الهلال)', theme: { accent: '#e8b04a', accent2: '#1f3b73', effect: 'lanterns', intensity: 2, tint: true, sound: true }, banner: { title: 'رمضان كريم 🌙', subtitle: 'عروض رمضان الحقيقية — من غير خصومات وهمية', cta: 'شوف عروض رمضان', href: '/hot', art: 'lantern' }, deals: { query: 'رمضان' } },
  eid_fitr: { ar: 'عيد الفطر', dates: 'تقريبًا 10 مارس 2027', theme: { accent: '#f2c14e', accent2: '#2a9d8f', effect: 'balloons', intensity: 2, tint: true, sound: true }, banner: { title: 'عيد سعيد 🎈', subtitle: 'هدايا العيد بأقل سعر شوفناه', cta: 'هدايا العيد', href: '/hot', art: 'gift' }, deals: {} },
  eid_adha: { ar: 'عيد الأضحى', dates: 'تقريبًا 16 مايو 2027', theme: { accent: '#d4a373', accent2: '#386641', effect: 'crescent', intensity: 2, tint: true, sound: true }, banner: { title: 'عيد أضحى مبارك 🐑', subtitle: 'عروض العيد اتأكدنا منها', cta: 'عروض العيد', href: '/hot', art: 'sheep' }, deals: {} },
  black_friday: { ar: 'الجمعة البيضا', dates: 'آخر جمعة في نوفمبر (2027: 26 نوفمبر)', theme: { accent: '#f5f5f5', accent2: '#111111', effect: 'tags', intensity: 3, tint: true, sound: true }, banner: { title: 'الجمعة البيضا ⚡', subtitle: 'بنكشف الخصم الحقيقي من الوهمي', cta: 'أقوى الخصومات', href: '/drops', art: 'bolt' }, deals: {} },
  singles_11: { ar: '11.11', dates: '11 نوفمبر', theme: { accent: '#ff4d6d', accent2: '#7b2cbf', effect: 'confetti', intensity: 2, tint: true, sound: true }, banner: { title: 'عروض 11.11 🛍️', subtitle: 'يوم التخفيضات العالمي — بالأسعار المصرية', cta: 'عروض 11.11', href: '/hot', art: 'tag' }, deals: {} },
  back_to_school: { ar: 'العودة للمدارس', dates: 'سبتمبر', theme: { accent: '#4cc9f0', accent2: '#f77f00', effect: 'books', intensity: 1, tint: true, sound: true }, banner: { title: 'العودة للمدارس 🎒', subtitle: 'لابتوبات وتابلت وشنط بأحسن سعر', cta: 'مستلزمات المدرسة', href: '/search?q=لابتوب', art: 'books' }, deals: { query: 'لابتوب' } },
  national: { ar: 'مناسبة وطنية', dates: '6 أكتوبر · 23 يوليو · 25 أبريل · 25 يناير', theme: { accent: '#ce1126', accent2: '#c09300', effect: 'flags', intensity: 1, tint: false, sound: false }, banner: { title: 'كل سنة ومصر بخير 🇪🇬', subtitle: 'عروض المناسبة', cta: 'العروض', href: '/hot', art: 'flag' }, deals: {} },
  new_year: { ar: 'رأس السنة', dates: '31 ديسمبر – 1 يناير', theme: { accent: '#ffd166', accent2: '#3a0ca3', effect: 'sparkles', intensity: 2, tint: true, sound: true }, banner: { title: 'سنة جديدة سعيدة ✨', subtitle: 'ابدأ السنة بتوفير حقيقي', cta: 'عروض السنة الجديدة', href: '/hot', art: 'tree' }, deals: {} },
  custom: { ar: 'مناسبة خاصة', dates: 'إنت بتحدد', theme: { accent: '#8b5cf6', accent2: '#06b6d4', effect: 'stars', intensity: 1, tint: true, sound: false }, banner: { title: 'عرض خاص', subtitle: '', cta: 'العروض', href: '/hot', art: 'none' }, deals: {} },
};

const HEX = /^#[0-9a-f]{6}$/i;
const safeHref = (h: string) => (/^\/[^\s<>"']*$/.test(h) && !h.startsWith('//') ? h : '/hot');
function cleanTheme(v: any, base: Theme): Theme {
  return {
    accent: HEX.test(v?.accent) ? v.accent : base.accent, accent2: HEX.test(v?.accent2) ? v.accent2 : base.accent2,
    effect: (EFFECTS as readonly string[]).includes(v?.effect) ? v.effect : base.effect,
    intensity: ([1, 2, 3].includes(Number(v?.intensity)) ? Number(v.intensity) : base.intensity) as 1 | 2 | 3,
    tint: typeof v?.tint === 'boolean' ? v.tint : base.tint, sound: typeof v?.sound === 'boolean' ? v.sound : base.sound,
  };
}
function cleanBanner(v: any, base: Banner): Banner {
  return { title: str(v?.title ?? base.title, 80), subtitle: str(v?.subtitle ?? base.subtitle, 160), cta: str(v?.cta ?? base.cta, 40), href: safeHref(str(v?.href ?? base.href, 200)), art: (ARTS as readonly string[]).includes(v?.art) ? v.art : base.art };
}
const cleanDeals = (v: any): Deals => ({ ids: Array.isArray(v?.ids) ? v.ids.slice(0, 24).map((x: unknown) => str(x, 80)).filter(Boolean) : [], query: str(v?.query, 60), max: Math.min(12, Math.max(0, Number(v?.max) || 6)) });
const cleanCampaign = (v: any, prev?: Campaign): Campaign => ({ enabled: v?.enabled === true, auto: v?.auto === true, title: str(v?.title, 80), body: str(v?.body, 240), sentAt: prev?.sentAt ?? null, sent: prev?.sent ?? 0 });

function row2event(r: Record<string, any>) {
  return { id: r.id, kind: r.kind, name: r.name, startsAt: r.starts_at, endsAt: r.ends_at, status: r.status, auto: Boolean(r.auto), priority: r.priority, theme: parseJ(r.theme, {}), banner: parseJ(r.banner, {}), deals: parseJ(r.deals, {}), campaign: parseJ(r.campaign, {}), previewToken: r.preview_token, createdAt: r.created_at, updatedAt: r.updated_at };
}
type Ev = ReturnType<typeof row2event>;

async function resolveDeals(env: Env, d: Deals) {
  if (!d.max) return [];
  const snap = await loadSnapshot(env).catch(() => null);
  if (!snap?.all?.length) return [];
  let list = d.ids.length ? d.ids.map((id) => snap.all.find((p: any) => p.id === id)).filter(Boolean) : [];
  if (!list.length && d.query) { const q = d.query.toLowerCase(); list = snap.all.filter((p: any) => `${p.titleAr} ${p.titleEn} ${p.category?.nameAr ?? ''}`.toLowerCase().includes(q)); }
  if (!list.length) list = [...snap.all].sort((a: any, b: any) => (b.bestOffer?.dealScore ?? 0) - (a.bestOffer?.dealScore ?? 0));
  return list.slice(0, d.max).map((p: any) => ({ id: p.id, title: p.titleAr, price: p.lowestPriceEgp ?? p.bestOffer?.priceEgp ?? null, was: p.bestOffer?.listPriceEgp ?? null, pct: p.bestOffer?.discountPct ?? null, store: p.bestOffer?.store?.nameAr ?? null, image: p.image ?? p.imageUrl ?? p.bestOffer?.image ?? null }));
}
const publicView = async (env: Env, e: Ev) => ({ id: e.id, kind: e.kind, name: e.name, startsAt: e.startsAt, endsAt: e.endsAt, theme: e.theme, banner: e.banner, deals: await resolveDeals(env, cleanDeals(e.deals)) });

/** Rebuilds the two KV docs (public active list + cron schedule). Called on every change and on transitions only. */
export async function rebuild(env: Env) {
  const rows = (await env.DB.prepare("SELECT * FROM events WHERE status IN ('scheduled','active') ORDER BY priority DESC, starts_at LIMIT 50").all<Record<string, any>>()).results.map(row2event);
  const active = rows.filter((e) => e.status === 'active');
  const doc = { at: nowIso(), events: await Promise.all(active.slice(0, 3).map((e) => publicView(env, e))) };
  await env.KV.put('events:active', JSON.stringify(doc));
  await (caches as unknown as { default: Cache }).default.delete(new Request('https://safqa-cache.internal/events/active')).catch(() => false);
  await env.KV.put('events:schedule', JSON.stringify(rows.map((e) => ({ id: e.id, s: e.startsAt, e: e.endsAt, st: e.status, auto: e.auto, camp: Boolean(e.campaign?.enabled && e.campaign?.auto && !e.campaign?.sentAt) }))));
  return doc;
}

/** Opt-in only: in-app alert to members with notif_prefs.opted_in=1 (never email, never Telegram auto-post). Once per event. */
export async function sendCampaign(env: Env, id: string, who: string) {
  const r = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(id).first<Record<string, any>>();
  if (!r) fail(404, 'no_event', 'المناسبة مش موجودة');
  const camp = parseJ<Campaign>(r!.campaign, { enabled: false, auto: false, title: '', body: '' });
  if (!camp.enabled || !camp.title) fail(400, 'no_campaign', 'فعّل الحملة واكتب عنوانها الأول');
  if (camp.sentAt) fail(409, 'already_sent', 'الحملة اتبعتت قبل كده');
  const at = nowIso();
  const res = await env.DB.prepare("INSERT INTO alerts (id,user_id,type,title,body,product_id,read,created_at) SELECT 'al_ev_' || ? || '_' || user_id, user_id, 'event', ?, ?, NULL, 0, ? FROM notif_prefs WHERE opted_in=1 AND mode<>'off' LIMIT 2000")
    .bind(id, camp.title, camp.body || '', at).run();
  const sent = Number(res.meta.changes ?? 0);
  await env.DB.prepare('UPDATE events SET campaign=?, updated_at=? WHERE id=?').bind(JSON.stringify({ ...camp, sentAt: at, sent }), at, id).run();
  await audit(env, who, 'event.campaign.send', { id, sent }).catch(() => undefined);
  return { ok: true, sent };
}

/** Cron (every 10 min): one KV read; D1 only when a window opens or closes. */
export async function eventsTick(env: Env, now = Date.now()) {
  let sched = await env.KV.get<{ id: string; s: string; e: string; st: string; auto: boolean; camp: boolean }[]>('events:schedule', 'json');
  if (!sched) { await rebuild(env); return { rebuilt: true }; }
  const due = sched.filter((x) => x.auto && ((x.st === 'scheduled' && Date.parse(x.s) <= now && Date.parse(x.e) > now) || (Date.parse(x.e) <= now)));
  if (!due.length) return { changed: 0 };
  const at = nowIso();
  for (const x of due) {
    const next = Date.parse(x.e) <= now ? 'ended' : 'active';
    await env.DB.prepare('UPDATE events SET status=?, updated_at=? WHERE id=?').bind(next, at, x.id).run();
    if (next === 'active' && x.camp) await sendCampaign(env, x.id, 'cron:auto').catch((e) => console.log('campaign', String(e)));
  }
  await rebuild(env);
  return { changed: due.length };
}

export function registerEvents(on: On, d: Deps) {
  on('GET', '/api/v2/events/active', async (c) => {
    const cache = (caches as unknown as { default: Cache }).default;
    const key = new Request('https://safqa-cache.internal/events/active');
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) return new Response(hit.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120' } });
    const doc = (await c.env.KV.get('events:active').catch(() => null)) ?? JSON.stringify({ at: nowIso(), events: [] });
    c.exec.waitUntil(cache.put(key, new Response(doc, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=120' } })).catch(() => undefined));
    return new Response(doc, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120' } });
  });
  on('GET', '/api/v2/events/preview/:id', async (c) => {
    const r = await c.env.DB.prepare('SELECT * FROM events WHERE id=?').bind(c.p[0]).first<Record<string, any>>();
    const t = str(c.url.searchParams.get('t'), 80);
    if (!r || !t || r.preview_token !== t) fail(404, 'no_event', 'رابط المعاينة مش صحيح');
    return { preview: true, events: [await publicView(c.env, row2event(r!))] };
  });

  on('GET', '/api/v2/hub/occasions', async (c) => {
    await d.needAdmin(c);
    const rows = (await c.env.DB.prepare("SELECT * FROM events ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, starts_at DESC LIMIT 60").all<Record<string, any>>()).results.map(row2event);
    const opted = Number((await c.env.DB.prepare("SELECT COUNT(*) AS n FROM notif_prefs WHERE opted_in=1 AND mode<>'off'").first<{ n: number }>().catch(() => null))?.n ?? 0);
    return { items: rows, presets: Object.entries(PRESETS).map(([id, p]) => ({ id, ...p })), effects: EFFECTS, arts: ARTS, optedIn: opted, site: c.env.SITE_URL, now: nowIso() };
  });
  const save = async (c: any, id: string | null) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c, 32_000);
    const prev = id ? await c.env.DB.prepare('SELECT * FROM events WHERE id=?').bind(id).first() : null;
    if (id && !prev) fail(404, 'no_event', 'المناسبة مش موجودة');
    const kind = str(b.kind, 30) in PRESETS ? str(b.kind, 30) : prev?.kind ?? 'custom';
    const p = PRESETS[kind]!;
    const name = str(b.name, 80) || prev?.name || p.ar;
    const s = Date.parse(str(b.startsAt, 40) || prev?.starts_at || '');
    const e = Date.parse(str(b.endsAt, 40) || prev?.ends_at || '');
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) fail(400, 'bad_window', 'تاريخ النهاية لازم يكون بعد البداية');
    if (e - s > 90 * 86400_000) fail(400, 'too_long', 'أقصى مدة للمناسبة 90 يوم');
    const status = b.status === 'draft' ? 'draft' : e <= Date.now() ? 'ended' : (b.auto !== false && s <= Date.now()) || b.status === 'active' ? 'active' : 'scheduled';
    const theme = cleanTheme(b.theme ?? {}, prev ? { ...p.theme, ...parseJ(prev.theme, {}) } : p.theme);
    const banner = cleanBanner(b.banner ?? {}, prev ? { ...p.banner, ...parseJ(prev.banner, {}) } : p.banner);
    const deals = cleanDeals(b.deals ?? (prev ? parseJ(prev.deals, {}) : p.deals));
    const campaign = cleanCampaign(b.campaign ?? (prev ? parseJ(prev.campaign, {}) : {}), prev ? parseJ(prev.campaign, {}) : undefined);
    const at = nowIso();
    const eid = id ?? uid('ev_');
    const row = [kind, name, new Date(s).toISOString(), new Date(e).toISOString(), status, b.auto === false ? 0 : 1, JSON.stringify(theme), JSON.stringify(banner), JSON.stringify(deals), JSON.stringify(campaign), Math.round(Number(b.priority) || 0)];
    if (id) await c.env.DB.prepare('UPDATE events SET kind=?,name=?,starts_at=?,ends_at=?,status=?,auto=?,theme=?,banner=?,deals=?,campaign=?,priority=?,updated_at=? WHERE id=?').bind(...row, at, id).run();
    else await c.env.DB.prepare('INSERT INTO events (kind,name,starts_at,ends_at,status,auto,theme,banner,deals,campaign,priority,id,preview_token,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...row, eid, uid('pv_'), who, at, at).run();
    await audit(c.env, who, id ? 'event.update' : 'event.create', { id: eid, kind, name, status });
    await rebuild(c.env);
    const r = await c.env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eid).first();
    return { ok: true, event: row2event(r) };
  };
  on('POST', '/api/v2/hub/occasions', (c) => save(c, null));
  on('PUT', '/api/v2/hub/occasions/:id', (c) => save(c, c.p[0]));
  on('POST', '/api/v2/hub/occasions/:id/state', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c, 1000);
    const to = ['active', 'ended', 'draft', 'scheduled'].includes(b.to) ? b.to : fail(400, 'bad_state', 'حالة غير معروفة');
    await c.env.DB.prepare('UPDATE events SET status=?, auto=CASE WHEN ? IN (\'active\',\'ended\') THEN 0 ELSE auto END, updated_at=? WHERE id=?').bind(to, to, nowIso(), c.p[0]).run();
    await audit(c.env, who, 'event.state', { id: c.p[0], to });
    await rebuild(c.env);
    return { ok: true };
  });
  on('DELETE', '/api/v2/hub/occasions/:id', async (c) => {
    const who = await d.needAdmin(c);
    await c.env.DB.prepare('DELETE FROM events WHERE id=?').bind(c.p[0]).run();
    await audit(c.env, who, 'event.delete', { id: c.p[0] });
    await rebuild(c.env);
    return { ok: true };
  });
  on('POST', '/api/v2/hub/occasions/:id/campaign', async (c) => { const who = await d.needAdmin(c); return sendCampaign(c.env, c.p[0]!, who); });
}
