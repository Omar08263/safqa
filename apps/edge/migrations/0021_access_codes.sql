-- Temporary access codes (2026-12-08) — Turso `access_codes` is the primary store.
-- D1 copy for backup parity only; the Edge never reads D1 for this table (Turso-only mode).
-- No separate index on code_hash: the UNIQUE constraint creates one already.
-- No index on expires_at: no query filters by it and there is no purge job yet.
CREATE TABLE IF NOT EXISTS access_codes (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  src TEXT NOT NULL DEFAULT 'admin',
  expires_at INTEGER NOT NULL,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  last_used_at INTEGER
);
