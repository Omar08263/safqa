// Safqa shard worker (sutoor account): second write store for the heaviest catalogues.
// Same hunter batch contract as the main site (apps/edge/src/catalog/hunter.ts) + read endpoints
// the main site merges (meta/search/product/drops). Own D1 (safqa2) + own daily write budget.
import * as Budget from './budget';
import { sget } from './state';
import { fail, HttpError, json, nowIso, parseJ, str, timingSafeEqual, type Env } from './util';
import { canonicalUrl, normQuery, plausibleEgp, type Extracted } from './core';
import { CARD_COLS, MAX_SANE_PRICE, storeFromHost, upsertOffer, type Row } from './catalog';

const MAX_BATCH = 6;
const ROWS_PER_ITEM = 10; // audit 2026-12-03 (B-06): was 6, stale after counters deltas

function authed(env: Env, req: Request) {
  const h = req.headers.get('authorization') ?? '';
  const want = `Bearer ${env.HUNTER_TOKEN ?? ''}`;
  const n = Math.max(want.length, h.length, 64);
  const ok = timingSafeEqual(h.padEnd(n, '\0'), want.padEnd(n, '\0')) && h.length === want.length;
  if (!env.HUNTER_TOKEN || !ok) fail(401, 'unauthorized', 'hunter token required');
}

async function batch(env: Env, req: Request) {
  authed(env, req);
  Budget.setJob('hunter');
  const b = (await req.json().catch(() => ({}))) as { store?: string; items?: Record<string, unknown>[] };
  const items = (b.items ?? []).slice(0, MAX_BATCH);
  const used = await Budget.usedToday(env);
  const room = Math.floor((Budget.BG_CAP - used) / ROWS_PER_ITEM);
  if (room <= 0 || Budget.exhausted()) return { ok: false, budget: true, used, bgCap: Budget.BG_CAP, accepted: 0, results: [] };
  const results: { url: string; status: string; id?: string }[] = [];
  const paused = parseJ<Record<string, number>>(await sget(env, 'src:paused'), {});
  if (b.store && (paused[b.store] ?? 0) > Date.now()) return { ok: false, paused: true, until: new Date(paused[b.store]!).toISOString(), accepted: 0, results };
  for (const it of items.slice(0, room)) {
    const url = canonicalUrl(str(it.url, 600));
    let host = ''; try { host = new URL(url).hostname; } catch { results.push({ url, status: 'bad_url' }); continue; }
    const store = storeFromHost(host);
    if (!store || (b.store && store !== b.store)) { results.push({ url, status: 'unknown_store' }); continue; }
    const price = Number(it.price);
    const ex: Extracted = {
      title: str(it.title, 200), brand: str(it.brand, 60) || null, price: Number.isFinite(price) ? price : null,
      listPrice: Number(it.listPrice) > price ? Number(it.listPrice) : null, currency: str(it.currency, 8) || 'EGP',
      image: str(it.image, 600) || null, inStock: it.inStock !== false, gtin: str(it.gtin, 20) || null, mpn: str(it.mpn, 40) || null,
      crumbs: Array.isArray(it.crumbs) ? (it.crumbs as unknown[]).map((x) => str(x, 60)).slice(0, 6) : [], source: 'jsonld',
    } as Extracted;
    if (!ex.title || !ex.price || !/EGP|LE|جنيه/i.test(ex.currency ?? '') || !plausibleEgp(ex.price)) { results.push({ url, status: 'rejected' }); continue; }
    try {
      const saved = await upsertOffer(env, ex, url, store, 'hunter');
      results.push({ url, status: saved.created ? 'created' : 'merged', id: saved.id });
    } catch (e) {
      if (Budget.exhausted()) return { ok: false, budget: true, exhausted: true, accepted: results.length, results };
      throw e;
    }
  }
  return { ok: true, accepted: results.length, skippedForBudget: Math.max(0, items.length - room), used: await Budget.usedToday(env), bgCap: Budget.BG_CAP, results };
}

async function plan(env: Env, url: URL) {
  const store = str(url.searchParams.get('store'), 40);
  const limit = Math.min(500, Number(url.searchParams.get('limit') ?? 200) || 200);
  const rows = (await env.DB.prepare('SELECT url, heat, checked_at, price FROM catalog WHERE store=? ORDER BY heat DESC, checked_at ASC LIMIT ?').bind(store, limit).all<{ url: string; heat: number; checked_at: string; price: number | null }>()).results;
  return { store, budget: await Budget.report(env), urls: rows.map((r) => ({ ...r, watchers: 0 })) };
}

async function meta(env: Env) {
  const live = await env.DB.prepare('SELECT COUNT(*) AS products, COALESCE(SUM(n_offers),0) AS offers FROM catalog').first<{ products: number; offers: number }>();
  const storeCounts = (await env.DB.prepare('SELECT store, COUNT(*) AS n FROM catalog GROUP BY store').all<{ store: string; n: number }>()).results;
  return { products: live?.products ?? 0, offers: live?.offers ?? 0, stores: storeCounts, at: nowIso(), shard: 'safqa2' };
}

