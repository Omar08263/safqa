// v6 systems endpoints: public list (site/app), owner view + switches (Hub / orchestrator).
import type { Env } from '../util';
import { fail, str } from '../util';
import { setFlag, opsLog } from '../autopilot';
import { SYSTEMS, systemById, systemFlags } from './registry';
import { registerNtfy } from './ntfy';
import { uptimeSummary } from './uptime';
import { cached, storeInfo } from '../catalog/api';
import { shardProduct, tursoProductRow, tursoReadMode, unionProductRows } from '../catalog/shard';
import { replica } from '../failover/tiers';

/** [lo, hi) id range of sitemap shard n (0–7), or null. */
export function sitemapRange(n: number): [string, string] | null {
  if (!Number.isInteger(n) || n < 0 || n > 7) return null;
  const hex = '0123456789abcdef';
  return [`p${hex[n * 2]}`, n === 7 ? 'q' : `p${hex[n * 2 + 2]}`];
}

type On = (m: string, path: string, h: (c: any) => unknown) => void;

async function health(env: Env) {
  const flags = await systemFlags(env);
  const ntfyUsers = await env.DB.prepare("SELECT COUNT(*) n FROM user_kv WHERE key='sys:ntfy' AND value='true'").first<{ n: number }>().catch(() => null);
  const remote = async (u?: string) => {
    if (!u?.startsWith('http')) return null;
    try { const r = await fetch(u, { cf: { cacheTtl: 120 }, signal: AbortSignal.timeout(8_000) } as RequestInit); return r.ok ? await r.json() : { error: r.status }; } catch (e) { return { error: String(e).slice(0, 80) }; }
  };
  const extra: Record<string, unknown> = { ntfy: { optedIn: ntfyUsers?.n ?? null } };
  await Promise.all(SYSTEMS.filter((s) => s.statusUrl?.startsWith('http')).map(async (s) => { extra[s.id] = await remote(s.statusUrl); }));
  if (!extra.uptime || (extra.uptime as { error?: unknown }).error) { const u = await uptimeSummary(env); extra.uptime = u ? { at: u.at, ok: u.ok, checks: u.checks.map((c) => ({ id: c.id, ok: c.ok, uptime24: c.uptime24, ms: c.ms })), source: u.source } : null; }
  return SYSTEMS.map((s) => ({ ...s, state: flags[s.id], status: extra[s.id] ?? null }));
}

