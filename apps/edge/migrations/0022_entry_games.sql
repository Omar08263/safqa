-- Entry games + abuse engine (2026-12-08) — Turso primary; D1 copy for backup parity.
-- game_challenges: server-side challenge state (riddle issue time, price answers).
-- abuse_flags: one row per fingerprint (escalating levels 1-4 + notebook number).
-- abuse_events: every violation + every demon appearance (kind='demon').
-- appeals: «أنا مش روبوت» — raised for Omar's review.
CREATE TABLE IF NOT EXISTS game_challenges (
  id TEXT PRIMARY KEY,
  fp_hash TEXT NOT NULL,
  game TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS game_challenges_fp ON game_challenges (fp_hash, created_at);
CREATE TABLE IF NOT EXISTS abuse_flags (
  fp_hash TEXT PRIMARY KEY,
  ip_hash TEXT NOT NULL DEFAULT '',
  level INTEGER NOT NULL DEFAULT 0,
  violations INTEGER NOT NULL DEFAULT 0,
  seq_no INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  banned_until INTEGER NOT NULL DEFAULT 0,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  appeal_status TEXT NOT NULL DEFAULT '',
  fake_win INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS abuse_events (
  id TEXT PRIMARY KEY,
  fp_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS abuse_events_fp ON abuse_events (fp_hash, created_at);
CREATE TABLE IF NOT EXISTS appeals (
  id TEXT PRIMARY KEY,
  fp_hash TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS appeals_status ON appeals (status, created_at);
