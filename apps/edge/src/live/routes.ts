// ⚡ «عروض لايف» HTTP surface.
//   GET  /api/v5/live-deals?since=SEQ   JSON {seq, deals[], stats}; ETag W/"live-SEQ-since" → 304 (short-poll fallback)
//   GET  /api/v5/live-deals/ws          WebSocket (hibernating DO fan-out) — new deals pushed the moment they land
//   POST /api/v5/hunter/live-deals      hunter-detected deals (HUNTER_TOKEN), e.g. shard stores the main DB never sees
import { authedHunter } from '../catalog/hunter';
import { storeFromHost, urlOwner } from '../catalog/api';
import { edgeCacheGet, edgeCachePut } from '../infra/state';
import { fail, hmacHex, json, type Env } from '../util';
import { authenticate } from '../auth';
import { classifyLive, LIVE_KV_KEY, liveStub, type LiveDeal } from './deals';

type C = { req: Request; env: Env; url: URL; exec: ExecutionContext };
type On = (m: string, path: string, h: (c: C) => Promise<unknown> | unknown) => void;
type Feed = { seq: number; deals: LiveDeal[]; stats?: Record<string, number>; tier?: string };

const MICRO_TTL = 2; // seconds: a burst of pollers costs one DO call per colo per 2 s

async function readFeed(env: Env, since: number, early = false): Promise<Feed> {
  const key = `live:${early ? 'e' : ''}${since}`;
  const hit = await edgeCacheGet<Feed>(key).catch(() => null);
  if (hit) return hit;
  const s = liveStub(env);
  let out: Feed | null = null;
  if (s) { try { const r = await s.list(since, 40, early); out = { seq: r.seq, deals: r.deals, stats: r.stats, tier: 'do' }; } catch (e) { console.log('live list', String(e).slice(0, 120)); } }
  if (!out) {
    const kv = await env.KV.get<Feed>(LIVE_KV_KEY, 'json').catch(() => null);
    out = kv ? { seq: kv.seq, deals: kv.deals.filter((d) => (d.seq ?? 0) > since && !(d.publicAt && Date.parse(d.publicAt) > Date.now())), tier: 'kv' } : { seq: 0, deals: [], tier: 'empty' };
  }
  await edgeCachePut(key, out, MICRO_TTL).catch(() => undefined);
  return out;
}

// ── early-live tickets: HMAC over the JWT secret, 2 h, no D1/DO storage ──
const EARLY_TTL_MS = 2 * 3_600_000;
export async function earlyTicket(env: Env, uid: string, until: number): Promise<string> {
  const exp = Math.min(Date.now() + EARLY_TTL_MS, until);
  return `${exp}.${uid}.${await hmacHex(env.JWT_SECRET, `early-live|${uid}|${exp}`)}`;
}
export async function earlyTicketOk(env: Env, t: string | null): Promise<boolean> {
  if (!t || t.length > 200) return false;
  const [exp, uid, sig] = t.split('.');
  if (!exp || !uid || !sig || !(Number(exp) > Date.now())) return false;
  return sig === (await hmacHex(env.JWT_SECRET, `early-live|${uid}|${exp}`));
}
/** Badge «early-live» (legacy, no expiry) or «early-live:<until ms>». Returns the expiry in ms, 0 = none. */
export function earlyUntil(badges: unknown, now = Date.now()): number {
  if (!Array.isArray(badges)) return 0;
  let best = 0;
  for (const b of badges) {
    if (b === 'early-live') best = Math.max(best, now + 365 * 86_400_000);
    else if (typeof b === 'string' && b.startsWith('early-live:')) { const u = Number(b.slice(11)); if (u > now) best = Math.max(best, u); }
  }
  return best;
}
const hubTicketSig = (env: Env, exp: string) => hmacHex(env.JWT_SECRET, `hub-live|${exp}`);

