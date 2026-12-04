# Cuadraditos — contexto del proyecto

Proyecto personal de Edu (GitHub: physiodevapp). Seguimiento diario de objetivos con la cuadrícula
verde de GitHub: un cuadrado por día cumplido, más verde cuanto más esfuerzo (1 Poco, 2 Normal,
3 Bien, 4 A tope). Varios objetivos, cada uno con su recordatorio diario por Web Push.

Edu trabaja desde el móvil (Android) con pantalla externa y teclado, sin entorno local: todo debe
poder hacerse desde el navegador. Se escribe en español (código comentado en español, textos de la
app en español de España, 24 h).

## Arquitectura (todo en Cloudflare, plan gratuito)

- **Worker `cuadraditos`** (`src/worker.js`): API `/api/...`, recordatorios (cron `*/5 * * * *`) y
  la PWA de `public/` como static assets (`run_worker_first: true`). Configuración en `wrangler.jsonc`.
- **Dominio**: https://cuadraditos.edugamboa.com, detrás de **Cloudflare Access** (app «Cuadraditos»,
  política «Solo Edu», sesión 720 h). Manifiesto e iconos sin Access (app «Cuadraditos - manifiesto e
  iconos (públicos)»), si no Android no instala la PWA. **Si se añade un icono nuevo, añadirlo también a
  `PUBLIC_PATHS` del Worker y a esa app de Access.** `workers.dev` desactivado.
- El Worker comprueba la firma del token de Access (`Cf-Access-Jwt-Assertion`, RS256 con las claves
  de `ACCESS_TEAM`) en cada petición; el correo del token es el dueño de los datos.
- **D1 `cuadraditos`** (`schema.sql`): `goals`, `days` (`level` 1–4; 0 = sin fila), `subs`.
  Los objetivos se borran con `deleted_at` (recuperables con «Deshacer»).
- **Web Push** (`src/push.js`): aes128gcm + VAPID con WebCrypto, sin librerías. La clave privada es el
  secreto `VAPID_PRIVATE_JWK` del Worker (generada dentro de Cloudflare; nunca en el repo).
  Si se cambia el par de claves, todos los móviles tienen que volver a activar los avisos.
- **Recordatorios**: a la hora de cada objetivo (hora de Madrid), solo si ese día no está marcado,
  una vez al día y solo dentro de la hora siguiente. Acciones del aviso: «Hecho» (marca Normal desde
  el service worker) y «Elegir esfuerzo» (abre la app en ese día).
- CPU en el plan gratuito: 10 ms por invocación. El cron sin avisos gasta ~2 ms.

## Despliegue

**Workers Builds**: al fusionar en `main`, Cloudflare ejecuta `npx wrangler deploy`. Los cambios
entran siempre por pull request revisada por Edu. El secreto VAPID se conserva entre despliegues.
Cambios de esquema de D1: añadir el SQL a `schema.sql` (idempotente) y aplicarlo aparte (MCP de
Cloudflare o `wrangler d1 execute cuadraditos --remote`), antes de fusionar el código que lo usa.

Si cambia `public/sw.js` o cualquier archivo de la PWA, subir `CACHE` en `sw.js` (`cuadraditos-vN`)
para que el móvil coja la versión nueva.

## Pruebas

`npm test` — API, Access (firma, audiencia), recordatorios y cifrado, con D1 simulado (`node:sqlite`)
y ASSETS simulado. Cualquier cambio en `public/` se revisa además con **capturas en tamaño móvil**
(390×844, tema oscuro y claro; Playwright).

## Interfaz: pautas de Edu (no negociables)

Uso final desde el móvil, con una mano. Mismo espíritu que la PWA de mi-conga:

- **La pantalla principal no se mueve nunca**: solo cuadrícula, «¿Cómo ha ido hoy?» y estadísticas.
  Nada que aparezca empuja el contenido ni añade scroll.
- **Todo lo secundario va en una tarjeta que sube desde abajo** (bottom sheet): se cierra
  arrastrándola hacia abajo (rebote si se suelta antes), tocando fuera o con el gesto de volver de
  Android (`CloseWatcher`, no historial). Sin botón «Cerrar».
- **Sin controles nativos del sistema** (nada de `<input type="time">`, `<select>`, `alert`).
- **Botones de acción en una fila, mitad y mitad**: Cancelar a la izquierda, Guardar a la derecha.
  Nunca partidos en dos filas ni desalineados.
- Áreas táctiles ≥ 44 px, poco texto, tema oscuro bien resuelto (y claro), zonas seguras respetadas,
  una sola columna (máx. ~520 px en móvil).
- Una sola tipografía (Mona Sans) también en números; nada de cifras con aspecto de máquina de escribir.

## Pendiente: rediseño (pedido por Edu el 04-12, con capturas de su móvil)

1. **Campana → bottom sheet de avisos** (Activar / Probar / Desactivar), en vez de la tarjeta que hoy
   empuja todo hacia abajo.
2. **Ajustes del objetivo → bottom sheet**: tocar el objetivo activo (o «⋯» a su lado) abre nombre,
   recordatorio y, abajo, Eliminar (rojo, con confirmación). Desaparecen las filas sueltas de
   Recordatorio / Renombrar / Eliminar bajo las pestañas. «+ Objetivo» abre la misma hoja vacía.
3. **Selector de hora propio con dos ruedas** (horas 00–23 y minutos de 5 en 5, scroll-snap, la hora
   grande encima, 24 h). Sustituye al reloj de Android. Opción de quitar el recordatorio.
4. **Cuadrícula sin cortes**: calcular cuántas semanas caben exactamente en el ancho para que no quede
   ningún cuadrado cortado a la izquierda ni a la derecha (hoy el de hoy, seleccionado, sale cortado);
   L/X/V fijos a la izquierda; meses completos (hoy sale «go» por «ago»). Las semanas anteriores, al
   deslizar a la izquierda.
5. **Botones Cancelar | Guardar** mitad y mitad en todas las hojas.
6. **Números de las estadísticas** con Mona Sans (hoy `tabular-nums` cae en otra fuente).
7. Al terminar: capturas en móvil de cada hoja abierta y cerrada, y subir `CACHE` del service worker.
