-- Verified badges + moderated uploads + upload strikes (additive only).
CREATE TABLE IF NOT EXISTS verification (
  user_id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,                 -- user (blue) | store (gold) | official (grey)
  status TEXT NOT NULL,               -- active | revoked
  source TEXT NOT NULL,               -- auto | owner
  score REAL NOT NULL DEFAULT 0,
  criteria TEXT NOT NULL DEFAULT '{}',
  domain TEXT,
  theme TEXT,
  granted_at TEXT,
  revoked_at TEXT,
  revoke_reason TEXT,
  appeal_text TEXT,
  appeal_status TEXT,                 -- pending | accepted | rejected
  appeal_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS verification_status ON verification(status, tier);
CREATE INDEX IF NOT EXISTS verification_appeal ON verification(appeal_status);

CREATE TABLE IF NOT EXISTS store_claims (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  token TEXT NOT NULL,
  status TEXT NOT NULL,               -- pending | verified | failed
  method TEXT,
  checked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS store_claims_user ON store_claims(user_id, created_at);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- deal | receipt | post
  text TEXT NOT NULL,
  title TEXT,
  price REAL,
  store TEXT,
  url TEXT,
  product_id TEXT,
  media TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,               -- published | held | rejected
  reason TEXT,
  steps TEXT NOT NULL DEFAULT '[]',
  rules TEXT NOT NULL DEFAULT '[]',
  priority INTEGER NOT NULL DEFAULT 0,
  post_id TEXT,
  appeal_text TEXT,
  appeal_status TEXT,
  appeal_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS uploads_user ON uploads(user_id, created_at);
CREATE INDEX IF NOT EXISTS uploads_status ON uploads(status, priority, created_at);
CREATE INDEX IF NOT EXISTS uploads_appeal ON uploads(appeal_status);

CREATE TABLE IF NOT EXISTS upload_strikes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  upload_id TEXT,
  level INTEGER NOT NULL,
  action TEXT NOT NULL,               -- warning | cooldown | mute | revoke
  until TEXT,
  reason TEXT NOT NULL,
  appeal_text TEXT,
  appeal_status TEXT,
  appeal_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS upload_strikes_user ON upload_strikes(user_id, created_at);
