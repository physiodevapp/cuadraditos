# Cuadraditos — contexto del proyecto

Proyecto personal de Edu (GitHub: physiodevapp). Seguimiento diario de objetivos con la cuadrícula
verde de GitHub: un cuadrado por día hecho, más verde cuanto más de lo previsto (1 Lo mínimo,
2 A medias, 3 Cumplido, 4 De más; se consulta tocando la leyenda «Menos … Más»). Varios objetivos,
cada uno con N días por semana (1–7, los que se quiera), sus días de descanso, su recordatorio por Web Push y un plan B:
forma habitual («bici») y hasta 4 alternativas que también valen («marcha en el sitio»).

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
- **D1 `cuadraditos`** (`schema.sql`): `goals` (con `per_week`, `rest`, `habit_since`, `ended`, `ask_on`, `usual`, `alts` y `pauses` en JSON),
  `days` (`level` 1–4, 0 = sin fila; `how` = alternativa usada, NULL = la habitual), `subs`, `accounts` (huecos ganados). Migraciones para la base ya creada en `migrations/`.
  Los objetivos se borran con `deleted_at` (recuperables con «Deshacer»).
- **Web Push** (`src/push.js`): aes128gcm + VAPID con WebCrypto, sin librerías. La clave privada es el
  secreto `VAPID_PRIVATE_JWK` del Worker (generada dentro de Cloudflare; nunca en el repo).
  Si se cambia el par de claves, todos los móviles tienen que volver a activar los avisos.
- **IA** (`src/ai.js`, `@anthropic-ai/sdk`, modelo `claude-haiku-5-5`, salidas JSON con esquema): «✨ Sugerir»
  alternativas del plan B (`POST /api/suggest`) y juicio al renombrar (PATCH con `name`: si el propósito
  cambia, 409 `{verdict}` y la hoja «¿Es otro objetivo?» con Cancelar | Crear nuevo, que ocupa hueco y deja
  el original igual). Cambios triviales (mayúsculas, tildes, puntuación) no se consultan. Al sugerir, la IA fija antes
  el propósito («cardio») y solo propone alternativas de ese tipo, de 1 a 3 palabras; la razón del 409 va
  en 3–6 palabras y, si pasa de 60 caracteres, se recorta a su primera parte o no se muestra (`shortReason`). Solo se envían
  nombre, forma habitual y alternativas; nunca el correo ni los días. Clave: secreto `ANTHROPIC_API_KEY`
  del Worker (la creó Edu; nunca en el repo ni en el chat). Sin clave o con fallo: «Sugerir» da 503/502 y
  el cambio de nombre se permite.
- **Recordatorios**: a la hora de cada objetivo (hora de Madrid), solo si ese día no está marcado,
  una vez al día y solo dentro de la hora siguiente. Con N < 7 días por semana, solo mientras no se haya
  llegado a N esa semana (lunes a domingo; la primera semana pide menos si se empezó a mitad, `weekTarget`:
  empezado en sábado con 3 por semana, pide 2 y el aviso dice «Llevas 1 de 2»). Los hábitos no avisan. Acciones del aviso: «Hecho» (marca
  Cumplido desde el service worker) y «Elegir esfuerzo» (abre la app en ese día).
  **Días de descanso** (3.19.0, `goals.rest`, migración `0007`): máscara de 7 bits (bit 0 = lunes … bit 6 = domingo) con los
  días en que el objetivo no avisa nunca, aunque la semana ya no dé para cumplirse (se respeta siempre el descanso). Si se marca
  ese día, cuenta igual. Caben como mucho 7 − N (`validRest()` en `src/rules.js`; el Worker comprueba `per_week` y `rest` juntos,
  antes de cambiar nada, 400 si no caben), así que una semana entera pide siempre N; solo cambia lo que pide la primera semana
  si se empezó a mitad (`weekTarget` y `week()` no cuentan los descansos: empezado en sábado con descanso el fin de semana, pide 0).
  El cron los descarta en la consulta (`rest & bit del día`) sin gastar el aviso del día. No se marcan en la cuadrícula.
- **Constancia** (`src/rules.js`, números en `RULES`): 3 huecos para objetivos al empezar, hasta 5; tope
  de 10 entre objetivos y hábitos. Se gana un hueco con todos los huecos llenos, cada objetivo ≥ 80 % en
  4 semanas, el más nuevo con ≥ 21 días y 14 días desde el último hueco; nunca se pierde. Hábito: ≥ 66 días,
  ≥ 90 % en 8 semanas y ≥ 30 días hechos (no ocupa hueco ni avisa). Recaída (vuelve a objetivo; si es un
  objetivo, impide añadir otro): < 70 % en 2 semanas o, si es diario, 5 días seguidos sin hacer.
  Porcentaje por semanas: hechos (sin pasar de N) / N; la semana en curso solo cuenta si ya está cumplida.
  Se evalúa en `/api/state` y al crear un objetivo (409 si no se puede); el cron no calcula nada de esto.
