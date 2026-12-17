/**
 * Store counts = D1 catalog ∪ shard products that search still merges, deduplicated by product id
 * (2026-12-17, 3D increment 4). Search and page-0 store browse still merge the sutoor shard
 * (noon / amazon-eg / azzam / wayup), so a D1-only count (noon 1, amazon-eg 1, azzam 0) under-reports
 * what users can actually find. The union is computed from two cheap sources:
 *   - D1: the summary counters meta() already reads (no scan);
 *   - shard: a PRECOMPUTED snapshot of the shard's own meta counts + the measured id overlap,
 *     compiled into the worker (0 extra D1 reads/writes, 0 shard calls per request).
 * Overlap measurement (offline, 2026-12-17): every D1 product of a shard store was compared with its
 * merged product view (the product endpoint unions the shard row when the same id exists there).
 * wayup: 353 of 382 D1 products carry shard offers/history; 29 are D1-only. noon (1) and
 * amazon-eg (1) D1 products showed no shard merge; azzam has no D1 products. Sampled merged
 * search results agreed: of 1,742 noon / 1,724 amazon-eg / 565 azzam ids only the 1 D1 noon row was in D1.
 * Refresh SHARD_SNAPSHOT when the shard catalogue changes materially.
 */
export const SHARD_SNAPSHOT = {
  at: '2026-12-17T11:42:37.931Z',
  products: 58939,
  stores: {
    'amazon-eg': 20492,
    azzam: 5974,
    noon: 28120,
    wayup: 4353,
  } as Record<string, number>,
  /** D1 products (by primary store) whose id also exists in the shard. */
  overlapStores: { 'amazon-eg': 0, azzam: 0, noon: 0, wayup: 353 } as Record<
    string,
    number
  >,
  /** D1 products (any primary store) whose id also exists in the shard. */
  overlapProducts: 353,
};

type StoreLike = { slug?: string; products?: number };
type MetaLike = { products?: number; stores?: StoreLike[] };

/** |D1 ∪ shard| per store and overall. Pure; never returns less than the D1 count. */
export function applyShardUnion<T extends MetaLike>(m: T): T {
  const stores = Array.isArray(m.stores)
    ? m.stores.map((s) => {
        const slug = String(s.slug ?? '');
        const shard = SHARD_SNAPSHOT.stores[slug];
        if (!shard) return s;
        const d1 = Number(s.products) || 0;
        const overlap = Math.min(d1, SHARD_SNAPSHOT.overlapStores[slug] ?? 0);
        return { ...s, products: d1 + shard - overlap };
      })
    : m.stores;
  const d1p = Number(m.products) || 0;
  const products =
    d1p > 0
      ? d1p +
        SHARD_SNAPSHOT.products -
        Math.min(d1p, SHARD_SNAPSHOT.overlapProducts)
      : d1p;
  return { ...m, products, ...(stores ? { stores } : {}) };
}