const ftsQuote = (s: string) => `"${s.replace(/"/g, '')}"`;
async function search(env: Env, url: URL) {
  const qRaw = str(url.searchParams.get('q') ?? '', 120);
  const store = url.searchParams.get('store');
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 100) || 100, 300);
  // Audit 2026-12-03 (A-23): honour sort=price so "cheapest" browse sees the shard's
  // cheapest rows, not only its hottest 200. FTS text search keeps rank order.
  const order = url.searchParams.get('sort') === 'price' ? 'c.price ASC' : 'c.heat DESC';
  const cols = `${CARD_COLS},offers`;
  const ccols = cols.split(',').map((x) => `c.${x}`).join(',');
  const filt = [`c.price < ${MAX_SANE_PRICE}`]; const binds: unknown[] = [];
  if (store) { filt.push('c.store=?'); binds.push(store); }
  const where = ` AND ${filt.join(' AND ')}`;
  const q = qRaw ? normQuery(qRaw) : '';
  let rows: Row[] = [];
  if (q) {
    const words = q.split(' ').filter((w) => w.length >= 3);
    if (words.length) {
      const strict = words.map(ftsQuote).join(' AND ');
      rows = (await env.DB.prepare(`SELECT ${ccols} FROM catalog_fts f JOIN catalog c ON c.rowid=f.rowid WHERE catalog_fts MATCH ?${where} ORDER BY rank LIMIT ?`).bind(strict, ...binds, limit).all<Row>()).results;
    } else {
      rows = (await env.DB.prepare(`SELECT ${ccols} FROM catalog c WHERE (c.title LIKE ? OR c.title_ar LIKE ?)${where} ORDER BY ${order} LIMIT ?`).bind(`%${q}%`, `%${q}%`, ...binds, limit).all<Row>()).results;
    }
  } else {
    rows = (await env.DB.prepare(`SELECT ${ccols} FROM catalog c WHERE 1=1${where} ORDER BY ${order} LIMIT ?`).bind(...binds, limit).all<Row>()).results;
  }
  return { rows, query: q };
}

async function product(env: Env, id: string) {
  const r = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(id).first<Row>();
  if (!r) fail(404, 'not_found', 'not in shard');
  return { row: r };
}

async function drops(env: Env, url: URL) {
  const since = str(url.searchParams.get('since') ?? '', 40) || new Date(Date.now() - 7 * 86400_000).toISOString();
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 30) || 30, 100);
  const rows = (await env.DB.prepare('SELECT * FROM drops WHERE at > ? ORDER BY at DESC LIMIT ?').bind(since, limit).all<Row>()).results;
  return { drops: rows };
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    env.DB = Budget.metered(env.DB);
    const url = new URL(req.url);
    const path = url.pathname;
    // Stale-on-error edge cache for the read endpoints the main site merges (2026-12-03):
    // when this shard's D1 read quota is exhausted, reads throw and the main site merged
    // the 500 as "store is empty" («0 نتيجة» for amazon-eg/noon, Omar's report). The last
    // good copy (24 h) is served instead — stale real data beats an empty store.
    const edgeCache = (caches as unknown as { default: Cache }).default;
    const cacheable = req.method === 'GET' && (path === '/api/v5/meta' || path === '/api/v5/search' || path === '/api/v5/drops' || path.startsWith('/api/v5/product/'));
    const cacheKey = new Request(url.toString());
    try {
      let out: unknown;
      if (path === '/' || path === '/health') out = { ok: true, shard: 'safqa2', at: nowIso() };
      else if (path === '/api/v5/budget' && req.method === 'GET') { authed(env, req); out = await Budget.report(env); }
      else if (path === '/api/v5/hunter/batch' && req.method === 'POST') out = await batch(env, req);
      else if (path === '/api/v5/hunter/plan' && req.method === 'GET') { authed(env, req); out = await plan(env, url); }
      else if (path === '/api/v5/meta' && req.method === 'GET') { authed(env, req); out = await meta(env); }
      else if (path === '/api/v5/search' && req.method === 'GET') { authed(env, req); out = await search(env, url); }
      else if (path.startsWith('/api/v5/product/') && req.method === 'GET') { authed(env, req); let id = ''; try { id = decodeURIComponent(path.slice('/api/v5/product/'.length)); } catch { fail(400, 'bad_id', 'invalid product id'); } out = await product(env, id); }
      else if (path === '/api/v5/drops' && req.method === 'GET') { authed(env, req); out = await drops(env, url); }
      else fail(404, 'not_found', 'no such route');
      ctx.waitUntil(Budget.flush(env, true).catch(() => undefined));
      if (cacheable) ctx.waitUntil(edgeCache.put(cacheKey, new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=86400' } })).catch(() => undefined));
      return json(out);
    } catch (e) {
      ctx.waitUntil(Budget.flush(env, true).catch(() => undefined));
      if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
      if (cacheable) {
        const hit = await edgeCache.match(cacheKey).catch(() => undefined);
        if (hit) { const h = new Headers(hit.headers); h.set('x-safqa-stale', '1'); return new Response(hit.body, { status: 200, headers: h }); }
      }
      console.log('shard err', String(e).slice(0, 200));
      return json({ error: 'internal', message: 'internal error' }, 500);
    }
  },
};
