// Repasos (Leitner) de los proyectos de estudio: agenda del día, nivel de cada día y aviso.
// Plan aprobado: «Plan: calendario de repasos compartido», versión 4.
// Claude escribe `puntos` y `repasos` desde el chat de cada proyecto (conector de Cloudflare);
// aquí solo se leen, salvo `agenda` (la genera el Worker) y `ajustes`.
import { addDays, restOn, restCount } from './rules.js';

export const REP_DEFAULTS = { max_por_proyecto: 3, altas_por_dia: 3, hora_aviso: '11:00' };
// Días de descanso de Repasos (los dos proyectos a la vez): máscara de 7 bits como la de los objetivos
// (bit 0 = lunes … bit 6 = domingo), en `ajustes.descanso`. Como mucho 3, para repasar al menos 4 días a la semana.
export const REP_REST_MAX = 3;
export const validRepRest = (r) => Number.isInteger(r) && r >= 0 && r <= 127 && restCount(r) <= REP_REST_MAX;
// Nombre, nombre corto y orden de cada proyecto: en `ajustes` (nombre_<p>, corto_<p>, orden_<p>), que se
// ponen desde la app (Ajustes de Repasos › Proyectos). Sin nombre, el identificador con mayúscula, y la app
// pide completarlo. Orden: el de `orden_<p>`; los que no lo tienen, detrás y por identificador.
const cap = (p) => p.charAt(0).toUpperCase() + p.slice(1);
export function projInfo(aj, p) {
  const n = aj?.nombres?.[p] || {};
  return { name: n.nombre || cap(p), short: n.corto || n.nombre || cap(p), named: !!(n.nombre && n.corto) };
}
const byOrder = (aj) => (a, b) => {
  const o = (p) => aj?.nombres?.[p]?.orden ?? Infinity;
  return (o(a) - o(b)) || a.localeCompare(b);
};
// Proyectos con algún punto (activo o retirado), en su orden
export async function projIds(env, aj) {
  return (await env.DB.prepare('SELECT DISTINCT proyecto FROM puntos').all()).results.map((r) => r.proyecto).sort(byOrder(aj));
}
// ¿Choca este nombre (o este corto) con el de otro proyecto? Devuelve el nombre con el que choca, o null.
export function nameClash(aj, ids, p, nombre, corto) {
  for (const o of ids) {
    if (o === p) continue;
    const i = projInfo(aj, o);
    for (const x of [i.name, i.short]) if (normName(x) && (normName(x) === normName(nombre) || normName(x) === normName(corto))) return x;
  }
  return null;
}
// Para comparar nombres: sin tildes, mayúsculas, espacios ni puntuación («Fisiología» = «fisiologia.»)
export const normName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]+/g, '');

// ¿Ya tiene un repaso hoy? Un punto repasado hoy no es atrasado aunque su `proximo` siga en el pasado (si el chat
// guardara el repaso sin mover la fecha): no sale en atrasados ni entra en la agenda. Mañana, si la fecha sigue
// sin moverse, vuelve a salir atrasado. ?1 = hoy.
const HECHO_HOY = 'EXISTS (SELECT 1 FROM repasos rh WHERE rh.punto_id = p.id AND rh.fecha = ?1)';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PROJECT_URL = /^https:\/\/claude\.ai\/project\/[0-9a-f-]{36}$/;

