// ⚡ «عروض لايف» — live deal pipeline, edge side (2026-12-09, Omar t242u: a tool that pulls deals by itself and
// shows them on the site instantly with a «جديد» badge).
//
// Stage map (the hunter does 1–3, apps/edge does 4–6):
//   1 discover  — hunter/safqa/src/live.ts: Shopify sitemap <lastmod> deltas, WooCommerce Store API
//                 orderby=modified, sitemap lastmod for JSON-LD stores; conditional GET (ETag/If-Modified-Since).
//   2 fetch     — SafqaBot UA, robots.txt, ≥2.5 s per host, stop on 401/403/429/503.
//   3 extract   — store JSON / JSON-LD / OG → zod check → price-sanity.
//   4 detect    — HERE (classifyLive): a real observed drop vs. stored history, below the 30-day median,
//                 or a new low — never the store's «was» price alone. Scored like deal-rank.ts.
//   5 publish   — saveOffers()/the hunter push note candidates into a per-invocation buffer; ONE Durable
//                 Object RPC per request/cron flushes them (free-plan subrequest budget), the DO fans them out
//                 to every open WebSocket (hibernation API — idle sockets cost nothing).
//   6 display   — apps/web/src/features/live-deals (live row, «جديد» badge, «جديد بس» filter, opt-in notify).
//
// Pure functions first (tested in deals.test.ts); I/O at the bottom.
import { PLACEHOLDER_EGP, plausibleDrop } from '../catalog/price-sanity';
import type { Env } from '../util';

export type LiveProof = 'drop' | 'median' | 'low';
export interface LiveDeal {
  /** Dedupe key: product id when known, else the canonical store URL. */
  key: string;
  id: string | null; url: string; store: string; storeAr: string;
  t: string; img: string | null; cat: string | null;
  p: number; was: number; pct: number; proof: LiveProof; score: number;
  /** When the drop was detected (edge saveOffers or the hunter), ISO. */
  detectedAt: string;
  /** Who saw it: 'edge' (authoritative history) or 'hunter' (hunter's own observed history). */
  via: 'edge' | 'hunter';
  /** Set by the Durable Object. */
  seq?: number; publishedAt?: string;
  /** Early-live head start: when the deal becomes visible to everyone (absent = immediately). */
  publicAt?: string;
}

export interface LiveInput {
  id: string | null; url: string; store: string; storeAr?: string; title: string; image?: string | null; cat?: string | null;
  price: number; prev?: number | null; med30?: number | null; low?: number | null; points?: number; inStock?: boolean;
  via: 'edge' | 'hunter'; at?: string;
}

export const MIN_DROP_PCT = 5;
export const MIN_MEDIAN_PCT = 8;
export const MIN_LOW_PCT = 3;
export const MAX_REAL_PCT = 80;
export const NEW_BADGE_H = 6;
const r1 = (n: number) => Math.round(n * 10) / 10;

function realTitle(s: string): boolean {
  const t = s.trim();
  return t.length >= 10 && t.split(/\s+/).length >= 2;
}

