# Historial de versiones

Versionado `MAYOR.MENOR.ARREGLO` (criterio en `CLAUDE.md`, apartado «Despliegue»). Hasta la v46 la
versión era un número único; la columna «Antes» da su equivalencia, reconstruida a partir de cada cambio.

| Versión | Antes | Qué cambió |
|---|---|---|
| 3.23.0 | — | «¿Te sale solo?»: un objetivo que cumple para ser hábito ya no pasa solo; la app lo pregunta al abrirla (una pregunta por apertura). «Todavía no», o cerrarla, lo deja igual y vuelve a preguntar en 4 semanas; mientras, se puede responder desde «Camino a hábito». Migración `0009` |
| 3.22.0 | — | Al crear un objetivo, si en los últimos 3 meses se han dejado 2 o más antes de los 66 días, la fila «Retomar uno terminado» lo recuerda: «¿Y si retomas uno?». No impide ni pregunta nada |
| 3.21.1 | — | La hoja del objetivo cabe entera en el móvil, sin desplazar: la hora del aviso se cambia en su propia pantalla, «Terminar o eliminar» es una fila que abre las dos opciones (abajo quedan solo Cancelar y Guardar) y «Camino a hábito» ocupa menos |
| 3.21.0 | — | «Terminar objetivo»: sale de las pestañas, no avisa y libera su hueco, con todo su historial en «Terminados» (campana), de donde se puede retomar; lo que estuvo parado (7 días o más) no cuenta como fallo. «Camino a hábito» en la hoja de cada objetivo: qué le falta para pasar a hábito |
| 3.20.0 | — | Días de descanso en Repasos, para los dos proyectos a la vez (hasta 3): sin agenda ni aviso, la racha no se rompe y lo que tocaba pasa al siguiente día. «Próximos días» y «Todo empezado» se los saltan |
| 3.19.0 | — | Días de descanso en cada objetivo de menos de 7 días por semana: esos días no avisa (se pueden marcar igual). Caben como mucho 7 − N; si se suben los días y ya no caben, se elige cuáles quitar. En la pantalla principal, «Día de descanso» bajo «¿Cómo ha ido hoy?» |
| 3.18.2 | — | Los títulos «· hoy», «· ritmo» y «· todo» de cada proyecto usan el nombre corto, para que quepan en una línea en el móvil |
| 3.18.1 | — | El «⋯» del chip activo se ve como botón (y en escritorio dice qué abre al pasar el ratón); «Editar» en la hoja de cada proyecto; «Proyectos ›» arriba en los ajustes de Repasos; Cancelar \| Guardar siempre a la vista si la hoja no cabe; en escritorio, el botón de abajo siempre al pie del panel, a la misma altura |
| 3.18.0 | — | Repasos: «Proyectos» en los ajustes (nombre, nombre corto con ✨ Sugerir sin repetir los de otro proyecto y enlace a Claude); un proyecto nuevo pide completarse en su tarjeta. Los nombres pasan del código a la base. En escritorio, las estadísticas de Repasos miden lo mismo que en los objetivos y, con 3 o más proyectos, van en rejilla 2×2 con el nombre corto |
| 3.17.6 | — | Repasos: «Los cuadraditos de cada proyecto» (en «¿Qué significa cada color?») vuelve a verse en 2×2; se descolocaba porque compartía clase con la casilla de «Lo que viene» |
| 3.17.5 | — | Repasos: «¿Qué significa cada cosa?» vuelve a caber sin desplazar con la letra grande de Android: los cuatro colores en dos columnas y textos más cortos |
| 3.17.4 | — | Repasos: «¿Qué significa cada cosa?» cabe sin desplazar: «Barra de avance» en un recuadro con la barra en miniatura y sus tres colores en columnas; notas más cortas |
| 3.17.3 | — | Repasos: la barra de Avance va de lo consolidado a lo pendiente (el verde se rellena de izquierda a derecha), también su leyenda; «¿Qué significa cada cosa?» explica sus tres colores en un bloque «Barra de avance» |
| 3.17.2 | — | Buscador de Repasos: buscando, las pestañas filtran los resultados («Todos» y cada sección con su número y ✨ si hay sugeridos); «Todos» los agrupa por sección; la última búsqueda ✨ se recupera con un chip tras borrar el campo; el aspa vuelve a vaciar el campo |
| 3.17.1 | — | Buscador de Repasos: los programados también se pueden elegir como extra; «✨ Por tema» marca hasta 3 que se refuerzan entre sí; los propuestos llevan «✨ Sugerido» aunque se desmarquen, también en las pestañas; buscando, sin «Pedir 3 extra» genérico |
| 3.17.0 | — | Repasos: buscador en «Lo que viene» (filtro al momento y «✨ Por tema», que busca lo relacionado con la IA y marca 3 extra para pedir) |
| 3.16.0 | — | Repasos: «Avance» en la hoja del proyecto (barra por tramos: altas, aprendiendo, consolidados) y «Tu ritmo»: cuándo estará todo empezado a tu ritmo real, con flecha frente a hace una semana y fecha límite opcional |
| 3.15.2 | — | La hoja del proyecto en Repasos: título fijo, los puntos de hoy se desplazan en su recuadro y lo de abajo queda fijo |
| 3.15.1 | v46 | Casilla discontinua con el número dentro; cabecera «← adónde se vuelve» en escritorio |
| 3.15.0 | v45 | «←» en escritorio, casilla para elegir extra, «Repasar» solo si queda algo hoy |
| 3.14.0 | v44 | En «Lo que viene» se eligen los puntos que pedir como extra |
| 3.13.3 | v43 | El cuadrado de hoy vuelve a su sitio; X en el panel de escritorio; próximo aviso con las reglas del cron |
| 3.13.2 | v42 | «Repasar en Claude» abre un chat nuevo con «Vamos con el repaso de hoy» escrito |
| 3.13.1 | v41 | El detalle de un punto de Repasos ya no lleva «Repasar en Claude» |
| 3.13.0 | v40 | Escritorio ancho: columna «Hoy» fija y el año entero en la cuadrícula |
| 3.12.0 | v39 | Versión de escritorio: panel lateral integrado y atajos de teclado |
| 3.11.2 | v38 | «Repasar en Claude» también se abre en Chrome en Android |
| 3.11.1 | v37 | «Lo que viene» entra de una vez, sin «Cargando…» ni salto |
| 3.11.0 | v36 | «Pedir 3 extra» en «Lo que viene» |
| 3.10.1 | v35 | Barras de desplazamiento finas que no entran en las esquinas |
| 3.10.0 | v34 | «Lo que viene» con pestañas fijas, un grupo cada vez |
| 3.9.1 | v33 | La línea de recuentos de Repasos usa los grupos de «Lo que viene» |
| 3.9.0 | v32 | Repasos: «Lo que viene» para adelantar atrasados y altas como extra |
| 3.8.7 | v31 | La D de domingo en la última fila |
| 3.8.6 | v30 | Las letras de los días coinciden con su fila |
| 3.8.5 | v29 | La ola de la apertura acaba antes del fundido |
| 3.8.4 | v28 | «Repasar en Claude» abre la app de Claude en Android |
| 3.8.3 | v27 | La apertura calcula en cada móvil cuánto subir el icono |
| 3.8.2 | v26 | Sin la línea gris arriba al abrir |
| 3.8.1 | v25 | Apertura sin salto y sin desplazamiento |
| 3.8.0 | v24 | Pantalla de apertura con el icono animado |
| 3.7.1 | v23 | Difuminado en los extremos de la fila de pestañas |
| 3.7.0 | v22 | Leyendas de Repasos y deslizamiento entre pantallas de la hoja |
| 3.6.0 | v21 | Repasos: detalle de cada punto y «Repasar en Claude» |
| 3.5.0 | v20 | Pestaña «Repasos» (calendario Leitner de los proyectos de estudio) |
| 3.4.0 | v19 | Premio al marcar el día y al cumplir la semana |
| 3.3.2 | v18 | Texto del aviso flotante centrado cuando no lleva acción |
| 3.3.1 | v17 | Marco del día seleccionado por dentro |
| 3.3.0 | v16 | Volver paso a paso, sugerencias recordadas y aviso flotante más fluido |
| 3.2.1 | v15 | Textos de la hoja del objetivo en una línea |
| 3.2.0 | v14 | IA para el plan B (sugerir alternativas y juicio al renombrar) |
| 3.1.0 | v13 | Plan B, semanas cumplidas en la cuadrícula y significado del nivel |
| 3.0.0 | v12 | Niveles nuevos (1–4), días por semana, huecos y hábitos (cambia el significado de los datos) |
| 2.2.1 | v11 | «Avisos y tema»: tema arriba y solo la lista se desplaza |
| 2.2.0 | v10 | Versión nueva: aviso flotante de 5 s además del «Actualizar» verde |
| 2.1.3 | v9 | Versión nueva: «Actualizar» discreto abajo |
| 2.1.2 | v8 | La hoja de la campana se llama «Avisos y tema» |
| 2.1.1 | v7 | El aviso deslizado ya no reaparece en diagonal |
| 2.1.0 | v3–v6 | Botón «+» fijo, «Avisarme cada día», aviso deslizable, versión visible, aviso de actualización y tema |
| 2.0.0 | v2 | Rediseño del 04-12: hojas inferiores, selector de hora propio y cuadrícula sin cortes |
| 1.0.0 | v1 | Primera versión (03-12): PWA, Worker con D1 y recordatorios Web Push |
