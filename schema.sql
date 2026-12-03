CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  created TEXT NOT NULL,
  reminder TEXT,
  last_reminded TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS goals_owner ON goals (owner);
CREATE TABLE IF NOT EXISTS days (
  goal_id TEXT NOT NULL,
  day TEXT NOT NULL,
  level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 4),
  PRIMARY KEY (goal_id, day)
);
CREATE TABLE IF NOT EXISTS subs (
  endpoint TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS subs_owner ON subs (owner);
