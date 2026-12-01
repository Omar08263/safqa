-- 30-features wave 1 (follows, store ratings, weekly leaderboard). NEW tables + additive indexes only.
-- Apply after the daily D1 quota resets (00:00 UTC = 02:00 Cairo). Safe to re-run.

-- #27 followers on public profiles, #28 follow a store or brand. One row per (follower, target).
CREATE TABLE IF NOT EXISTS follows (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,            -- 'user' | 'store' | 'brand'
  target TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, target)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS follows_target ON follows (kind, target);

-- #14 store ratings from real signed-in users (1 rating per user per store, editable).
CREATE TABLE IF NOT EXISTS store_ratings (
  store TEXT NOT NULL,
  user_id TEXT NOT NULL,
  delivery INTEGER NOT NULL,     -- 1..5 delivery speed
  returns INTEGER NOT NULL,      -- 1..5 returns / refunds
  service INTEGER NOT NULL,      -- 1..5 customer service
  text TEXT,
  status TEXT NOT NULL DEFAULT 'visible',
  at TEXT NOT NULL,
  PRIMARY KEY (store, user_id)
) WITHOUT ROWID;

-- #7 weekly leaderboard reads only the last 7 days of xp_log through this index (cached 1h in KV).
CREATE INDEX IF NOT EXISTS xp_log_at ON xp_log (at);
