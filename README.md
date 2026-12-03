# Cuadraditos

Seguimiento diario de objetivos con la cuadrícula verde de GitHub: un cuadrado por día cumplido,
más verde cuanto más esfuerzo (Poco, Normal, Bien, A tope). Varios objetivos y un recordatorio
diario por objetivo con avisos nativos en el móvil (Web Push).

Todo corre en Cloudflare (plan gratuito), sin servidor propio:

```
Móvil (PWA) ──HTTPS──► Cloudflare Access ──► Worker «cuadraditos» ──► D1 «cuadraditos»
                                               │ cada 5 min (cron)
                                               └──► FCM (Web Push) ──► móvil
```

- **URL**: https://cuadraditos.edugamboa.com (detrás de Access: PIN al correo, sesión de 30 días).
  El manifiesto y los iconos van sin Access (si no, Android no instala la PWA), como en mi-conga.
- **Worker** (`src/worker.js`): sirve la PWA, la API `/api/...` y los recordatorios. Comprueba la
  firma del token de Access (`Cf-Access-Jwt-Assertion`) en cada petición; el correo es el dueño de
  los datos. `workers.dev` está desactivado: solo se llega por el dominio con Access.
- **Web Push** (`src/push.js`): cifrado aes128gcm (RFC 8291) y firma VAPID con WebCrypto, sin
  librerías (mismo esquema que `congaModules/avisos.py` de mi-conga). La clave privada VAPID solo
  existe como secreto del Worker (`VAPID_PRIVATE_JWK`); se generó dentro de Cloudflare.
- **Recordatorios**: cada 5 minutos el cron mira los objetivos cuya hora ya ha llegado hoy (hora de
  Madrid) y, si ese día aún no está marcado, avisa una sola vez. Solo dentro de la hora siguiente a
  la elegida. El aviso trae «Hecho» (marca Normal sin abrir la app) y «Elegir esfuerzo».
- **D1** (`schema.sql`): `goals`, `days` (un registro por día marcado), `subs` (un móvil por fila).

## API

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/state` | Objetivos con sus días `{goals:[{id,name,created,reminder,days:{"AAAA-MM-DD":1-4}}], vapid}` |
| POST | `/api/goals` `{name}` | Crear objetivo (máx. 20) |
| PATCH | `/api/goals/<id>` `{name?, reminder?: "HH:MM"\|null}` | Renombrar / hora del recordatorio |
| DELETE | `/api/goals/<id>` · POST `/api/goals/<id>/restore` | Eliminar (recuperable) / deshacer |
| PUT | `/api/days` `{goal, day, level}` | Marcar un día (0 = quitar). No admite días futuros |
| POST | `/api/push/subscribe` · `unsubscribe` · `test` | Avisos en este móvil |

## Pruebas

```sh
./tests/run.sh
```

Genera el código de despliegue, lo «despliega» en `/tmp/up` y prueba la API, Access (firma, audiencia),
los recordatorios (solo si no está marcado, una vez al día) y el cifrado de los avisos, con D1
simulado en `node:sqlite`.

## Desplegar

Sin entorno local: con el MCP de Cloudflare desde Claude.

1. `python tools/deploy_script.py` genera el código para la herramienta `execute` (sube `worker.js`,
   `push.js` y `assets.js`, que se monta allí con `public/` y los iconos dibujados por
   `tools/icons.js`). Comprueba sumas SHA-256 antes de subir y conserva el secreto VAPID.
2. Recursos ya creados (no repetir): D1 `cuadraditos` (`39cfae9b-…`), apps de Access «Cuadraditos»
   y «Cuadraditos - manifiesto e iconos (públicos)», dominio `cuadraditos.edugamboa.com`, cron `*/5 * * * *`.
3. Si cambia `sw.js`, subir `CACHE` (`cuadraditos-vN`) para que el móvil coja la versión nueva.

## Pendiente

- Revisar el diseño con Edu.