/** Decide whether one observed price is a live deal we can stand behind. Null = not a deal. */
export function classifyLive(x: LiveInput): LiveDeal | null {
  const p = Number(x.price);
  if (!Number.isFinite(p) || p < 20 || p >= PLACEHOLDER_EGP) return null;
  if (x.inStock === false || !realTitle(String(x.title ?? ''))) return null;
  const prev = Number(x.prev ?? 0), med = Number(x.med30 ?? 0), low = Number(x.low ?? 0);
  let proof: LiveProof | null = null; let was = 0; let pct = 0;
  // 1. Real drop we observed against the previous stored price (same sanity as saveOffers drops).
  if (prev > p && prev < PLACEHOLDER_EGP && plausibleDrop(prev, p)) {
    const d = ((prev - p) / prev) * 100;
    if (d >= MIN_DROP_PCT && d <= MAX_REAL_PCT) { proof = 'drop'; was = prev; pct = d; }
  }
  // 2. Below its own 30-day median.
  if (!proof && med > p && med < PLACEHOLDER_EGP) {
    const d = ((med - p) / med) * 100;
    if (d >= MIN_MEDIAN_PCT && d <= MAX_REAL_PCT && plausibleDrop(med, p)) { proof = 'median'; was = med; pct = d; }
  }
  // 3. New all-time low (needs real history: ≥3 observations).
  if (!proof && low > p && low < PLACEHOLDER_EGP && (x.points ?? 0) >= 3) {
    const d = ((low - p) / low) * 100;
    if (d >= MIN_LOW_PCT && d <= MAX_REAL_PCT && plausibleDrop(low, p)) { proof = 'low'; was = low; pct = d; }
  }
  if (!proof) return null;
  // Score: same spirit as deal-rank.ts (observed evidence first, capped so a giant % never dominates).
  const base = proof === 'drop' ? 0.55 * Math.min(pct, 60) / 60 + 0.25 : proof === 'median' ? 0.25 * Math.min(pct, 50) / 50 + 0.15 : 0.3 * Math.min(pct, 40) / 40 + 0.15;
  const score = Math.round(base * 1000) / 10;
  let url = String(x.url ?? '').slice(0, 600);
  try { const u = new URL(url); if (u.protocol !== 'https:' && u.protocol !== 'http:') return null; url = u.href; } catch { return null; }
  return {
    key: x.id || url, id: x.id || null, url, store: String(x.store).slice(0, 40), storeAr: String(x.storeAr ?? x.store).slice(0, 60),
    t: String(x.title).trim().slice(0, 160), img: x.image ? String(x.image).slice(0, 400) : null, cat: x.cat ?? null,
    p: Math.round(p * 100) / 100, was: Math.round(was), pct: r1(pct), proof, score,
    detectedAt: x.at ?? new Date().toISOString(), via: x.via,
  };
}

/** Is a published deal still «جديد»? */
export const isNew = (d: Pick<LiveDeal, 'publishedAt' | 'detectedAt'>, now = Date.now(), hours = NEW_BADGE_H) =>
  now - Date.parse(d.publishedAt ?? d.detectedAt) < hours * 3_600_000;

// ---------------- per-invocation buffer ----------------
// saveOffers() runs deep inside many jobs (hunter batch, feed poller, recrawl, refresh-on-view). It only
// NOTES a candidate here (no I/O); whoever owns the invocation calls flushLive() once at the end.
let pending: LiveDeal[] = [];
export function noteLive(x: LiveInput): LiveDeal | null {
  const d = classifyLive(x);
  if (d && pending.length < 60 && !pending.some((p) => p.key === d.key && p.p <= d.p)) { pending = pending.filter((p) => p.key !== d.key); pending.push(d); }
  return d;
}
export const pendingLive = () => pending.length;
export function takeLive(): LiveDeal[] { const out = pending; pending = []; return out; }

type LiveNs = DurableObjectNamespace & { get(id: DurableObjectId): DurableObjectStub & { publish(d: LiveDeal[]): Promise<{ added: number; seq: number; sockets: number }>; list(since: number): Promise<{ seq: number; deals: LiveDeal[]; sockets: number; stats: Record<string, number> }> } };
export const liveNs = (env: Env) => (env as unknown as { LIVE_DO?: LiveNs }).LIVE_DO ?? null;
export const liveStub = (env: Env) => { const ns = liveNs(env); return ns ? ns.get(ns.idFromName('live-deals')) : null; };

/** One DO RPC for everything this invocation noted. Never throws. */
export async function flushLive(env: Env): Promise<{ added: number; seq: number } | null> {
  if (!pending.length) return null;
  const batch = takeLive();
  const s = liveStub(env);
  if (!s) return null;
  try { return await s.publish(batch); } catch (e) { console.log('live flush', String(e).slice(0, 160)); return null; }
}

export const LIVE_KV_KEY = 'live-deals';
