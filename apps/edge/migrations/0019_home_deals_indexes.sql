-- Homepage real-deals snapshot indexes (2026-12-06).
-- Applied LIVE on Turso om4r (safqa-catalog) on 2026-12-06 via the platform API
-- (one-time write cost ~85k rows). This file is the durable record + the D1
-- equivalents for rollback parity. Re-apply on any future Turso account migration
-- (om5r standby) before flipping traffic.
--
-- Turso (split products/offers tables):
--   CREATE INDEX IF NOT EXISTS idx_products_first_seen ON products(first_seen DESC);
--   CREATE INDEX IF NOT EXISTS idx_offers_disc ON offers(((list_price - price) * 1.0 / list_price) DESC)
--     WHERE list_price > price AND in_stock = 1;
--
-- D1 (single catalog table) equivalents:
CREATE INDEX IF NOT EXISTS catalog_first_seen ON catalog (first_seen DESC);
CREATE INDEX IF NOT EXISTS catalog_disc ON catalog (((list_price - price) * 1.0 / list_price) DESC)
  WHERE list_price > price AND in_stock = 1;