export function registerSystems(on: On, d: { needAdmin: (c: any) => Promise<string>; me: (env: Env, req: Request) => Promise<string> }) {
  on('GET', '/api/v6/systems', async (c) => {
    const flags = await systemFlags(c.env);
    return { items: SYSTEMS.map((s) => ({ id: s.id, emoji: s.emoji, nameAr: s.nameAr, nameEn: s.nameEn, forUsers: s.forUsers, oss: { name: s.oss.name, url: s.oss.url, license: s.oss.license }, surfaces: s.surfaces, on: flags[s.id]?.on ?? false })) };
  });
  // Orchestrator / Hub: full registry + live status. Same shape the master AI reads.
  on('GET', '/api/v6/hub/systems', async (c) => { await d.needAdmin(c); return { items: await health(c.env) }; });
  on('POST', '/api/v6/hub/systems/:id', async (c) => {
    const who = await d.needAdmin(c);
    const s = systemById(c.p[0]);
    if (!s) fail(404, 'not_found', 'نظام مش موجود');
    const b = (await c.req.json().catch(() => ({}))) as { enabled?: boolean; reason?: string };
    try {
      await setFlag(c.env, who, s!.flag, { enabled: Boolean(b.enabled), description: `${s!.emoji} ${s!.nameAr} (v6 system)`, guard: true, platforms: ['web', 'app'] });
    } catch (e) {
      if (/limit|exceeded|read.?only/i.test(String(e))) fail(503, 'write_cap', 'الحفظ متوقف لحد 2 بالليل بتوقيت القاهرة (حد D1 المجاني)');
      throw e;
    }
    await opsLog(c.env, who, 'system', `${s!.emoji} ${s!.nameAr} ${b.enabled ? 'اتشغّل' : 'اتقفل'}`, { reason: str(b.reason ?? '', 200) }, 'info');
    return { ok: true, items: await health(c.env) };
  });
  // 🗺️ Product sitemap shards (2026-12-09): the Pages Function /sitemap-products/<n>.xml renders these. Eight fixed
  // id ranges (ids are "p"+20 hex) so the sitemap index can be static and each shard stays far below the
  // 50,000-URL protocol limit even at several times today's ~67k products. Only products with a live, in-stock
  // offer are listed. Read-only; edge-cached 24 h (one range scan per shard per day).
  on('GET', '/api/v6/sitemap/:n', async (c) => {
    const n = Number.parseInt(str(c.p[0], 4), 10);
    const range = sitemapRange(n);
    if (!range) fail(404, 'not_found', 'no such shard');
    const kvKey = `sitemap:v1:${n}`;
    if (c.env.KV) {
      const hit = await c.env.KV.get(kvKey).catch(() => null);
      if (hit) {
        return new Response(hit, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-safqa-cache': 'kv' } });
      }
    }
    return cached(c.req, 86400, async () => {
      const rows = (await c.env.DB.prepare('SELECT id, updated_at AS at FROM catalog WHERE id >= ? AND id < ? AND in_stock = 1 AND price > 0 ORDER BY id LIMIT 49000').bind(range[0], range[1]).all<{ id: string; at: string | null }>()).results;
      const body = { shard: n, count: rows.length, ids: rows.filter((r) => /^p[0-9a-f]{20}$/.test(r.id)).map((r) => [r.id, r.at ? String(r.at).slice(0, 10) : null]) };
      if (c.env.KV && body.ids.length) {
        await c.env.KV.put(kvKey, JSON.stringify(body), { expirationTtl: 86400 }).catch(() => undefined);
      }
      return body;
    });
  });
  // 🪧 Read-only share card for link previews / rich results (never triggers a recrawl or a write).
  // Reads the same sources as the product page (main D1 + shard + Turso when on), each best-effort:
  // a main-D1-only read returned found:false for shard products and during D1 quota exhaustion,
  // which blanked every share card (the /status «صفحات المنتجات + كارت المشاركة» red, 2026-12-03).
  on('GET', '/api/v6/card/:id', (c) => cached(c.req, 300, async () => {
    const id = str(c.p[0], 40);
    const tmode = await tursoReadMode(c.env).catch(() => 'off' as const);
    const [mainRow, shardRow, tursoRow] = await Promise.all([
      c.env.DB.prepare('SELECT id,title,title_ar,brand,image,price,list_price,store,url,in_stock,n_offers,offers,low,category,checked_at,updated_at FROM catalog WHERE id=?').bind(id).first<Record<string, any>>().catch(() => null),
      shardProduct(c.env, id).catch(() => null),
      tmode === 'on' ? tursoProductRow(c.env, id).catch(() => null) : Promise.resolve(null),
    ]);
    let r = mainRow && shardRow ? unionProductRows(mainRow, shardRow) : (mainRow ?? shardRow);
    if (tmode === 'on' && tursoRow) r = r ? unionProductRows(r, tursoRow) : tursoRow;
    if (!r) {
      // Last resort: the failover replica DO — it serves product pages during D1 outages, so the
      // share card must read from it too (products only in replica/last-good tiers, 2026-12-03).
      const served = await replica(c.env)?.serve(`/api/v5/product/${encodeURIComponent(id)}`, '').catch(() => null);
      if (served && served.status === 200) {
        try {
          const v = JSON.parse(served.body) as Record<string, any>;
          if (v && v.id === id) {
            return { found: true, id: v.id, title: v.titleAr || v.titleEn, titleEn: v.titleEn, brand: v.brand, image: v.image, price: v.lowestPriceEgp, listPrice: v.bestOffer?.listPriceEgp ?? null, low: v.v5?.low ?? null, category: v.category?.slug ?? null, inStock: Boolean(v.bestOffer?.inStock),
              checkedAt: v.v5?.checkedAt ?? null, offers: (Array.isArray(v.offers) ? v.offers : []).slice(0, 8).map((o: any) => ({ store: o.store?.nameEn ?? '', storeAr: o.store?.nameAr ?? '', price: o.priceEgp, inStock: Boolean(o.inStock), url: o.url })) };
          }
        } catch { /* fall through to found:false */ }
      }
      return { found: false };
    }
    let offers: { s: string; p: number; k: number; u: string }[] = [];
    try { offers = JSON.parse(r.offers || '[]'); } catch { /* */ }
    return { found: true, id: r.id, title: r.title_ar || r.title, titleEn: r.title, brand: r.brand, image: r.image, price: r.price, listPrice: r.list_price, low: r.low, category: r.category, inStock: Boolean(r.in_stock),
      checkedAt: r.checked_at ?? r.updated_at, offers: offers.slice(0, 8).map((o) => ({ store: storeInfo(o.s).nameEn, storeAr: storeInfo(o.s).nameAr, price: o.p, inStock: Boolean(o.k), url: o.u })) };
  }, c.exec));
  on('GET', '/api/v6/status', async (c) => {
    const base = (await uptimeSummary(c.env)) ?? { at: null, ok: true, checks: [], incidents: [], source: 'none' };
    const { usage, READ_CAP, WRITE_CAP } = await import('../infra/d1guard');
    const u = await usage(c.env).catch(() => null);
    return { ...base, d1: u ? { reads: u.reads, readCap: READ_CAP, readPct: u.readPct, writes: u.writes, writeCap: WRITE_CAP, writePct: u.writePct, level: u.level, source: u.source, day: u.day } : null };
  });
  registerNtfy(on, d.me);
}
