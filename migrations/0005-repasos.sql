-- Repasos (v20): tablas del calendario de repasos. Idempotente. Aplicar UNA vez, antes de fusionar:
--   npx wrangler d1 execute cuadraditos --remote --file migrations/0005-repasos.sql
-- Después, quién ve la pestaña «Repasos» (su correo de Access; no va en el repo):
--   INSERT INTO ajustes (clave, valor) VALUES ('dueno', 'correo@ejemplo.com');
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