// Ajustes con sus valores por defecto. hora_aviso '' = sin aviso.
export async function readAjustes(env) {
  const rows = (await env.DB.prepare('SELECT clave, valor FROM ajustes').all()).results;
  const a = Object.fromEntries(rows.map((r) => [r.clave, r.valor]));
  const int = (k, lo, hi) => { const n = parseInt(a[k], 10); return Number.isInteger(n) && n >= lo && n <= hi ? n : REP_DEFAULTS[k]; };
  return {
    dueno: (a.dueno || '').trim().toLowerCase() || null,
    max: int('max_por_proyecto', 1, 9),
    altas: int('altas_por_dia', 0, 9),
    hora: 'hora_aviso' in a ? a.hora_aviso : REP_DEFAULTS.hora_aviso,
    generada: a.agenda_generada || null,
    avisado: a.aviso_enviado || null,
    descanso: validRepRest(parseInt(a.descanso, 10)) ? parseInt(a.descanso, 10) : 0,
    // Enlace al proyecto de Claude de cada uno (url_<proyecto>); solo direcciones de proyectos de claude.ai
    urls: Object.fromEntries(rows.filter((r) => r.clave.startsWith('url_') && PROJECT_URL.test(r.valor || ''))
      .map((r) => [r.clave.slice(4), r.valor])),
    // Fecha límite opcional de cada proyecto (limite_<proyecto>, AAAA-MM-DD); vacía o sin fila = sin fecha
    limites: Object.fromEntries(rows.filter((r) => r.clave.startsWith('limite_') && DATE_RE.test(r.valor || ''))
      .map((r) => [r.clave.slice(7), r.valor])),
    // Nombre largo, corto y orden de cada proyecto (nombre_<p>, corto_<p>, orden_<p>)
    nombres: rows.reduce((o, r) => {
      const m = /^(nombre|corto|orden)_([a-z0-9_-]{1,40})$/.exec(r.clave);
      if (!m || !String(r.valor || '').trim()) return o;
      const v = m[1] === 'orden' ? parseInt(r.valor, 10) : String(r.valor).trim();
      if (m[1] === 'orden' && !Number.isInteger(v)) return o;
      (o[m[2]] ??= {})[m[1]] = v;
      return o;
    }, {}),
  };
}
export async function setAjuste(env, clave, valor) {
  await env.DB.prepare('INSERT INTO ajustes (clave, valor) VALUES (?1, ?2) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor')
    .bind(clave, String(valor)).run();
}

// Agenda del día: por proyecto, hasta `max` puntos en total. Primero lo pendiente (más atrasado,
// después ★, después caja más baja); después las altas (puntos sin ningún repaso) en los huecos
// libres, como mucho `altas` al día, por orden de `proximo` (que en ellas solo ordena). Las altas
// esperando turno no cuentan como atrasados. INSERT OR IGNORE: repetir no duplica.
// Un día de descanso no lleva agenda (nada previsto: borde discontinuo, no rompe la racha); lo que tocaba
// entra el siguiente día de repaso, primero lo más antiguo.
export async function genAgenda(env, day, aj) {
  if (restOn(aj.descanso, day)) { await setAjuste(env, 'agenda_generada', day); return; }
  const projs = (await env.DB.prepare('SELECT DISTINCT proyecto FROM puntos WHERE activo = 1').all()).results.map((r) => r.proyecto);
  for (const p of projs) {
    const have = await env.DB.prepare('SELECT COUNT(*) AS n FROM agenda a JOIN puntos p ON p.id = a.punto_id WHERE a.fecha = ?1 AND p.proyecto = ?2')
      .bind(day, p).first('n');
    let room = aj.max - have;
    if (room <= 0) continue;
    const base = 'SELECT p.id FROM puntos p WHERE p.activo = 1 AND p.proyecto = ?1 AND p.id NOT IN (SELECT punto_id FROM agenda WHERE fecha = ?2)';
    const pend = (await env.DB.prepare(`${base} AND p.proximo <= ?2 AND EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id) AND NOT ${HECHO_HOY.replace('?1', '?2')} ORDER BY p.proximo, p.estrella DESC, p.caja, p.id LIMIT ?3`)
      .bind(p, day, room).all()).results;
    room -= pend.length;
    // Altas: en el orden de `proximo` (en ellas solo ordena: entran en cuanto hay hueco)
    const nuevos = room > 0 && aj.altas > 0 ? (await env.DB.prepare(`${base} AND NOT EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id) ORDER BY p.proximo, p.estrella DESC, p.creado, p.id LIMIT ?3`)
      .bind(p, day, Math.min(room, aj.altas)).all()).results : [];
    for (const r of [...pend, ...nuevos]) {
      await env.DB.prepare('INSERT OR IGNORE INTO agenda (fecha, punto_id) VALUES (?1, ?2)').bind(day, r.id).run();
    }
  }
  await setAjuste(env, 'agenda_generada', day);
}

