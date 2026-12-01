-- «نشرة صفقة» / «جديد صفقة»: Hub-authored bulletin entries. Additive only.
-- The public feed never reads this table: it is served from the KV doc `news:feed` (rebuilt on publish) merged with
-- the compiled-in seed (packages/shared/src/news-seed.json). A row with the same id as a seed entry overrides it.
CREATE TABLE IF NOT EXISTS news_entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'announcement',      -- feature | update | announcement | deal | store
  aud TEXT NOT NULL DEFAULT 'users',              -- all | users | hub
  badge TEXT NOT NULL DEFAULT 'جديد',             -- جديد | حصري | تحديث
  status TEXT NOT NULL DEFAULT 'draft',           -- draft | published | archived
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  bullets TEXT NOT NULL DEFAULT '[]',
  image TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '#E8B04A',
  cta TEXT NOT NULL DEFAULT '{}',
  feature TEXT NOT NULL DEFAULT '',               -- badge key: the badge hides once the user opened this feature
  surfaces TEXT NOT NULL DEFAULT '["web","app"]', -- where the feature exists: web | app | hub
  story INTEGER NOT NULL DEFAULT 0,               -- shown in the «اعرف الجديد» walkthrough
  pinned INTEGER NOT NULL DEFAULT 0,
  store TEXT NOT NULL DEFAULT '',                 -- kind=store: store slug that gets the «جديد» badge on /stores
  product_id TEXT NOT NULL DEFAULT '',            -- kind=deal: optional product highlighted
  at TEXT NOT NULL,                               -- publish date shown on the card
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS news_entries_status ON news_entries(status, at);
