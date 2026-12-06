-- Read-economy indexes (2026-12-06, Turso rows_read burn fix).
-- Applied LIVE on Turso om4r (safqa-catalog) on 2026-12-06 via the platform API
-- (one-time write cost ~165k rows). This file is the durable record + the D1
-- equivalents for rollback parity. Re-apply on any future Turso account migration
-- (om5r standby) before flipping traffic.
--
-- Why: catalog VIEW queries with brand / category+heat / list_price filters billed
-- ~4 rows_read per catalog product (per-row VIEW subqueries). The split-table card
-- pools (catalog/shard.ts buildTursoCardsSql) ride these indexes instead:
--   CREATE INDEX IF NOT EXISTS idx_products_cat_heat ON products(category, heat DESC);
--   CREATE INDEX IF NOT EXISTS idx_products_brand_heat ON products(brand, heat DESC);
--   CREATE INDEX IF NOT EXISTS idx_products_cat_brand_heat ON products(category, brand, heat DESC);
--
-- D1 (single catalog table) equivalents:
CREATE INDEX IF NOT EXISTS catalog_cat_heat ON catalog (category, heat DESC);
CREATE INDEX IF NOT EXISTS catalog_brand_heat ON catalog (brand, heat DESC);
CREATE INDEX IF NOT EXISTS catalog_cat_brand_heat ON catalog (category, brand, heat DESC);
