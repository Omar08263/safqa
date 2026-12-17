import { describe, expect, it } from 'vitest';
import { applyShardUnion, SHARD_SNAPSHOT } from './shard-union';

describe('store counts = D1 ∪ merged shard products, deduplicated', () => {
  const meta = {
    products: 27307,
    stores: [
      { slug: 'kimo', products: 6600 },
      { slug: 'noon', products: 1 },
      { slug: 'amazon-eg', products: 1 },
      { slug: 'azzam', products: 0 },
      { slug: 'wayup', products: 382 },
    ],
  };
  it('adds shard products minus the measured overlap', () => {
    const out = applyShardUnion(meta);
    const by = Object.fromEntries(out.stores.map((s) => [s.slug, s.products]));
    expect(by.kimo).toBe(6600);
    expect(by.noon).toBe(1 + 28120);
    expect(by['amazon-eg']).toBe(1 + 20492);
    expect(by.azzam).toBe(5974);
    expect(by.wayup).toBe(382 + 4353 - 353);
    expect(out.products).toBe(27307 + SHARD_SNAPSHOT.products - 353);
  });
  it('never subtracts more overlap than D1 holds', () => {
    const out = applyShardUnion({
      products: 10,
      stores: [{ slug: 'wayup', products: 0 }],
    });
    expect(out.stores[0].products).toBe(4353);
    expect(applyShardUnion({ products: 0, stores: [] }).products).toBe(0);
  });
});
