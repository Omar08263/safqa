-- Occasions/events, E2E chat directory + reports, strict moderation (auto actions + owner proposals). Additive only.
-- E2E message ciphertext lives in the ChatDO Durable Object's own SQLite storage (zero D1 writes per message).
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled', auto INTEGER NOT NULL DEFAULT 1, theme TEXT NOT NULL DEFAULT '{}', banner TEXT NOT NULL DEFAULT '{}',
  deals TEXT NOT NULL DEFAULT '[]', campaign TEXT NOT NULL DEFAULT '{}', preview_token TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 0,
  created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_window ON events(status, starts_at, ends_at);
CREATE TABLE IF NOT EXISTS e2e_devices (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, pub TEXT NOT NULL, label TEXT, fp TEXT NOT NULL, created_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS e2e_devices_owner ON e2e_devices(owner, revoked);
CREATE TABLE IF NOT EXISTS e2e_convs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, created_at TEXT NOT NULL, last_at TEXT, msgs INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS e2e_convs_a ON e2e_convs(a, last_at);
CREATE INDEX IF NOT EXISTS e2e_convs_b ON e2e_convs(b, last_at);
CREATE TABLE IF NOT EXISTS chat_reports (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, reporter TEXT NOT NULL, target TEXT NOT NULL, where_ TEXT NOT NULL, ref TEXT, text TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0, reason TEXT, ai_verdict TEXT, status TEXT NOT NULL DEFAULT 'open', action_id TEXT, decided_by TEXT, decided_at TEXT
);
CREATE INDEX IF NOT EXISTS chat_reports_status ON chat_reports(status, at);
CREATE TABLE IF NOT EXISTS mod_log (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, agent TEXT NOT NULL, user_id TEXT NOT NULL, action TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL, evidence TEXT, where_ TEXT, ref TEXT, penalty_id TEXT, by_ TEXT NOT NULL DEFAULT 'auto'
);
CREATE INDEX IF NOT EXISTS mod_log_at ON mod_log(at);
CREATE INDEX IF NOT EXISTS mod_log_user ON mod_log(user_id, at);
CREATE TABLE IF NOT EXISTS mod_proposals (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, agent TEXT NOT NULL, user_id TEXT NOT NULL, action TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL, evidence TEXT, ref TEXT, status TEXT NOT NULL DEFAULT 'pending', decided_by TEXT, decided_at TEXT, result TEXT
);
CREATE INDEX IF NOT EXISTS mod_proposals_status ON mod_proposals(status, at);