export function registerLive(on: On) {
  // Signed-in holder of the early-live badge → short ticket (one auth read, only when the client asks).
  on('GET', '/api/v5/live-deals/early', async (c) => {
    const a = await authenticate(c.env, c.req).catch(() => null);
    if (!a) return json({ ok: true, early: false }, 200, { 'cache-control': 'no-store' });
    let badges: unknown = []; try { badges = JSON.parse(a.user.badges || '[]'); } catch { /* none */ }
    const until = earlyUntil(badges);
    if (!until) return json({ ok: true, early: false }, 200, { 'cache-control': 'no-store' });
    const s = liveStub(c.env);
    const cfg = s ? await s.earlyCfg().catch(() => ({ headStartMin: 10 })) : { headStartMin: 10 };
    return json({ ok: true, early: true, until, ticket: await earlyTicket(c.env, a.user.id, until), headStartMin: cfg.headStartMin }, 200, { 'cache-control': 'no-store' });
  });

  on('GET', '/api/v5/live-deals', async (c) => {
    const since = Math.max(0, Math.min(1e9, Number(c.url.searchParams.get('since') ?? 0) || 0));
    const early = await earlyTicketOk(c.env, c.url.searchParams.get('early'));
    const f = await readFeed(c.env, since, early);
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
    const early = await earlyTicketOk(c.env, c.url.searchParams.get('early'));
    const req = new Request(c.req, { headers: new Headers(c.req.headers) });
    req.headers.set('x-safqa-live-role', early ? 'early' : 'pub');
    return s!.fetch(req);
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

// ── Hub live sync (owner only) ──
export function registerHubLive(on: On, needAdmin: (c: C) => Promise<unknown>) {
  on('POST', '/api/v2/admin/live-ws-ticket', async (c) => {
    await needAdmin(c);
    const exp = String(Date.now() + 120_000);
    return { ok: true, ticket: `${exp}.${await hubTicketSig(c.env, exp)}` };
  });
  on('GET', '/api/v2/admin/live-ws', async (c) => {
    if (c.req.headers.get('upgrade') !== 'websocket') fail(426, 'upgrade', 'websocket only');
    const origin = c.req.headers.get('origin');
    const allowed = String(c.env.ALLOWED_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (origin && !allowed.includes(origin)) fail(403, 'origin', 'origin not allowed');
    const t = c.url.searchParams.get('t') ?? '';
    const [exp, sig] = t.split('.');
    if (!exp || !sig || !(Number(exp) > Date.now()) || sig !== (await hubTicketSig(c.env, exp))) fail(401, 'bad_ticket', 'ticket');
    const s = liveStub(c.env);
    if (!s) fail(503, 'live_off', 'live deals not configured');
    const req = new Request(c.req, { headers: new Headers(c.req.headers) });
    req.headers.set('x-safqa-live-role', 'hub');
    return s!.fetch(req);
  });
  on('GET', '/api/v2/admin/live-early', async (c) => {
    await needAdmin(c); const s = liveStub(c.env);
    if (!s) return { ok: false, error: 'no_do' };
    return { ok: true, ...(await s.earlyCfg()) };
  });
  on('POST', '/api/v2/admin/live-early', async (c) => {
    await needAdmin(c); const s = liveStub(c.env);
    if (!s) fail(503, 'no_do', 'مش متاح دلوقتي');
    const b = (await c.req.json().catch(() => ({}))) as { headStartMin?: number };
    return { ok: true, ...(await s!.setEarlyCfg(Number(b.headStartMin ?? 10))) };
  });
}

/** Tell open Hub tabs that something they show changed. Never throws; costs no D1 rows. */
let lastPing = 0;
export async function hubPing(env: Env, kind: string): Promise<void> {
  const now = Date.now();
  if (kind === 'shield' && now - lastPing < 5000) return; // coalesce bursts of security events
  lastPing = now;
  try { const s = liveStub(env); if (s) await s.hubBump(kind); } catch { /* best effort */ }
}
