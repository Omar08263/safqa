// Homepage real-deals snapshot (2026-12-06, Omar's order): the homepage v4 sections
// («أحسن 3 صفقات» / «أكبر خصومات حقيقية» / stats / ticker) were fed by the frozen
// 2026-11-18 demo snapshot (229 products) through /api/products/search, while the live
// Turso catalog holds 55k+ products. This module builds ONE small JSON snapshot from
// real catalog data every ~15 minutes (bounded, index-driven queries) into KV; the
// homepage reads KV only — zero Turso reads per visit (Turso read quota is the scarce
// resource: 66%+ burned, ZG-4 budget: ~2k rows read per build, ~190k/day at 15-min
// cadence, measured after first build).
//
// Honesty rules (no invented numbers):
//  - A product enters «best» only with a real reference: med30 (its own 30-day median
//    price) exists AND current price <= med30 AND discount vs list_price >= 10%.
//    No reference -> not shown in discount sections. (Measured 2026-12-06: offer
//    histories are mostly single-point, so med30 is a weak-but-real guard — it
//    excludes prices pumped above their own median; the card itself labels the
//    discount as store-claimed. Stricter history rules yield 0 eligible products.)
//  - «drops» come from the drops table: real observed old->new price decreases.
//    NOTE (2026-12-06): drop recording stopped 2026-12-04T05:24Z (max drops.at;
//    meta drops24=0) — the section stays hidden until recording resumes; no fake data.
//  - Prices are the catalog best-offer prices — the same source the product page
//    (/api/v5/product/:id) serves, so card price == product page price.
import type { Env } from '../util';
import { nowIso, parseJ } from '../util';
import { isTursoPrimary } from '../infra/tursodb';
import { CARD_COLS, MAX_SANE_PRICE, storeInfo, toCard } from './api';
import { type DropRow, rankTop, type TopDeal } from './deal-rank';

// biome-ignore lint/suspicious/noExplicitAny: D1/Turso rows.
type Row = Record<string, any>;
export type HomeCard = ReturnType<typeof toCard>;
export interface HomeDrop { card: HomeCard; drop: { old: number; new: number; pct: number; at: string; store: ReturnType<typeof storeInfo> } }
export interface HomeDeals {
  at: string | null;
  best: HomeCard[];
  drops: HomeDrop[];
  newest: HomeCard[];
  /** Ranked «أحسن الصفقات» (deal-rank.ts): observed evidence first, fresh only, slim for first paint. */
  top?: TopDeal[];
  stats: { maxDiscountPct: number | null; eligible: number; verified?: number; candidates?: number };
}

export const HOME_DEALS_KEY = 'home:deals:v1';
const LOCK_KEY = 'home:deals:lock';
export const BUILD_EVERY_MS = 30 * 60_000;
const STALE_MS = 90 * 60_000;
const MIN_DISCOUNT_PCT = 10;
const MIN_PRICE = 20;

/** Real discount % of price vs its list (was) price; null when no honest reference. */
export function realDiscountPct(price: number | null | undefined, list: number | null | undefined): number | null {
  if (!price || !list || list <= price) return null;
  return Math.round(((list - price) / list) * 1000) / 10;
}

/** Reject bare brand-only titles (e.g. title="Samsung", brand="samsung") from homepage showcase slots. */
export function hasQualityTitle(title: string | null | undefined, brand?: string | null): boolean {
  const t = String(title ?? '').trim();
  if (!t) return false;
  const b = String(brand ?? '').trim();
  if (b && t.toLowerCase() === b.toLowerCase()) return false;
  return true;
}

/** A card may appear in discount sections only with a real reference (med30) and a real discount. */
export function eligibleBest(card: HomeCard): boolean {
  const o = card.bestOffer;
  if (!o?.inStock) return false;
  if (!hasQualityTitle(card.titleAr || card.titleEn, card.brand)) return false;
  const price = o.priceEgp;
  if (!price || price < MIN_PRICE || price >= MAX_SANE_PRICE) return false;
  const pct = realDiscountPct(price, o.listPriceEgp);
  if (pct === null || pct < MIN_DISCOUNT_PCT) return false;
  const med30 = card.v5?.med30;
  if (!med30 || price > med30) return false; // no reference, or price above its own median: not a proven deal
  return true;
}

