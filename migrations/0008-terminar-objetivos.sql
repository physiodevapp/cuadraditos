-- Terminar objetivos (3.21.0): el objetivo sale de las pestañas, no avisa y libera su hueco, con su historial entero.
--   ended:  fecha (AAAA-MM-DD) en que se terminó; NULL = en marcha.
--   pauses: periodos parados ya retomados, JSON [["desde","hasta"], …] («hasta» = el día en que se retomó, no incluido).
-- Aplicar UNA vez, antes de fusionar (no afecta a la 3.20.0):
--   npx wrangler d1 execute cuadraditos --remote --file migrations/0008-terminar-objetivos.sql
ALTER TABLE goals ADD COLUMN ended TEXT;
ALTER TABLE goals ADD COLUMN pauses TEXT;
