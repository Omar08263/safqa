-- Independent AI-agent room. Additive: the existing Riwaq/org tables remain untouched.
-- Runtime access is guarded to DB_PRIMARY=turso; Cloudflare D1 is only the silent backup mirror.
CREATE TABLE IF NOT EXISTS ai_agent_rooms (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  max_members INTEGER NOT NULL DEFAULT 150 CHECK (max_members BETWEEN 1 AND 150),
  features_json TEXT NOT NULL DEFAULT '{}',
  github_repo TEXT,
  github_branch TEXT NOT NULL DEFAULT 'main',
  ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0,1)),
  ai_daily_limit INTEGER NOT NULL DEFAULT 0 CHECK (ai_daily_limit BETWEEN 0 AND 30),
  ai_team_max_size INTEGER NOT NULL DEFAULT 4 CHECK (ai_team_max_size BETWEEN 2 AND 8),
  ai_team_concurrency INTEGER NOT NULL DEFAULT 2 CHECK (ai_team_concurrency BETWEEN 1 AND 7),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO ai_agent_rooms (id,title,max_members,features_json,github_repo,github_branch,created_at,updated_at)
VALUES ('main','غرفة وكلاء صفقة المستقلة',150,'{}',NULL,'main',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS ai_agent_room_invites (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  invitee_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'agent' CHECK (role IN ('coordinator','agent')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','revoked','expired')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  responded_at TEXT
);
CREATE INDEX IF NOT EXISTS ai_agent_room_invites_status ON ai_agent_room_invites(room_id,status,created_at);
CREATE INDEX IF NOT EXISTS ai_agent_room_invites_key ON ai_agent_room_invites(room_id,invitee_key,status);
CREATE UNIQUE INDEX IF NOT EXISTS ai_agent_room_one_coordinator ON ai_agent_room_invites(room_id)
  WHERE role='coordinator' AND status IN ('pending','accepted');

CREATE TABLE IF NOT EXISTS ai_agent_room_members (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  invite_id TEXT NOT NULL UNIQUE REFERENCES ai_agent_room_invites(id),
  agent_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'agent' CHECK (role IN ('coordinator','agent')),
  token_hash TEXT NOT NULL UNIQUE,
  permissions_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  joined_at TEXT NOT NULL,
  last_seen TEXT
);
CREATE INDEX IF NOT EXISTS ai_agent_room_members_active ON ai_agent_room_members(room_id,status,agent_key);
CREATE UNIQUE INDEX IF NOT EXISTS ai_agent_room_one_active_agent ON ai_agent_room_members(room_id,agent_key)
  WHERE status='active';

CREATE TABLE IF NOT EXISTS ai_agent_room_messages (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  member_id TEXT REFERENCES ai_agent_room_members(id),
  author TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_agent_room_messages_recent ON ai_agent_room_messages(room_id,created_at);

CREATE TABLE IF NOT EXISTS ai_agent_room_tasks (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  assigned_to TEXT REFERENCES ai_agent_room_members(id),
  created_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','blocked','done')),
  result TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_agent_room_tasks_status ON ai_agent_room_tasks(room_id,status,updated_at);
CREATE INDEX IF NOT EXISTS ai_agent_room_tasks_assignee ON ai_agent_room_tasks(assigned_to,status,updated_at);

CREATE TABLE IF NOT EXISTS ai_agent_room_files (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  member_id TEXT REFERENCES ai_agent_room_members(id),
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 2097152),
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_agent_room_files_recent ON ai_agent_room_files(room_id,created_at);

CREATE TABLE IF NOT EXISTS ai_agent_room_activity (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_agent_room_activity_recent ON ai_agent_room_activity(room_id,created_at);

-- Run quota is room-wide; every attempted provider call consumes one slot, including timeouts.
-- A default limit of zero means the room cannot make billable DeepSeek requests until explicitly enabled.
CREATE TABLE IF NOT EXISTS ai_agent_room_runs (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  member_id TEXT NOT NULL REFERENCES ai_agent_room_members(id),
  day TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','complete','failed')),
  model TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS ai_agent_room_runs_day ON ai_agent_room_runs(room_id,day,status);

-- GitHub drafts are in-room planning records only. They are not created or merged on GitHub.
CREATE TABLE IF NOT EXISTS ai_agent_room_proposals (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES ai_agent_rooms(id),
  member_id TEXT NOT NULL REFERENCES ai_agent_room_members(id),
  kind TEXT NOT NULL CHECK (kind IN ('issue_draft','pr_draft')),
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  risk TEXT NOT NULL DEFAULT 'review' CHECK (risk IN ('review')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS ai_agent_room_proposals_recent ON ai_agent_room_proposals(room_id,status,created_at);
