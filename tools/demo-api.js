// API simulada para la demo pública (edugamboa.com/cuadraditos/). La inserta tools/demo.mjs antes del script de la
// app, junto con src/rules.js, y responde a fetch('/api/...') en el propio navegador: sin Worker, sin Access, sin D1
// y sin IA. Los datos son de ejemplo, se generan respecto a hoy y se guardan solo en este navegador (?reset los borra).
// `evaluate`, `addDays`, `validRest` y las de terminar y retomar vienen de src/rules.js (las mismas reglas de constancia que el Worker).
(function () {
  const KEY = 'cd.demo.db';
  const q = new URLSearchParams(location.search);
  if (q.has('reset')) { localStorage.removeItem(KEY); history.replaceState(null, '', location.pathname); }

  // Hoy en hora de Madrid, como el Worker
  function madridNow() {
    const f = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map((p) => [p.type, p.value]));
    return { date: `${f.year}-${f.month}-${f.day}`, hm: `${f.hour}:${f.minute}` };
  }

  // Generador pseudoaleatorio con semilla: la misma historia cada vez que se reinicia
  function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

  function seed() {
    const today = madridNow().date, r = rng(7);
    const goals = [
      { id: 'demo1', name: 'Caminar 30 minutos', created: addDays(today, -150), reminder: '19:30', per_week: 7, usual: 'Caminar', alts: ['Bici estática', 'Subir escaleras'], p: 0.88 },
      { id: 'demo2', name: 'Leer', created: addDays(today, -60), reminder: '22:00', per_week: 5, rest: 96, usual: null, alts: [], p: 0.75 },
      { id: 'demo3', name: 'Ejercicios de fuerza', created: addDays(today, -40), reminder: null, per_week: 3, usual: 'Gimnasio', alts: ['Bandas elásticas en casa'], p: 0.5 },
      { id: 'demo4', name: 'Meditar 10 minutos', created: addDays(today, -260), ended: addDays(today, -80), reminder: '21:30', per_week: 7, usual: null, alts: [], p: 0.85 },
    ];
    const days = {}, hows = {};
    for (const g of goals) {
      days[g.id] = {}; hows[g.id] = {};
      for (let k = g.created; k < (g.ended || today); k = addDays(k, 1)) {
        if (r() > g.p) continue;
        const x = r();
        days[g.id][k] = x < 0.1 ? 1 : x < 0.25 ? 2 : x < 0.85 ? 3 : 4;
        if (g.alts.length && r() < 0.2) hows[g.id][k] = g.alts[Math.floor(r() * g.alts.length)];
      }
      delete g.p; g.habit_since = null; g.deleted_at = null;
    }
    return { goals, days, hows, acc: null };
  }

  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
  if (!db || !Array.isArray(db.goals)) db = seed();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };

  const short = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const cleanAlts = (v) => {
    if (!Array.isArray(v) || v.length > 4) return null;
    const out = [];
    for (const x of v) { const t = short(x); if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t); }
    return out;
  };

  const list = (ended) => db.goals.filter((g) => !g.deleted_at && !!g.ended === ended).map((g) => ({
      id: g.id, name: g.name, created: g.created, reminder: g.reminder, per_week: g.per_week, rest: g.rest || 0, habit_since: g.habit_since, ended: g.ended || null, pauses: g.pauses || [], ask_on: g.ask_on || null,
      usual: g.usual, alts: g.alts.slice(), days: { ...(db.days[g.id] || {}) }, hows: { ...(db.hows[g.id] || {}) },
    }));

  function state() {
    const today = madridNow().date;
    const goals = list(false);
    const ev = evaluate(goals, db.acc, today);
    for (const [id, since] of Object.entries(ev.habits)) {
      goals.find((g) => g.id === id).habit_since = since;
      db.goals.find((g) => g.id === id).habit_since = since;
    }
    if (!db.acc || ev.earned) db.acc = ev.acc;
    save();
    for (const g of goals) g.prog = progress(g, today);
    return { goals, plan: ev.plan, earned: ev.earned, done: list(true).length, early: list(true).filter((g) => leftEarly(g, today)).length };
  }

  // Sugerencias del plan B: en la demo, una lista fija según el tipo de objetivo (sin IA)
  const SUG = [
    [/camin|andar|correr|bici|cardio|paseo/i, ['Bici estática', 'Elíptica', 'Subir escaleras', 'Marcha en el sitio']],
    [/le(e|er)|libro|estudi/i, ['Audiolibro', 'Artículo largo', 'Un capítulo']],
    [/fuerza|gimnasio|pesas|sentadilla/i, ['Bandas elásticas', 'Peso corporal', 'Pesas en casa']],
    [/medit|respir|relaj/i, ['Respiración 4-7-8', 'Paseo atento', 'Estiramientos']],
  ];

  const ok = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const fail = (error, status = 400) => ok({ error }, status);
  const goalOf = (id) => db.goals.find((g) => g.id === id) || null;

  function handle(method, path, b) {
    if (path === '/api/state' && method === 'GET') return ok({ ...state(), vapid: null, version: '0.0.0', today: madridNow().date });

    if (path === '/api/done' && method === 'GET') {
      const today = madridNow().date;
      return ok({ goals: list(true).sort((a, b) => (a.ended < b.ended ? 1 : a.ended > b.ended ? -1 : 0)).map((g) => ({ ...g, habit: resumesAsHabit(g, today), early: leftEarly(g, today) })) });
    }

    if (path === '/api/goals' && method === 'POST') {
      const name = String(b?.name || '').trim().slice(0, 60);
      if (!name) return fail('Falta el nombre');
      const perWeek = b?.per_week ?? 7;
      const rest = b?.rest ?? 0;
      if (!validRest(rest, perWeek)) return fail('Días de descanso no válidos');
      const alts = cleanAlts(b?.alts ?? []);
      if (!alts) return fail('Como mucho 4 alternativas');
      const { plan } = state();
      const NO_ADD = { cap: 'Has llegado al máximo de objetivos y hábitos', risk: 'Primero recupera el ritmo de tus objetivos', slots: 'No te quedan huecos libres' };
      if (!plan.canAdd) return ok({ error: NO_ADD[plan.reason], plan }, 409);
      const g = { id: 'g' + Math.random().toString(36).slice(2, 14), name, created: madridNow().date, reminder: null, per_week: perWeek, rest, habit_since: null, usual: short(b?.usual) || null, alts, deleted_at: null };
      db.goals.push(g); db.days[g.id] = {}; db.hows[g.id] = {}; save();
      return ok({ ...g, days: {}, hows: {} }, 201);
    }

    const gm = path.match(/^\/api\/goals\/([A-Za-z0-9]{1,40})(\/restore|\/end|\/resume|\/habit)?$/);
    if (gm) {
      const g = goalOf(gm[1]);
      if (!g) return fail('No existe', 404);
      if ((gm[2] === '/end' || gm[2] === '/resume') && method === 'POST') {
        const end = gm[2] === '/end', today = madridNow().date, full = { ...g, pauses: g.pauses || [], days: db.days[g.id] || {} };
        if (end !== !!g.ended) {
          if (!end) { const { plan } = state(), reason = resumeBlock(full, plan, today); if (reason) return ok({ error: 'Ahora no se puede retomar', reason, plan }, 409); }
          const n = end ? endGoal(full, today) : resumeGoal(full, today);
          Object.assign(g, n, !end && n.pauses.length > full.pauses.length ? { ask_on: nextAsk(today) } : {}); save();
        }
        return ok(state());
      }
      if (gm[2] === '/habit' && method === 'POST') {
        const today = madridNow().date;
        if (g.ended) return fail('Ese objetivo está terminado', 409);
        if (b?.answer === 'undo') g.habit_since = null;
        else if (!g.habit_since) {
          if (!habitReady({ ...g, days: db.days[g.id] || {} }, today)) return fail('Ya no cumple para ser hábito', 409);
          if (b?.answer === 'yes') g.habit_since = today; else g.ask_on = nextAsk(today);
        }
        save();
        return ok(state());
      }
      if (gm[2] && method === 'POST') { g.deleted_at = null; save(); return ok({ ok: true }); }
      if (method === 'DELETE') { g.deleted_at = Date.now(); save(); return ok({ ok: true }); }
      if (method === 'PATCH') {
        b = b || {};
        if (('rest' in b || 'per_week' in b) && !validRest('rest' in b ? b.rest : g.rest || 0, 'per_week' in b ? b.per_week : g.per_week)) return fail('Días de descanso no válidos');
        if ('name' in b) { const n = String(b.name || '').trim().slice(0, 60); if (!n) return fail('Falta el nombre'); g.name = n; }
        if ('usual' in b) g.usual = short(b.usual) || null;
        if ('alts' in b) { const a = cleanAlts(b.alts); if (!a) return fail('Como mucho 4 alternativas'); g.alts = a; }
        if ('per_week' in b) g.per_week = b.per_week;
        if ('rest' in b) g.rest = b.rest;
        if ('reminder' in b) g.reminder = b.reminder;
        save();
        return ok({ ok: true });
      }
    }

    if (path === '/api/suggest' && method === 'POST') {
      const name = `${b?.name || ''} ${b?.usual || ''}`;
      const have = (b?.alts || []).map((x) => String(x).toLowerCase());
      const list = (SUG.find(([re]) => re.test(name)) || [null, ['Versión corta', 'Otro momento del día', 'Con compañía']])[1];
      return ok({ suggestions: list.filter((x) => !have.includes(x.toLowerCase())).slice(0, 3) });
    }

    if (path === '/api/days' && method === 'PUT') {
      const level = Number(b?.level);
      if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(b.day || '') || !Number.isInteger(level) || level < 0 || level > 4) return fail('Datos no válidos');
      if (b.day > madridNow().date) return fail('Ese día aún no ha llegado');
      const g = goalOf(String(b.goal || ''));
      if (!g || g.deleted_at || g.ended) return fail('No existe', 404);
      const d = (db.days[g.id] ||= {}), h = (db.hows[g.id] ||= {});
      if (level === 0) { delete d[b.day]; delete h[b.day]; }
      else {
        d[b.day] = level;
        if ('how' in b) { if (b.how == null) delete h[b.day]; else if (g.alts.includes(short(b.how))) h[b.day] = short(b.how); else return fail('Esa alternativa no está en el plan B'); }
      }
      save();
      return ok({ ok: true });
    }

    if (path.startsWith('/api/push/')) return fail('En la demo no hay avisos', 503);
    if (path.startsWith('/api/repasos')) return fail('No encontrado', 404);
    return fail('No encontrado', 404);
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = async function (input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    let body = null;
    try { body = init.body ? JSON.parse(init.body) : null; } catch (e) {}
    await new Promise((r) => setTimeout(r, 120)); // un poco de latencia, como la red
    return handle((init.method || 'GET').toUpperCase(), url.pathname, body);
  };
})();
