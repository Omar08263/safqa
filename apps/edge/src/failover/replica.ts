// 🗄️ CatalogReplicaDO — tier 2 of the read failover (D1 → this → KV snapshot → static Pages snapshot → client cache).
// One SQLite-backed Durable Object (free plan: own 5M rows read / 100k rows written per day, separate from D1).
// Storage is deliberately coarse so the replica costs almost nothing:
//   cards(chunk)    16 rows   — every product's card columns, chunked by the id's first hex digit
//   details(bucket) 256 rows  — offers + specs per 2-hex-digit id bucket (one row read per product page)
//   kv(k)           meta, stores, recent drops, sync cursors, dirty ids
//   wq(k)           write queue while D1 is down (idempotent key), replayed after the reset
// Sync (driven by the Worker's */10 cron calling tick()):
//   • first run / weekly: full rebuild — cards by rowid pages (≈18k D1 rows read), details 64 buckets per tick
//   • every tick: new products by rowid > last (1 indexed range read), changed products by primary key from
//     the dirty-id list the API/cron writers push (no scans), meta hourly (≈115 rows)
// Serving: everything from memory after one cold load (16 rows); a product page reads 1 details row (LRU cached).
import { DurableObject } from 'cloudflare:workers';
import { isTursoPrimary, routedDb } from '../infra/tursodb';
import type { Env } from '../util';
import { parseJ, safeDecode } from '../util';
import { CARD_COLS, observe, productView, submitLink, toCard, tursoEmptyFallback, vote } from '../catalog/api';
import { normAr } from '../catalog/core';
import { diversifyByStore, SHARD_STORES, shardMeta, shardProduct, shardSearch, unionProductRows } from '../catalog/shard';
import { applyShardUnion } from '../catalog/shard-union';
import * as amazon from '../catalog/amazon';
import * as M from './memquery';
import { takeDirty } from './dirty';
import * as Br from './breaker';
import { faultDb } from './tiers';
import * as Ext from './ext';

type Row = M.Row;
const chunkOf = (id: string) => (/^p[0-9a-f]/.test(id) ? id[1]! : '_');
const bucketOf = (id: string) => (/^p[0-9a-f]{2}/.test(id) ? id.slice(1, 3) : '__');
const HEX = '0123456789abcdef';
export const BUCKETS = [...HEX].flatMap((a) => [...HEX].map((b) => a + b));
const FULL_EVERY_MS = 7 * 86400_000;
const META_EVERY_MS = 3600_000;
const KV_SNAPSHOT_EVERY_MS = 3 * 3600_000;
// Detail buckets per tick + a wall-clock budget: 64 buckets/tick (each a Turso read + JSON stringify) plus the card work
// pushed the Durable Object over its CPU limit every 10 min; the cursor was only saved AFTER the loop, so a reset
// restarted the same 64 buckets forever (detailsDone stayed 0). Now small batches, cursor saved per bucket.
const BUCKETS_PER_TICK = 24;
const DETAIL_BUDGET_MS = 9000;
const EXT_EVERY_MS = 30 * 60_000; // external-tier push: at most every 30 min (it re-exports every category x sort list)
const EXT_BUCKETS = 16;
const LIGHT = CARD_COLS; // card columns only
const QUEUE_MAX = 5000;

export interface ReplicaStatus { products: number; loadedAt: string | null; lastFull: string | null; lastInc: string | null; lastMeta: string | null; lastKv: string | null; detailsDone: number; queue: number; d1: { ok: boolean; at: string | null; error: string | null }; lastTick: { at: string; ms: number; reads: number; writes: number; notes: string[] } | null }

