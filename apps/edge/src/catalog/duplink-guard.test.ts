// Duplicate-link guard, round 2 (2026-12-06): regression tests for the three holes the
// 2026-12-06 03:29 EET decisive measurement exposed (5 duplicate URLs after heavy
// post-reset writes, fix round 1 live since 2026-12-05 08:17Z):
//  1. upsertOffer's owner check ran only when no title-derived product was found (`!r`)
//     — an existing twin product appended URLs owned by another product.
//  2. writeCatalogState's offers materialization INSERT had no ownership guard.
//  3. upsertOffer's create-path INSERT had no ownership guard (race window).
// Behavioral proof runs the exact production SQL against in-memory SQLite (node:sqlite).
import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { OFFER_CREATE_SQL, OFFER_MATERIALIZE_SQL, ownerMergeTarget } from './api';

describe('ownerMergeTarget (upsertOffer owner-merge decision)', () => {
  it('existing twin product without the URL merges into the owner (2026-12-06 hole)', () => {
    expect(ownerMergeTarget(false, 'p-owner', 'p-twin')).toBe('p-owner');
  });
  it('no product found merges into the owner (round-1 behavior kept)', () => {
    expect(ownerMergeTarget(false, 'p-owner', 'p-new')).toBe('p-owner');
  });
  it('product already carrying the URL keeps the normal refresh path', () => {
    expect(ownerMergeTarget(true, 'p-owner', 'p-twin')).toBeNull();
    expect(ownerMergeTarget(true, null, 'p-twin')).toBeNull();
  });
  it('no owner or self-owner keeps the resolved product', () => {
    expect(ownerMergeTarget(false, null, 'p-twin')).toBeNull();
    expect(ownerMergeTarget(false, 'p-twin', 'p-twin')).toBeNull();
  });
});

describe('guarded offers SQL (writeCatalogState materialization + create path)', () => {
  it('both statements carry the NOT EXISTS ownership guard on idx_offers_url', () => {
    for (const sql of [OFFER_MATERIALIZE_SQL, OFFER_CREATE_SQL]) {
      expect(sql).toContain('WHERE NOT EXISTS (SELECT 1 FROM offers WHERE url=? AND product_id<>?)');
      expect(sql.startsWith('INSERT INTO offers (product_id,store,url,price,list_price,in_stock,updated_at,hist) SELECT ')).toBe(true);
    }
    expect(OFFER_MATERIALIZE_SQL).toContain('ON CONFLICT(product_id,url) DO UPDATE');
    expect(OFFER_CREATE_SQL).toContain('ON CONFLICT(product_id,url) DO NOTHING');
  });

  function freshDb() {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE offers (product_id TEXT NOT NULL, store TEXT NOT NULL, url TEXT NOT NULL, price REAL NOT NULL, list_price REAL, in_stock INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, hist TEXT, PRIMARY KEY (product_id, url)) WITHOUT ROWID;
             CREATE INDEX idx_offers_url ON offers(url);`);
    return db;
  }
  const U = 'https://activ.eg/products/shoe-black-8';
  const V = 'https://activ.eg/products/shoe-grey-2';
  const now = '2026-12-06T00:50:00.000Z';

  it('materialization refuses a URL owned by another product, still refreshes own offers', () => {
    const db = freshDb();
    db.prepare('INSERT INTO offers (product_id,store,url,price,list_price,in_stock,updated_at,hist) VALUES (?,?,?,?,?,?,?,?)')
      .run('p-owner', 'activ', U, 1100, null, 1, now, '[]');
    // Twin product tries to materialize the owned URL (the 2026-12-06 activ pattern).
    const blocked = db.prepare(OFFER_MATERIALIZE_SQL).run('p-twin', 'activ', U, 1100, null, 1, now, '[]', U, 'p-twin');
    expect(blocked.changes).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM offers WHERE url=?').get(U)).toMatchObject({ n: 1 });
    // The owner refreshing its own offer still updates in place.
    const refreshed = db.prepare(OFFER_MATERIALIZE_SQL).run('p-owner', 'activ', U, 990, null, 1, now, '[]', U, 'p-owner');
    expect(refreshed.changes).toBe(1);
    expect(db.prepare('SELECT price FROM offers WHERE product_id=? AND url=?').get('p-owner', U)).toMatchObject({ price: 990 });
  });

  it('create path refuses a URL owned by another product, accepts a fresh URL', () => {
    const db = freshDb();
    db.prepare('INSERT INTO offers (product_id,store,url,price,list_price,in_stock,updated_at,hist) VALUES (?,?,?,?,?,?,?,?)')
      .run('p-owner', 'compumarts', U, 3959, null, 1, now, '[]');
    const blocked = db.prepare(OFFER_CREATE_SQL).run('p-twin', 'compumarts', U, 3959, null, 1, now, '[]', U, 'p-twin');
    expect(blocked.changes).toBe(0);
    const fresh = db.prepare(OFFER_CREATE_SQL).run('p-twin', 'compumarts', V, 3959, null, 1, now, '[]', V, 'p-twin');
    expect(fresh.changes).toBe(1);
  });

  it('race: two writers that both read "no owner" cannot both win the same URL', () => {
    const db = freshDb();
    // Both writers resolved different title-derived ids for the same fresh URL and both
    // passed their owner SELECT before either wrote (2026-12-05 compumarts pattern).
    const first = db.prepare(OFFER_CREATE_SQL).run('p-a', 'compumarts', U, 3959, null, 1, now, '[]', U, 'p-a');
    const second = db.prepare(OFFER_CREATE_SQL).run('p-b', 'compumarts', U, 3959, null, 1, now, '[]', U, 'p-b');
    expect(first.changes).toBe(1);
    expect(second.changes).toBe(0);
    expect(db.prepare('SELECT COUNT(DISTINCT product_id) AS n FROM offers WHERE url=?').get(U)).toMatchObject({ n: 1 });
  });
});
