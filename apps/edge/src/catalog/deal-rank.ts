// «أحسن الصفقات» ranking (2026-12-09, Omar: the best deals must be real, the most prominent and the fastest
// thing on the site). Pure, no I/O: home-deals.ts feeds it candidates from the snapshot build.
//
// Evidence ladder (strongest first) — a deal is ranked by what we OBSERVED, not by what the store claims:
//   1. drop    — we saw the price fall (drops table / catalog drop_pct), and the fall IS the current best
//                price (same store, new price within 2% of today's price). Ideas from changedetection.io
//                (Apache-2.0) price-watch semantics and Keepa-style "drop vs own history".
//   2. median  — today's price is below the product's own 30-day median (med30) by ≥5%.
//   3. claimed — only the store's "was" price says it's a deal: shown last, at half weight, labelled as such.
// Sanity (fake-discount / bad-data guards, in the spirit of price-parser + Great Expectations-style checks):
//   - placeholder prices (≥ 1,000,000 EGP, e.g. med30 1,010,000 for a 1,010 EGP RAM stick — ops finding
//     2026-12-09) and any observed gap > 80% are treated as polluted evidence and IGNORED (never headlined).
//   - claimed discount > 80% (list ≥ 5× price) without observed evidence = inflated "was" → claim ignored.
//   - stale: no re-read in 72 h → excluded (hard gate; ops found «hot» offers unread for 120 h);
//     24–48 h ×0.85, 48–72 h ×0.6 (always-live rule).
//   - one product per id, ≤3 per store (diversity), real titles only.
import type { HomeCard } from './home-deals';

export type Proof = 'drop' | 'median' | 'claimed';
export interface DropRow { store: string; old: number; new: number; pct: number; at: string }
export interface Ranked { score: number; proof: Proof; proofPct: number; was: number | null; seenAt: string | null; ageH: number }
export interface TopDeal {
  id: string; t: string; tAr: string; img: string | null; p: number; was: number | null;
  proof: Proof; pct: number; stores: number; store: { slug: string; nameAr: string; nameEn: string };
  score: number; seenAt: string | null; cat: string;
}

const MIN_PRICE = 20;
const MAX_PRICE = 1_000_000;
const MAX_REAL_PCT = 80;
export const STALE_H = 72;
const PLACEHOLDER = 1_000_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : Number.NaN);

export function realTitle(card: HomeCard): boolean {
  const s = String(card.titleAr || card.titleEn || '').trim();
  if (s.length < 10 || s.split(/\s+/).length < 2) return false;
  const b = String(card.brand ?? '').trim().toLowerCase();
  return !(b && s.toLowerCase() === b);
}

/** Score one card. Null = not a deal we can stand behind right now. */
export function rankDeal(card: HomeCard, drop: DropRow | undefined, now = Date.now()): Ranked | null {
  const o = card.bestOffer;
  if (!o?.inStock || !o.store) return null;
  const price = Number(o.priceEgp);
  if (!Number.isFinite(price) || price < MIN_PRICE || price >= MAX_PRICE) return null;
  if (!realTitle(card)) return null;
  const x = card.v5;
  // A drop counts only when it describes TODAY's best price (same store, same price ±2%).
  const dropMatches = drop && drop.store === o.store.slug && Math.abs(Number(drop.new) - price) / price <= 0.02;
  const seenCandidates = [ms(o.lastSeenAt), ms(x?.checkedAt), dropMatches ? ms(drop!.at) : Number.NaN].filter(Number.isFinite);
  const seen = seenCandidates.length ? Math.max(...seenCandidates) : Number.NaN;
  if (!Number.isFinite(seen)) return null;
  const ageH = (now - seen) / 3_600_000;
  if (ageH > STALE_H) return null;
  const fresh = ageH <= 24 ? 1 : ageH <= 48 ? 0.85 : 0.6;

  let dropPct = 0; let was: number | null = null;
  if (dropMatches && drop!.pct > 0 && Number(drop!.old) < PLACEHOLDER) { dropPct = Number(drop!.pct); was = Number(drop!.old); }
  else if (x?.dropPct && x.dropPct > 0 && x.dropAt && now - ms(x.dropAt) < 7 * 86_400_000) { dropPct = Number(x.dropPct); was = Math.round(price / (1 - dropPct / 100)); }
  if (dropPct > MAX_REAL_PCT) { dropPct = 0; was = null; } // polluted evidence (placeholder/variant/parse error) — ignore it
  const med = Number(x?.med30 ?? 0);
  let belowMed = med > price * 1.03 && med < PLACEHOLDER ? ((med - price) / med) * 100 : 0;
  if (belowMed > MAX_REAL_PCT) belowMed = 0;
  const list = Number(o.listPriceEgp ?? 0) < PLACEHOLDER ? Number(o.listPriceEgp ?? 0) : 0;
  let claimed = list > price ? ((list - price) / list) * 100 : 0;
  const observed = dropPct >= 5 || belowMed >= 5;
  if (claimed > MAX_REAL_PCT && !observed) claimed = 0; // inflated «was» price
  if (!observed && claimed < 10) return null;

  const D = Math.min(dropPct, 60) / 60;
  const M = Math.min(belowMed, 50) / 50;
  const C = (Math.min(claimed, 60) / 60) * (observed ? 1 : 0.5);
  const X = (card.offerCount ?? 1) >= 2 ? 1 : 0;
  const score = Math.round((0.55 * D + 0.25 * M + 0.12 * C + 0.08 * X) * fresh * 1000) / 10;
  const proof: Proof = dropPct >= 5 ? 'drop' : belowMed >= 5 ? 'median' : 'claimed';
  const proofPct = round1(proof === 'drop' ? dropPct : proof === 'median' ? belowMed : claimed);
  if (proof === 'median') was = Math.round(med);
  if (proof === 'claimed') was = list;
  return { score, proof, proofPct, was, seenAt: new Date(seen).toISOString(), ageH: round1(ageH) };
}

const PROOF_RANK: Record<Proof, number> = { drop: 2, median: 1, claimed: 0 };

/** Rank all candidates: observed evidence first, then score; ≤perStore per store; n results. */
export function rankTop(cards: HomeCard[], drops: Map<string, DropRow>, n = 12, perStore = 3, now = Date.now()): TopDeal[] {
  const seen = new Set<string>();
  const scored: { c: HomeCard; r: Ranked }[] = [];
  for (const c of cards) {
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    const r = rankDeal(c, drops.get(c.id), now);
    if (r) scored.push({ c, r });
  }
  scored.sort((a, b) => (PROOF_RANK[b.r.proof] > 0 ? 1 : 0) - (PROOF_RANK[a.r.proof] > 0 ? 1 : 0) || b.r.score - a.r.score);
  const per = new Map<string, number>();
  const out: TopDeal[] = [];
  for (const { c, r } of scored) {
    const s = c.bestOffer.store.slug;
    if ((per.get(s) ?? 0) >= perStore) continue;
    per.set(s, (per.get(s) ?? 0) + 1);
    out.push({
      id: c.id, t: String(c.titleEn || c.titleAr).slice(0, 120), tAr: String(c.titleAr || c.titleEn).slice(0, 120), img: c.image ?? null,
      p: c.bestOffer.priceEgp, was: r.was, proof: r.proof, pct: r.proofPct, stores: c.offerCount ?? 1,
      store: { slug: s, nameAr: c.bestOffer.store.nameAr, nameEn: c.bestOffer.store.nameEn }, score: r.score, seenAt: r.seenAt, cat: c.category?.slug ?? 'other',
    });
    if (out.length >= n) break;
  }
  return out;
}