export class CatalogReplicaDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private mem: M.Mem | null = null;
  private loadedAt = 0;
  private lru = new Map<string, Record<string, [string, string | null]>>();
  private ticking = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // Turso-only (2026-12-04): the replica syncs from the SERVING database via
    // the router — in turso mode that is Turso, never a raw D1 read.
    this.env = { ...env, DB: routedDb(env) } as Env;
    if (env.FO_FAULT) this.env = { ...this.env, DB: faultDb(this.env.DB, env.FO_FAULT) } as Env;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS cards (chunk TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS details (bucket TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS wq (k TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, err TEXT);`);
  }

  // ---------------- small kv ----------------
  private kget<T>(k: string, d: T): T { const r = this.sql.exec<{ v: string }>('SELECT v FROM kv WHERE k=?', k).toArray()[0]; return r ? parseJ<T>(r.v, d) : d; }
  private kput(k: string, v: unknown) { this.sql.exec('INSERT INTO kv (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)); }

  // ---------------- memory ----------------
  private load(): M.Mem | null {
    if (this.mem) return this.mem;
    const rows: Row[] = [];
    for (const r of this.sql.exec<{ data: string }>('SELECT data FROM cards')) rows.push(...parseJ<Row[]>(r.data, []));
    if (!rows.length) return null;
    this.mem = M.build(rows); this.loadedAt = Date.now();
    return this.mem;
  }
  private writeChunks(rows: Row[], only?: Set<string>) {
    const by = new Map<string, Row[]>();
    for (const r of rows) { const c = chunkOf(r.id); if (only && !only.has(c)) continue; (by.get(c) ?? by.set(c, []).get(c)!).push(r); }
    for (const [c, list] of by) this.sql.exec('INSERT INTO cards (chunk,data) VALUES (?,?) ON CONFLICT(chunk) DO UPDATE SET data=excluded.data', c, JSON.stringify(list));
    return by.size;
  }
  private bucket(b: string): Record<string, [string, string | null]> {
    const hit = this.lru.get(b);
    if (hit) { this.lru.delete(b); this.lru.set(b, hit); return hit; }
    const r = this.sql.exec<{ data: string }>('SELECT data FROM details WHERE bucket=?', b).toArray()[0];
    const v = r ? parseJ<Record<string, [string, string | null]>>(r.data, {}) : {};
    this.lru.set(b, v); if (this.lru.size > 24) this.lru.delete(this.lru.keys().next().value!);
    return v;
  }
  private putBucket(b: string, v: Record<string, [string, string | null]>) {
    this.sql.exec('INSERT INTO details (bucket,data) VALUES (?,?) ON CONFLICT(bucket) DO UPDATE SET data=excluded.data', b, JSON.stringify(v));
    this.lru.set(b, v);
  }

  // ---------------- serving (RPC) ----------------
  /** Answer a public read route from the replica. null = cannot (no data / unknown route). */
  async serve(path: string, qs: string): Promise<{ status: number; body: string; at: string } | null> {
    const m = this.load(); if (!m) return null;
    const sp = new URLSearchParams(qs);
    const at = new Date(this.kget<number>('lastSync', this.loadedAt)).toISOString();
    const ok = (o: unknown) => ({ status: 200, body: JSON.stringify(o), at });
    if (path === '/api/v5/search') return ok(await this.searchMerged(m, sp));
    if (path === '/api/v5/deals') return ok(await this.dealsMerged(m, sp));
    if (path === '/api/v5/suggest') return ok(M.suggest(m, sp));
    if (path === '/api/v5/feed') return ok(await this.feedMerged(m, sp));
    if (path === '/api/v5/meta') return ok(await this.metaMerged(m));
    if (path === '/api/v5/drops') return ok(M.drops(m, this.kget<Row[]>('drops', []), Number(sp.get('since') ?? 0) || 0, Math.min(Number(sp.get('limit') ?? 30) || 30, 60)));
    if (path === '/api/v5/compare') return ok({ items: (await Promise.all((sp.get('ids') ?? '').split(',').slice(0, 4).map((id) => this.productMerged(m, id)))).filter(Boolean) });
    const pm = /^\/api\/v5\/product\/([^/]+)$/.exec(path);
    if (pm) { const p = await this.productMerged(m, safeDecode(pm[1]!)); return p ? ok(p) : { status: 404, body: JSON.stringify({ error: { code: 'not_found', message: 'المنتج مش موجود' } }), at }; }
    return null;
  }
  private metaView(m: M.Mem) { return M.meta(m, this.kget<Row>('catalogMeta', {}), this.kget<Row[]>('stores', []), this.kget<Row[]>('drops', []), { amazon: amazon.configured(this.env), noon: Boolean(this.env.NOON_FEED_URL) }); }
  private productOf(m: M.Mem, id: string) {
    const r = m.byId.get(id); if (!r) return null;
    const d = this.bucket(bucketOf(id))[id];
    return productView(this.env, { ...r, offers: d?.[0] ?? '[]', specs: d?.[1] ?? null }, M.similar(m, r), null);
  }
  // 2026-12-02 (Omar: amazon products appear/disappear): the replica syncs ONLY the main DB,
  // so shard stores (noon/amazon-eg/azzam/wayup — live on sutoor safqa2) were invisible on this
  // tier: store search = 0, product = 404, counter short by the shard total. The shard's own
  // quota is alive during a main-D1 outage, so merge shard rows here exactly like the primary.
  private async searchMerged(m: M.Mem, sp: URLSearchParams) {
    const store = sp.get('store');
    const page = Math.max(0, Number(sp.get('page') ?? 0) || 0);
    if (page !== 0 || (store && !SHARD_STORES.has(store))) return M.search(m, sp);
    const q = sp.get('q') ?? '';
    const limit = Math.min(Number(sp.get('limit') ?? 40) || 40, 100);
    // No-q browse (2026-12-03): appending shard cards after a full main page sliced them all
    // off, so no-store browse on this tier never showed shard stores. Fetch a wider main pool,
    // merge, re-sort by heat and apply the store-diversity ranking — same as the primary.
    if (!q) {
      const poolSp = new URLSearchParams(sp); poolSp.set('limit', '100'); poolSp.set('page', '0');
      const base = M.search(m, poolSp);
      const srows = await shardSearch(this.env, '', store, store ? limit + 1 : 200, 1000).catch(() => [] as Row[]);
      const cat = sp.get('cat') || sp.get('category'); const min = Number(sp.get('min') ?? 0) || 0; const max = Number(sp.get('max') ?? 0) || 0;
      const cond = sp.get('cond'); const inStock = sp.get('instock') === '1';
      const shardCards = srows.filter((r) => (!cat || r.category === cat) && (!min || r.price >= min) && (!max || r.price <= max) && (!cond || r.cond === cond) && (!inStock || r.in_stock)).map(toCard);
      const seen = new Set((base.items as { id: string }[]).map((x) => x.id));
      const items = [...base.items, ...shardCards.filter((c) => !seen.has(c.id))];
      const sort = sp.get('sort') ?? 'heat';
      const heatOf = (c: Row) => Number(c.v5?.heat ?? 0); const storeOf = (c: Row) => String(c.bestOffer?.store?.slug ?? '');
      if (sort === 'price') items.sort((a, b) => (a.lowestPriceEgp ?? 0) - (b.lowestPriceEgp ?? 0));
      else if (sort === '-price') items.sort((a, b) => (b.lowestPriceEgp ?? 0) - (a.lowestPriceEgp ?? 0));
      else if (sort === 'drop') items.sort((a, b) => String(b.v5?.dropAt ?? '').localeCompare(String(a.v5?.dropAt ?? '')));
      else if (sort === 'new') items.sort((a, b) => String(b.v5?.firstSeen ?? '').localeCompare(String(a.v5?.firstSeen ?? '')));
      else items.sort((a, b) => heatOf(b) - heatOf(a));
      const pageItems = !store && sort === 'heat' ? diversifyByStore(items, limit, storeOf, heatOf) : items.slice(0, limit);
      // Empty store browse on this tier (2026-12-03): the replica memory holds main-DB rows
      // only, so a failed shard merge showed «0 نتيجة» for stocked shard stores. Turso holds
      // the full catalog — serve from it before ever returning an empty store.
      if (!pageItems.length && store) {
        const trows = await tursoEmptyFallback(this.env, { q: '', store, cat: cat ?? null, min, max, cond: cond ?? null, inStock, limit }, null, 700);
        if (trows.length) return { ...base, items: trows.slice(0, limit).map(toCard), page, more: trows.length > limit };
      }
      return { ...base, items: pageItems, page, more: items.length > limit };
    }
    const base = M.search(m, sp);
    const srows = await shardSearch(this.env, q, store, 200, 1000).catch(() => [] as Row[]);
    if (!srows.length) {
      if (!(base.items as unknown[]).length && (store || q)) {
        const trows = await tursoEmptyFallback(this.env, { q, store, cat: sp.get('cat') || sp.get('category'), min: Number(sp.get('min') ?? 0) || 0, max: Number(sp.get('max') ?? 0) || 0, cond: sp.get('cond'), inStock: sp.get('instock') === '1', limit }, null, 700);
        if (trows.length) return { ...base, items: trows.slice(0, limit).map(toCard), more: trows.length > limit, total: trows.length };
      }
      return base;
    }
    const seen = new Set((base.items as { id: string }[]).map((x) => x.id));
    const extra = srows.map(toCard).filter((c) => !seen.has(c.id));
    if (!extra.length) return base;
    return { ...base, items: [...base.items, ...extra].slice(0, limit), more: base.more || base.items.length + extra.length > limit, total: base.total == null ? null : base.total + extra.length };
  }
  // Deals on this tier never merged the shard (2026-12-03): the homepage hot rail and /hot
  // showed zero amazon-eg/noon while store search worked. Same merge + diversity as primary.
  private async dealsMerged(m: M.Mem, sp: URLSearchParams) {
    const limit = Math.min(Number(sp.get('limit') ?? 40) || 40, 100);
    const page = Math.max(0, Number(sp.get('page') ?? 0) || 0);
    if (page !== 0) return M.deals(m, sp);
    const sort = sp.get('sort') ?? 'heat';
    const poolSp = new URLSearchParams(sp); poolSp.set('limit', '100'); poolSp.set('page', '0');
    const base = M.deals(m, poolSp);
    const cat = sp.get('cat') ?? '';
    const srows = await shardSearch(this.env, '', null, 200, 1000).catch(() => [] as Row[]);
    const shardCards = srows.filter((r) => r.in_stock && (!cat || r.category === cat)).map(toCard);
    const seen = new Set((base.items as { id: string }[]).map((x) => x.id));
    const items = [...base.items, ...shardCards.filter((c) => !seen.has(c.id))];
    const heatOf = (c: Row) => Number(c.v5?.heat ?? 0); const storeOf = (c: Row) => String(c.bestOffer?.store?.slug ?? '');
    if (sort === 'price') items.sort((a, b) => (a.lowestPriceEgp ?? 0) - (b.lowestPriceEgp ?? 0));
    else if (sort === 'drop') items.sort((a, b) => String(b.v5?.dropAt ?? '').localeCompare(String(a.v5?.dropAt ?? '')));
    else if (sort === 'new') items.sort((a, b) => String(b.v5?.firstSeen ?? '').localeCompare(String(a.v5?.firstSeen ?? '')));
    else items.sort((a, b) => heatOf(b) - heatOf(a));
    const pageItems = sort === 'heat' ? diversifyByStore(items, limit, storeOf, heatOf) : items.slice(0, limit);
    return { ...base, items: pageItems, page, more: items.length > limit };
  }
  private async feedMerged(m: M.Mem, sp: URLSearchParams) {
    const base = M.feed(m, sp);
    const srows = await shardSearch(this.env, '', null, 100, 1000).catch(() => [] as Row[]);
    if (!srows.length) return base;
    // Audit 2026-12-03 (A-24): shard rows must obey the same feed semantics as the base
    // feed — max price and the user's cats/brands — not just in_stock.
    const max = Number(sp.get('max') ?? 0) || 0;
    const cats = (sp.get('cats') ?? '').split(',').filter(Boolean).slice(0, 5);
    const brands = (sp.get('brands') ?? '').split(',').map((b) => normAr(b)).filter(Boolean).slice(0, 5);
    const personalised = cats.length + brands.length > 0;
    const seen = new Set((base.items as { id: string }[]).map((x) => x.id));
    const items = [...base.items, ...srows.filter((r) => r.in_stock && (!max || r.price <= max) && (!personalised || cats.includes(String(r.category)) || brands.includes(normAr(r.brand)))).map(toCard).filter((c) => !seen.has(c.id))]
      .sort((a, b) => Number(b.v5?.heat ?? 0) - Number(a.v5?.heat ?? 0)).slice(0, 40);
    return { ...base, items };
  }
  private async productMerged(m: M.Mem, id: string) {
    const r = m.byId.get(id);
    const srow = await shardProduct(this.env, id, 1000).catch(() => null);
    if (!r && !srow) return null;
    if (r && srow) {
      const d = this.bucket(bucketOf(id))[id];
      const merged = unionProductRows({ ...r, offers: d?.[0] ?? '[]', specs: d?.[1] ?? null }, srow);
      return productView(this.env, merged, M.similar(m, merged), null);
    }
    if (srow) return productView(this.env, srow, M.similar(m, srow), null);
    return this.productOf(m, id);
  }
  private async metaMerged(m: M.Mem) {
    const base = this.metaView(m);
    // 2026-12-17: retired shard counts are never added (they inflated meta.products / per-store counts).
    const sm = null as Awaited<ReturnType<typeof shardMeta>>;
    // Increment 4: same rule as the primary meta() — D1 ∪ merged shard products, deduplicated.
    if (!sm) return applyShardUnion(base);
    const byStore = new Map(sm.stores.map((s) => [String(s.store), Number(s.n)]));
    return {
      ...base,
      products: (Number((base as Row).products) || 0) + sm.products,
      offers: (Number((base as Row).offers) || 0) + sm.offers,
      shard: { products: sm.products, offers: sm.offers },
      // storeInfo() emits `slug`, not `id` — reading s.id here silently dropped every shard
      // per-store count, so amazon-eg/noon chips showed «⏳ بيتجهز» (0) on this tier (2026-12-03).
      stores: (base.stores as Row[]).map((s) => ({ ...s, products: (Number(s.products) || 0) + (byStore.get(String(s.slug)) ?? 0) })),
    };
  }

  // ---------------- write queue ----------------
  async enqueue(k: string, kind: string, payload: unknown): Promise<{ queued: boolean; size: number }> {
    const size = this.sql.exec<{ n: number }>('SELECT COUNT(*) n FROM wq').one().n;
    if (size >= QUEUE_MAX) return { queued: false, size };
    const c = this.sql.exec('INSERT OR IGNORE INTO wq (k,kind,payload,at) VALUES (?,?,?,?)', k, kind, JSON.stringify(payload), Date.now()).rowsWritten;
    return { queued: true, size: size + (c ? 1 : 0) };
  }
  private async replay(notes: string[]) {
    const items = this.sql.exec<{ k: string; kind: string; payload: string; tries: number }>('SELECT k, kind, payload, tries FROM wq ORDER BY at LIMIT 200').toArray();
    let done = 0, dropped = 0;
    for (const it of items) {
      const p = parseJ<Row>(it.payload, {});
      try {
        if (it.kind === 'vote') await vote(this.env, p.k, p.id, p.v);
        else if (it.kind === 'submit') await submitLink(this.env, p.url, p.k);
        else if (it.kind === 'observe') await observe(this.env, p.b, p.k);
        else if (it.kind === 'coupon_feedback') await this.env.DB.prepare(`UPDATE coupons SET ${p.worked ? 'worked=worked+1' : 'failed=failed+1'} WHERE id=?`).bind(p.id).run();
        this.sql.exec('DELETE FROM wq WHERE k=?', it.k); done++;
      } catch (e) {
        if (Br.isDbError(e)) { notes.push(`replay paused: ${String(e).slice(0, 60)}`); break; }
        if (it.tries >= 4) { this.sql.exec('DELETE FROM wq WHERE k=?', it.k); dropped++; }
        else this.sql.exec('UPDATE wq SET tries=tries+1, err=? WHERE k=?', String(e).slice(0, 200), it.k);
      }
    }
    if (done || dropped) notes.push(`replayed ${done}, dropped ${dropped}`);
    this.kput('lastReplay', { at: Date.now(), done, dropped });
  }

  // ---------------- sync ----------------
  async markDirty(ids: string[]) {
    const cur = new Set(this.kget<string[]>('dirty', []));
    const before = cur.size; for (const id of ids) if (cur.size < 20_000) cur.add(id);
    if (cur.size !== before) this.kput('dirty', [...cur]);
    return cur.size;
  }
  /** Called by the Worker cron every 10 min (and by the owner "sync now" button). */
  async tick(opts: { forceFull?: boolean; forceKv?: boolean } = {}): Promise<ReplicaStatus> {
    if (this.ticking) return this.status();
    this.ticking = true;
    const t0 = Date.now(); const notes: string[] = []; let reads = 0; let writes = 0;
    const DB = this.env.DB;
    try {
      // 1) health probe: a real 1-row read (SELECT 1 stays green while the quota is gone).
      try { const r = await DB.prepare("SELECT key FROM settings LIMIT 1").all(); reads += r.meta.rows_read ?? 1; this.kput('d1', { ok: true, at: Date.now(), error: null }); }
      catch (e) { this.kput('d1', { ok: false, at: Date.now(), error: String(e).slice(0, 160) }); notes.push('d1 down — serving replica'); return this.status({ at: t0, notes, reads, writes }); }
      await Br.clearShared(this.env).catch(() => undefined);
      // 2) replay writes queued while D1 was down (idempotent keys, deleted only after success).
      await this.replay(notes);
      // 3) full rebuild (first run, weekly, or forced): cards now, details over the next ticks.
      // Turso's catalog is a VIEW (no rowid): paginate by id keyset there.
      const turso = isTursoPrimary(this.env);
      const lastFull = this.kget<number>('lastFull', 0);
      if (opts.forceFull || !lastFull || Date.now() - lastFull > FULL_EVERY_MS || !this.load()) {
        const rows: Row[] = []; let last = 0; let lastId = '';
        for (let i = 0; i < 200; i++) {
          const r = turso
            ? await DB.prepare(`SELECT ${LIGHT} FROM catalog WHERE id > ? ORDER BY id LIMIT 1000`).bind(lastId).all<Row>()
            : await DB.prepare(`SELECT rowid AS _rid, ${LIGHT} FROM catalog WHERE rowid > ? ORDER BY rowid LIMIT 1000`).bind(last).all<Row>();
          reads += r.meta.rows_read ?? r.results.length;
          if (!r.results.length) break;
          for (const x of r.results) { if (turso) lastId = String(x.id); else { last = x._rid; delete x._rid; } rows.push(x); }
          if (r.results.length < 1000) break;
        }
        if (rows.length) {
          this.sql.exec('DELETE FROM cards');
          writes += this.writeChunks(rows);
          this.mem = M.build(rows); this.loadedAt = Date.now();
          this.kput('lastFull', Date.now()); this.kput('maxRowid', last); this.kput('detailCursor', 0); this.kput('dirty', []);
          notes.push(`full: ${rows.length} products`);
        }
      }
      // 4) details (offers/specs) bucket by bucket — primary-key range reads, resumable.
      let cur = this.kget<number>('detailCursor', BUCKETS.length);
      if (cur < BUCKETS.length) {
        const end = Math.min(BUCKETS.length, cur + BUCKETS_PER_TICK);
        for (; cur < end && Date.now() - t0 < DETAIL_BUDGET_MS; cur++) {
          const b = BUCKETS[cur]!; const hi = cur + 1 < BUCKETS.length ? `p${BUCKETS[cur + 1]}` : 'q';
          const r = await DB.prepare('SELECT id, offers, specs FROM catalog WHERE id >= ? AND id < ?').bind(`p${b}`, hi).all<Row>();
          reads += r.meta.rows_read ?? r.results.length;
          const v: Record<string, [string, string | null]> = {};
          for (const x of r.results) v[x.id] = [x.offers, x.specs ?? null];
          this.putBucket(b, v); writes++;
          this.kput('detailCursor', cur + 1);
        }
        this.kput('detailCursor', cur); notes.push(`details ${cur}/${BUCKETS.length}`);
      }
      const m = this.load();
      if (m) {
        // 5) new products since the last sync (indexed range read, no scan).
        // Turso VIEW has no rowid: range on updated_at (ISO text) instead.
        const maxRowid = this.kget<number>('maxRowid', 0);
        const sinceIso = new Date(this.kget<number>('lastSync', 0) || 0).toISOString();
        const nr = turso
          ? await DB.prepare(`SELECT ${LIGHT}, offers, specs FROM catalog WHERE updated_at > ? ORDER BY updated_at LIMIT 500`).bind(sinceIso).all<Row>()
          : await DB.prepare(`SELECT rowid AS _rid, ${LIGHT}, offers, specs FROM catalog WHERE rowid > ? ORDER BY rowid LIMIT 500`).bind(maxRowid).all<Row>();
        reads += nr.meta.rows_read ?? nr.results.length;
        const changed: Row[] = [];
        let newMax = maxRowid;
        for (const x of nr.results) { if (!turso) { newMax = Math.max(newMax, x._rid); delete x._rid; } changed.push(x); }
        // 6) changed products by primary key (ids pushed by writers + this DO's own replays).
        const dirty = [...new Set([...this.kget<string[]>('dirty', []), ...takeDirty()])].filter((id) => !changed.some((c) => c.id === id));
        for (let i = 0; i < dirty.length; i += 90) {
          const ids = dirty.slice(i, i + 90);
          const r = await DB.prepare(`SELECT ${LIGHT}, offers, specs FROM catalog WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<Row>();
          reads += r.meta.rows_read ?? r.results.length;
          changed.push(...r.results);
        }
        if (changed.length) {
          const chunks = new Set<string>(); const buckets = new Map<string, Record<string, [string, string | null]>>();
          for (const x of changed) {
            const { offers, specs, ...card } = x;
            const old = m.byId.get(x.id);
            if (old) Object.assign(old, card); else { m.rows.push(card); m.byId.set(card.id, card); }
            m.text.set(card.id, M.build([card]).text.get(card.id)!);
            chunks.add(chunkOf(x.id));
            const bk = bucketOf(x.id); const bv = buckets.get(bk) ?? { ...this.bucket(bk) }; bv[x.id] = [offers, specs ?? null]; buckets.set(bk, bv);
          }
          writes += this.writeChunks(m.rows, chunks);
          for (const [bk, bv] of buckets) { this.putBucket(bk, bv); writes++; }
          notes.push(`incremental: ${changed.length} rows (${nr.results.length} new, ${dirty.length} dirty)`);
        }
        this.kput('dirty', []); if (newMax !== maxRowid) this.kput('maxRowid', newMax);
        this.kput('lastInc', Date.now()); this.kput('lastSync', Date.now());
        // 7) meta + recent drops hourly (stores ≈13 rows, settings 1, drops 100 by PK).
        if (Date.now() - this.kget<number>('lastMeta', 0) > META_EVERY_MS || opts.forceFull) {
          const [cm, st, dr] = await DB.batch([
            DB.prepare("SELECT value FROM settings WHERE key='catalog_meta'"),
            DB.prepare('SELECT * FROM stores ORDER BY products DESC'),
            DB.prepare('SELECT id, product_id, store, old, new, pct, at FROM drops ORDER BY id DESC LIMIT 100'),
          ]);
          reads += (cm!.meta.rows_read ?? 1) + (st!.meta.rows_read ?? 0) + (dr!.meta.rows_read ?? 0);
          this.kput('catalogMeta', parseJ<Row>((cm!.results[0] as Row | undefined)?.value, {})); this.kput('stores', st!.results); this.kput('drops', dr!.results);
          this.kput('lastMeta', Date.now()); notes.push('meta refreshed');
        }
        // 8) KV snapshot of the hottest public responses (tier 3) every 3 h: ≈16 KV writes per run.
        if (Date.now() - this.kget<number>('lastKv', 0) > KV_SNAPSHOT_EVERY_MS || opts.forceKv) {
          const { kvKey, KV_SNAPSHOT_ROUTES } = await import('./tiers');
          let n = 0;
          for (const [path, qs] of KV_SNAPSHOT_ROUTES(this.metaView(m).categories.filter((c) => c.n > 0).map((c) => c.slug))) {
            const r = await this.serve(path, qs); if (!r || r.status !== 200) continue;
            await this.env.KV.put(kvKey(path, new URLSearchParams(qs)), r.body, { metadata: { at: Date.now() }, expirationTtl: 8 * 86400 }).then(() => n++).catch(() => undefined);
          }
          this.kput('lastKv', Date.now()); notes.push(`kv snapshot: ${n} keys`);
        }
      }
      return this.status({ at: t0, notes, reads, writes });
    } catch (e) {
      notes.push(`error: ${String(e).slice(0, 160)}`);
      if (Br.isDbError(e)) this.kput('d1', { ok: false, at: Date.now(), error: String(e).slice(0, 160) });
      return this.status({ at: t0, notes, reads, writes });
    } finally { this.ticking = false; }
  }

  async status(last?: { at: number; notes: string[]; reads: number; writes: number }): Promise<ReplicaStatus> {
    const iso = (n: number) => (n ? new Date(n).toISOString() : null);
    if (last) this.kput('lastTick', { at: new Date(last.at).toISOString(), ms: Date.now() - last.at, reads: last.reads, writes: last.writes, notes: last.notes });
    const d1 = this.kget<{ ok: boolean; at: number; error: string | null }>('d1', { ok: true, at: 0, error: null });
    return {
      products: this.load()?.rows.length ?? 0, loadedAt: iso(this.loadedAt), lastFull: iso(this.kget('lastFull', 0)), lastInc: iso(this.kget('lastInc', 0)), lastMeta: iso(this.kget('lastMeta', 0)), lastKv: iso(this.kget('lastKv', 0)),
      detailsDone: this.kget('detailCursor', 0), queue: this.sql.exec<{ n: number }>('SELECT COUNT(*) n FROM wq').one().n,
      d1: { ok: d1.ok, at: iso(d1.at), error: d1.error }, lastTick: this.kget('lastTick', null),
    };
  }

  // ---------------- external tiers (failover/ext.ts): incremental push, no D1 reads ----------------
  /** Pushes meta + deals (hash-skipped) and the next 32 product-page buckets to every configured provider. */
  async extSync(opts: { all?: boolean } = {}): Promise<{ providers: Record<string, Ext.ProviderState>; notes: string[] }> {
    const m = this.load(); const state = this.kget<Record<string, Ext.ProviderState>>('extState', {});
    if (!m || !Ext.orderedStores(this.env).length) return { providers: state, notes: [m ? 'no provider configured' : 'replica empty'] };
    if (!opts.all && Date.now() - this.kget<number>('extAt', 0) < EXT_EVERY_MS) return { providers: state, notes: ['ext: skipped (pushed < 30 min ago)'] };
    this.kput('extAt', Date.now()); // stamp first: a CPU reset mid-push must not retry on the very next tick
    const entries = new Map<string, string>();
    entries.set('meta', JSON.stringify(await this.exportPart('meta')));
    const deals = (await this.exportPart('deals')) as Record<string, Record<string, { items: unknown[] }>>;
    for (const [cat, by] of Object.entries(deals)) for (const [sort, d] of Object.entries(by)) entries.set(`d:${cat}:${sort}`, JSON.stringify({ ...d, items: d.items.slice(0, 24), more: false }));
    const cur = opts.all ? 0 : this.kget<number>('extCursor', 0); const n = opts.all ? BUCKETS.length : EXT_BUCKETS;
    for (let i = 0; i < n; i++) { const b = BUCKETS[(cur + i) % BUCKETS.length]!; const v = this.bucket(b); entries.set(`p:${b}`, JSON.stringify(Object.keys(v).map((id) => this.productOf(m, id)).filter(Boolean).map((p) => { const { history, similar, ...x } = p as Record<string, unknown>; return { ...x, similar: [], history: [] }; }))); }
    if (!opts.all) this.kput('extCursor', (cur + n) % BUCKETS.length);
    const hashes = this.kget<Record<string, Record<string, string>>>('extHash', {}); const inited = this.kget<Record<string, boolean>>('extInit', {});
    const notes = await Ext.pushAll(this.env, entries, hashes, state, inited);
    this.kput('extHash', hashes); this.kput('extState', state); this.kput('extInit', inited);
    return { providers: state, notes };
  }
  extStatus() { return { providers: this.kget<Record<string, Ext.ProviderState>>('extState', {}), cursor: this.kget<number>('extCursor', 0) }; }

  // ---------------- static snapshot export (deploy/fallback/build-static.mjs) ----------------
  async exportPart(part: string, arg = ''): Promise<unknown> {
    const m = this.load(); if (!m) return null;
    // Shard-merged meta (2026-12-03): metaView alone exported 0 counts for shard stores to
    // the ext/static tiers, freezing «⏳ بيتجهز» chips there even after the live tier was fixed.
    if (part === 'meta') return { meta: await this.metaMerged(m), drops: M.drops(m, this.kget<Row[]>('drops', []), 0, 60), at: new Date(this.kget<number>('lastSync', 0)).toISOString() };
    if (part === 'index') return m.rows.map((r) => [r.id, r.title, r.title_ar ?? null, r.brand ?? null, r.category ?? null, r.price, r.list_price ?? null, r.store, r.heat ?? 0, r.image ?? null, r.in_stock ? 1 : 0, r.n_offers ?? 1, r.drop_pct ?? null, r.cond ?? 'new', r.url ?? null, r.checked_at ?? r.updated_at ?? null]);
    if (part === 'deals') {
      const cats = ['', ...this.metaView(m).categories.filter((c) => c.n > 0).map((c) => c.slug)];
      // Shard rows merged into every exported list (2026-12-03) so the ext/static tiers show
      // amazon-eg/noon in deals exactly like the live tiers; heat lists get diversity ranking.
      const srows = await shardSearch(this.env, '', null, 200, 1000).catch(() => [] as Row[]);
      const heatOf = (c: Row) => Number(c.v5?.heat ?? 0); const storeOf = (c: Row) => String(c.bestOffer?.store?.slug ?? '');
      const withShard = (c: string, s: string) => {
        const base = M.deals(m, new URLSearchParams({ cat: c, sort: s, limit: '100' }));
        const seen = new Set((base.items as { id: string }[]).map((x) => x.id));
        const items = [...base.items, ...srows.filter((r) => r.in_stock && (!c || r.category === c)).map(toCard).filter((x) => !seen.has(x.id))];
        if (s === 'price') items.sort((a, b) => (a.lowestPriceEgp ?? 0) - (b.lowestPriceEgp ?? 0));
        else if (s === 'drop') items.sort((a, b) => String(b.v5?.dropAt ?? '').localeCompare(String(a.v5?.dropAt ?? '')));
        else if (s === 'new') items.sort((a, b) => String(b.v5?.firstSeen ?? '').localeCompare(String(a.v5?.firstSeen ?? '')));
        else items.sort((a, b) => heatOf(b) - heatOf(a));
        return { ...base, items: s === 'heat' ? diversifyByStore(items, 48, storeOf, heatOf) : items.slice(0, 48), more: items.length > 48 };
      };
      return Object.fromEntries(cats.map((c) => [c || 'all', Object.fromEntries(['heat', 'drop', 'price', 'new'].map((s) => [s, withShard(c, s)]))]));
    }
    if (part === 'bucket') { const b = this.bucket(arg); return Object.keys(b).map((id) => this.productOf(m, id)).filter(Boolean); }
    if (part === 'buckets') { // arg "start:count" → { xx: [product…] } (16 per call keeps the builder under the API rate limit)
      const [a, c] = arg.split(':').map(Number); const out: Record<string, unknown[]> = {};
      for (const b of BUCKETS.slice(a || 0, (a || 0) + Math.min(32, c || 16))) { const v = this.bucket(b); out[b] = Object.keys(v).map((id) => this.productOf(m, id)).filter(Boolean) as unknown[]; }
      return out;
    }
    return null;
  }
}
