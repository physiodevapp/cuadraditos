-- «¿Te sale solo?» (3.23.0): un objetivo que cumple para ser hábito ya no pasa solo; la app lo pregunta.
--   ask_on: fecha (AAAA-MM-DD) desde la que se puede volver a preguntar, tras un «Todavía no»; NULL = cuando cumpla.
-- Aplicar UNA vez, antes de fusionar (no afecta a la 3.22.0):
--   npx wrangler d1 execute cuadraditos --remote --file migrations/0009-te-sale-solo.sql
ALTER TABLE goals ADD COLUMN ask_on TEXT;