// Nivel del día: cuánto se repasó, no cómo salió (sección 10 del plan).
// prev = puntos en la agenda; done = de ellos, con resultado ese día; extra = resultados fuera de la agenda.
export function level(done, prev, extra) {
  if (!prev) return extra ? 4 : 0;
  if (!done) return extra ? 1 : 0;
  if (done >= prev) return extra ? 4 : 3;
  return done * 2 < prev ? 1 : 2;
}

// Hoy (pendientes de la agenda) y atrasados por proyecto: lo que usan el aviso y el panel
async function todayCounts(env, day) {
  const pend = (await env.DB.prepare(
    `SELECT p.proyecto, COUNT(*) AS n FROM agenda a JOIN puntos p ON p.id = a.punto_id
     WHERE a.fecha = ?1 AND NOT EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = a.punto_id AND r.fecha = ?1)
     GROUP BY p.proyecto`).bind(day).all()).results;
  const late = (await env.DB.prepare(
    `SELECT p.proyecto, COUNT(*) AS n FROM puntos p
     WHERE p.activo = 1 AND p.proximo <= ?1 AND EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id)
       AND p.id NOT IN (SELECT punto_id FROM agenda WHERE fecha = ?1) AND NOT ${HECHO_HOY}
     GROUP BY p.proyecto`).bind(day).all()).results;
  return { pend: Object.fromEntries(pend.map((r) => [r.proyecto, r.n])), late: Object.fromEntries(late.map((r) => [r.proyecto, r.n])) };
}

// Texto del aviso: «Hoy: 3 de Ortopédicas, 2 de Fisiología · Ortopédicas: 7 atrasados»
// (atrasados solo si pasan de 2 días de máximo). null = nada que avisar.
export function avisoText(c, max, aj) {
  const ps = [...new Set([...Object.keys(c.pend), ...Object.keys(c.late)])].sort(byOrder(aj));
  const sh = (p) => projInfo(aj, p).short;
  const hoy = ps.filter((p) => c.pend[p]).map((p) => `${c.pend[p]} de ${sh(p)}`);
  const late = ps.filter((p) => c.late[p] > 2 * max).map((p) => `${sh(p)}: ${c.late[p]} atrasados`);
  if (!hoy.length && !late.length) return null;
  return [hoy.length ? 'Hoy: ' + hoy.join(', ') : 'Hoy no toca nada', ...late].join(' · ');
}

// Hasta cuántos días se mira adelante para saber cuándo entra la última alta
const HORIZONTE = 366;

