// 📰 «نشرة صفقة» / «جديد صفقة» — the in-app news bulletin + What's-New feed.
//
// D1 budget: the public feed NEVER reads D1. It is a KV document (`news:feed`, rebuilt only when the Hub saves) merged
// with the compiled-in seed (packages/shared/src/news-seed.json — real shipped features only), behind the edge cache.
// Until migration 0016 is applied the whole thing runs from the seed; Hub writes answer 409 `migration_pending`.
// «Seen» flags live in users.settings.seen (no new table; written only when the list actually changes).
import { audit } from '../admin';
import { type Env, fail, nowIso, parseJ, str } from '../util';
import seedDoc from '../../../../packages/shared/src/news-seed.json';

type On = (m: string, path: string, h: (c: any) => unknown) => void;
type Deps = { need: (c: any) => Promise<any>; needAdmin: (c: any) => Promise<string>; body: (c: any, max?: number) => Promise<Record<string, any>> };

export const KINDS = ['feature', 'update', 'announcement', 'deal', 'store'] as const;
export const AUDS = ['all', 'users', 'hub'] as const;
export const BADGES = ['جديد', 'حصري', 'تحديث'] as const;
export const SURFACES = ['web', 'app', 'hub'] as const;
export const STATUSES = ['draft', 'published', 'archived'] as const;

