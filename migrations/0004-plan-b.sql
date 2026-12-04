-- Plan B (v13): forma habitual y alternativas de cada objetivo, y con cuál se hizo cada día.
-- Aplicar UNA vez, antes de fusionar (no afecta a la v12):
--   npx wrangler d1 execute cuadraditos --remote --file migrations/0004-plan-b.sql
ALTER TABLE goals ADD COLUMN usual TEXT;
ALTER TABLE goals ADD COLUMN alts TEXT;
ALTER TABLE days ADD COLUMN how TEXT;
