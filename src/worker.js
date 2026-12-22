// Cuadraditos: PWA + API + recordatorios (Web Push) en un único Worker.
// Todo el dominio va detrás de Cloudflare Access; el Worker comprueba además la firma
// del token de Access en cada llamada a /api (y saca de ahí el correo = dueño de los datos).
import { sendPush, validEndpoint, validKeys, unb64u } from './push.js';
import { evaluate, monday, weekTarget, progress, endGoal, resumeGoal, resumeBlock, resumesAsHabit, leftEarly, habitReady, nextAsk, validRest, restOn } from './rules.js';
import { suggestAlternatives, judgeRename, sameText, searchPoints, suggestProjectName } from './ai.js';
import { readAjustes, setAjuste, repState, repCron, repLista, genAgenda, validRepRest, DATE_RE, PROJECT_URL, projIds, projInfo, nameClash } from './repasos.js';

const APP_VERSION = '3.23.0';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PUBLIC_PATHS = new Set(['/manifest.json', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/icon-badge.png']);
const dec = new TextDecoder();
const enc = new TextEncoder();

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const fail = (msg, status = 400) => json({ error: msg }, status);

// ---------- Access ----------
let certs = null, certsAt = 0;
async function accessKeys(env, force) {
  if (force || !certs || Date.now() - certsAt > 3600e3) {
    const r = await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`);
    certs = (await r.json()).keys || [];
    certsAt = Date.now();
  }
  return certs;
}

async function accessEmail(req, env) {
  const jwt = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const [h, p, s] = parts;
    const head = JSON.parse(dec.decode(unb64u(h)));
    const pay = JSON.parse(dec.decode(unb64u(p)));
    const aud = Array.isArray(pay.aud) ? pay.aud : [pay.aud];
    if (!aud.includes(env.ACCESS_AUD)) return null;
    if (pay.iss !== `https://${env.ACCESS_TEAM}`) return null;
    if (!pay.exp || pay.exp * 1000 < Date.now()) return null;
    let jwk = (await accessKeys(env)).find((k) => k.kid === head.kid);
    if (!jwk) jwk = (await accessKeys(env, true)).find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64u(s), enc.encode(`${h}.${p}`));
    return ok && pay.email ? String(pay.email).toLowerCase() : null;
  } catch { return null; }
}

// ---------- Hora de Madrid ----------
function madridNow(d = new Date()) {
  const f = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${f.year}-${f.month}-${f.day}`, hm: `${f.hour}:${f.minute}` };
}
const mins = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3);

// ---------- API ----------
async function ownGoal(env, owner, id) {
  return env.DB.prepare('SELECT * FROM goals WHERE id = ?1 AND owner = ?2').bind(id, owner).first();
}

const validPerWeek = (n) => Number.isInteger(n) && n >= 1 && n <= 7;
const NO_ADD = {
  cap: 'Has llegado al máximo de objetivos y hábitos',
  risk: 'Primero recupera el ritmo de tus objetivos',
  slots: 'No te quedan huecos libres',
};

// Objetivos de una persona con sus días: en marcha (ended = 0) o terminados (1)
async function loadGoals(env, owner, ended) {
  const goals = (await env.DB.prepare(
    'SELECT id, name, created, reminder, per_week, rest, habit_since, usual, alts, ended, pauses, ask_on FROM goals WHERE owner = ?1 AND deleted_at IS NULL AND (ended IS NOT NULL) = ?2 ORDER BY sort, created, id'
  ).bind(owner, ended).all()).results;
  const days = (await env.DB.prepare(
    'SELECT d.goal_id, d.day, d.level, d.how FROM days d JOIN goals g ON g.id = d.goal_id WHERE g.owner = ?1 AND g.deleted_at IS NULL AND (g.ended IS NOT NULL) = ?2'
  ).bind(owner, ended).all()).results;
  const byId = Object.fromEntries(goals.map((g) => [g.id, g]));
  for (const g of goals) { g.days = {}; g.hows = {}; g.alts = parseAlts(g.alts); g.pauses = parsePauses(g.pauses); }
  for (const d of days) {
    const g = byId[d.goal_id]; if (!g) continue;
    g.days[d.day] = d.level;
    if (d.how) g.hows[d.day] = d.how;
  }
  return goals;
}
const goalDays = async (env, id) => Object.fromEntries((await env.DB.prepare('SELECT day, level FROM days WHERE goal_id = ?1').bind(id).all()).results.map((d) => [d.day, d.level]));
function parsePauses(v) { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }

// Objetivos con sus días, aplicando las reglas de constancia (rules.js): guarda los cambios
// de hábito y los huecos ganados, y devuelve el plan (huecos, si se puede añadir otro…).
// Los terminados no entran (ni cuentan para nada): solo cuántos hay (done) y cuántos se dejaron pronto
// (early, leftEarly: para recordarlo al crear otro), sin cargar sus días; su historial va aparte, en /api/done.
async function ownerState(env, owner) {
  const today = madridNow().date;
  const goals = await loadGoals(env, owner, 0);
  const acc = await env.DB.prepare('SELECT slots, slot_at FROM accounts WHERE owner = ?1').bind(owner).first();
  const ev = evaluate(goals, acc, today);
  for (const [id, since] of Object.entries(ev.habits)) {
    await env.DB.prepare('UPDATE goals SET habit_since = ?2 WHERE id = ?1').bind(id, since).run();
    goals.find((g) => g.id === id).habit_since = since;
  }
  if (!acc || ev.earned) {
    await env.DB.prepare('INSERT INTO accounts (owner, slots, slot_at) VALUES (?1, ?2, ?3) ON CONFLICT (owner) DO UPDATE SET slots = excluded.slots, slot_at = excluded.slot_at')
      .bind(owner, ev.acc.slots, ev.acc.slot_at).run();
  }
  for (const g of goals) g.prog = progress(g, today);
  const ended = (await env.DB.prepare('SELECT created, ended, habit_since, pauses FROM goals WHERE owner = ?1 AND deleted_at IS NULL AND ended IS NOT NULL').bind(owner).all()).results;
  const early = ended.filter((g) => leftEarly({ ...g, pauses: parsePauses(g.pauses) }, today)).length;
  return { goals, plan: ev.plan, earned: ev.earned, done: ended.length, early };
}

// Plan B: forma habitual (texto corto o null) y hasta 4 alternativas que también valen
const MAX_ALTS = 4;
const short = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
function parseAlts(v) { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function cleanAlts(v) {
  if (!Array.isArray(v) || v.length > MAX_ALTS) return null;
  const out = [];
  for (const x of v) { const t = short(x); if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t); }
  return out;
}

async function readBody(req) {
  try { return await req.json(); } catch { return null; }
}

async function api(req, env, url, owner) {
  const path = url.pathname;
  const m = req.method;

  if (path === '/api/state' && m === 'GET') {
    const { goals, plan, earned, done, early } = await ownerState(env, owner);
    const today = madridNow().date;
    // Repasos: solo para el dueño (ajustes.dueno). Si falla (p. ej., tablas aún sin crear), la app sigue sin ellos.
    let repasos;
    try { const aj = await readAjustes(env); if (aj.dueno === owner) repasos = await repState(env, today, aj); }
    catch (e) { console.log('Repasos no disponibles', String(e)); }
    return json({ goals, plan, earned, done, early, repasos, vapid: env.VAPID_PUBLIC, version: APP_VERSION, today });
  }

  // «Lo que viene» de un proyecto de repasos: todos sus puntos por grupos (solo el dueño; se pide al abrir esa hoja)
  if (path === '/api/repasos/lista' && m === 'GET') {
    const aj = await readAjustes(env);
    if (aj.dueno !== owner) return fail('No encontrado', 404);
    const p = url.searchParams.get('p') || '';
    if (!/^[a-z0-9_-]{1,40}$/.test(p)) return fail('Proyecto no válido');
    return json(await repLista(env, madridNow().date, p, aj));
  }

  // Buscar por tema en «Lo que viene» (✨): la IA ordena los puntos relacionados con la búsqueda y propone hasta
  // 3 extra que se refuercen entre sí, entre los que se pueden pedir (atrasados, y altas y programados que no son de
  // hoy); si propone menos, se completan con los más relacionados que se puedan pedir. Retirados, no.
  if (path === '/api/repasos/buscar' && m === 'POST') {
    const aj = await readAjustes(env);
    if (aj.dueno !== owner) return fail('No encontrado', 404);
    if (!env.ANTHROPIC_API_KEY) return fail('La búsqueda por tema no está configurada', 503);
    const b = (await readBody(req)) || {};
    const p = String(b.p || ''), q = String(b.q || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!/^[a-z0-9_-]{1,40}$/.test(p)) return fail('Proyecto no válido');
    if (!q) return fail('Falta qué buscar');
    const L = await repLista(env, madridNow().date, p, aj);
    const cand = [...L.late.map((x) => ({ ...x, g: 'late' })), ...L.altas.map((x) => ({ ...x, g: 'altas' })), ...L.prox.map((x) => ({ ...x, g: 'prox' }))].slice(0, 400);
    if (!cand.length) return json({ tema: '', ids: [], sugeridos: [] });
    try {
      const pide = (x) => x.g === 'late' || !x.hoy;
      const { tema, ids, extra } = await searchPoints(env, { q, puntos: cand.map((x) => ({ id: String(x.id), titulo: String(x.titulo).slice(0, 120), bloque: String(x.bloque).slice(0, 60), se_puede_pedir: pide(x) })) });
      const byId = new Map(cand.map((x) => [String(x.id), x]));
      const sugeridos = [...extra];
      for (const id of ids) if (sugeridos.length < 3 && pide(byId.get(id)) && !sugeridos.includes(id)) sugeridos.push(id);
      // Los propuestos salen siempre en la lista, aunque la IA no los pusiera entre los relacionados
      return json({ tema, ids: [...ids, ...sugeridos.filter((id) => !ids.includes(id))], sugeridos });
    } catch (e) { console.log('No se pudo buscar', String(e)); return fail('No se pudo buscar ahora', 502); }
  }

  // ✨ Sugerir nombre y nombre corto de un proyecto (Ajustes de Repasos › Proyectos): la IA ve solo su
  // identificador, sus bloques y unos títulos, y los nombres de los demás para no repetirlos
  if (path === '/api/repasos/nombre' && m === 'POST') {
    const aj = await readAjustes(env);
    if (aj.dueno !== owner) return fail('No encontrado', 404);
    if (!env.ANTHROPIC_API_KEY) return fail('Las sugerencias no están configuradas', 503);
    const p = String(((await readBody(req)) || {}).p || '');
    const ids = await projIds(env, aj);
    if (!ids.includes(p)) return fail('Proyecto no válido');
    const q = async (s) => (await env.DB.prepare(s).bind(p).all()).results;
    const bloques = (await q('SELECT bloque, COUNT(*) AS n FROM puntos WHERE proyecto = ?1 GROUP BY bloque ORDER BY n DESC LIMIT 15')).map((r) => String(r.bloque).slice(0, 60));
    const titulos = (await q('SELECT titulo FROM puntos WHERE proyecto = ?1 ORDER BY creado, id LIMIT 20')).map((r) => String(r.titulo).slice(0, 120));
    const otros = ids.filter((o) => o !== p && projInfo(aj, o).named).map((o) => ({ nombre: projInfo(aj, o).name, corto: projInfo(aj, o).short }));
    try {
      const s = await suggestProjectName(env, { id: p, bloques, titulos, otros });
      return json({ ...s, choca: nameClash(aj, ids, p, s.nombre, s.corto) });
    } catch (e) { console.log('No se pudo sugerir el nombre', String(e)); return fail('No se pudo sugerir ahora', 502); }
  }

  // Ajustes de los repasos: hora del aviso ('' o null = sin aviso), máximo por proyecto y altas al día;
  // con `proyecto: {p, nombre, corto, url}`, el nombre, el corto y el enlace a Claude de un proyecto
  if (path === '/api/repasos' && m === 'PATCH') {
    const aj = await readAjustes(env);
    if (aj.dueno !== owner) return fail('No encontrado', 404);
    const b = (await readBody(req)) || {};
    const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
    if ('hora' in b && b.hora !== null && b.hora !== '' && !HM_RE.test(b.hora)) return fail('Hora no válida');
    if ('max' in b && !int(b.max, 1, 9)) return fail('Máximo no válido');
    if ('altas' in b && !int(b.altas, 0, 9)) return fail('Altas no válidas');
    if ('descanso' in b && !validRepRest(b.descanso)) return fail('Días de descanso no válidos');
    // Fecha límite de un proyecto: { p, fecha } (AAAA-MM-DD, posterior a hoy) o fecha null para quitarla
    if ('limite' in b) {
      const l = b.limite || {};
      if (!/^[a-z0-9_-]{1,40}$/.test(l.p || '')) return fail('Proyecto no válido');
      if (l.fecha !== null && !(typeof l.fecha === 'string' && DATE_RE.test(l.fecha) && new Date(l.fecha + 'T12:00:00Z').toISOString().slice(0, 10) === l.fecha && l.fecha > madridNow().date)) return fail('Fecha no válida');
    }
    // Proyecto: nombre (hasta 40), corto (hasta 14) y enlace ('' = sin enlace); ninguno igual que el de otro
    let pr = null;
    if ('proyecto' in b) {
      const x = b.proyecto || {}, ids = await projIds(env, aj);
      const clean = (v, n) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
      pr = { p: String(x.p || ''), nombre: clean(x.nombre, 40), corto: clean(x.corto, 14), url: clean(x.url, 200) };
      if (!ids.includes(pr.p)) return fail('Proyecto no válido');
      if (!pr.nombre || !pr.corto) return fail('Falta el nombre');
      if (pr.url && !PROJECT_URL.test(pr.url)) return fail('El enlace tiene que ser de un proyecto de claude.ai');
      const c = nameClash(aj, ids, pr.p, pr.nombre, pr.corto);
      if (c) return json({ error: `Ya hay un proyecto que se llama «${c}»`, choca: c }, 409);
    }
    if (pr) {
      await setAjuste(env, 'nombre_' + pr.p, pr.nombre);
      await setAjuste(env, 'corto_' + pr.p, pr.corto);
      await setAjuste(env, 'url_' + pr.p, pr.url);
      // El primero que se nombra va detrás de los que ya tienen orden
      if (aj.nombres?.[pr.p]?.orden == null) {
        const os = Object.values(aj.nombres || {}).map((n) => n.orden).filter(Number.isInteger);
        await setAjuste(env, 'orden_' + pr.p, os.length ? Math.max(...os) + 1 : 1);
      }
    }
    if ('hora' in b) {
      await setAjuste(env, 'hora_aviso', b.hora || '');
      // Si la hora nueva ya ha pasado hoy, el primer aviso será mañana
      const now = madridNow();
      if (b.hora && mins(b.hora) <= mins(now.hm)) await setAjuste(env, 'aviso_enviado', now.date);
    }
    if ('max' in b) await setAjuste(env, 'max_por_proyecto', b.max);
    if ('altas' in b) await setAjuste(env, 'altas_por_dia', b.altas);
    if ('descanso' in b) {
      await setAjuste(env, 'descanso', b.descanso);
      // Si hoy pasa a ser de descanso, se quita de la agenda de hoy lo que aún no se ha repasado; si deja de serlo,
      // se genera la de hoy (INSERT OR IGNORE: no duplica)
      const today = madridNow().date;
      if (restOn(b.descanso, today)) {
        await env.DB.prepare('DELETE FROM agenda WHERE fecha = ?1 AND NOT EXISTS (SELECT 1 FROM repasos r WHERE r.punto_id = agenda.punto_id AND r.fecha = ?1)').bind(today).run();
      } else if (restOn(aj.descanso, today)) {
        await genAgenda(env, today, { ...(await readAjustes(env)), descanso: b.descanso });
      }
    }
    if ('limite' in b) await setAjuste(env, 'limite_' + b.limite.p, b.limite.fecha || '');
    return json({ ok: true });
  }

  // «Terminados»: con todo su historial, los últimos primero. habit: volvería como hábito, sin ocupar hueco; early: dejado pronto
  if (path === '/api/done' && m === 'GET') {
    const today = madridNow().date;
    const goals = (await loadGoals(env, owner, 1)).sort((a, b) => (a.ended < b.ended ? 1 : a.ended > b.ended ? -1 : 0));
    return json({ goals: goals.map((g) => ({ ...g, habit: resumesAsHabit(g, today), early: leftEarly(g, today) })) });
  }

  if (path === '/api/goals' && m === 'POST') {
    const b = await readBody(req);
    const name = String(b?.name || '').trim().slice(0, 60);
    if (!name) return fail('Falta el nombre');
    const perWeek = b?.per_week ?? 7;
    if (!validPerWeek(perWeek)) return fail('Días por semana no válidos');
    const rest = b?.rest ?? 0;
    if (!validRest(rest, perWeek)) return fail('Días de descanso no válidos');
    const usual = short(b?.usual) || null;
    const alts = cleanAlts(b?.alts ?? []);
    if (!alts) return fail(`Como mucho ${MAX_ALTS} alternativas`);
    const { plan } = await ownerState(env, owner);
    if (!plan.canAdd) return json({ error: NO_ADD[plan.reason], plan }, 409);
    const id = 'g' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const created = DAY_RE.test(b?.created || '') ? b.created : madridNow().date;
    await env.DB.prepare('INSERT INTO goals (id, owner, name, created, sort, per_week, rest, usual, alts) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
      .bind(id, owner, name, created, Date.now(), perWeek, rest, usual, JSON.stringify(alts)).run();
    return json({ id, name, created, reminder: null, per_week: perWeek, rest, habit_since: null, ended: null, pauses: [], ask_on: null, usual, alts, days: {}, hows: {} }, 201);
  }

  const gm = path.match(/^\/api\/goals\/([A-Za-z0-9]{1,40})(\/restore|\/end|\/resume|\/habit)?$/);
  if (gm) {
    const g = await ownGoal(env, owner, gm[1]);
    if (!g) return fail('No existe', 404);
    // Terminar y retomar: devuelven el estado nuevo (objetivos, huecos y cuántos terminados hay)
    if ((gm[2] === '/end' || gm[2] === '/resume') && m === 'POST') {
      if (g.deleted_at) return fail('No existe', 404);
      const end = gm[2] === '/end';
      if (end !== !!g.ended) {
        const today = madridNow().date;
        g.pauses = parsePauses(g.pauses); g.days = await goalDays(env, g.id);
        if (!end) {
          const { plan } = await ownerState(env, owner), reason = resumeBlock(g, plan, today);
          if (reason) return json({ error: NO_ADD[reason], reason, plan }, 409);
        }
        const n = end ? endGoal(g, today) : resumeGoal(g, today);
        // Retomado tras un parón: no se le pregunta «¿Te sale solo?» nada más volver
        const ask = !end && n.pauses.length > g.pauses.length ? nextAsk(today) : g.ask_on;
        await env.DB.prepare('UPDATE goals SET ended = ?2, pauses = ?3, ask_on = ?4 WHERE id = ?1').bind(g.id, n.ended, n.pauses.length ? JSON.stringify(n.pauses) : null, ask).run();
      }
      return json(await ownerState(env, owner));
    }
    // «¿Te sale solo?»: yes (pasa a hábito) | no (sigue igual y se vuelve a preguntar en 4 semanas) | undo (deshacer el sí:
    // vuelve a objetivo con ask_on como estaba). Devuelve el estado nuevo.
    if (gm[2] === '/habit' && m === 'POST') {
      if (g.deleted_at) return fail('No existe', 404);
      if (g.ended) return fail('Ese objetivo está terminado', 409);
      const a = (await readBody(req))?.answer, today = madridNow().date;
      if (a !== 'yes' && a !== 'no' && a !== 'undo') return fail('Respuesta no válida');
      if (a === 'undo') await env.DB.prepare('UPDATE goals SET habit_since = NULL WHERE id = ?1').bind(g.id).run();
      else if (!g.habit_since) {
        if (!habitReady({ ...g, pauses: parsePauses(g.pauses), days: await goalDays(env, g.id) }, today)) return fail('Ya no cumple para ser hábito', 409);
        await env.DB.prepare(`UPDATE goals SET ${a === 'yes' ? 'habit_since' : 'ask_on'} = ?2 WHERE id = ?1`).bind(g.id, a === 'yes' ? today : nextAsk(today)).run();
      }
      return json(await ownerState(env, owner));
    }
    if (gm[2] === '/restore' && m === 'POST') {
      await env.DB.prepare('UPDATE goals SET deleted_at = NULL WHERE id = ?1').bind(g.id).run();
      return json({ ok: true });
    }
    if (m === 'DELETE') {
      await env.DB.prepare('UPDATE goals SET deleted_at = ?2 WHERE id = ?1').bind(g.id, Date.now()).run();
      return json({ ok: true });
    }
    if (m === 'PATCH') {
      const b = (await readBody(req)) || {};
      // Días por semana y de descanso se comprueban juntos, antes de cambiar nada: con 5 por semana caben 2 descansos
      if ('per_week' in b && !validPerWeek(b.per_week)) return fail('Días por semana no válidos');
      if (('rest' in b || 'per_week' in b) && !validRest('rest' in b ? b.rest : g.rest || 0, 'per_week' in b ? b.per_week : g.per_week)) {
        return fail('Días de descanso no válidos');
      }
      if ('name' in b) {
        const name = String(b.name || '').trim().slice(0, 60);
        if (!name) return fail('Falta el nombre');
        // Cambio de nombre: la IA juzga si mantiene el propósito (si no, se ofrece crearlo como nuevo).
        // Si la IA no está disponible o falla, se permite el cambio.
        if (!sameText(name, g.name) && env.ANTHROPIC_API_KEY) {
          let v = null;
          try { v = await judgeRename(env, { from: g.name, to: name, usual: 'usual' in b ? short(b.usual) : g.usual, alts: cleanAlts(b.alts) || parseAlts(g.alts) }); }
          catch (e) { console.log('No se pudo juzgar el cambio de nombre', String(e)); }
          if (v && !v.same) return json({ error: 'Parece otro objetivo', verdict: v }, 409);
        }
        await env.DB.prepare('UPDATE goals SET name = ?2 WHERE id = ?1').bind(g.id, name).run();
      }
      if ('usual' in b) {
        await env.DB.prepare('UPDATE goals SET usual = ?2 WHERE id = ?1').bind(g.id, short(b.usual) || null).run();
      }
      if ('alts' in b) {
        const alts = cleanAlts(b.alts);
        if (!alts) return fail(`Como mucho ${MAX_ALTS} alternativas`);
        await env.DB.prepare('UPDATE goals SET alts = ?2 WHERE id = ?1').bind(g.id, JSON.stringify(alts)).run();
      }
      if ('per_week' in b) {
        await env.DB.prepare('UPDATE goals SET per_week = ?2 WHERE id = ?1').bind(g.id, b.per_week).run();
      }
      if ('rest' in b) {
        await env.DB.prepare('UPDATE goals SET rest = ?2 WHERE id = ?1').bind(g.id, b.rest).run();
      }
      if ('reminder' in b) {
        const r = b.reminder;
        if (r !== null && !HM_RE.test(r)) return fail('Hora no válida');
        // Si la hora nueva ya ha pasado hoy, el primer aviso será mañana
        const now = madridNow();
        const last = r && mins(r) <= mins(now.hm) ? now.date : null;
        await env.DB.prepare('UPDATE goals SET reminder = ?2, last_reminded = ?3 WHERE id = ?1').bind(g.id, r, last).run();
      }
      return json({ ok: true });
    }
  }

  if (path === '/api/suggest' && m === 'POST') {
    if (!env.ANTHROPIC_API_KEY) return fail('Las sugerencias no están configuradas', 503);
    const b = await readBody(req);
    const name = String(b?.name || '').trim().slice(0, 60);
    if (!name) return fail('Falta el nombre');
    const alts = cleanAlts(b?.alts ?? []);
    if (!alts) return fail(`Como mucho ${MAX_ALTS} alternativas`);
    try { return json({ suggestions: await suggestAlternatives(env, { name, usual: short(b?.usual) || null, alts }) }); }
    catch (e) { console.log('No se pudo sugerir', String(e)); return fail('No se pudo sugerir ahora', 502); }
  }

  if (path === '/api/days' && m === 'PUT') {
    const b = await readBody(req);
    const level = Number(b?.level);
    if (!b || !DAY_RE.test(b.day || '') || !Number.isInteger(level) || level < 0 || level > 4) return fail('Datos no válidos');
    if (b.day > madridNow().date) return fail('Ese día aún no ha llegado');
    const g = await ownGoal(env, owner, String(b.goal || ''));
    if (!g || g.deleted_at) return fail('No existe', 404);
    if (g.ended) return fail('Ese objetivo está terminado', 409);
    // how: con qué alternativa se hizo (null = la forma habitual). Sin how, se conserva la que hubiera.
    let how = null;
    if (b.how != null) {
      how = short(b.how);
      if (!parseAlts(g.alts).includes(how)) return fail('Esa alternativa no está en el plan B');
    }
    if (level === 0) await env.DB.prepare('DELETE FROM days WHERE goal_id = ?1 AND day = ?2').bind(g.id, b.day).run();
    else if ('how' in b) await env.DB.prepare('INSERT INTO days (goal_id, day, level, how) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (goal_id, day) DO UPDATE SET level = excluded.level, how = excluded.how')
      .bind(g.id, b.day, level, how).run();
    else await env.DB.prepare('INSERT INTO days (goal_id, day, level) VALUES (?1, ?2, ?3) ON CONFLICT (goal_id, day) DO UPDATE SET level = excluded.level')
      .bind(g.id, b.day, level).run();
    return json({ ok: true });
  }

  if (path === '/api/push/subscribe' && m === 'POST') {
    const b = await readBody(req);
    if (!b || !validEndpoint(b.endpoint || '')) return fail('Dirección de avisos no válida');
    if (!validKeys(b.p256dh || '', b.auth || '')) return fail('Claves no válidas');
    await env.DB.prepare('INSERT INTO subs (endpoint, owner, p256dh, auth, created) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (endpoint) DO UPDATE SET owner = excluded.owner, p256dh = excluded.p256dh, auth = excluded.auth')
      .bind(b.endpoint, owner, b.p256dh, b.auth, Date.now()).run();
    // Como mucho 10 móviles por persona
    await env.DB.prepare('DELETE FROM subs WHERE owner = ?1 AND endpoint NOT IN (SELECT endpoint FROM subs WHERE owner = ?1 ORDER BY created DESC LIMIT 10)').bind(owner).run();
    return json({ ok: true });
  }

  if (path === '/api/push/unsubscribe' && m === 'POST') {
    const b = await readBody(req);
    await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?1 AND owner = ?2').bind(String(b?.endpoint || ''), owner).run();
    return json({ ok: true });
  }

  if (path === '/api/push/test' && m === 'POST') {
    const b = await readBody(req);
    const sub = await env.DB.prepare('SELECT * FROM subs WHERE endpoint = ?1 AND owner = ?2').bind(String(b?.endpoint || ''), owner).first();
    if (!sub) return fail('Este móvil no tiene los avisos activados', 404);
    const status = await sendPush(sub, { title: 'Cuadraditos', body: 'Los recordatorios funcionan en este móvil.', tag: 'prueba' }, env);
    if (status === 404 || status === 410) await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?1').bind(sub.endpoint).run();
    return status >= 200 && status < 300 ? json({ ok: true }) : fail(`El servicio de avisos respondió ${status}`, 502);
  }

  return fail('No encontrado', 404);
}

// ---------- Recordatorios (cada 5 min) ----------
async function reminders(env) {
  const now = madridNow();
  // Los días de descanso no avisan nunca (bit del día de la semana: lunes = 1 … domingo = 64)
  const restBit = 1 << ((new Date(now.date + 'T00:00:00Z').getUTCDay() + 6) % 7);
  const due = (await env.DB.prepare(
    `SELECT g.id, g.owner, g.name, g.created, g.reminder, g.per_week, g.rest, g.pauses FROM goals g
     WHERE g.deleted_at IS NULL AND g.ended IS NULL AND g.habit_since IS NULL AND g.reminder IS NOT NULL AND g.reminder <= ?1
       AND (g.last_reminded IS NULL OR g.last_reminded < ?2) AND (g.rest & ?3) = 0`
  ).bind(now.hm, now.date, restBit).all()).results;
  if (!due.length) return { sent: 0 };

  let sent = 0;
  const subsByOwner = {};
  for (const g of due) {
    await env.DB.prepare('UPDATE goals SET last_reminded = ?2 WHERE id = ?1').bind(g.id, now.date).run();
    // Solo dentro de la hora siguiente a la elegida (si el Worker estuvo parado, no avisa a deshora)
    if (mins(now.hm) - mins(g.reminder) >= 60) continue;
    const done = await env.DB.prepare('SELECT level FROM days WHERE goal_id = ?1 AND day = ?2').bind(g.id, now.date).first();
    if (done) continue;
    // Varios días por semana: solo mientras no se haya llegado a los de esta semana
    // (la primera semana pide menos si el objetivo empezó a mitad de semana, sin contar los descansos, como en las reglas)
    let body = 'Aún no has marcado hoy. ¿Cómo ha ido?';
    if (g.per_week < 7) {
      const from = g.created > monday(now.date) ? g.created : monday(now.date);
      const target = weekTarget(g.per_week, g.created, now.date, g.rest, parsePauses(g.pauses));
      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM days WHERE goal_id = ?1 AND day >= ?2 AND day <= ?3')
        .bind(g.id, from, now.date).first('n');
      if (n >= target) continue;
      body = `Llevas ${n} de ${target} esta semana. ¿Cómo ha ido hoy?`;
    }
    subsByOwner[g.owner] ??= (await env.DB.prepare('SELECT * FROM subs WHERE owner = ?1').bind(g.owner).all()).results;
    for (const sub of subsByOwner[g.owner]) {
      try {
        const status = await sendPush(sub, {
          title: g.name,
          body,
          tag: 'goal-' + g.id, goal: g.id, day: now.date,
        }, env);
        if (status === 404 || status === 410) await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?1').bind(sub.endpoint).run();
        else if (status >= 200 && status < 300) sent++;
        else console.log('Aviso rechazado', status);
      } catch (e) { console.log('No se pudo enviar un aviso', String(e)); }
    }
  }
  return { sent };
}

// ---------- Repasos (cada 5 min): agenda del día y aviso de las 11:00 ----------
async function repasosCron(env) {
  const a = await repCron(env, madridNow());
  if (!a) return;
  const subs = (await env.DB.prepare('SELECT * FROM subs WHERE owner = ?1').bind(a.owner).all()).results;
  for (const sub of subs) {
    try {
      const status = await sendPush(sub, { title: 'Repasos', body: a.body, tag: 'repasos', open: 'rep' }, env);
      if (status === 404 || status === 410) await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?1').bind(sub.endpoint).run();
      else if (status < 200 || status >= 300) console.log('Aviso de repasos rechazado', status);
    } catch (e) { console.log('No se pudo enviar el aviso de repasos', String(e)); }
  }
}

// ---------- Entrada ----------
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname === '/' ? '/index.html' : url.pathname;

    if (path.startsWith('/api/')) {
      const owner = await accessEmail(req, env);
      if (!owner) return fail('Sesión caducada', 401);
      try { return await api(req, env, url, owner); }
      catch (e) { console.log('Error en la API', String(e)); return fail('Error del servidor', 500); }
    }

    // Archivos de public/ (Workers static assets). Fuera del manifiesto y los iconos,
    // se exige sesión de Access también aquí (Access ya la exige antes; esto es por si acaso).
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('No encontrado', { status: 404 });
    if (!PUBLIC_PATHS.has(path) && !(await accessEmail(req, env))) {
      return new Response('Necesitas entrar con tu correo', { status: 401 });
    }
    const res = await env.ASSETS.fetch(req);
    const out = new Response(res.body, res);
    out.headers.set('X-Content-Type-Options', 'nosniff');
    if (PUBLIC_PATHS.has(path)) out.headers.set('Cache-Control', 'public, max-age=86400');
    else out.headers.set('Cache-Control', 'no-cache');
    if (path === '/index.html') {
      out.headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'");
    }
    if (path === '/sw.js') out.headers.set('Service-Worker-Allowed', '/');
    return out;
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(reminders(env).then((r) => r.sent && console.log('Recordatorios enviados', r.sent)));
    ctx.waitUntil(repasosCron(env).catch((e) => console.log('Repasos: error en el cron', String(e))));
  },
};
