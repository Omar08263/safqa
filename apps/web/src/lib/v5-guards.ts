// Pure guards for v5 catalog payloads (2026-12-07, whole-site sweep after the /status crash).
// The v5 client returns raw JSON with no validation, while the shared schema says
// `bestOffer` is nullable and the server really returns `bestOffer: null` for a
// product with no offers — one such card crashed whole pages (`V5DealCard`
// did `product.bestOffer!` then `offer.store.nameAr`).
// Rule: a card/product without a usable bestOffer never renders as a deal — the
// card returns null, the product page shows a "no live prices" state.
import type { V5Card, V5Product } from './v5';

/** A card is renderable as a deal only with a real best offer (numeric price + store). */
export const hasBestOffer = (p: V5Card | null | undefined): boolean =>
  !!p?.bestOffer && typeof p.bestOffer.priceEgp === 'number' && Number.isFinite(p.bestOffer.priceEgp) && !!p.bestOffer.store;

/** Normalize a product payload: every array the page maps over always exists,
 * votes always have numbers, prediction stays nullable (the page guards it). */
export function normalizeV5Product(p: V5Product): V5Product {
  const votes = p.votes && typeof p.votes.hot === 'number' && typeof p.votes.cold === 'number' ? p.votes : { hot: 0, cold: 0 };
  return {
    ...p,
    offers: Array.isArray(p.offers) ? p.offers : [],
    history: Array.isArray(p.history) ? p.history : [],
    series: Array.isArray(p.series) ? p.series : [],
    similar: Array.isArray(p.similar) ? p.similar.filter((s) => s && typeof s.id === 'string') : [],
    votes,
    prediction: p.prediction ?? null,
  };
}
