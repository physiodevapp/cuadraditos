-- Días de descanso (3.19.0): los días de la semana en que un objetivo no avisa.
-- Máscara de 7 bits: bit 0 = lunes … bit 6 = domingo; como mucho 7 − per_week. 0 = ninguno.
-- Aplicar UNA vez, antes de fusionar (no afecta a la 3.18.2):
--   npx wrangler d1 execute cuadraditos --remote --file migrations/0007-descansos.sql
ALTER TABLE goals ADD COLUMN rest INTEGER NOT NULL DEFAULT 0;
