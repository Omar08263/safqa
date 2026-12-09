// safqa-hunter sink: the open-source crawler (github.com/Omar08263/safqa-hunter, a Crawlee fork) runs on
// GitHub Actions and posts what stores publish (schema.org JSON-LD / official feeds) here in small batches.
// The Worker owns matching, history and the write budget, so the crawler never holds a Cloudflare credential:
// only a random HUNTER_TOKEN shared secret.
import * as Budget from '../infra/budget';
import { isTursoPrimary } from '../infra/tursodb';
import { sget, sput } from '../infra/state';
import type { Env } from '../util';
import { fail, nowIso, parseJ, str, timingSafeEqual } from '../util';
import { canonicalUrl, plausibleEgp, type Extracted } from './core';
import { storeFromHost, tierMap, upsertOffer, type On } from './api';
import { aiExtract } from './ingest';
import { flushLive } from '../live/deals';
import { ovConfigured, ovMode, ovReplay, ovStats, ovWrite, type OvItem } from './neon-overflow';

const MAX_BATCH = 6; // free plan: ≤50 D1 queries per invocation; an upsert costs ~2-6
const ROWS_PER_ITEM = 10; // worst case: new product = row + pk + 2 heat indexes + FTS (+ drop/event) + counters deltas (2026-12-03 audit B-06: was 6, stale after counters)

export function authedHunter(env: Env, req: Request) { authed(env, req); }
function authed(env: Env, req: Request) {
  const h = req.headers.get('authorization') ?? '';
  // Constant-time: pad both sides to one length so neither content nor length leaks through timing.
  const want = `Bearer ${env.HUNTER_TOKEN ?? ''}`;
  const n = Math.max(want.length, h.length, 64);
  const ok = timingSafeEqual(h.padEnd(n, '\0'), want.padEnd(n, '\0')) && h.length === want.length;
  if (!env.HUNTER_TOKEN || !ok) fail(401, 'unauthorized', 'hunter token required');
}

/** Cron trickle: replay a few queued overflow items when the write budget has room. Never throws.
 * Turso-only (2026-12-04): the D1 quota latches (exhausted/readsExhausted) reflect the
 * silent-backup D1 only — they must never gate Turso writes, so they apply only in d1/dual mode. */
export async function drainOverflow(env: Env, limit = 6): Promise<{ replayed: number; failed: number; remaining: number | null } | null> {
  if (!ovConfigured(env)) return null;
  if (!isTursoPrimary(env) && (Budget.exhausted() || Budget.readsExhausted())) return null;
  const used = await Budget.usedToday(env);
  const room = Math.max(0, Math.floor((Budget.BG_CAP - used) / ROWS_PER_ITEM));
  if (room <= 0) return null;
  Budget.setJob('overflow');
  return ovReplay(env, Math.min(limit, room), async (item) => {
    const saved = await upsertOffer(env, item.ex, item.url, item.store, 'overflow-replay');
    return Boolean(saved?.id);
  });
}