- **Terminar objetivos** (3.21.0, `goals.ended` y `goals.pauses`, migración `0008`): terminar (`POST /api/goals/<id>/end`) guarda la fecha
  en `ended`; el objetivo sale de `/api/state` (que solo dice cuántos hay, `done`), no avisa, no se puede marcar (409) y libera
  su hueco, sin borrar nada. `GET /api/done` los da con todos sus días. Retomar (`/resume`) guarda lo parado en `pauses`
  (`[["desde","hasta"], …]`, hasta no incluido) si fueron 7 días o más (`RULES.pauseMin`); con menos, esos días cuentan como
  normales. Los días parados y sin marcar (`pauseFrom()`) no cuentan como fallo, ni para los 66 días de hábito ni para los 21 de ganar
  hueco (`activeAge()`), ni rompen rachas; una semana con días parados y sin cumplir se salta en el porcentaje. La semana en que se para
  sigue pidiendo N días; la semana en que se retoma, menos, como la primera. Para retomar hace falta lo mismo que para crear uno (`resumeBlock()`: tope
  de 10, hueco libre y ninguno flojo; 409 `{reason, plan}`), pero un hábito vuelve como hábito y solo le cuenta el tope, salvo que al
  volver ya fuera flojo (`resumesAsHabit()`). «Deshacer» usa las mismas rutas: el mismo día no importa si otro va flojo, y deshacer un
  «retomar» deja la fecha en que se terminó (`endGoal()`).
- **Recordatorio al crear otro** (3.22.0): `/api/state` da `early`, cuántos terminados se dejaron pronto (`leftEarly()`: terminados en los últimos
  90 días, `RULES.earlyDays`, sin ser hábito y con menos de 66 días en marcha; terminado el mismo día en que se creó, no cuenta; los eliminados tampoco),
  sin cargar sus días. Con 2 o más, en «Nuevo objetivo» la fila «Retomar uno terminado» pasa a «¿Y si retomas uno?» con el
  número (`backRow()`). Solo recuerda: nunca bloquea ni pide confirmación, porque terminar es libre.
- **Camino a hábito** (3.21.0): `/api/state` da en cada objetivo `prog` (`progress()`: días en marcha, días hechos, porcentaje de 8 y de 4
  semanas, si va flojo, `ready`, si cumple las cuatro, y `ask`, si además toca preguntarlo).
- **«¿Te sale solo?»** (3.23.0, `goals.ask_on`, migración `0009`): cumplir para hábito (`habitReady()`) ya no lo cambia solo; sigue siendo objetivo,
  con su hueco y su aviso, hasta que se responde (`POST /api/goals/<id>/habit` `{answer}`): `yes` pasa a hábito; `no` guarda en `ask_on` la fecha de la próxima
  pregunta (`nextAsk()`, 4 semanas, `RULES.askGap`); `undo` deshace el sí y no toca `ask_on`. 409 si ya no cumple o está terminado. Retomar tras un parón de 7 días o más
  también lo aplaza 4 semanas; un terminar y deshacer no cambia nada. La vuelta de hábito a objetivo sigue siendo automática (`evaluate()`).