export interface Entry {
  id: string; kind: (typeof KINDS)[number]; aud: (typeof AUDS)[number]; badge: (typeof BADGES)[number]; status: (typeof STATUSES)[number];
  title: string; summary: string; bullets: string[]; image: string; accent: string; cta?: { label: string; to: string }; feature?: string;
  where: string[]; story: boolean; pinned?: boolean; store?: string; productId?: string; at: string;
}

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9][a-z0-9-]{1,47}$/;
/** Images: shipped files under /news/ or /media/, or an https URL on the Safqa site (never arbitrary hosts). */
export const safeImage = (v: string) => (v.includes('..') ? '' : /^\/(news|media)\/[\w./-]{1,120}$/.test(v) || /^https:\/\/safqaeg\.pages\.dev\/(news|media)\/[\w./-]{1,120}$/.test(v) ? v : '');
/** CTA targets: site routes (/x), Hub routes (#/x). No external links, no schemes. */
export const safeTo = (v: string) => (/^(\/|#\/)[\w\-./?=&%#]{0,160}$/.test(v) && !v.startsWith('//') ? v : '');

export const SEED: Entry[] = (seedDoc.items as unknown as Omit<Entry, 'status'>[]).map((e) => ({ ...e, status: 'published' as const }));

export function cleanEntry(b: Record<string, any>, base?: Partial<Entry>): Entry {
  const pick = <T extends string>(list: readonly T[], v: unknown, d: T): T => ((list as readonly string[]).includes(v as string) ? (v as T) : d);
  const id = str(b.id, 48) || base?.id || '';
  if (!ID.test(id)) fail(400, 'bad_id', 'المعرّف لازم حروف إنجليزي صغيرة وأرقام وشرطات (2–48)');
  const title = str(b.title ?? base?.title, 90);
  if (!title) fail(400, 'no_title', 'اكتب العنوان');
  const to = safeTo(str(b.cta?.to ?? base?.cta?.to, 200));
  const label = str(b.cta?.label ?? base?.cta?.label, 40);
  const kind = pick(KINDS, b.kind ?? base?.kind, 'announcement');
  const store = str(b.store ?? base?.store, 40).toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (kind === 'store' && !store) fail(400, 'no_store', 'اكتب كود المتجر (slug) للنوع «متجر»');
  const at = Date.parse(str(b.at ?? base?.at, 40));
  const bullets = (Array.isArray(b.bullets) ? b.bullets : base?.bullets ?? []).slice(0, 5).map((x: unknown) => str(x, 110)).filter(Boolean);
  const e: Entry = {
    id, kind, aud: pick(AUDS, b.aud ?? base?.aud, 'users'), badge: pick(BADGES, b.badge ?? base?.badge, 'جديد'), status: pick(STATUSES, b.status ?? base?.status, 'draft'),
    title, summary: str(b.summary ?? base?.summary, 220), bullets, image: safeImage(str(b.image ?? base?.image, 200)),
    accent: HEX.test(b.accent) ? b.accent : base?.accent && HEX.test(base.accent) ? base.accent : '#E8B04A',
    where: (Array.isArray(b.where) ? b.where : base?.where ?? ['web', 'app']).filter((x: string) => (SURFACES as readonly string[]).includes(x)).slice(0, 3),
    story: typeof b.story === 'boolean' ? b.story : Boolean(base?.story), at: Number.isFinite(at) ? new Date(at).toISOString() : nowIso(),
  };
  if (to && label) { e.cta = { label, to }; const f = str(b.feature ?? base?.feature, 40).toLowerCase().replace(/[^a-z0-9-]/g, ''); if (f) e.feature = f; }
  if (b.pinned === true || (b.pinned === undefined && base?.pinned)) e.pinned = true;
  if (kind === 'store') e.store = store;
  const pid = str(b.productId ?? base?.productId, 80); if (kind === 'deal' && pid) e.productId = pid;
  return e;
}

const row2entry = (r: Record<string, any>): Entry => {
  const e: Entry = {
    id: r.id, kind: r.kind, aud: r.aud, badge: r.badge, status: r.status, title: r.title, summary: r.summary, bullets: parseJ<string[]>(r.bullets, []), image: r.image, accent: r.accent,
    where: parseJ<string[]>(r.surfaces, []), story: Boolean(r.story), at: r.at,
  };
  const cta = parseJ<{ label?: string; to?: string }>(r.cta, {});
  if (cta.label && cta.to) { e.cta = { label: cta.label, to: cta.to }; if (r.feature) e.feature = r.feature; }
  if (r.pinned) e.pinned = true;
  if (r.store) e.store = r.store;
  if (r.product_id) e.productId = r.product_id;
  return e;
};

/** Seed + rows → the entries everyone sees. A row overrides the seed entry with the same id. Newest first, pinned on top. */
export function mergeFeed(rows: Entry[], seed: Entry[] = SEED, now = Date.now()): Entry[] {
  const byId = new Map<string, Entry>(seed.map((e) => [e.id, e]));
  for (const r of rows) byId.set(r.id, r);
  return [...byId.values()]
    .filter((e) => e.status === 'published' && Date.parse(e.at) <= now + 3600_000)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Date.parse(b.at) - Date.parse(a.at));
}
export const forAudience = (items: Entry[], aud: string) => items.filter((e) => e.aud === 'all' || e.aud === (aud === 'hub' ? 'hub' : 'users'));
export const seedFeed = () => ({ at: nowIso(), version: seedDoc.version, badgeDays: seedDoc.badgeDays, items: mergeFeed([]), source: 'seed' as const });

const isMissingTable = (e: unknown) => /no such table/i.test(String((e as Error)?.message ?? e));
const MIGRATION_MSG = 'جدول النشرة لسه ما اتطبّقش على قاعدة البيانات (بيتطبّق الساعة 2:15 الفجر بتوقيت القاهرة). النشرة شغالة دلوقتي من المحتوى الجاهز، وتحرير الـ Hub هيشتغل أول ما يتطبّق.';

async function readRows(env: Env): Promise<{ rows: Entry[]; migrated: boolean }> {
  try {
    const r = await env.DB.prepare('SELECT * FROM news_entries ORDER BY at DESC LIMIT 200').all<Record<string, any>>();
    return { rows: r.results.map(row2entry), migrated: true };
  } catch (e) {
    if (isMissingTable(e)) return { rows: [], migrated: false };
    throw e;
  }
}

/** Rebuilds the public KV doc from D1 (one bounded read) + seed. Called only after a Hub change. */
export async function rebuild(env: Env) {
  const { rows } = await readRows(env);
  const doc = { at: nowIso(), version: seedDoc.version, badgeDays: seedDoc.badgeDays, items: mergeFeed(rows), source: 'kv' as const };
  const body = JSON.stringify(doc);
  await env.KV.put('news:feed', body);
  await env.KV.put('news:feed:stale', body).catch(() => undefined);
  const cache = (caches as unknown as { default: Cache }).default;
  await Promise.all(['users', 'hub'].map((a) => cache.delete(new Request(`https://safqa-cache.internal/news/${a}`)).catch(() => false)));
  return doc;
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120' };

export function registerNews(on: On, d: Deps) {
  on('GET', '/api/v2/news', async (c) => {
    const aud = c.url.searchParams.get('aud') === 'hub' ? 'hub' : 'users';
    const cache = (caches as unknown as { default: Cache }).default;
    const key = new Request(`https://safqa-cache.internal/news/${aud}`);
    const hit = await cache.match(key).catch(() => null);
    if (hit) return new Response(hit.body, { headers: { ...HEADERS, 'x-safqa-news-source': 'cache' } });
    const raw = await c.env.KV.get('news:feed', 'json').catch(() => null) as ReturnType<typeof seedFeed> | null;
    const stale = !raw?.items ? (await c.env.KV.get('news:feed:stale', 'json').catch(() => null) as ReturnType<typeof seedFeed> | null) : null;
    const doc = raw?.items ? raw : stale?.items ? { ...stale, source: 'kv-stale' as const } : seedFeed();
    const out = JSON.stringify({ ...doc, items: forAudience(doc.items, aud) });
    c.exec.waitUntil(cache.put(key, new Response(out, { headers: HEADERS })).catch(() => undefined));
    return new Response(out, { headers: { ...HEADERS, 'x-safqa-news-source': doc.source ?? 'seed' } });
  });

  // «Seen» flags per account (users.settings.seen). Writes only when the list changed; a D1 error never breaks the client.
  on('GET', '/api/v2/news/seen', async (c) => {
    const a = await d.need(c);
    return { seen: (parseJ<{ seen?: string[] }>(a.user.settings, {}).seen ?? []).slice(-300) };
  });
  on('POST', '/api/v2/news/seen', async (c) => {
    const a = await d.need(c);
    const b = await d.body(c, 4000);
    const ids = (Array.isArray(b.ids) ? b.ids : []).map((x: unknown) => str(x, 64)).filter((x: string) => /^[nf]:[a-z0-9-]{1,48}$/.test(x)).slice(0, 40);
    const s = parseJ<Record<string, any>>(a.user.settings, {});
    const cur: string[] = Array.isArray(s.seen) ? s.seen : [];
    const next = [...new Set([...cur, ...ids])].slice(-300);
    if (next.length === cur.length) return { ok: true, seen: cur, changed: false };
    try {
      await c.env.DB.prepare('UPDATE users SET settings=? WHERE id=?').bind(JSON.stringify({ ...s, seen: next }).slice(0, 8000), a.user.id).run();
    } catch (e) {
      console.log('news.seen', String(e));
      return { ok: false, deferred: true, seen: cur };
    }
    return { ok: true, seen: next, changed: true };
  });

  // ---- Hub: author / edit / publish ----
  on('GET', '/api/v2/hub/news', async (c) => {
    await d.needAdmin(c);
    const { rows, migrated } = await readRows(c.env);
    const ids = new Set(rows.map((r) => r.id));
    return {
      migrated, message: migrated ? null : MIGRATION_MSG, items: rows, seed: SEED.map((e) => ({ ...e, overridden: ids.has(e.id) })),
      kinds: KINDS, auds: AUDS, badges: BADGES, surfaces: SURFACES, statuses: STATUSES, now: nowIso(), site: c.env.SITE_URL,
    };
  });
  const save = async (c: any, id: string | null, only?: Record<string, any>) => {
    const who = await d.needAdmin(c);
    const b = only ?? (await d.body(c, 16_000));
    let prev: Entry | undefined = SEED.find((e) => e.id === id);
    try {
      const r = id ? await c.env.DB.prepare('SELECT * FROM news_entries WHERE id=?').bind(id).first() : null;
      if (r) prev = row2entry(r);
      else if (id && !prev) fail(404, 'no_entry', 'الخبر مش موجود');
      const e = cleanEntry({ ...b, id: id ?? b.id }, prev);
      if (!id) {
        const dup = await c.env.DB.prepare('SELECT id FROM news_entries WHERE id=?').bind(e.id).first();
        if (dup || SEED.some((s) => s.id === e.id)) fail(409, 'exists', 'المعرّف ده مستخدم قبل كده');
      }
      const at = nowIso();
      await c.env.DB.prepare(`INSERT INTO news_entries (id,kind,aud,badge,status,title,summary,bullets,image,accent,cta,feature,surfaces,story,pinned,store,product_id,at,created_by,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,aud=excluded.aud,badge=excluded.badge,status=excluded.status,title=excluded.title,summary=excluded.summary,bullets=excluded.bullets,image=excluded.image,accent=excluded.accent,cta=excluded.cta,feature=excluded.feature,surfaces=excluded.surfaces,story=excluded.story,pinned=excluded.pinned,store=excluded.store,product_id=excluded.product_id,at=excluded.at,updated_at=excluded.updated_at`)
        .bind(e.id, e.kind, e.aud, e.badge, e.status, e.title, e.summary, JSON.stringify(e.bullets), e.image, e.accent, JSON.stringify(e.cta ?? {}), e.feature ?? '', JSON.stringify(e.where), e.story ? 1 : 0, e.pinned ? 1 : 0, e.store ?? '', e.productId ?? '', e.at, who, at, at).run();
      await audit(c.env, who, id ? 'news.update' : 'news.create', { id: e.id, status: e.status });
      await rebuild(c.env);
      return { ok: true, entry: e };
    } catch (err) {
      if (isMissingTable(err)) fail(409, 'migration_pending', MIGRATION_MSG);
      throw err;
    }
  };
  on('POST', '/api/v2/hub/news', (c) => save(c, null));
  on('PUT', '/api/v2/hub/news/:id', (c) => save(c, c.p[0]));
  on('POST', '/api/v2/hub/news/:id/state', async (c) => {
    const to = (await d.body(c, 500)).to;
    if (!(STATUSES as readonly string[]).includes(to)) fail(400, 'bad_state', 'حالة غير معروفة');
    return save(c, c.p[0], { status: to });
  });
  on('DELETE', '/api/v2/hub/news/:id', async (c) => {
    const who = await d.needAdmin(c);
    try {
      const r = await c.env.DB.prepare('DELETE FROM news_entries WHERE id=?').bind(c.p[0]).run();
      await audit(c.env, who, 'news.delete', { id: c.p[0], changes: r.meta.changes });
      await rebuild(c.env);
      return { ok: true, note: SEED.some((s) => s.id === c.p[0]) ? 'ده خبر جاهز من النظام: الحذف بيرجّعه لنسخته الأصلية، وللإخفاء استخدم «أرشفة».' : undefined };
    } catch (err) {
      if (isMissingTable(err)) fail(409, 'migration_pending', MIGRATION_MSG);
      throw err;
    }
  });
}
