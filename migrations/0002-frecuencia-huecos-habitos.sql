-- Para la base de datos ya creada (schema.sql ya incluye todo esto para una nueva).
-- Aplicar UNA vez, antes de fusionar el código que lo usa:
--   npx wrangler d1 execute cuadraditos --remote --file migrations/0002-frecuencia-huecos-habitos.sql
-- Las columnas nuevas no molestan al código anterior.
ALTER TABLE goals ADD COLUMN per_week INTEGER NOT NULL DEFAULT 7;
ALTER TABLE goals ADD COLUMN habit_since TEXT;
CREATE TABLE IF NOT EXISTS accounts (
  owner TEXT PRIMARY KEY,
  slots INTEGER NOT NULL DEFAULT 3,
  slot_at TEXT
);
