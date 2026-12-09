// Price-history sanity (2026-12-09, ops finding: 30-day medians polluted by placeholder prices of
// 1,000,000+ — e.g. «RAM LAP SAMSUNG 16G» at 1,010 EGP with med30 1,010,000). Stores park unavailable
// items at sentinel prices, and a mis-scaled parse (×1000) looks the same. Pure helpers, used before any
// median/low is computed and before a drop is recorded. Idea: robust statistics as in price-parser /
// Great Expectations range expectations — reject impossible values instead of averaging them in.
export const PLACEHOLDER_EGP = 1_000_000;
/** Max ratio between a history point and today's price before the point is treated as a sentinel/mis-scale. */
export const MAX_RATIO = 20;

/** Sentinel-looking prices: ≥ 1,000,000, or runs like 99999 / 111111 / 123456789. */
export function isPlaceholderPrice(v: number): boolean {
  if (!Number.isFinite(v) || v <= 0) return true;
  if (v >= PLACEHOLDER_EGP) return true;
  const s = String(Math.round(v));
  return (s.length >= 5 && /^(\d)\1+$/.test(s)) || (s.length >= 6 && '1234567890'.startsWith(s));
}

/** Keep only plausible history points relative to today's price (drops sentinels and ×20 outliers). */
export function cleanPoints(points: number[], ref: number): number[] {
  if (!(ref > 0)) return points.filter((v) => !isPlaceholderPrice(v));
  return points.filter((v) => !isPlaceholderPrice(v) && v <= ref * MAX_RATIO && v >= ref / MAX_RATIO);
}

/** A drop from `prev` to `next` is recordable only when both ends are plausible prices. */
export function plausibleDrop(prev: number, next: number): boolean {
  return !isPlaceholderPrice(prev) && !isPlaceholderPrice(next) && prev <= next * MAX_RATIO;
}