- **Repasos** (`src/repasos.js`, v20–22): calendario Leitner de los proyectos de estudio «Pruebas Ortopédicas» y
  «Fisiología humana». Plan aprobado en el doc «Plan: calendario de repasos compartido» (versión 10; la 9 hace que
  adelantar un atrasado o una alta como extra cuente como repaso normal: lo decide la sentencia de resultado de Claude, no la app;
  la 10 añade «Extra elegidos»: Claude busca por ID los puntos que manda «Pedir estos N»). Tablas `puntos`,
  `repasos`, `agenda` y `ajustes` (sin `owner`: solo las ve el correo de `ajustes.dueno`, que no va en el repo).
  Claude escribe `puntos` y `repasos` desde el chat de cada proyecto (conector de Cloudflare, directo a D1); la app solo
  los lee y no se marcan a mano. El cron (o `/api/state`, si falta) genera la `agenda` del día una vez (`agenda_generada`):
  hasta `max_por_proyecto` por proyecto, primero lo pendiente (más atrasado, ★, caja más baja) y luego las altas (puntos
  sin repasos, hasta `altas_por_dia`), con `INSERT OR IGNORE`. Un punto con un repaso de hoy no es atrasado ni entra en la agenda aunque su `proximo` siga atrás
  (`HECHO_HOY`: por si el chat guarda el repaso sin mover la fecha; mañana, si sigue sin moverse, vuelve a salir). Nivel del día (`level`): hechos de la agenda / previstos
  de los dos proyectos (< ½ Lo mínimo, A medias, todo Cumplido, todo + extra De más; nada previsto + extra = De más); los
  fallos no bajan el color; los días sin nada previsto salen con borde discontinuo y no rompen la racha. Aviso diario a
  `hora_aviso` (11:00) si queda algo, con atrasados si pasan de 2 días de máximo (`aviso_enviado`). Pestaña «Repasos»
  (libro, siempre la última): panel «Hoy toca repasar» con una fila por proyecto → hoja con los puntos de hoy y los
  próximos 7 días (3.15.2: como «Lo que viene», título fijo arriba, los puntos se desplazan en su recuadro y la leyenda, los próximos días, los recuentos y el botón quedan fijos debajo); tocar un punto cambia la hoja a su detalle (nombre completo, caja, ★, hoy; volver regresa a la lista) y
  bajo los puntos, la leyenda «Fallo ■■■ Acierto ⓘ» (sin rojo: el fallo es el verde más tenue) cambia la
  hoja a «¿Qué significa cada cosa?» (colores, ★, cajas, extra, altas); el bloque «Avance 3 % ›» (3.16.0, `progHTML()`: porcentaje de cajas subidas, cada punto 7 pasos, cajas 1–6 y retirado, alta 0 (`avance`); barra por tramos consolidados (4–6 o retirado, `fijos`) · aprendiendo (cajas 1–3) · altas, para que el verde se rellene de izquierda a derecha (3.17.3), con sus colores explicados en el bloque «Barra de avance» de «¿Qué significa cada cosa?» (3.17.4: un recuadro con la barra en miniatura y los tres colores en columnas; 3.17.5: los cuatro colores de los puntos en 2×2 y textos cortos, para que la hoja quepa sin desplazar también con la letra grande de Android); cambia la hoja a «Lo que viene»; debajo, la línea del ritmo, botón aparte, con los atrasados delante si hay: «Todo empezado hacia el 28 dic · ↑ 2 días» o, con fecha límite, «9 días de margen» / «Vas justo» / «Te falta 1 día · 1 extra al día y llegas», cambia la hoja a «Tu ritmo» (`ritHTML()`): la fecha en grande, la flecha frente a hace una semana, barritas de 14 días y hoy (discontinuas sin nada previsto) y la fila «Fecha límite · Opcional ›». «Todo empezado» es el primer repaso del último punto sin empezar, no cuándo estará todo consolidado. Ritmo (`ritmo` en `/api/state`: `hoy`, `antes`, `serie`): puntos empezados (primer repaso, extras incluidos) por día con algo previsto en la agenda o empezado, en los 14 días anteriores a hoy más hoy si ya se ha repasado; `antes`, lo mismo una semana atrás; con menos de 3 días medidos no hay ritmo y se usa `ultimaAlta` (la cuenta de «Próximos días» alargada hasta un año, «· 3 al día»). La app calcula fecha = hoy + ⌈por empezar / ritmo⌉ y la flecha con el mismo «por empezar» y el ritmo de antes. Fecha límite (`limite_<proyecto>` en `ajustes`, opcional; `PATCH /api/repasos` con `{limite:{p, fecha|null}}`): pantalla con atajos 1/2/3 meses y ruedas día y mes (el año, el de la próxima vez que llega esa fecha), «Quitar fecha» si hay, Cancelar | Guardar vuelven a «Tu ritmo»; el margen se cuenta hasta 2 semanas antes (`CONSOL`) para que dé tiempo a consolidar. Si al abrir la app la fecha se ha adelantado, aviso «Ortopédicas: lo adelantas N días · ¡bien!» (`etaMsg()`, `cd.eta` en el móvil, uno al día por proyecto; retrasarse no avisa). Volver: fecha límite → «Tu ritmo» → proyecto. La barra y la leyenda cambian la hoja a
  «Lo que viene» (`GET /api/repasos/lista?p=`, `repLista()`, se pide al abrirla): todos los puntos en el orden de la agenda,
  un grupo cada vez con pestañas fijas arriba (Atrasados, Siguientes altas numeradas, Programados por fecha, Retirados;
  solo los que tienen algo; «Hoy» si están en la agenda de hoy), con un buscador encima (3.17.0): «Buscar punto…» filtra al escribir por título y bloque (sin tildes ni
  mayúsculas, todas las palabras; `searchHits()`), y las pestañas pasan a filtrar los resultados (3.17.2: «Todos N» y solo las secciones con alguno, con su número y ✨ si hay
  sugeridos; `stabsHTML()`, `SH.sg`); «Todos» los agrupa por sección con un título («Atrasados · 1») y dentro van por relevancia; la última
  búsqueda ✨ (`SH.ai`) se guarda al borrar o cambiar el texto y un chip «✨ tema · N ›» bajo el buscador la recupera sin volver a llamar a la IA, y «✨ Por tema» (o Intro) pide a la IA los relacionados
  (`POST /api/repasos/buscar` `{p, q}` → `{tema, ids, sugeridos}`; `searchPoints()` en `src/ai.js`; solo se envían la búsqueda
  y el id, título, bloque y `se_puede_pedir` de los activos; hasta 20 en orden de relación; `sugeridos` (3.17.1): hasta 3 que
  la IA elige para repasar juntos porque se refuerzan entre sí (`extra`), completados con los más relacionados que se
  puedan pedir, y siempre dentro de `ids`), que se marcan con ✓ (sin pasar de 5, sumados a los ya elegidos) y el botón pasa a
  «Pedir estos 3 ↗»; buscando y sin nada marcado no sale el «Pedir 3 extra» genérico (solo «Repasar», si queda algo de hoy);
  si ningún resultado se puede pedir, la línea dice «ya están en lo de hoy»; los propuestos (`SH.sug`) llevan «✨ Sugerido» delante del bloque y, sin marcar, la
  casilla en verde tenue (`.pkr.sg`), en los resultados y en las pestañas (que llevan ✨ junto al nombre si tienen alguno),
  aunque se desmarquen o se borre la búsqueda; hasta otra búsqueda ✨ o hasta cerrar la hoja; sin clave, 503 y el botón ✨ desaparece; con fallo, 502 y queda el filtro; al cambiar el texto se vuelve
  al filtro; al escribir solo se repintan la lista y la línea de resultados (`updSearch()`), no el campo, la lista en su recuadro y el botón fijo abajo, para
  adelantarlos como extra pidiéndolo en Claude; tocar el número o la casilla de un atrasado, o de un alta o un programado que no son de hoy (programados desde 3.17.1), lo elige (v46: casilla discontinua con el número de las altas dentro; en los atrasados, vacía con «Hace N días» al lado; elegida, verde con ✓; filas `.pkr`; hasta 5, entre pestañas; se olvida al cerrar la hoja; v44) y el botón pasa a «Pedir estos N ↗», con «dame como extra: «título» [id], «título» [id]» (en el orden de la lista; Claude busca por el ID, porque un título puede llevar «»; plan versión 10); tocar el resto de la fila abre su detalle y volver regresa a la lista en el mismo sitio; si hay algo que adelantar (atrasados o altas que no
  son de hoy), abajo van «Pedir 3 extra ↗» | «Repasar ↗» mitad y mitad (v45: si hoy no queda nada pendiente en ese proyecto, «Repasar» no sale y el de pedir va solo, a lo ancho y en verde; en la hoja del proyecto, «Repasar en Claude» pasa a ser «Pedir 3 extra ↗»): el primero abre un chat nuevo en el proyecto con «dame 3
  extra» escrito (`extraLink()`, `claude.ai/new?project=<uuid>&q=…`); en Android por `intent://` a Chrome, porque la app de
  Claude pierde el proyecto con esa dirección y Chrome no (probado por Edu el 11/12); la hoja del proyecto lleva «Repasar en Claude ↗» (el detalle de un punto no lleva botón, desde v41: el repaso del día se hace en bloque y un enlace a un punto suelto haría dejar los demás), que abre un chat nuevo en el proyecto con «Vamos con el repaso de hoy» escrito (v42; refuerza que el primer mensaje empiece por los repasos, plan versión 8; `claudeLink()` y `extraLink()` usan `chatLink()`; en Android con un `intent://` a Chrome, como «Pedir 3 extra»; en el móvil de Edu está desactivado «Abrir enlaces compatibles» de la app de Claude, si no Chrome se los pasa a ella; `url_<proyecto>` en `ajustes`, solo
  `https://claude.ai/project/<uuid>`; sin fila no hay botón; las URL no van en el repo); tocar la pestaña activa abre sus ajustes (aviso, máximo al día, altas al día; `PATCH /api/repasos`).
  **Proyectos** (3.18.0): nombre, nombre corto y orden de cada proyecto en `ajustes` (`nombre_<p>`, `corto_<p>`, `orden_<p>`;
  antes estaban en el código, migración `0006`), como el enlace `url_<p>`; los escribe la app, no los chats de estudio
  (que solo escriben `puntos` y `repasos`). Sin nombre, el identificador con mayúscula y detrás de los que tienen orden.
  En los ajustes de Repasos, «Proyectos ›» lista los proyectos con puntos y cada uno abre su pantalla: Nombre (con ✨ Sugerir:
  `POST /api/repasos/nombre` `{p}` → `{nombre, corto, choca}`, `suggestProjectName()`; solo se envían el identificador, sus
  bloques, hasta 20 títulos y los nombres de los demás), Nombre corto y Enlace al proyecto de Claude, Cancelar | Guardar
  (`PATCH /api/repasos` con `{proyecto:{p, nombre, corto, url}}`). Ni el nombre ni el corto pueden coincidir con el nombre o el
  corto de otro proyecto (sin tildes, mayúsculas ni puntuación, `normName()`): la app lo avisa y el Worker responde 409
  `{choca}`. Los títulos «· hoy», «· ritmo» y «· todo» usan el nombre corto (3.18.2), para que quepan en una línea en el móvil. Un proyecto sin nombre o sin enlace (`prjTodo()`) lleva «Complétalo» en su tarjeta y, en su hoja, «Completa
  el proyecto ›», que abre su pantalla (volver regresa a la hoja del proyecto).
  **Días de descanso** (3.20.0): `ajustes.descanso`, máscara de 7 bits como la de los objetivos, para los dos proyectos a la vez
  y como mucho 3 (`REP_REST_MAX`, `validRepRest()`; `PATCH /api/repasos` con `{descanso}`, 400 si no vale). Esos días `genAgenda`
  no genera nada (nada previsto: borde discontinuo, no rompe la racha), el cron no avisa y lo que tocaba entra el siguiente día
  de repaso, primero lo más antiguo (lo que no quepa en el máximo queda atrasado, como siempre). Si hoy pasa a ser de descanso,
  se quita de la agenda de hoy lo que aún no se ha repasado; si deja de serlo, se genera. Los extra cuentan como De más.
  «Próximos días» los pone a 0 (en la app, «–» con borde discontinuo, `.next .rs`) y arrastra lo que vence a los siguientes;
  `ultimaAlta` también se los salta. En la app (`repRest()`), «Todo empezado» cuenta solo días de repaso (`addWork()`; el ritmo
  ya es por día con algo previsto) y «N extra al día y llegas», solo los días de repaso hasta la fecha (`workTo()`). La fila
  «Días de descanso ›» va en los ajustes de Repasos bajo «Proyectos» y usa la misma pantalla que los objetivos (`restHTML()`,
  `restMax()`); en un día de descanso, «Hoy toca repasar» dice «Día de descanso» y cada proyecto «Descanso · puedes pedir extra».
  Si las tablas no existen, `/api/state` sigue sin `repasos` y el cron no falla.
- CPU en el plan gratuito: 10 ms por invocación. El cron sin avisos gasta ~2 ms.

## Despliegue

**Workers Builds**: al fusionar en `main`, Cloudflare ejecuta `npx wrangler deploy`. Los cambios
entran siempre por pull request revisada por Edu. Los secretos (VAPID y `ANTHROPIC_API_KEY`) se conservan entre despliegues.
Cambios de esquema de D1: añadir el SQL a `schema.sql` (idempotente) y a `migrations/`, y aplicarlo aparte
antes de fusionar el código que lo usa.

**Acceso a la base de datos**: las sesiones de Claude Code de este proyecto se abren con el entorno «cloudflare» (antes
«escaleras»), compartido con Escaleras. Lleva guardado el token de Cloudflare, que el proxy añade solo a las peticiones a
`api.cloudflare.com` (no se ve ni hay que pedirlo): `POST /client/v4/accounts/<cuenta>/d1/database/<id>/query` con
`{"sql": "…"}`; el id de la base está en `wrangler.jsonc`.
- El token llega también a las bases de otros proyectos: desde aquí solo se toca `cuadraditos`.
- Cada cambio en la base necesita el visto bueno de Edu; las lecturas, no. Después de aplicarlo, comprobarlo con una lectura.
- En otro entorno (por ejemplo «Default») no hay token. Si además el conector de Cloudflare no trae `execute`, no se puede
  escribir: decírselo a Edu para que abra la sesión con «cloudflare» o pegue el SQL en la consola de D1.

Si cambia `public/sw.js` o cualquier archivo de la PWA, subir la versión para que el móvil coja la
nueva: `CACHE` en `sw.js` (`cuadraditos-v3.23.0`), `VERSION` en `index.html` (se ve abajo, «Sincronizado · v3.23.0»)
y `APP_VERSION` en `src/worker.js`. Las tres iguales; `npm test` lo comprueba (y que `VERSIONES.md` tenga su fila).
Un cambio que solo toca el Worker o la base de datos, sin la PWA, no sube la versión.

**Versionado `MAYOR.MENOR.ARREGLO`** (desde la 3.15.1, que era la v46). Lo decide Claude, no Edu: partir de la
versión de `main`, subir un solo número por pull request (aunque lleve varias cosas, manda la mayor) y poner los
de la derecha a 0:
- **ARREGLO** (3.15.1 → 3.15.2): corregir algo, ajustes visuales, textos, cambiar cómo se comporta algo que ya
  existía (v17 marco por dentro, v26 sin la línea gris, v28 abrir en Chrome, v41 quitar un botón).
- **MENOR** (3.15.2 → 3.16.0): algo nuevo que se ve y antes no estaba: una pantalla, una pestaña, un botón, una
  función (v19 premio al marcar, v20 Repasos, v24 apertura, v39 escritorio, v44 elegir extra).
- **MAYOR** (3.16.0 → 4.0.0): un rediseño de toda la app o un cambio que altera el significado de los datos ya
  guardados (v2 rediseño, v12 niveles nuevos). Añadir tablas o columnas sin tocar lo que hay es MENOR.
En la pull request, una línea «Versión X.Y.Z (tipo: motivo)» y una fila nueva arriba en `VERSIONES.md`.
Si la app abierta ve en `/api/state` una versión mayor que la suya (`newer()`: número a número, no como texto), sale el aviso flotante «Hay una
versión nueva · Actualizar» (5 s, deslizable) y además «· ● Actualizar» en verde junto a la versión, abajo,
que se queda hasta actualizar. Si no se actualiza, al abrir la app se pone al día sola.

## Demo pública

https://edugamboa.com/cuadraditos/ (GitHub Pages de este repo, origen «GitHub Actions»). La genera `tools/demo.mjs`
(`npm run demo`, sale en `demo-dist/`, ignorada por git) y la publica `.github/workflows/demo.yml` en cada push a `main`.
No toca `public/` ni el Worker: copia `public/index.html` con unos cambios de texto (rutas relativas, sin manifiesto,
sin service worker, sin avisos, «Demo con datos de ejemplo» en el pie) y mete delante la API simulada de
`tools/demo-api.js` con `src/rules.js` (las mismas reglas de constancia). Datos de ejemplo generados respecto a hoy,
guardados solo en el navegador (`cd.demo.db`; `?reset` los borra). Sin IA: «Sugerir» devuelve una lista fija; sin Repasos.
Cada cambio de `tools/demo.mjs` tiene que encajar exactamente una vez: si un cambio en `public/index.html` lo rompe,
`npm test` falla (lo ejecuta al final), y hay que ajustar `tools/demo.mjs`. La demo no sube la versión de la PWA.

## Pruebas

`npm test` — API, Access (firma, audiencia), recordatorios, cifrado e IA (API de Anthropic simulada), con D1 simulado (`node:sqlite`)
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

## Cómo está hecha la interfaz (rediseño del 04-12)

- **Una sola hoja inferior** (`#sheet`) cuyo contenido cambia: «Avisos y tema» (campana: avisos y tema
  Sistema/Claro/Oscuro, guardado en el móvil como `cd.theme` y aplicado en `<head>` sin parpadeo), objetivo (tocar la
  pestaña activa, con «⋯»; el «+» redondo fijo al principio de la fila de pestañas abre la misma hoja vacía) y confirmación de borrado.
  Arrastre con pointer events (se cierra pasado un tercio o con un gesto rápido; si no, rebota),
  `CloseWatcher` para el gesto de volver (Escape si no existe) y `inert` en la pantalla principal.
  Volver da un paso atrás en las pantallas interiores (`goBack()`: «Cómo lo haces», «Días de descanso», confirmación de borrado y
  «¿Es otro objetivo?» vuelven al objetivo; el detalle de un punto de Repasos vuelve a su lista y «Lo que viene», a su proyecto) y desde el objetivo cierra; arrastrar o tocar fuera cierra todo.
  Cada cambio de pantalla dentro de la hoja (`step()`/`slide()`) entra con un deslizamiento corto (180 ms, 16 px):
  adelante desde la derecha y atrás desde la izquierda, sea con el gesto o con un botón; abrir, cerrar o cambiar algo
  dentro de la misma pantalla no se anima, ni la altura de la hoja.
  Si el contenido no cabe (teclado abierto), se desplaza y solo se arrastra desde el asa.
  En «Avisos y tema» el orden es título, Tema, Avisos (texto y botones) y la lista de objetivos; todo
  fijo salvo la lista, que se desplaza dentro de su recuadro (desde ella no se arrastra la hoja).
- **Fila de pestañas**: se desplaza en horizontal y difumina (máscara de 28 px) solo el extremo por el que queda
  más que ver (`tabFade()`: clases `fl`/`fr` según el scroll), para que no se vean chips cortados en seco.
- **Hoja del objetivo sin desplazar** (3.21.1): tiene que caber entera en el móvil con todo activado. La hora del aviso se ve en su fila
  (`.hmb`) y se cambia en su pantalla «Hora del aviso» (`hourHTML()`, Cancelar | Aceptar; se guarda con el Guardar del objetivo); «Terminar o
  eliminar ›» (`leaveHTML()`) abre una pantalla con las dos opciones, para que abajo queden solo los botones principales (Cancelar | Guardar;
  lo pidió Edu); y los resúmenes de las filas, en una línea. Si se añade algo a esta hoja, volver a comprobar que cabe.
- **«¿Te sale solo?»** (3.23.0, `askHTML()`): sale sola tras cargar (`askSoon()`; hoja `ask`), una por apertura y día aunque cumplan varios, nunca con otra
  hoja abierta ni a los 10 s de venir de un aviso. Cerrarla sin responder es «Todavía no» (`leaveAsk()`), salvo en los primeros 0,6 s, en que un toque
  no cuenta como respuesta. En «Camino a hábito», la fila dice «¿Te sale solo?» o «Todavía no» con la barra llena y abre la misma pregunta dentro de la hoja del
  objetivo (ahí, volver o cerrar no responde nada).
- **Selector de hora**: ruedas con scroll-snap (horas 00–23, minutos de 5 en 5; flechas del teclado
  también). Una hora antigua que no sea múltiplo de 5 se conserva mientras no se toquen las ruedas.
- **Cuadrícula**: `layoutGraph()` calcula cuántas semanas caben y un tamaño de cuadrado entero, para
  que el desplazamiento (que encaja semana a semana) deje siempre columnas completas. Los nombres de
  mes solo se ven si caben enteros en lo visible (`updateMonths()`).
  En objetivos de menos de 7 días por semana, cada semana cumplida lleva detrás un fondo verde tenue
  (`.wk.met`) y la leyenda dice «N semanas cumplidas». Tocar el nombre del nivel del día (o la leyenda)
  abre «¿Qué significa cada color?», con el nivel de ese día resaltado. En Repasos esa hoja acaba con «Los cuadraditos de cada
  proyecto» (Pendiente, Fallo, Pista, Acierto, en dos columnas para que quepa sin desplazar; clase `.lg4`, no `.pk`, que es la casilla de «Lo que viene»).
- **Días de descanso**: en la hoja del objetivo, bajo «Días por semana», la fila «Días de descanso ›» (resumen: hasta 3 días por
  su nombre, si no «Todos menos …»; con 7 días por semana sale atenuada, «no queda ninguno») cambia la hoja a «Días de descanso»
  (`restHTML()`): L M X J V S D que se marcan y desmarcan, contador «2 de 2», los que ya no caben atenuados y, si se toca uno,
  «Ya tienes 2. Quita uno para elegir el viernes.»; Cancelar/Aceptar vuelven a la hoja del objetivo y se guarda con su Guardar.
  Si se suben los días por semana y ya no caben los descansos elegidos, se abre esa pantalla en modo «quitar» (`SH.rsPw`, título
  «Con 6 días cabe 1 descanso») y Aceptar no se activa hasta que caben; Cancelar deja los días como estaban. En Repasos, «Avisarme»
  añade «· nunca sábado ni domingo» (en los objetivos no, desde la 3.21.1: ya se ve en la fila de arriba). En un día de descanso sin marcar, la línea bajo «¿Cómo ha ido hoy?» dice «Día de descanso».
- **Terminar y «Terminados»** (3.21.0): en la hoja del objetivo, «Terminar o eliminar ›» → «Terminar objetivo» abre «¿Terminar «X»?»
  (`finHTML()`: «Así iba» con las últimas 4 semanas, racha, racha máxima y días hechos; si va flojo, propone bajar los días por semana, sin
  impedirlo) y deja un aviso con «Deshacer». La hoja `done` (`doneHTML()`) es la lista «Terminados» (minicuadrícula y racha máxima) y, al tocar
  uno, su detalle con la cuadrícula entera, por qué se puede o no retomar (`resumeWhy()`), «Retomar» y «Eliminar con su historial». Se llega desde
  la campana y desde el «+» («Retomar uno terminado»), solo si hay alguno; volver regresa a donde se abrió, con el nombre ya escrito. Los
  terminados (`DONE`) se piden al abrir la campana o el «+». En la cuadrícula, los días parados salen con borde discontinuo («Parado»)
  y «últimos 30 días» pasa a «30 días sin el parón».
- **Camino a hábito** (3.21.0, `habRow()`): bajo el título de la hoja del objetivo, una tarjeta de una línea con lo que más falta (días, días hechos o
  porcentaje; «Va flojo» si es el caso) y su barra; al tocarla, las cuatro condiciones con ✓. Se actualiza al abrir la hoja (`refreshProg()`). Los porcentajes, hacia
  abajo: 89,6 no es 90. En un hábito no sale.
- **Plan B**: en la hoja del objetivo, la fila «Cómo lo haces ›» cambia la hoja a «Cómo lo haces» (Normalmente +
  alternativas; Cancelar/Aceptar vuelven a la hoja del objetivo y se guarda todo con su Guardar). Si el objetivo
  tiene alternativas y el día está marcado, la línea bajo «¿Cómo ha ido hoy?» muestra con cuál se hizo; al tocarla
  sube «¿Cómo lo has hecho?». «Hecho» desde el aviso cuenta como la forma habitual.
  Las sugerencias de la IA se recuerdan mientras la app está abierta (por objetivo, nombre y forma habitual);
  un chip usado se oculta y vuelve si se quita esa alternativa.
- **Premio al marcar** (`celebrate()`): el cuadrado del día hace «pop» con una onda del color del nivel (la onda, `.rg`, va en `#board` y no en la cuadrícula, que la recortaba en la última columna; v45) y vibra
  un toque. Si con esa marca se cumple la semana (objetivos de menos de 7 días), la columna se llena de verde y
  destella, saltan cuadraditos de los cuatro verdes (nunca multicolor; no salen del recuadro), «N/N esta semana»
  rebota y el aviso dice «¡Semana cumplida! · N de N». Deshacer no celebra. Sin sonido. Solo transform/opacidad:
  nada cambia de tamaño; con «reducir movimiento» no hay animación.
- **Pantalla de apertura** (`#intro`): continúa la pantalla de carga de Android sin que se note: fondo `#0d1117` (el
  `background_color` del manifiesto) en los dos temas y el icono de la app (cuadrícula 3×3 de `tools/icons.mjs`) en el
  mismo sitio y tamaño, medidos en un vídeo del móvil de Edu: cuadrícula de 154 px CSS (`--a`), centrada en la pantalla
  entera: en la app instalada `--dy` = 24 − (alto de pantalla − alto de ventana) / 2, que supone la barra de gestos
  estándar de 24 px (con tres botones quedaría unos 12 px alto); si el dato no es razonable, −11 (lo medido). Chrome funde su pantalla de carga encima. El primer fotograma es igual al icono;
  luego sus cuadraditos se atenúan y se acentúan en ola diagonal (el del centro no; 1 s cada uno, 0,08 s entre diagonales, para que la primera ola acabe antes del fundido y no parezca que se apagan todos a la vez) y se funde al llegar `/api/state`
  (o fallar): mínimo 1,4 s desde la apertura, máximo 3 s. No sale al volver desde segundo plano. Si cambia el icono,
  cambiar también los colores y el patrón de la apertura.
- **Aviso flotante** (`#toast`): se descarta deslizándolo a cualquier lado (pasado un tercio o con
  gesto rápido; si no, rebota). Descartarlo no deshace nada; mientras se arrastra no caduca.
- **Barras de desplazamiento** propias en toda la app (`::-webkit-scrollbar`): finas, separadas del borde y sin entrar
  en las esquinas redondeadas (margen de 14 px arriba y abajo). Las pestañas, la cuadrícula y las ruedas siguen sin barra.
- **Escritorio** (v39; pantalla ≥ 760 px con ratón, `DESK`): la hoja es un panel lateral derecho de todo el alto (440 px)
  que forma parte de la vista: la principal se estrecha (`body.side`), no se oscurece ni queda `inert`, y la cuadrícula
  recalcula sus semanas. Sin asa ni arrastre; el botón de abajo (Cancelar | Guardar, «Repasar en Claude», «Pedir 3 extra») va siempre al pie del panel (3.18.1); se cierra con la X de arriba a la derecha (solo en escritorio, `.shx`), con Escape (un paso atrás) o al cambiar de pestaña. En las pantallas interiores sale arriba, a la altura de la X, «← adónde se vuelve» (`.shbk`, v45–46; `canBack()` con las mismas condiciones que `goBack()`, `backLabel()`: el proyecto, «Lo que viene» o el objetivo), que da un paso atrás como el gesto de volver; el título va debajo, a todo el ancho («Lo que viene» en vez de «Proyecto · todo»). Atajos fuera
  del panel (`shortcut()`): 1–4 nivel, 0 quita, ↑ ↓ un día, ← → una semana, Mayús + ← → objetivo; el pie los explica.
  Resaltado al pasar el ratón. En el móvil nada de esto aplica.
- **Escritorio ancho** (v40; ≥ 1280 px con ratón, `WIDE`): columna «Hoy» siempre visible a la derecha (360 px,
  `renderToday()`): una fila por objetivo (cuadrado de hoy, nivel, «2/4» de la semana; al pasar el ratón, los 4 niveles
  para marcar hoy sin cambiar de objetivo; tocarla lo lleva a la vista principal), una por proyecto de Repasos (abre su
  tarjeta) y el próximo aviso (mismas reglas que el cron: sin marcar, semana sin cumplir, no hábitos; Repasos solo si queda algo).
  En Repasos (3.17.7), las estadísticas marcan el alto de la fila, como en los objetivos: «Hoy toca repasar» se estira hasta ellas y los proyectos se reparten el hueco; con 3 o más, rejilla 2×2 (`.rps.g2`) con el nombre corto (`short`); desde 5, se desplaza en su recuadro.
  La columna usa la clase `.hoy` (no `.today`, que es el cuadrado de hoy de la cuadrícula). Las tarjetas ocupan su sitio con el mismo ancho. En escritorio la cuadrícula muestra
  el año entero si caben las 53 semanas con cuadrados de 11 px o más (hueco de 3 px; `layoutGraph()`).
- Nada de `tabular-nums` en las cifras: en Mona Sans cambia el «1» por uno con aspecto de máquina de escribir.
