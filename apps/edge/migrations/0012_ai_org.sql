-- «🤖 فريق الذكاء الاصطناعي» (AI organisation): shared task board, tool-call log and owner proposals.
-- Runtime state (status, queue, per-provider/tool daily counters, kill switch, permissions, sealed provider keys) lives in the
-- OrgDO Durable Object's own storage, so it costs zero D1 writes. Additive only; safe to re-run.
CREATE TABLE IF NOT EXISTS org_tasks (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, by_agent TEXT NOT NULL, agent TEXT NOT NULL, title TEXT NOT NULL, detail TEXT,
  status TEXT NOT NULL DEFAULT 'todo', result TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS org_tasks_agent ON org_tasks(agent, status, at);
CREATE INDEX IF NOT EXISTS org_tasks_status ON org_tasks(status, updated_at);
CREATE TABLE IF NOT EXISTS org_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, agent TEXT NOT NULL, tool TEXT NOT NULL, tier TEXT NOT NULL,
  input TEXT, result TEXT, ok INTEGER NOT NULL DEFAULT 1, ms INTEGER NOT NULL DEFAULT 0, model TEXT
);
CREATE INDEX IF NOT EXISTS org_actions_at ON org_actions(at);
CREATE INDEX IF NOT EXISTS org_actions_agent ON org_actions(agent, at);
CREATE TABLE IF NOT EXISTS org_proposals (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, agent TEXT NOT NULL, tool TEXT NOT NULL, title TEXT NOT NULL, input TEXT NOT NULL,
  why TEXT, critic TEXT, status TEXT NOT NULL DEFAULT 'pending', decided_by TEXT, decided_at TEXT, result TEXT
);
CREATE INDEX IF NOT EXISTS org_proposals_status ON org_proposals(status, at);
-- Council room: one row per discussion (messages + decision as JSON, written once when it closes).
CREATE TABLE IF NOT EXISTS org_council (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, topic TEXT NOT NULL, by TEXT NOT NULL, status TEXT NOT NULL,
  messages TEXT NOT NULL DEFAULT '[]', decision TEXT, closed_at TEXT
);
CREATE INDEX IF NOT EXISTS org_council_at ON org_council(at);
