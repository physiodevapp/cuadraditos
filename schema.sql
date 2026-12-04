CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  created TEXT NOT NULL,
  reminder TEXT,
  last_reminded TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  per_week INTEGER NOT NULL DEFAULT 7,  -- días por semana (1–7), los que se quiera
  habit_since TEXT,                     -- fecha en que pasó a hábito; NULL = objetivo
  usual TEXT,                           -- plan B: forma habitual (p. ej. «bici»)
  alts TEXT                             -- plan B: alternativas que también valen (JSON, máx. 4)
);
CREATE INDEX IF NOT EXISTS goals_owner ON goals (owner);
CREATE TABLE IF NOT EXISTS days (
  goal_id TEXT NOT NULL,
  day TEXT NOT NULL,
  level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 4),
  how TEXT,                             -- alternativa con la que se hizo; NULL = la forma habitual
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
-- Huecos para objetivos ganados por cada persona (al empezar, 3; nunca se pierden)
CREATE TABLE IF NOT EXISTS accounts (
  owner TEXT PRIMARY KEY,
  slots INTEGER NOT NULL DEFAULT 3,
  slot_at TEXT
);
