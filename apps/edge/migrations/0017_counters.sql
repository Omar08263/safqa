-- Summary counters for meta() (2026-12-03, D1 read-quota fix).
-- Replaces the per-recompute full-catalog scans in meta() (COUNT(*)+SUM(n_offers),
-- GROUP BY store, GROUP BY category ≈ 38k row-reads per recompute, measured
-- 2026-12-03 via d1QueriesAdaptiveGroups) with ~40 counter rows updated by delta
-- on catalog writes (catalog/counters.ts) and reconciled hourly from one scan.
-- Empty table: creation costs 0 row-writes. Seeding happens from code
-- (Turso bootstrap via ops/counters/seed-from-turso.py, or exact D1 self-seed
-- in meta()/reconcileCounters). Safe to re-run (IF NOT EXISTS).
-- Apply AFTER the daily read quota resets (00:00 UTC = 02:00 Cairo): while the
-- quota is exhausted every table query errors, including this CREATE.

CREATE TABLE IF NOT EXISTS catalog_counters (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