// Estado para la app (solo el dueño): cuadrícula, hoy por proyecto, previsión y ajustes.
// Si la agenda de hoy no está generada (el cron no pasó), se genera aquí.
export async function repState(env, today, aj) {
  if (aj.generada !== today) await genAgenda(env, today, aj);
  const from = addDays(today, -371);
  const q = async (s, ...b) => (await env.DB.prepare(s).bind(...b).all()).results;
  const prev = await q('SELECT fecha, COUNT(*) AS n FROM agenda WHERE fecha >= ?1 AND fecha <= ?2 GROUP BY fecha', from, today);
  const done = await q(
    `SELECT a.fecha, COUNT(*) AS n FROM agenda a
     WHERE a.fecha >= ?1 AND a.fecha <= ?2 AND EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = a.punto_id AND r.fecha = a.fecha)
     GROUP BY a.fecha`, from, today);
  const extra = await q(
    `SELECT r.fecha, COUNT(*) AS n FROM repasos r
     WHERE r.fecha >= ?1 AND r.fecha <= ?2 AND NOT EXISTS (SELECT 1 FROM agenda a WHERE a.fecha = r.fecha AND a.punto_id = r.punto_id)
     GROUP BY r.fecha`, from, today);
  const first = await env.DB.prepare('SELECT MIN(fecha) AS f FROM agenda').first('f');
  const D = {};
  const put = (rows, i) => { for (const r of rows) (D[r.fecha] ??= [0, 0, 0])[i] = r.n; };
  put(done, 0); put(prev, 1); put(extra, 2);
  const days = {}, free = [];
  for (const [k, [d, p, e]] of Object.entries(D)) { const v = level(d, p, e); if (v) days[k] = v; }
  // Días sin nada previsto ni hecho desde la primera agenda: borde discontinuo (no rompen la racha)
  if (first) for (let k = first > from ? first : from; k <= today; k = addDays(k, 1)) if (!D[k]?.[1] && !days[k]) free.push(k);

  // Hoy: lo de la agenda (con su resultado, si ya lo tiene) y lo hecho fuera de ella
  const items = await q(
    `SELECT p.id, p.proyecto, p.titulo, p.bloque, p.estrella, p.caja,
       (SELECT r.resultado FROM repasos r WHERE r.punto_id = p.id AND r.fecha = ?1 ORDER BY r.id DESC LIMIT 1) AS resultado,
       (SELECT r.caja_antes FROM repasos r WHERE r.punto_id = p.id AND r.fecha = ?1 ORDER BY r.id DESC LIMIT 1) AS caja_antes,
       0 AS extra, NOT EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id) AS nuevo
     FROM agenda a JOIN puntos p ON p.id = a.punto_id WHERE a.fecha = ?1
     UNION ALL
     SELECT p.id, p.proyecto, p.titulo, p.bloque, p.estrella, p.caja, r.resultado, r.caja_antes, 1 AS extra, 0 AS nuevo
     FROM repasos r JOIN puntos p ON p.id = r.punto_id
     WHERE r.fecha = ?1 AND NOT EXISTS (SELECT 1 FROM agenda a WHERE a.fecha = ?1 AND a.punto_id = r.punto_id)`, today);
  const counts = await q(
    `SELECT proyecto, SUM(activo = 1) AS activos, SUM(activo = 0) AS retirados,
       SUM(activo = 1 AND NOT EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id)) AS nuevos,
       SUM(activo = 1 AND caja >= 4 AND EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id)) AS fijos,
       SUM(CASE WHEN activo = 0 THEN 7 WHEN EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id) THEN MIN(MAX(caja, 1), 6) ELSE 0 END) AS pasos
     FROM puntos p GROUP BY proyecto`);
  const due = await q(
    `SELECT proyecto, proximo, COUNT(*) AS n FROM puntos p
     WHERE activo = 1 AND proximo <= ?1 AND EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id)
     GROUP BY proyecto, proximo`, addDays(today, HORIZONTE));
  const { late } = await todayCounts(env, today);
  // Ritmo: puntos empezados (su primer repaso, extras incluidos) por día con algo previsto o hecho, en los
  // 14 días anteriores a hoy más hoy si ya se ha repasado algo. Los días sin nada previsto no cuentan.
  // `antes`: lo mismo una semana atrás, para la flecha (¿vas más rápido o más despacio que hace 7 días?).
  const desde = addDays(today, -21);
  const firsts = await q(
    `SELECT proyecto, f, COUNT(*) AS n FROM (SELECT p.proyecto, MIN(r.fecha) AS f FROM repasos r JOIN puntos p ON p.id = r.punto_id GROUP BY r.punto_id)
     WHERE f >= ?1 GROUP BY proyecto, f`, desde);
  const prevD = await q(
    `SELECT p.proyecto, a.fecha, COUNT(*) AS n FROM agenda a JOIN puntos p ON p.id = a.punto_id WHERE a.fecha >= ?1 GROUP BY p.proyecto, a.fecha`, desde);
  const hoyHecho = new Set((await q(
    'SELECT DISTINCT p.proyecto FROM repasos r JOIN puntos p ON p.id = r.punto_id WHERE r.fecha = ?1', today)).map((r) => r.proyecto));

  const projects = counts.map((c) => c.proyecto).sort(byOrder(aj)).map((p) => {
    const c = counts.find((x) => x.proyecto === p);
    const its = items.filter((x) => x.proyecto === p)
      .map(({ id, titulo, bloque, estrella, caja, resultado, caja_antes, extra }) => ({ id, titulo, bloque, star: !!estrella, caja, caja_antes, resultado, extra: !!extra }))
      .sort((a, b) => a.extra - b.extra || (a.resultado ? 0 : 1) - (b.resultado ? 0 : 1));
    // Próximos 7 días: lo que vence cada día más lo que arrastra, hasta el máximo; las altas llenan los huecos
    let carry = due.filter((x) => x.proyecto === p && x.proximo <= today).reduce((s, x) => s + x.n, 0);
    // Las altas de hoy aún sin hacer se harán hoy: no cuentan para los próximos días
    let nuevos = Math.max(0, (c.nuevos || 0) - items.filter((x) => x.proyecto === p && x.nuevo).length);
    // La misma cuenta sigue después de la semana, hasta que entra la última alta (`ultimaAlta`: el día de su
    // primer repaso; hoy si las que quedan están en la agenda de hoy; null si no hay altas o no entran en un año).
    // Solo cuenta los repasos ya fechados, no los que traerán las altas nuevas: es la fecha más temprana posible.
    let ultimaAlta = c.nuevos && !nuevos ? today : null;
    const next = [];
    for (let i = 1; i <= HORIZONTE && (i <= 7 || nuevos > 0); i++) {
      const k = addDays(today, i);
      carry += due.filter((x) => x.proyecto === p && x.proximo === k).reduce((s, x) => s + x.n, 0);
      // Día de descanso: no se repasa nada; lo que vence pasa al siguiente
      if (restOn(aj.descanso, k)) { if (i <= 7) next.push(0); continue; }
      const n = Math.min(aj.max, carry); carry -= n;
      const alt = Math.min(aj.altas, aj.max - n, nuevos); nuevos -= alt;
      if (alt && !nuevos) ultimaAlta = k;
      if (i <= 7) next.push(n + alt);
    }
    // Avance: hechos / posibles; cada punto da 7 pasos (cajas 1 a 6 y retirado), un alta 0
    const total = (c.activos || 0) + (c.retirados || 0);
    const empezados = (k) => firsts.find((x) => x.proyecto === p && x.f === k)?.n || 0;
    const activo = (k) => !!prevD.find((x) => x.proyecto === p && x.fecha === k) || empezados(k) > 0;
    // Ritmo de los 14 días que acaban en `fin` (y hoy, si cuenta); null con menos de 3 días con algo previsto
    const pace = (fin, conHoy) => {
      let n = 0, d = 0;
      for (let i = 0; i < 14; i++) { const k = addDays(fin, -i); if (activo(k)) { n += empezados(k); d++; } }
      if (conHoy) { n += empezados(today); d++; }
      return d >= 3 ? n / d : null;
    };
    const conHoy = hoyHecho.has(p);
    // Serie para las barritas: 14 días y hoy; null = sin nada previsto ese día (o hoy, si aún no se ha repasado)
    const serie = [];
    for (let i = 14; i >= 1; i--) { const k = addDays(today, -i); serie.push(activo(k) ? empezados(k) : null); }
    serie.push(conHoy ? empezados(today) : null);
    const ritmo = { hoy: pace(addDays(today, -1), conHoy), antes: pace(addDays(today, -8), false), serie };
    return { id: p, ...projInfo(aj, p), url: aj.urls?.[p] || null, items: its, late: late[p] || 0, next,
      activos: c.activos || 0, retirados: c.retirados || 0, nuevos: c.nuevos || 0,
      fijos: c.fijos || 0, avance: total ? (c.pasos || 0) / (7 * total) : 0, ultimaAlta, ritmo, limite: aj.limites?.[p] || null };
  });
  return {
    since: first || today, days, free, detail: D, projects,
    ajustes: { hora: aj.hora || null, max: aj.max, altas: aj.altas, descanso: aj.descanso },
  };
}

