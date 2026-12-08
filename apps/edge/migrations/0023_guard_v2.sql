-- Guard v2 (2026-12-08) — identity that cannot be reset + 20-point economy + path lock.
-- Turso primary; D1 copy for backup parity.
-- guard_identities: one row per fingerprint ('fp:<hash>') AND per IP ('ip:<hash>').
--   State is written to BOTH rows on every event and read as the UNION (max) of
--   all rows linked through identity_links — so a new fingerprint from the same
--   IP inherits the IP's points/path/ban, and the same device from a new IP
--   carries its fingerprint's state with it. Points are a persistent balance
--   (never self-destructing), expiring only after 7 days of inactivity.
-- identity_links: (fingerprint, IP) pairs seen together — the union-find edges.
-- points_ledger: append-only audit of every earn/deduct/grant/expiry (never deleted).
CREATE TABLE IF NOT EXISTS guard_identities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  points_updated_at INTEGER NOT NULL DEFAULT 0,
  path TEXT,
  path_locked_at INTEGER,
  path_expires_at INTEGER,
  path_grace_until INTEGER,
  path_used INTEGER NOT NULL DEFAULT 0,
  msgs_day TEXT,
  msgs_count INTEGER NOT NULL DEFAULT 0,
  banned_until INTEGER NOT NULL DEFAULT 0,
  ban_level INTEGER NOT NULL DEFAULT 0,
  violations INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS identity_links (
  fp_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (fp_hash, ip_hash)
);
CREATE INDEX IF NOT EXISTS identity_links_ip ON identity_links (ip_hash, last_seen);
CREATE TABLE IF NOT EXISTS points_ledger (
  id TEXT PRIMARY KEY,
  fp_hash TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  balance_after INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS points_ledger_fp ON points_ledger (fp_hash, created_at);
CREATE INDEX IF NOT EXISTS points_ledger_ip ON points_ledger (ip_hash, created_at);
