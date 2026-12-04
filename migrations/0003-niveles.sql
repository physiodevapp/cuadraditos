-- Escala nueva de niveles (v12): 1 Lo mínimo · 2 A medias · 3 Cumplido · 4 De más.
-- Antes: 1 Poco · 2 Normal · 3 Bien · 4 A tope. Normal pasa a Cumplido y Bien a De más.
-- Aplicar UNA sola vez (si se repite, vuelve a subir los niveles), justo antes de fusionar:
--   npx wrangler d1 execute cuadraditos --remote --file migrations/0003-niveles.sql
UPDATE days SET level = CASE level WHEN 2 THEN 3 WHEN 3 THEN 4 ELSE level END WHERE level IN (2, 3);
