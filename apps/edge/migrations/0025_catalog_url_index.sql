-- 2026-12-17 read-budget incident: `SELECT id FROM catalog WHERE url=? LIMIT 1` (urlOwner, D1 mode) had no index
-- on catalog.url, so each lookup scanned the whole catalog (~22.7k rows). The 12:41 live-hunter push made 95 such
-- lookups at 12:43 Cairo = 2,160,804 rows read in one minute (67% of the 3.5M daily strict cap).
CREATE INDEX IF NOT EXISTS catalog_url ON catalog (url);
