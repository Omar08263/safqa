// ⚡ «عروض لايف» HTTP surface.
//   GET  /api/v5/live-deals?since=SEQ   JSON {seq, deals[], stats}; ETag W/"live-SEQ-since" → 304 (short-poll fallback)
//   GET  /api/v5/live-deals/ws          WebSocket (hibernating DO fan-out) — new deals pushed the moment they land
//   POST /api/v5/hunter/live-deals      hunter-detected deals (HUNTER_TOKEN), e.g. shard stores the main DB never sees
import { authedHunter } from '../catalog/hunter';
import { storeFromHost, urlOwner } from '../catalog/api';
import { edgeCacheGet, edgeCachePut } from '../infra/state';
import { fail, json, type Env } from '../util';
import { classifyLive, liveStub, type LiveDeal } from './deals';
import { LIVE_KV_KEY } from './do';

type C = { req: Request; env: Env; url: URL; exec: ExecutionContext };
type On = (m: string, path: string, h: (c: C) => Promise<unknown> | unknown) => void;
type Feed = { seq: number; deals: LiveDeal[]; stats?: Record<string, number>; tier?: string };

const MICRO_TTL = 2; // seconds: a burst of pollers costs one DO call per colo per 2 s

async function readFeed(env: Env, since: number): Promise<Feed> {
  const key = `live:${since}`;
  const hit = await edgeCacheGet<Feed>(key).catch(() => null);
  if (hit) return hit;
  const s = liveStub(env);
  let out: Feed | null = null;
  if (s) { try { const r = await s.list(since); out = { seq: r.seq, deals: r.deals, stats: r.stats, tier: 'do' }; } catch (e) { console.log('live list', String(e).slice(0, 120)); } }
  if (!out) {
    const kv = await env.KV.get<Feed>(LIVE_KV_KEY, 'json').catch(() => null);
    out = kv ? { seq: kv.seq, deals: kv.deals.filter((d) => (d.seq ?? 0) > since), tier: 'kv' } : { seq: 0, deals: [], tier: 'empty' };
  }
  await edgeCachePut(key, out, MICRO_TTL).catch(() => undefined);
  return out;
}

export function registerLive(on: On) {
  on('GET', '/api/v5/live-deals', async (c) => {
    const since = Math.max(0, Math.min(1e9, Number(c.url.searchParams.get('since') ?? 0) || 0));
    const f = await readFeed(c.env, since);
    const etag = `W/"live-${f.seq}-${since}"`;
    const h = { etag, 'cache-control': 'no-cache', 'x-safqa-tier': `live-${f.tier ?? 'do'}` };
    if ((c.req.headers.get('if-none-match') ?? '') === etag) return new Response(null, { status: 304, headers: h });
    return json({ seq: f.seq, deals: f.deals, stats: f.stats ?? null, at: new Date().toISOString() }, 200, h);
  });

  on('GET', '/api/v5/live-deals/ws', async (c) => {
    if (c.req.headers.get('upgrade') !== 'websocket') fail(426, 'upgrade', 'websocket only');
    const origin = c.req.headers.get('origin');
    const allowed = String(c.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (origin && !allowed.includes(origin)) fail(403, 'origin', 'origin not allowed');
    const s = liveStub(c.env);
    if (!s) fail(503, 'live_off', 'العروض اللايف لسه مش متفعّلة');
    return s!.fetch(c.req);
  });

  on('POST', '/api/v5/hunter/live-deals', async (c) => {
    authedHunter(c.env, c.req);
    const b = (await c.req.json().catch(() => ({}))) as { deals?: Record<string, unknown>[] };
    const raw = Array.isArray(b.deals) ? b.deals.slice(0, 20) : [];
    const ok: LiveDeal[] = []; let lookups = 0; const rejected: string[] = [];
    for (const it of raw) {
      const url = String(it.url ?? '');
      let host = ''; try { host = new URL(url).hostname; } catch { rejected.push('bad_url'); continue; }
      const store = storeFromHost(host);
      if (!store) { rejected.push('unknown_store'); continue; }
      let id = typeof it.id === 'string' && /^[\w-]{6,64}$/.test(it.id) ? it.id : null;
      if (!id && lookups < 8) { lookups++; id = await urlOwner(c.env, url).catch(() => null); }
      const d = classifyLive({
        id, url, store, storeAr: typeof it.storeAr === 'string' ? it.storeAr : store, title: String(it.title ?? ''), image: typeof it.image === 'string' ? it.image : null,
        cat: typeof it.cat === 'string' ? it.cat : null, price: Number(it.price), prev: Number(it.prev) || null, med30: Number(it.med30) || null, low: Number(it.low) || null,
        points: Number(it.points) || 0, inStock: it.inStock !== false, via: 'hunter', at: typeof it.at === 'string' && Number.isFinite(Date.parse(it.at)) ? new Date(it.at).toISOString() : undefined,
      });
      if (d) ok.push(d); else rejected.push('not_a_deal');
    }
    if (!ok.length) return { ok: true, accepted: 0, added: 0, rejected };
    const s = liveStub(c.env);
    if (!s) fail(503, 'live_off', 'live deals not configured');
    const r = await s!.publish(ok);
    return { ok: true, accepted: ok.length, added: r.added, seq: r.seq, sockets: r.sockets, rejected };
  });
}
