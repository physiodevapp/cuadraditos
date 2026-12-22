# Cuadraditos

Seguimiento diario de objetivos con la cuadrícula verde de GitHub: un cuadrado por día cumplido,
más verde cuanto más de lo previsto (Lo mínimo, A medias, Cumplido, De más). Varios objetivos, cada uno
con los días por semana que se quiera y su recordatorio con avisos nativos en el móvil (Web Push).
Al principio hay 3 huecos para objetivos; se ganan más con constancia (hasta 5) y un objetivo mantenido
mucho tiempo puede pasar a hábito (la app lo pregunta) y dejar su hueco libre (reglas en `src/rules.js`).

**Demo**: https://edugamboa.com/cuadraditos/ (datos de ejemplo guardados solo en tu navegador; sin avisos ni IA).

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
  la elegida. El aviso trae «Hecho» (marca Cumplido sin abrir la app) y «Elegir esfuerzo».
- **IA** (`src/ai.js`, API de Anthropic con `@anthropic-ai/sdk`, modelo `claude-haiku-5-5`): «✨ Sugerir»
  propone alternativas para el plan B y, al renombrar un objetivo, se comprueba que siga siendo el mismo
  propósito (si no, 409 y la app ofrece crearlo como objetivo nuevo). Solo se envían el nombre, la forma
  habitual y las alternativas; nunca el correo ni los días. Clave: secreto `ANTHROPIC_API_KEY` del Worker.
  Sin clave o si la API falla, «Sugerir» no está disponible y el cambio de nombre se permite.
- **D1** (`schema.sql`): `goals`, `days` (un registro por día marcado), `subs` (un móvil por fila),
  `accounts` (huecos ganados). Cambios para la base ya creada en `migrations/`.

## API

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/state` | Objetivos con sus días `{goals:[{id,name,created,reminder,per_week,habit_since,days:{"AAAA-MM-DD":1-4}}], plan, earned, vapid}` |
| POST | `/api/goals` `{name, per_week?}` | Crear objetivo (409 si no hay hueco libre) |
| PATCH | `/api/goals/<id>` `{name?, per_week?: 1-7, usual?, alts?: [máx. 4], reminder?: "HH:MM"\|null}` | Renombrar (409 `{verdict}` si parece otro objetivo) / días por semana / plan B / hora del recordatorio |
| POST | `/api/goals/<id>/end` · `/api/goals/<id>/resume` | Terminar / retomar; devuelven el estado (409 `{reason, plan}` si no se puede retomar) |
| POST | `/api/goals/<id>/habit` `{answer:'yes'\|'no'\|'undo'}` | «¿Te sale solo?»: pasar a hábito, preguntar en 4 semanas o deshacer el sí. Devuelve el estado |
| GET | `/api/done` | Objetivos terminados con todo su historial |
| DELETE | `/api/goals/<id>` · POST `/api/goals/<id>/restore` | Eliminar (recuperable) / deshacer |
| PUT | `/api/days` `{goal, day, level, how?}` | Marcar un día (0 = quitar; `how` = alternativa del plan B, null = la habitual). No admite días futuros |
| POST | `/api/suggest` `{name, usual?, alts?}` | Alternativas sugeridas por la IA `{suggestions}` (503 sin clave, 502 si falla) |
| POST | `/api/push/subscribe` · `unsubscribe` · `test` | Avisos en este móvil |

## Pruebas

```sh
npm install
npm test
```

Prueban la API, Access (firma y audiencia), los recordatorios (solo si no está marcado, una vez al día)
el cifrado de los avisos y la IA (API de Anthropic simulada), con D1 simulado en `node:sqlite`.

## Desplegar

**Workers Builds**: cada fusión en `main` despliega sola (`npx wrangler deploy` con `wrangler.jsonc`).
Configuración en Cloudflare: Build command vacío, sin Preview builds, Path `/`. La app de GitHub
«Cloudflare Workers and Pages» necesita acceso a este repo; si no, los commits no lanzan el build.
Los secretos `VAPID_PRIVATE_JWK` y `ANTHROPIC_API_KEY` viven solo en Cloudflare y se conservan entre despliegues.

Recursos ya creados: D1 `cuadraditos`, apps de Access «Cuadraditos» y «Cuadraditos - manifiesto e iconos
(públicos)», dominio `cuadraditos.edugamboa.com`. Los iconos de `public/` se regeneran con `npm run icons`.

Contexto completo y pautas de diseño en [`CLAUDE.md`](CLAUDE.md).
