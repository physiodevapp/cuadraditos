-- 3.18.0: los nombres de los proyectos de Repasos pasan del código (`NAMES` en src/repasos.js) a `ajustes`,
-- como si se hubieran puesto desde la app (Ajustes de Repasos › Proyectos). Los enlaces (url_<proyecto>) ya estaban.
-- Aplicar en D1 antes de fusionar el código que los lee. INSERT OR IGNORE: no pisa lo que ya haya.
INSERT OR IGNORE INTO ajustes (clave, valor) VALUES
  ('nombre_ortopedicas', 'Pruebas Ortopédicas'),
  ('corto_ortopedicas', 'Ortopédicas'),
  ('orden_ortopedicas', '1'),
  ('nombre_fisiologia', 'Fisiología humana'),
  ('corto_fisiologia', 'Fisiología'),
  ('orden_fisiologia', '2');