/** Sort by real discount desc, cap per store for diversity, take n. Pure. */
export function pickBest(cards: HomeCard[], n: number, perStoreCap = 2): HomeCard[] {
  const sorted = [...cards].sort((a, b) => (realDiscountPct(b.bestOffer.priceEgp, b.bestOffer.listPriceEgp) ?? 0) - (realDiscountPct(a.bestOffer.priceEgp, a.bestOffer.listPriceEgp) ?? 0));
  const perStore = new Map<string, number>();
  const out: HomeCard[] = [];
  for (const c of sorted) {
    const s = c.bestOffer.store.slug;
    if ((perStore.get(s) ?? 0) >= perStoreCap) continue;
    perStore.set(s, (perStore.get(s) ?? 0) + 1);
    out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

/** Sane, in-stock card (for drops/newest sections). Pure. */
export function saneCard(card: HomeCard): boolean {
  const o = card.bestOffer;
  return Boolean(o?.inStock && o.priceEgp && o.priceEgp >= MIN_PRICE && o.priceEgp < MAX_SANE_PRICE);
}

async function cardsByIds(env: Env, ids: string[]): Promise<Map<string, HomeCard>> {
  const out = new Map<string, HomeCard>();
  const uniq = [...new Set(ids)].filter(Boolean);
  for (let i = 0; i < uniq.length; i += 100) {
    const chunk = uniq.slice(i, i + 100);
    const rows = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM catalog WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<Row>()).results;
    for (const r of rows) out.set(String(r.id), toCard(r));
  }
  return out;
}

/** Build the snapshot from live catalog data. Bounded queries only (see header). */
export async function buildHomeDeals(env: Env): Promise<HomeDeals> {
  const turso = isTursoPrimary(env);
  // (أ) Best real discounts: top offers by discount ratio via the partial expression
  // index idx_offers_disc (Turso) — reads only the first ~300 index entries.
  const poolRows = turso
    ? (await env.DB.prepare('SELECT product_id FROM offers INDEXED BY idx_offers_disc WHERE list_price > price AND in_stock=1 ORDER BY (list_price - price) * 1.0 / list_price DESC LIMIT 600').all<Row>()).results
    : (await env.DB.prepare('SELECT id AS product_id FROM catalog WHERE list_price > price AND in_stock=1 ORDER BY (list_price - price) * 1.0 / list_price DESC LIMIT 180').all<Row>()).results;
  const poolIds = poolRows.map((r) => String(r.product_id));
  const poolCards = await cardsByIds(env, poolIds);
  const eligible = poolIds.map((id) => poolCards.get(id)).filter((c): c is HomeCard => Boolean(c)).filter(eligibleBest);
  const best = pickBest(eligible, 9, 3);
  const maxDiscountPct = best.length ? realDiscountPct(best[0]!.bestOffer.priceEgp, best[0]!.bestOffer.listPriceEgp) : null;

  // (ب) Biggest real drops in the last 24 h (drops table, drops_at index range).
  // 48 h window feeds the ranked «top»; the «drops» section below still shows only the last 24 h.
  const since = new Date(Date.now() - 2 * 86400_000).toISOString();
  const since24 = Date.now() - 86400_000;
  const dropRows = (await env.DB.prepare('SELECT product_id, store, old, new, pct, at FROM drops WHERE at > ? ORDER BY pct DESC LIMIT 200').bind(since).all<Row>()).results;
  const dropByProduct = new Map<string, Row>();
  const dropRank = new Map<string, DropRow>();
  for (const r of dropRows) {
    const id = String(r.product_id);
    if (!dropRank.has(id)) dropRank.set(id, { store: String(r.store ?? ''), old: Number(r.old), new: Number(r.new), pct: Number(r.pct), at: String(r.at) });
    if (!dropByProduct.has(id) && Date.parse(String(r.at)) > since24) dropByProduct.set(id, r);
  }
  const dropCards = await cardsByIds(env, [...dropRank.keys()].filter((id) => !poolCards.has(id)));
  for (const [id, c] of poolCards) if (dropRank.has(id)) dropCards.set(id, c);
  const drops: HomeDrop[] = [];
  for (const [id, r] of dropByProduct) {
    const card = dropCards.get(id);
    if (!card || !saneCard(card)) continue;
    drops.push({ card, drop: { old: Number(r.old), new: Number(r.new), pct: Number(r.pct), at: String(r.at), store: storeInfo(String(r.store ?? '')) } });
    if (drops.length >= 6) break;
  }

  // (ج) Newest arrivals (idx_products_first_seen on Turso; catalog table on D1).
  const newRows = turso
    ? (await env.DB.prepare('SELECT id FROM products ORDER BY first_seen DESC LIMIT 120').all<Row>()).results
    : (await env.DB.prepare('SELECT id FROM catalog ORDER BY first_seen DESC LIMIT 120').all<Row>()).results;
  const newIds = newRows.map((r) => String(r.id));
  const newCards = await cardsByIds(env, newIds);
  const newest = newIds.map((id) => newCards.get(id)).filter((c): c is HomeCard => Boolean(c)).filter((c) => saneCard(c) && c.image).slice(0, 6);

  const candidates = [...poolCards.values(), ...dropCards.values()];
  const top = rankTop(candidates, dropRank, 12, 3);
  const verified = top.filter((d) => d.proof !== 'claimed').length;
  const payload: HomeDeals = { at: nowIso(), best, drops, newest, top, stats: { maxDiscountPct, eligible: eligible.length, verified, candidates: candidates.length } };
  await env.KV.put(HOME_DEALS_KEY, JSON.stringify(payload));
  return payload;
}

const EMPTY: HomeDeals = { at: null, best: [], drops: [], newest: [], stats: { maxDiscountPct: null, eligible: 0 } };

/** Read the KV snapshot; build inline when missing/stale (lock-guarded). Never throws. */
export async function getHomeDeals(env: Env): Promise<HomeDeals> {
  let cur: HomeDeals | null = null;
  try { cur = parseJ<HomeDeals | null>(await env.KV.get(HOME_DEALS_KEY), null); } catch { /* KV hiccup: fall through to build/empty */ }
  const fresh = cur?.at && Date.now() - Date.parse(cur.at) < STALE_MS;
  if (fresh) return cur!;
  const { allow } = await import('../infra/strict');
  if (!(await allow(env, 'background').catch(() => false))) return cur ?? EMPTY;
  const locked = await env.KV.get(LOCK_KEY).catch(() => null);
  if (locked) return cur ?? EMPTY;
  await env.KV.put(LOCK_KEY, nowIso(), { expirationTtl: 120 }).catch(() => undefined);
  try { return await buildHomeDeals(env); }
  catch (e) { console.log('home-deals build', String(e).slice(0, 200)); return cur ?? EMPTY; }
  finally { await env.KV.delete(LOCK_KEY).catch(() => undefined); }
}

/** Cron entry: rebuild only when the snapshot is older than BUILD_EVERY_MS. */
export async function maybeBuildHomeDeals(env: Env): Promise<boolean> {
  const cur = parseJ<HomeDeals | null>(await env.KV.get(HOME_DEALS_KEY).catch(() => null), null);
  if (cur?.at && Date.now() - Date.parse(cur.at) < BUILD_EVERY_MS) return false;
  await buildHomeDeals(env);
  return true;
}

/** Slim first-paint payload for the homepage hero strip (~3 KB gz): ranked top deals only. */
export async function getHomeTop(env: Env): Promise<{ at: string | null; top: TopDeal[]; stats: HomeDeals['stats'] }> {
  const d = await getHomeDeals(env);
  return { at: d.at, top: d.top ?? [], stats: d.stats };
}
