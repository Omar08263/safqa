-- Gate v3 «قائمة الانتظار». The worker also creates this lazily (CREATE TABLE IF NOT EXISTS) so a missed migration can't break signup.
-- email_hash: peppered HMAC (dedupe only). email_sealed: AES-sealed email, kept ONLY when the visitor opted in to be notified.
CREATE TABLE IF NOT EXISTS gate_waitlist (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL UNIQUE,
  email_sealed TEXT,
  opt_in INTEGER NOT NULL DEFAULT 0,
  fp_hash TEXT,
  status TEXT NOT NULL DEFAULT 'waiting',
  created_at INTEGER NOT NULL,
  invited_at INTEGER,
  code_id TEXT,
  code_sealed TEXT,
  emailed_at INTEGER
);
CREATE INDEX IF NOT EXISTS gate_waitlist_status ON gate_waitlist (status, created_at);