export function registerHunter(on: On) {
  on('GET', '/api/v5/budget', async (c) => Budget.report(c.env));

  /** Budget-aware ingest of up to 6 items the store itself published.
   *  Phase C (2026-12-03): when the D1 write budget is dead, valid items go to the Neon
   *  overflow queue (status 'overflow') instead of being dropped; a replay drain writes
   *  them through upsertOffer once budget returns. Any Neon failure falls back to the
   *  previous budget-stop response — the hunt never fails because of overflow. */
  on('POST', '/api/v5/hunter/batch', async (c) => {
    authed(c.env, c.req);
    Budget.setJob('hunter');
    const b = (await c.req.json().catch(() => ({}))) as { store?: string; items?: Record<string, unknown>[] };
    const items = (b.items ?? []).slice(0, MAX_BATCH);
    const used = await Budget.usedToday(c.env);
    const room = Math.max(0, Math.floor((Budget.BG_CAP - used) / ROWS_PER_ITEM));
    const results: { url: string; status: string; id?: string }[] = [];
    const paused = parseJ<Record<string, number>>(await sget(c.env, 'src:paused'), {}); // paused by العقل الرئيسي (bad extractor)
    if (b.store && (paused[b.store] ?? 0) > Date.now()) return { ok: false, paused: true, until: new Date(paused[b.store]!).toISOString(), accepted: 0, results };
    // Validate everything first (results stay 1:1 aligned with items for the sink).
    const valid: (OvItem & { idx: number })[] = [];
    items.forEach((it, idx) => {
      const url = canonicalUrl(str(it.url, 600));
      let host = ''; try { host = new URL(url).hostname; } catch { results[idx] = { url, status: 'bad_url' }; return; }
      const store = storeFromHost(host);
      if (!store || (b.store && store !== b.store)) { results[idx] = { url, status: 'unknown_store' }; return; }
      const price = Number(it.price);
      const ex: Extracted = {
        title: str(it.title, 200), brand: str(it.brand, 60) || null, price: Number.isFinite(price) ? price : null,
        listPrice: Number(it.listPrice) > price ? Number(it.listPrice) : null, currency: str(it.currency, 8) || 'EGP',
        image: str(it.image, 600) || null, inStock: it.inStock !== false, gtin: str(it.gtin, 20) || null, mpn: str(it.mpn, 40) || null,
        crumbs: Array.isArray(it.crumbs) ? (it.crumbs as unknown[]).map((x) => str(x, 60)).slice(0, 6) : [], source: 'jsonld',
      } as Extracted;
      if (!ex.title || !ex.price || !/EGP|LE|جنيه/i.test(ex.currency ?? '') || !plausibleEgp(ex.price)) { results[idx] = { url, status: 'rejected' }; return; }
      valid.push({ idx, ex, url, store });
    });
    const canOverflow = ovConfigured(c.env);
    const overflowTail = async (tail: (OvItem & { idx: number })[]): Promise<boolean> => {
      if (!tail.length) return true;
      if (!canOverflow) return false;
      const w = await ovWrite(c.env, tail);
      if (!w.ok && w.accepted === 0) return false;
      for (const t of tail.slice(0, w.accepted)) results[t.idx] = { url: t.url, status: 'overflow' };
      return w.accepted === tail.length;
    };
    // D1 unusable either way (write budget dead OR read quota dead — 2026-12-03 live case:
    // read quota at 122% made every upsertOffer SELECT throw, batches failed, items dropped).
    // Turso-only (2026-12-04): in turso mode batches write to Turso — D1 latches must not
    // divert them to overflow; only the metered BG_CAP room (Omar's 40k) still applies.
    const d1Dead = () => room <= 0 || (!isTursoPrimary(c.env) && (Budget.exhausted() || Budget.readsExhausted()));
    if (d1Dead() && valid.length) {
      if (await overflowTail(valid)) {
        return { ok: true, overflow: true, accepted: valid.length, used, bgCap: Budget.BG_CAP, results: items.map((_, i) => results[i] ?? { url: '', status: 'rejected' }) };
      }
      return { ok: false, budget: true, used, bgCap: Budget.BG_CAP, accepted: 0, results: [] };
    }
    let d1Count = 0;
    let subreqCapped = false;
    const d1Accepted: (OvItem & { idx: number })[] = [];
    for (const v of valid) {
      if (d1Count >= room) break;
      try {
        const saved = await upsertOffer(c.env, v.ex, v.url, v.store, 'hunter');
        results[v.idx] = { url: v.url, status: saved.created ? 'created' : 'merged', id: saved.id };
        d1Accepted.push(v);
        d1Count++;
      } catch (e) {
        // Free-plan subrequest ceiling (50/invocation; every Turso query is one):
        // keep what was saved and return the rest as skipped — the hunter re-sends
        // them next batch. (Live 2026-12-09: these threw → 500 → whole batch lost.)
        if (/Too many subrequests/i.test(String((e as Error)?.message ?? e))) { subreqCapped = true; break; }
        if (!isTursoPrimary(c.env) && (Budget.exhausted() || Budget.readsExhausted())) {
          const rest = valid.slice(valid.indexOf(v));
          if (await overflowTail(rest)) break;
          const done = items.map((_, i) => results[i]).filter(Boolean);
          return { ok: false, budget: true, exhausted: true, accepted: done.length, results: done };
        }
        throw e;
      }
    }
    const tail = valid.filter((v) => !results[v.idx]);
    let overflowed = 0;
    if (!subreqCapped && tail.length && await overflowTail(tail)) overflowed = tail.length;
    // mirror-test: dual-write D1-accepted items too (live write/read verification only).
    if (canOverflow && ovMode(c.env) === 'mirror-test' && d1Accepted.length) await ovWrite(c.env, d1Accepted).catch(() => null);
    // ⚡ live deals: drops/new lows saveOffers noticed in this batch go out to every open socket now (one DO call).
    const live = await flushLive(c.env).catch(() => null);
    const aligned = items.map((_, i) => results[i]).filter(Boolean);
    const usedNow = subreqCapped ? used : await Budget.usedToday(c.env);
    return { ok: true, accepted: aligned.length, overflowed, skippedForBudget: Math.max(0, tail.length - overflowed), ...(subreqCapped ? { partial: true, reason: 'subrequest_cap' } : {}), ...(live ? { live: live.added } : {}), used: usedNow, bgCap: Budget.BG_CAP, results: aligned };
  });

  /** Neon overflow queue status (counts only). */
  on('GET', '/api/v5/hunter/overflow/status', async (c) => {
    authed(c.env, c.req);
    if (!ovConfigured(c.env)) return { configured: false, mode: ovMode(c.env) };
    return { configured: true, mode: ovMode(c.env), ...(await ovStats(c.env)) };
  });

  /** Replay queued overflow items into D1 (budget-aware, oldest first). */
  on('POST', '/api/v5/hunter/overflow/replay', async (c) => {
    authed(c.env, c.req);
    Budget.setJob('overflow');
    if (!ovConfigured(c.env)) return { ok: false, configured: false };
    const b = (await c.req.json().catch(() => ({}))) as { limit?: number };
    const used = await Budget.usedToday(c.env);
    const room = Math.max(0, Math.floor((Budget.BG_CAP - used) / ROWS_PER_ITEM));
    if (room <= 0) return { ok: false, budget: true, used, bgCap: Budget.BG_CAP };
    // Turso-only (2026-12-04): D1 quota latches gate only d1/dual mode — Turso writes proceed.
    if (!isTursoPrimary(c.env) && Budget.exhausted()) return { ok: false, budget: true, used, bgCap: Budget.BG_CAP };
    if (!isTursoPrimary(c.env) && Budget.readsExhausted()) return { ok: false, budget: true, readsExhausted: true, used, bgCap: Budget.BG_CAP };
    const limit = Math.max(1, Math.min(Number(b.limit ?? 6) || 6, room));
    const r = await ovReplay(c.env, limit, async (item) => {
      const saved = await upsertOffer(c.env, item.ex, item.url, item.store, 'overflow-replay');
      return Boolean(saved?.id);
    });
    return { ok: true, ...r, used: await Budget.usedToday(c.env), bgCap: Budget.BG_CAP };
  });

  /** Priority plan for a store: product URLs we already track, most valuable / stalest first (watched > hot > stale). */
  on('GET', '/api/v5/hunter/plan', async (c) => {
    authed(c.env, c.req);
    const store = str(c.url.searchParams.get('store'), 40);
    const limit = Math.min(500, Number(c.url.searchParams.get('limit') ?? 200) || 200);
    // 2026-12-02 read-quota fix: the old correlated watchers subquery + ORDER BY watchers
    // forced a full store scan + one subquery probe per row on EVERY call (~13k row-reads
    // for a 6.7k-row store). The hot lane calls this every 60 s per store — it burnt the
    // whole 5M/day free read quota by ~10:30 UTC. Now: index-ordered page via
    // catalog_store_heat (store, heat DESC, checked_at) reads ≈ LIMIT rows, and watchers
    // are counted in ONE bounded query for just the returned ids.
    const base = (await c.env.DB.prepare(`SELECT c.id, c.url, c.heat, c.checked_at, c.price
      FROM catalog c WHERE c.store=? ORDER BY c.heat DESC, c.checked_at ASC LIMIT ?`).bind(store, limit).all<{ id: string; url: string; heat: number; checked_at: string; price: number | null }>()).results;
    const watchersById = new Map<string, number>();
    if (base.length) {
      const marks = base.map(() => '?').join(',');
      const w = (await c.env.DB.prepare(`SELECT product_id, COUNT(*) AS n FROM watchlist WHERE product_id IN (${marks}) GROUP BY product_id`).bind(...base.map((r) => r.id)).all<{ product_id: string; n: number }>()).results;
      for (const r of w) watchersById.set(r.product_id, r.n);
    }
    const rows = base.map((r) => ({ ...r, watchers: watchersById.get(r.id) ?? 0 }));
    // Heat tiers (Phase 0): A (volatile/top-heat) first, then B, then the rest — the instant lane
    // spends its cycles where prices actually move.
    const tiers = await tierMap(c.env).catch(() => ({} as Record<string, string>));
    const rank = (id: string) => (tiers[id] === 'A' ? 0 : tiers[id] === 'B' ? 1 : 2);
    rows.sort((a, b) => rank(a.id) - rank(b.id) || b.watchers - a.watchers || b.heat - a.heat);
    return { store, budget: await Budget.report(c.env), urls: rows.map((r) => ({ ...r, tier: tiers[r.id] ?? 'C' })) };
  });

  /** AI self-healing: given a page's price-like text candidates, return the selector/price (Workers AI, daily-capped). */
  on('POST', '/api/v5/hunter/heal', async (c) => {
    authed(c.env, c.req);
    const b = (await c.req.json().catch(() => ({}))) as { host?: string; title?: string; candidates?: { cls: string; text: string }[] };
    const host = str(b.host, 120);
    const got = await aiExtract(c.env, host, str(b.title, 200), (b.candidates ?? []).slice(0, 30).map((x) => ({ cls: str(x.cls, 120), text: str(x.text, 120) })));
    return { host, result: got, selector: await sget(c.env, `heal:${host}`) };
  });

  /** Run report from the crawler (shown in /api/v5/health and the Hub). */
  on('POST', '/api/v5/hunter/report', async (c) => {
    authed(c.env, c.req);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const runs = parseJ<unknown[]>(await sget(c.env, 'hunter:runs'), []);
    const run = { at: nowIso(), ...Object.fromEntries(Object.entries(b).slice(0, 30).map(([k, v]) => [k.slice(0, 40), typeof v === 'object' ? JSON.stringify(v).slice(0, 2000) : v])) };
    await sput(c.env, 'hunter:runs', JSON.stringify([run, ...runs].slice(0, 50)));
    return { ok: true };
  });
}