// «Lo que viene» de un proyecto (tocar «45 activos · … · 1 atrasado»): todos sus puntos, en el orden en que
// los sacaría la agenda, para adelantarlos como extra. Grupos que suman los activos (más los retirados):
// late = atrasados (fuera de la agenda de hoy y sin repaso hoy), altas = sin ningún repaso, prox = con repasos y al día
// (hoy en la agenda o más adelante), ret = retirados. `hoy` = está en la agenda de hoy.
export async function repLista(env, today, p, aj) {
  if (aj.generada !== today) await genAgenda(env, today, aj);
  const rows = (await env.DB.prepare(
    `SELECT p.id, p.titulo, p.bloque, p.estrella, p.caja, p.proximo, p.activo, p.creado,
       EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = p.id) AS visto,
       EXISTS (SELECT 1 FROM agenda a WHERE a.fecha = ?2 AND a.punto_id = p.id) AS hoy,
       (SELECT MAX(r.fecha) FROM repasos r WHERE r.punto_id = p.id) AS ultimo,
       ${HECHO_HOY.replace('?1', '?2')} AS hecho
     FROM puntos p WHERE p.proyecto = ?1`).bind(p, today).all()).results;
  const it = (r) => ({ id: r.id, titulo: r.titulo, bloque: r.bloque, star: !!r.estrella, caja: r.caja, proximo: r.proximo, hoy: !!r.hoy });
  const cmp = (...ks) => (a, b) => { for (const k of ks) { const d = k(a, b); if (d) return d; } return 0; };
  const by = (f) => (a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0);
  const act = rows.filter((r) => r.activo === 1);
  // Mismo orden que genAgenda: atrasados por fecha, ★, caja; altas (las de hoy primero) por fecha, ★, creación
  // Atrasados: ni en la agenda de hoy ni repasados hoy (HECHO_HOY)
  const late = act.filter((r) => r.visto && !r.hoy && !r.hecho && r.proximo <= today)
    .sort(cmp(by((r) => r.proximo), (a, b) => b.estrella - a.estrella, (a, b) => a.caja - b.caja, by((r) => r.id)));
  const altas = act.filter((r) => !r.visto)
    .sort(cmp((a, b) => b.hoy - a.hoy, by((r) => r.proximo), (a, b) => b.estrella - a.estrella, by((r) => r.creado), by((r) => r.id)));
  const prox = act.filter((r) => r.visto && (r.hoy || r.hecho || r.proximo > today))
    .sort(cmp((a, b) => b.hoy - a.hoy, by((r) => r.proximo), (a, b) => b.estrella - a.estrella, (a, b) => a.caja - b.caja, by((r) => r.id)));
  const ret = rows.filter((r) => r.activo !== 1).sort(cmp(by((r) => r.ultimo || ''), by((r) => r.id))).reverse();
  return { id: p, name: projInfo(aj, p).name, late: late.map(it), altas: altas.map(it), prox: prox.map(it), ret: ret.map(it) };
}

// Cron (cada 5 min): agenda al cambiar de día y aviso a su hora (una vez al día, dentro de la hora
// siguiente y solo si queda algo). Devuelve el aviso a enviar al dueño, o null.
export async function repCron(env, now) {
  const aj = await readAjustes(env);
  if (!aj.dueno) return null;
  if (aj.generada !== now.date) await genAgenda(env, now.date, aj);
  if (!aj.hora || now.hm < aj.hora || aj.avisado === now.date || restOn(aj.descanso, now.date)) return null;
  await setAjuste(env, 'aviso_enviado', now.date);
  const m = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3);
  if (m(now.hm) - m(aj.hora) >= 60) return null;
  const body = avisoText(await todayCounts(env, now.date), aj.max, aj);
  return body && { owner: aj.dueno, body };
}
