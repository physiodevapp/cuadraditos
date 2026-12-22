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
  rest INTEGER NOT NULL DEFAULT 0,      -- días de descanso, sin aviso: bit 0 = lunes … bit 6 = domingo (como mucho 7 − per_week)
  habit_since TEXT,                     -- fecha en que pasó a hábito; NULL = objetivo
  usual TEXT,                           -- plan B: forma habitual (p. ej. «bici»)
  alts TEXT,                            -- plan B: alternativas que también valen (JSON, máx. 4)
  ended TEXT,                           -- fecha en que se terminó; NULL = en marcha
  pauses TEXT,                          -- periodos parados y retomados (JSON [["desde","hasta"], …], hasta no incluido)
  ask_on TEXT                           -- «¿Te sale solo?»: no volver a preguntarlo antes de esta fecha; NULL = cuando cumpla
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
-- ---------- Repasos (Leitner) de los proyectos de estudio (v20) ----------
-- Los escribe Claude desde el chat de cada proyecto (conector de Cloudflare); la app solo los lee,
-- salvo los ajustes del aviso. Plan aprobado: «Plan: calendario de repasos compartido», versión 4.
CREATE TABLE IF NOT EXISTS puntos (
  id       TEXT PRIMARY KEY,           -- 'orto-hombro-f2-erls' | 'fisio-diab-f6p'
  proyecto TEXT NOT NULL,              -- 'ortopedicas' | 'fisiologia'
  bloque   TEXT NOT NULL,              -- 'Hombro · Filtro 2' | 'Consulta · Diabetes'
  titulo   TEXT NOT NULL,              -- texto corto del punto
  estrella INTEGER DEFAULT 0,          -- 1 = de los más difíciles
  caja     INTEGER DEFAULT 1,          -- 1..6
  racha    INTEGER DEFAULT 0,          -- aciertos seguidos en la caja actual
  proximo  TEXT NOT NULL,              -- fecha ISO (hora de Madrid)
  activo   INTEGER DEFAULT 1,          -- 0 = retirado
  creado   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS puntos_proximo ON puntos (proyecto, activo, proximo);
CREATE TABLE IF NOT EXISTS repasos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  punto_id         TEXT NOT NULL REFERENCES puntos(id),
  fecha            TEXT NOT NULL,      -- la del repaso, aunque se apunte después
  resultado        TEXT NOT NULL,      -- 'acierto' | 'pista' | 'fallo'
  caja_antes       INTEGER NOT NULL,
  caja_despues     INTEGER NOT NULL,
  fuera_calendario INTEGER DEFAULT 0,  -- 1 = no estaba en la agenda de ese día
  nota             TEXT
);
CREATE INDEX IF NOT EXISTS repasos_fecha ON repasos (fecha);
CREATE INDEX IF NOT EXISTS repasos_punto ON repasos (punto_id);
-- Lo que toca cada día: la rellena el cron (o la app al abrirse) una vez al día
CREATE TABLE IF NOT EXISTS agenda (
  fecha    TEXT NOT NULL,              -- día (hora de Madrid)
  punto_id TEXT NOT NULL REFERENCES puntos(id),
  PRIMARY KEY (fecha, punto_id)
);
-- 'dueno' (correo de quien ve los repasos), 'max_por_proyecto', 'altas_por_dia', 'hora_aviso'
-- ('' = sin aviso), 'agenda_generada' y 'aviso_enviado' (fechas)
CREATE TABLE IF NOT EXISTS ajustes (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
