// Prueba local del Worker: D1 simulado con node:sqlite, Access con una clave RSA propia y FCM simulado.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import { Script } from 'node:vm';
import assert from 'assert';
import { shortReason } from '../src/ai.js';
const ROOT = new URL('..', import.meta.url).pathname;
const worker = (await import(ROOT + 'src/worker.js')).default;
// Simula el binding ASSETS de Workers static assets con los archivos de public/
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', json: 'application/json', png: 'image/png' };
const ASSETS = { async fetch(req) {
  let p = new URL(req.url).pathname; if (p === '/') p = '/index.html';
  try { return new Response(fs.readFileSync(ROOT + 'public' + p), { headers: { 'Content-Type': TYPES[p.split('.').pop()] || 'application/octet-stream' } }); }
  catch { return new Response('No encontrado', { status: 404 }); }
} };

const sql = new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(ROOT + 'schema.sql', 'utf8'));
const conv = (s) => s.replace(/\?(\d+)/g, '?');
const DB = { prepare(q) {
  let args = [];
  const order = [...q.matchAll(/\?(\d+)/g)].map((m) => +m[1] - 1);
  const st = () => sql.prepare(conv(q));
  const a = () => order.map((i) => args[i]);
  const o = { bind(...x) { args = x; return o; },
    async all() { return { results: st().all(...a()).map((r) => ({ ...r })) }; },
    async first(c) { const r = st().get(...a()); return r ? (c ? r[c] : { ...r }) : null; },
    async run() { st().run(...a()); return { success: true }; } };
  return o;
} };

const b64u = (b) => Buffer.from(b).toString('base64url');
const TEAM = 'equipo.cloudflareaccess.com', AUD = 'aud123';
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
async function token(email, aud = AUD) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
  const p = b64u(JSON.stringify({ aud: [aud], email, iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 3600 }));
  const s = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(`${h}.${p}`)));
  return `${h}.${p}.${s}`;
}
const vk = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const vj = await crypto.subtle.exportKey('jwk', vk.privateKey);
const vapid = { VAPID_PRIVATE_JWK: JSON.stringify({ kty: 'EC', crv: 'P-256', d: vj.d, x: vj.x, y: vj.y }), VAPID_PUBLIC: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', vk.publicKey))) };
const env = { DB, ASSETS, ACCESS_TEAM: TEAM, ACCESS_AUD: AUD, VAPID_SUBJECT: 'https://x', ...vapid };
const pushes = [];
const claudeCalls = []; let claudeDown = false;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('/cdn-cgi/access/certs')) return new Response(JSON.stringify({ keys: [jwk] }));
  if (String(url).startsWith('https://fcm.googleapis.com/')) { pushes.push({ url, o }); return new Response('', { status: 201 }); }
  // API de Anthropic simulada: sugerencias y juicio de cambios de nombre
  if (String(url).startsWith('https://api.anthropic.com/v1/messages')) {
    const req = url instanceof Request ? url : new Request(url, o);
    const body = await req.json();
    claudeCalls.push({ body, key: req.headers.get('x-api-key') || req.headers.get('authorization')?.replace(/^Bearer /, '') });
    if (claudeDown) return new Response(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'x' } }), { status: 529 });
    const data = JSON.parse(body.messages[0].content.replace(/<\/?datos>/g, ''));
    const out = 'identificador' in data ? { nombre: '«Anatomía   humana».', corto: 'Anatomía' }
      : 'busqueda' in data
      ? { tema: 'hombro', ids: ['no-existe', ...data.puntos.map((x) => x.id).reverse(), data.puntos[0]?.id],
        extra: ['no-existe', data.puntos.find((x) => !x.se_puede_pedir)?.id, ...data.puntos.filter((x) => x.se_puede_pedir).map((x) => x.id).slice(0, 2)].filter(Boolean) }
      : 'nombre_nuevo' in data
      ? { same: !/sentadillas/i.test(data.nombre_nuevo), reason: 'Pasa de un objetivo de ejercicio cardiovascular a uno de fuerza, así que el propósito cambia.' }
      : { proposito: 'cardio', suggestions: ['Comba', 'comba', 'Marcha en el sitio.', 'Hacer elíptica', 'Escaleras', 'Remo'] };
    return new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: body.model,
      content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 } }), { headers: { 'Content-Type': 'application/json' } });
  }
  throw new Error('fetch inesperado ' + url);
};
const call = async (method, path, body, email = 'edu@x.com', tok) => {
  const h = { 'Content-Type': 'application/json' };
  if (email) h['Cf-Access-Jwt-Assertion'] = tok || await token(email);
  const r = await worker.fetch(new Request('https://c.test' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env);
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, j, t, r };
};
const madrid = () => {
  const f = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${f.year}-${f.month}-${f.day}`, hm: `${f.hour}:${f.minute}` };
};

// Sin sesión / sesión falsa
assert.equal((await call('GET', '/api/state', null, null)).status, 401);
assert.equal((await call('GET', '/api/state', null, 'edu@x.com', (await token('edu@x.com')).replace(/\.([^.]{10})[^.]/, (m, a) => '.' + a + (m.endsWith('Q') ? 'R' : 'Q')))).status, 401);
assert.equal((await call('GET', '/api/state', null, 'edu@x.com', await token('edu@x.com', 'otra'))).status, 401);
assert.equal((await call('GET', '/', null, null)).status, 401);
// Público
let r = await call('GET', '/manifest.json', null, null); assert.equal(r.status, 200);
r = await call('GET', '/icon-512.png', null, null); assert.equal(r.status, 200); assert.equal(r.r.headers.get('content-type'), 'image/png');
r = await call('GET', '/'); assert.equal(r.status, 200); assert.ok(r.t.includes('<title>Cuadraditos</title>'));
// Flujo
r = await call('GET', '/api/state'); assert.deepEqual(r.j.goals, []);
r = await call('POST', '/api/goals', { name: '  Estudiar  ' }); assert.equal(r.status, 201); const g = r.j;
const today = madrid().date;
assert.equal((await call('PUT', '/api/days', { goal: g.id, day: today, level: 3 })).status, 200);
assert.equal((await call('PUT', '/api/days', { goal: g.id, day: '2999-01-01', level: 3 })).status, 400);
assert.equal((await call('PUT', '/api/days', { goal: g.id, day: today, level: 9 })).status, 400);
assert.equal((await call('PUT', '/api/days', { goal: g.id, day: today, level: 2 }, 'otra@x.com')).status, 404);
r = await call('GET', '/api/state'); assert.equal(r.j.goals[0].name, 'Estudiar'); assert.equal(r.j.goals[0].days[today], 3);
assert.equal((await call('GET', '/api/state', null, 'otra@x.com')).j.goals.length, 0);
// Suscripción y recordatorio
const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey))), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
assert.equal((await call('POST', '/api/push/subscribe', { ...sub, endpoint: 'https://evil.com/x' })).status, 400);
assert.equal((await call('POST', '/api/push/subscribe', sub)).status, 200);
assert.equal((await call('POST', '/api/push/test', { endpoint: sub.endpoint })).status, 200);
assert.equal(pushes.length, 1);
// Recordatorio con el día ya marcado: no avisa
const now = madrid();
await call('PATCH', '/api/goals/' + g.id, { reminder: now.hm });
sql.prepare('UPDATE goals SET last_reminded = NULL').run();
const runCron = async () => { const ps = []; await worker.scheduled({}, env, { waitUntil: (p) => ps.push(p) }); await Promise.all(ps); };
await runCron(); assert.equal(pushes.length, 1, 'no debe avisar si ya está marcado');
// Sin marcar: avisa una vez
await call('PUT', '/api/days', { goal: g.id, day: today, level: 0 });
sql.prepare('UPDATE goals SET last_reminded = NULL').run();
await runCron(); assert.equal(pushes.length, 2); await runCron(); assert.equal(pushes.length, 2, 'solo una vez al día');
// Borrar y recuperar
assert.equal((await call('DELETE', '/api/goals/' + g.id)).status, 200);
assert.equal((await call('GET', '/api/state')).j.goals.length, 0);
assert.equal((await call('POST', '/api/goals/' + g.id + '/restore')).status, 200);
assert.equal((await call('GET', '/api/state')).j.goals.length, 1);
// ---------- Reglas de constancia (src/rules.js) ----------
{
  const { evaluate, rate, atRisk, habitReady, addDays, monday, RULES } = await import(ROOT + 'src/rules.js');
  const T = '2026-12-04'; // viernes
  assert.equal(monday(T), '2026-11-30');
  const mk = (id, ago, pw, on) => { const g = { id, created: addDays(T, -ago), per_week: pw, habit_since: null, days: {} };
    for (let i = 0; i <= ago; i++) { const k = addDays(T, -i); if (on(k, i)) g.days[k] = 3; } return g; };
  // Semana objetivo: empezado en sábado con 3 por semana pide 2 esa semana; la siguiente, 3
  const { weekTarget } = await import(ROOT + 'src/rules.js');
  assert.equal(weekTarget(3, '2026-12-05', '2026-12-05'), 2);
  assert.equal(weekTarget(3, '2026-12-05', '2026-12-06'), 2);
  assert.equal(weekTarget(3, '2026-12-05', '2026-12-07'), 3);
  assert.equal(weekTarget(3, '2026-12-06', '2026-12-06'), 1, 'empezado en domingo: 1');
  assert.equal(weekTarget(2, '2026-12-03', '2026-12-04'), 2, 'jueves: quedan 4 días, pide los 2');
  assert.equal(weekTarget(3, '2026-01-01', '2026-12-04'), 3);
  // Días de descanso (bit 0 = lunes … bit 6 = domingo): esos días no cuentan para lo que pide la primera semana
  const { restOn, restCount, validRest, week } = await import(ROOT + 'src/rules.js');
  const SD = 0b1100000; // sábado y domingo
  assert.ok(restOn(SD, '2026-12-05') && restOn(SD, '2026-12-06') && !restOn(SD, '2026-12-04'));
  assert.ok(restOn(1, '2026-11-30'), 'bit 0 = lunes');
  assert.equal(restCount(SD), 2);
  assert.ok(validRest(SD, 5)); assert.ok(!validRest(SD, 6), 'con 6 días solo cabe 1');
  assert.ok(validRest(0, 7)); assert.ok(!validRest(1, 7)); assert.ok(!validRest(128, 1)); assert.ok(!validRest(1.5, 3)); assert.ok(!validRest('1', 3));
  assert.equal(weekTarget(3, '2026-12-05', '2026-12-05', SD), 0, 'empezado en sábado y descansa el fin de semana: 0');
  assert.equal(weekTarget(5, '2026-12-03', '2026-12-04', SD), 2, 'jueves con 5: quedan jueves y viernes');
  assert.equal(weekTarget(5, '2026-01-01', '2026-12-04', SD), 5, 'una semana entera pide siempre N');
  // week(): un día de descanso marcado cuenta como hecho, pero no suma a lo que se pide
  const wr = { created: '2026-12-03', per_week: 5, rest: SD, days: { '2026-12-03': 3, '2026-12-05': 3 } };
  assert.deepEqual(week(wr, '2026-11-30'), { done: 2, exp: 2 });
  assert.deepEqual(week({ ...wr, created: '2026-01-01' }, '2026-11-30'), { done: 2, exp: 5 });
  // Diario, 70 días todos hechos: cumple para hábito, pero no pasa solo (se pregunta)
  const d70 = mk('a', 70, 7, () => true);
  assert.ok(habitReady(d70, T));
  assert.deepEqual(evaluate([d70], null, T).habits, {}); assert.equal(evaluate([d70], null, T).plan.used, 1, 'ocupa su hueco hasta responder');
  // Hábito con 5 días seguidos sin hacer: vuelve a objetivo
  const rel = { ...mk('b', 100, 7, (k, i) => i > 5), habit_since: '2026-10-01' };
  assert.ok(atRisk(rel, T)); assert.equal(evaluate([rel], null, T).habits.b, null);
  // 3 días por semana: con 3 cada semana va al 100 %; con 1, en riesgo
  const w3 = mk('c', 40, 3, (k) => [0, 2, 4].includes((new Date(k).getUTCDay() + 6) % 7));
  assert.equal(rate(w3, T, 4), 1); assert.ok(!atRisk(w3, T));
  const w1 = mk('d', 40, 3, (k) => (new Date(k).getUTCDay() + 6) % 7 === 0);
  assert.ok(atRisk(w1, T));
  // Objetivo recién creado y sin marcar: ni en riesgo ni con porcentaje
  const nw = mk('e', 1, 7, () => false);
  assert.ok(!atRisk(nw, T)); assert.equal(rate(nw, T, 4), null);
  // Huecos: 3 objetivos llenos y al 100 % → se gana el cuarto; no otro hasta pasadas 2 semanas
  const three = ['f', 'g', 'h'].map((id) => mk(id, 30, 7, () => true));
  let ev = evaluate(three, null, T);
  assert.equal(ev.acc.slots, 4); assert.ok(ev.earned); assert.ok(ev.plan.canAdd);
  ev = evaluate([...three, mk('i', 30, 7, () => true)], { slots: 4, slot_at: addDays(T, -5) }, T);
  assert.equal(ev.acc.slots, 4); assert.equal(ev.plan.reason, 'slots'); assert.equal(ev.plan.next.waitGap, 9);
  // Con un objetivo flojo no se gana hueco; con uno en riesgo no se puede añadir
  ev = evaluate([three[0], three[1], mk('j', 30, 7, (k, i) => i % 2)], null, T);
  assert.equal(ev.acc.slots, 3); assert.equal(ev.plan.reason, 'risk');
  // Los hábitos no ocupan hueco; el tope total es 10
  const habits = Array.from({ length: 8 }, (_, n) => ({ ...mk('k' + n, 100, 7, () => true), habit_since: '2026-10-01' }));
  ev = evaluate([...habits, nw], null, T); assert.equal(ev.plan.used, 1); assert.ok(ev.plan.canAdd);
  ev = evaluate([...habits, nw, mk('z', 2, 7, () => true)], null, T); assert.equal(ev.plan.reason, 'cap');
  assert.equal(RULES.cap, 10);
}

// ---------- Terminar y retomar: reglas ----------
{
  const R = await import(ROOT + 'src/rules.js');
  const { addDays, week, rate, atRisk, missRun, activeAge, habitReady, weekTarget, endGoal, resumeGoal, resumeBlock, resumesAsHabit, progress, evaluate } = R;
  const T = '2026-12-04'; // viernes
  const mk = (id, ago, pw, on, x) => { const g = { id, created: addDays(T, -ago), per_week: pw, habit_since: null, pauses: [], days: {}, ...x };
    for (let i = 0; i <= ago; i++) { const k = addDays(T, -i); if (on(i, k)) g.days[k] = 3; } return g; };
  // Diario, 100 días: 40 hechos, 30 parado y 30 hechos. Lo parado no resta en nada
  const p = mk('p', 100, 7, (i) => i > 60 || i <= 30, { pauses: [[addDays(T, -60), addDays(T, -30)]] });
  assert.equal(rate(p, T, 8), 1, 'el parón no baja el porcentaje');
  assert.equal(activeAge(p, T), 70, '100 días menos 30 parados');
  assert.ok(habitReady(p, T)); assert.ok(!atRisk(p, T));
  assert.ok(rate({ ...p, pauses: [] }, T, 8) < 0.7, 'sin el parón sí contaría como fallo');
  // Los días parados no suman para los 66 días
  const q = mk('q', 80, 7, (i) => i > 60 || i < 30, { pauses: [[addDays(T, -60), addDays(T, -29)]] });
  assert.equal(activeAge(q, T), 49); assert.ok(!habitReady(q, T));
  // Un día marcado dentro del parón cuenta como hecho y como día en marcha
  assert.equal(activeAge({ ...q, days: { ...q.days, [addDays(T, -50)]: 2 } }, T), 50);
  // Recién retomado: los días seguidos sin hacer siguen por donde iban, sin contar lo parado
  const m = mk('m', 60, 7, (i) => i > 42, { pauses: [[addDays(T, -40), T]] });
  assert.equal(missRun(m, T), 2); assert.ok(!atRisk(m, T));
  assert.ok(atRisk({ ...m, pauses: [] }, T));
  assert.equal(missRun(mk('m2', 60, 7, (i) => i >= 40, { pauses: [[addDays(T, -40), T]] }), T), 0, 'terminado en un día ya marcado');
  // Semana a medias (parado del jueves en adelante): si no se cumplió no cuenta; si se cumplió, sí
  const w = { created: '2026-01-01', per_week: 3, days: { '2026-11-16': 3 }, pauses: [['2026-11-19', '2026-12-04']] };
  assert.deepEqual(week(w, '2026-11-16'), { done: 1, exp: 3, part: true });
  assert.equal(rate({ ...w, created: '2026-11-09', days: { ...w.days, '2026-11-09': 3, '2026-11-10': 3, '2026-11-11': 3 } }, T, 2), 1);
  // La semana en que se para pide los N días; la semana en que se retoma, menos (como la primera)
  assert.deepEqual(week({ created: '2026-01-01', per_week: 3, days: { '2026-11-30': 3 }, ended: '2026-11-30' }, '2026-11-30'), { done: 1, exp: 3, part: true });
  assert.deepEqual(week({ created: '2026-01-01', per_week: 5, days: { [T]: 3 }, pauses: [['2026-11-01', T]] }, '2026-11-30'), { done: 1, exp: 3, part: true });
  // Recordatorios: la semana en que se retoma pide menos
  assert.equal(weekTarget(5, '2026-01-01', T, 0, [['2026-11-01', T]]), 3);
  assert.equal(weekTarget(5, '2026-01-01', T), 5);
  // Terminar y retomar: menos de 7 días no es un parón; 7 o más, sí
  const a = mk('a', 30, 7, () => true);
  assert.deepEqual(endGoal(a, T), { ended: T, pauses: [] });
  assert.deepEqual(resumeGoal({ ...a, ended: addDays(T, -6) }, T), { ended: null, pauses: [] });
  assert.deepEqual(resumeGoal({ ...a, ended: addDays(T, -7) }, T), { ended: null, pauses: [[addDays(T, -7), T]] });
  // Retomado y terminado otra vez el mismo día sin marcar: vuelve a su fecha
  const back = { ...a, days: {}, pauses: [['2026-10-01', T]] };
  assert.deepEqual(endGoal(back, T), { ended: '2026-10-01', pauses: [] });
  assert.deepEqual(endGoal({ ...back, days: { [T]: 3 } }, T), { ended: T, pauses: [['2026-10-01', T]] });
  // Por qué no se puede retomar
  const plan = { slots: 3, used: 2, total: 2, cap: 10, risk: [] }, old = { ...a, ended: addDays(T, -20) };
  assert.equal(resumeBlock(old, plan, T), null);
  assert.equal(resumeBlock(old, { ...plan, used: 3 }, T), 'slots');
  assert.equal(resumeBlock(old, { ...plan, risk: ['x'] }, T), 'risk');
  assert.equal(resumeBlock({ ...old, ended: T }, { ...plan, risk: ['x'] }, T), null, 'deshacer el mismo día');
  assert.equal(resumeBlock(old, { ...plan, total: 10 }, T), 'cap');
  // Un hábito vuelve como hábito sin necesitar hueco, salvo que ya fuera flojo
  const hb = mk('h', 120, 7, (i) => i >= 20, { habit_since: '2026-10-01', ended: addDays(T, -20) });
  assert.ok(resumesAsHabit(hb, T)); assert.equal(resumeBlock(hb, { ...plan, used: 3, risk: ['x'] }, T), null);
  const hf = mk('i', 120, 7, (i) => i >= 26, { habit_since: '2026-10-01', ended: addDays(T, -20) });
  assert.ok(!resumesAsHabit(hf, T)); assert.equal(resumeBlock(hf, { ...plan, used: 3 }, T), 'slots');
  // Un parón no hace «viejo» a un objetivo para ganar hueco
  const y = ['s', 't'].map((id) => mk(id, 40, 7, () => true)).concat(mk('u', 40, 7, (i) => i < 5 || i > 30, { pauses: [[addDays(T, -30), addDays(T, -4)]] }));
  const ev = evaluate(y, null, T); assert.ok(!ev.earned); assert.equal(ev.plan.next.waitAge, 7);
  assert.deepEqual(progress(a, T), { age: 30, done: 31, rate: 1, r4: 1, risk: false, ready: false, ask: false });
}

// ---------- API: días por semana, huecos y hábitos ----------
{
  r = await call('GET', '/api/state');
  assert.equal(r.j.plan.slots, 3); assert.equal(r.j.plan.used, 1); assert.ok(r.j.plan.canAdd);
  assert.equal(r.j.goals[0].per_week, 7);
  assert.equal((await call('POST', '/api/goals', { name: 'Bici', per_week: 9 })).status, 400);
  r = await call('POST', '/api/goals', { name: 'Bici', per_week: 3 }); assert.equal(r.status, 201); assert.equal(r.j.per_week, 3);
  const bici = r.j;
  assert.equal((await call('POST', '/api/goals', { name: 'Leer' })).status, 201);
  r = await call('POST', '/api/goals', { name: 'Cuarto' }); assert.equal(r.status, 409); assert.equal(r.j.plan.reason, 'slots');
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { per_week: 0 })).status, 400);
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { per_week: 2 })).status, 200);
  assert.equal((await call('GET', '/api/state')).j.goals.find((x) => x.id === bici.id).per_week, 2);
  // Días de descanso: como mucho 7 − N, comprobados junto con los días por semana
  assert.equal((await call('GET', '/api/state')).j.goals.find((x) => x.id === bici.id).rest, 0);
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { rest: 0b111111 })).status, 400, 'con 2 días caben 5');
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { rest: 200 })).status, 400);
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { rest: 0b11111 })).status, 200);
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { per_week: 3 })).status, 400, 'subir días sin quitar descansos');
  assert.equal((await call('GET', '/api/state')).j.goals.find((x) => x.id === bici.id).per_week, 2, 'nada cambia si no vale');
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { per_week: 6, rest: 0b1000000 })).status, 200);
  r = await call('GET', '/api/state'); const bs = r.j.goals.find((x) => x.id === bici.id);
  assert.equal(bs.per_week, 6); assert.equal(bs.rest, 64);
  assert.equal((await call('PATCH', '/api/goals/' + bici.id, { per_week: 2, rest: 0 })).status, 200);
  assert.equal((await call('POST', '/api/goals', { name: 'Nadar', per_week: 6, rest: 3 })).status, 400);
  // Recordatorio de un objetivo de 2 días por semana: avisa si no se ha llegado a 2 esta semana
  sql.prepare('UPDATE goals SET reminder = ?, last_reminded = NULL WHERE id = ?').run(now.hm, bici.id);
  sql.prepare('UPDATE goals SET reminder = NULL WHERE id <> ?').run(bici.id);
  let n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0 + 1);
  // Hoy es su día de descanso: no avisa (ni gasta el aviso del día)
  const { restOn: rOn } = await import(ROOT + 'src/rules.js');
  const todayBit = [0, 1, 2, 3, 4, 5, 6].map((i) => 1 << i).find((b) => rOn(b, today));
  sql.prepare('UPDATE goals SET rest = ?, last_reminded = NULL WHERE id = ?').run(todayBit, bici.id);
  n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0, 'día de descanso: sin aviso');
  assert.equal(sql.prepare('SELECT last_reminded FROM goals WHERE id = ?').get(bici.id).last_reminded, null);
  sql.prepare('UPDATE goals SET rest = ?, last_reminded = NULL WHERE id = ?').run(todayBit === 1 ? 2 : 1, bici.id);
  n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0 + 1, 'otro día de descanso: avisa');
  sql.prepare('UPDATE goals SET rest = 0 WHERE id = ?').run(bici.id);
  // Semana ya cumplida (dos días marcados antes de hoy): no avisa
  const { monday, addDays } = await import(ROOT + 'src/rules.js');
  const mon = monday(today);
  if (mon < addDays(today, -1)) {
    sql.prepare("UPDATE goals SET created = '2026-01-01', last_reminded = NULL WHERE id = ?").run(bici.id);
    sql.prepare('INSERT INTO days (goal_id, day, level) VALUES (?, ?, 3), (?, ?, 3)').run(bici.id, mon, bici.id, addDays(mon, 1));
    n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0, 'semana cumplida: sin aviso');
  }
  // Los hábitos no avisan
  sql.prepare("UPDATE goals SET habit_since = '2026-01-01', last_reminded = NULL WHERE id = ?").run(bici.id);
  sql.prepare('DELETE FROM days WHERE goal_id = ?').run(bici.id);
  n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0, 'un hábito no avisa');
  // …y un hábito flojo vuelve a ser objetivo al cargar el estado (y vuelve a ocupar hueco)
  sql.prepare("UPDATE goals SET created = '2026-01-01' WHERE id = ?").run(bici.id);
  r = await call('GET', '/api/state');
  assert.equal(r.j.goals.find((x) => x.id === bici.id).habit_since, null); assert.equal(r.j.plan.used, 3);
}

// ---------- API: terminar y retomar ----------
{
  const { addDays } = await import(ROOT + 'src/rules.js');
  const E = 'fin@x.com', C = (m, p, b) => call(m, p, b, E), st = async () => (await C('GET', '/api/state')).j;
  const ids = []; for (const name of ['Uno', 'Dos', 'Tres']) ids.push((await C('POST', '/api/goals', { name })).j.id);
  const [a, b, c] = ids;
  await C('PATCH', '/api/goals/' + a, { reminder: '00:00' });
  assert.equal((await st()).done, 0);
  assert.equal((await C('PUT', '/api/days', { goal: a, day: addDays(today, -1), level: 3 })).status, 200);
  assert.equal((await C('POST', '/api/goals', { name: 'Cuatro' })).status, 409);
  // Solo el dueño
  assert.equal((await call('POST', `/api/goals/${a}/end`)).status, 404);
  // Terminar: sale de los objetivos, libera el hueco y conserva sus días
  r = await C('POST', `/api/goals/${a}/end`); assert.equal(r.status, 200);
  assert.equal(r.j.goals.length, 2); assert.equal(r.j.done, 1); assert.equal(r.j.plan.used, 2); assert.ok(r.j.plan.canAdd);
  assert.equal((await C('POST', `/api/goals/${a}/end`)).j.done, 1, 'repetirlo no cambia nada');
  r = await C('GET', '/api/done'); assert.equal(r.j.goals.length, 1); assert.equal(r.j.goals[0].ended, today);
  assert.deepEqual(r.j.goals[0].days, { [addDays(today, -1)]: 3 }); assert.equal(r.j.goals[0].habit, false);
  assert.equal((await call('GET', '/api/done')).j.goals.length, 0, 'los de otra persona no se ven');
  assert.equal((await C('PUT', '/api/days', { goal: a, day: today, level: 3 })).status, 409, 'no se marca un terminado');
  // No avisa
  sql.prepare('INSERT INTO subs (endpoint, owner, p256dh, auth, created) SELECT endpoint || ?, ?, p256dh, auth, created FROM subs LIMIT 1').run('fin', E);
  await runCron(); // los avisos pendientes de las pruebas de antes
  sql.prepare('UPDATE goals SET reminder = ?, last_reminded = NULL WHERE id = ?').run(now.hm, a);
  let n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0, 'terminado: sin aviso');
  // Con los huecos llenos no se retoma; al terminar otro, sí, y lo parado queda guardado
  assert.equal((await C('POST', '/api/goals', { name: 'Cuatro' })).status, 201);
  sql.prepare('UPDATE goals SET ended = ?, created = ? WHERE id = ?').run(addDays(today, -20), addDays(today, -60), a);
  sql.prepare('DELETE FROM days WHERE goal_id = ?').run(a);
  r = await C('POST', `/api/goals/${a}/resume`); assert.equal(r.status, 409); assert.equal(r.j.reason, 'slots');
  assert.equal((await C('POST', `/api/goals/${b}/end`)).status, 200);
  assert.deepEqual((await C('GET', '/api/done')).j.goals.map((g) => g.id), [b, a], 'los últimos primero');
  r = await C('POST', `/api/goals/${a}/resume`); assert.equal(r.status, 200); assert.equal(r.j.done, 1);
  const g = r.j.goals.find((x) => x.id === a);
  assert.deepEqual(g.pauses, [[addDays(today, -20), today]]); assert.equal(g.prog.age, 40);
  n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0 + 1, 'retomado: vuelve a avisar');
  // Otro flojo (a, sin marcar nunca) impide retomar uno de otro día, pero no deshacer el de hoy
  assert.deepEqual(r.j.plan.risk, [a]);
  await C('POST', `/api/goals/${c}/end`);
  sql.prepare('UPDATE goals SET ended = ? WHERE id = ?').run(addDays(today, -8), b);
  assert.equal((await C('POST', `/api/goals/${b}/resume`)).j.reason, 'risk');
  assert.equal((await C('POST', `/api/goals/${c}/resume`)).status, 200);
  // Eliminar un terminado y deshacerlo: sigue terminado
  await C('DELETE', '/api/goals/' + b); assert.equal((await st()).done, 0);
  assert.equal((await C('POST', `/api/goals/${b}/end`)).status, 404);
  await C('POST', `/api/goals/${b}/restore`); assert.equal((await st()).done, 1);
  sql.prepare('DELETE FROM subs WHERE owner = ?').run(E); sql.prepare('DELETE FROM goals WHERE owner = ?').run(E);
}

// ---------- «¿Te sale solo?» ----------
{
  const { addDays, progress } = await import(ROOT + 'src/rules.js');
  const E = 'solo@x.com', C = (m, p, b) => call(m, p, b, E), get = async (id) => (await C('GET', '/api/state')).j.goals.find((g) => g.id === id);
  const id = (await C('POST', '/api/goals', { name: 'Uno' })).j.id, say = (answer) => C('POST', `/api/goals/${id}/habit`, { answer });
  assert.equal((await say('yes')).status, 409, 'aún no cumple'); assert.equal((await say('quizá')).status, 400);
  sql.prepare('UPDATE goals SET created = ? WHERE id = ?').run(addDays(today, -80), id);
  const ins = sql.prepare('INSERT INTO days (goal_id, day, level) VALUES (?, ?, 3)'); for (let i = 1; i <= 80; i++) ins.run(id, addDays(today, -i));
  let g = await get(id); assert.equal(g.habit_since, null, 'no pasa solo'); assert.ok(g.prog.ready && g.prog.ask);
  assert.equal((await call('POST', `/api/goals/${id}/habit`, { answer: 'yes' })).status, 404, 'solo el dueño');
  // Todavía no: sigue igual y se vuelve a preguntar a las 4 semanas, si aún cumple
  r = await say('no'); g = r.j.goals[0]; assert.equal(g.ask_on, addDays(today, 28)); assert.ok(g.prog.ready && !g.prog.ask); assert.equal(r.j.plan.used, 1);
  const f = { ...g, days: { ...g.days } }; for (let i = 0; i < 28; i++) f.days[addDays(today, i)] = 3;
  assert.ok(!progress(f, addDays(today, 27)).ask); assert.ok(progress(f, addDays(today, 28)).ask);
  assert.ok(!progress({ ...g }, addDays(today, 28)).ask, 'si ya no cumple, no se pregunta');
  // Sí: pasa a hábito y libera su hueco; deshacer lo deja como estaba (también la fecha)
  r = await say('yes'); assert.equal(r.j.goals[0].habit_since, today); assert.equal(r.j.plan.used, 0); assert.ok(!r.j.goals[0].prog.ask);
  assert.equal((await say('no')).j.goals[0].habit_since, today, 'un hábito no se cambia con «no»');
  r = await say('undo'); assert.equal(r.j.goals[0].habit_since, null); assert.equal(r.j.goals[0].ask_on, addDays(today, 28)); assert.equal(r.j.plan.used, 1);
  // Pregunta pendiente al terminar: terminado no se responde; deshacerlo la deja pendiente; tras un parón, espera 4 semanas
  sql.prepare('UPDATE goals SET ask_on = NULL WHERE id = ?').run(id);
  await C('POST', `/api/goals/${id}/end`); assert.equal((await say('yes')).status, 409);
  r = await C('POST', `/api/goals/${id}/resume`); assert.ok(r.j.goals[0].prog.ask);
  sql.prepare('UPDATE goals SET ended = ? WHERE id = ?').run(addDays(today, -7), id); sql.prepare('DELETE FROM days WHERE goal_id = ? AND day >= ?').run(id, addDays(today, -7));
  r = await C('POST', `/api/goals/${id}/resume`); g = r.j.goals[0]; assert.equal(g.ask_on, addDays(today, 28)); assert.ok(g.prog.ready && !g.prog.ask);
  assert.equal((await say('yes')).j.goals[0].habit_since, today, 'se puede responder antes');
  // La recaída sigue siendo automática
  sql.prepare('DELETE FROM days WHERE goal_id = ? AND day >= ?').run(id, addDays(today, -40)); sql.prepare('UPDATE goals SET pauses = NULL WHERE id = ?').run(id);
  assert.equal((await get(id)).habit_since, null);
  sql.prepare('DELETE FROM goals WHERE owner = ?').run(E);
}

// ---------- Recordatorio: objetivos dejados pronto ----------
{
  const { addDays, leftEarly } = await import(ROOT + 'src/rules.js');
  const T = '2026-12-22', g = (age, ago, x = {}) => ({ created: addDays(T, -ago - age), ended: addDays(T, -ago), habit_since: null, pauses: [], ...x });
  assert.ok(leftEarly(g(65, 0), T)); assert.ok(!leftEarly(g(66, 0), T), '66 días en marcha: ya no es pronto');
  assert.ok(leftEarly(g(20, 90), T)); assert.ok(!leftEarly(g(20, 91), T), 'hace más de 90 días');
  assert.ok(!leftEarly(g(0, 5), T), 'creado y terminado el mismo día');
  assert.ok(!leftEarly(g(30, 5, { habit_since: '2026-12-01' }), T), 'un hábito no cuenta');
  assert.ok(!leftEarly({ ...g(20, 5), ended: null }, T), 'en marcha');
  const p = g(100, 10); assert.ok(leftEarly({ ...p, pauses: [[addDays(p.created, 10), addDays(p.created, 50)]] }, T), 'lo parado no cuenta como en marcha');
  // En la API: cuántos hay, sin los eliminados ni los de otra persona, y sin impedir crear otro
  const E = 'pronto@x.com', C = (m, p, b) => call(m, p, b, E), early = async () => (await C('GET', '/api/state')).j.early;
  const ids = []; for (const name of ['Uno', 'Dos', 'Tres']) ids.push((await C('POST', '/api/goals', { name })).j.id);
  assert.equal(await early(), 0);
  sql.prepare('UPDATE goals SET created = ? WHERE owner = ?').run(addDays(today, -10), E);
  assert.equal((await C('POST', `/api/goals/${ids[0]}/end`)).j.early, 1);
  assert.equal((await C('POST', `/api/goals/${ids[1]}/end`)).j.early, 2);
  assert.deepEqual((await C('GET', '/api/done')).j.goals.map((x) => x.early), [true, true]);
  await C('DELETE', '/api/goals/' + ids[1]); assert.equal(await early(), 1);
  await C('POST', `/api/goals/${ids[1]}/restore`); assert.equal(await early(), 2);
  sql.prepare("UPDATE goals SET pauses = 'roto' WHERE id = ?").run(ids[1]); assert.equal(await early(), 2);
  assert.equal((await C('POST', `/api/goals/${ids[0]}/resume`)).j.early, 1, 'retomado, deja de contar');
  sql.prepare('UPDATE goals SET created = ? WHERE id = ?').run(today, ids[0]); sql.prepare('UPDATE goals SET created = ? WHERE id = ?').run(today, ids[2]);
  assert.equal((await C('POST', '/api/goals', { name: 'Cuatro' })).status, 201);
  sql.prepare('DELETE FROM goals WHERE owner = ?').run(E);
}

// ---------- Plan B: forma habitual, alternativas y con cuál se hizo cada día ----------
{
  const id = (await call('GET', '/api/state')).j.goals[0].id;
  assert.equal((await call('PATCH', '/api/goals/' + id, { alts: ['a', 'b', 'c', 'd', 'e'] })).status, 400);
  assert.equal((await call('PATCH', '/api/goals/' + id, { usual: '  Bici ', alts: ['Marcha  en el sitio', 'comba', 'Comba', ' '] })).status, 200);
  let g = (await call('GET', '/api/state')).j.goals.find((x) => x.id === id);
  assert.equal(g.usual, 'Bici'); assert.deepEqual(g.alts, ['Marcha en el sitio', 'comba']);
  assert.equal((await call('PUT', '/api/days', { goal: id, day: today, level: 3, how: 'sentadillas' })).status, 400);
  assert.equal((await call('PUT', '/api/days', { goal: id, day: today, level: 3, how: 'comba' })).status, 200);
  assert.equal((await call('PUT', '/api/days', { goal: id, day: today, level: 4 })).status, 200); // sin how: se conserva
  g = (await call('GET', '/api/state')).j.goals.find((x) => x.id === id);
  assert.equal(g.days[today], 4); assert.equal(g.hows[today], 'comba');
  assert.equal((await call('PUT', '/api/days', { goal: id, day: today, level: 4, how: null })).status, 200);
  g = (await call('GET', '/api/state')).j.goals.find((x) => x.id === id);
  assert.equal(g.hows[today], undefined);
  await call('PUT', '/api/days', { goal: id, day: today, level: 0 });
}

// ---------- IA: sugerir alternativas y juzgar cambios de nombre ----------
{
  const id = (await call('GET', '/api/state')).j.goals[0].id;
  await call('PATCH', '/api/goals/' + id, { name: 'Cardio 30 min', usual: 'Bici', alts: ['Marcha en el sitio'] }); // sin clave: sin juicio
  assert.equal(claudeCalls.length, 0);
  assert.equal((await call('POST', '/api/suggest', { name: 'Cardio 30 min' })).status, 503, 'sin clave');
  env.ANTHROPIC_API_KEY = 'sk-prueba';
  r = await call('POST', '/api/suggest', { name: 'Cardio 30 min', usual: 'Bici', alts: ['Marcha en el sitio'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.j.suggestions, ['Comba', 'Elíptica', 'Escaleras', 'Remo'], 'sin repetidas, sin las que ya tiene, máx. 4');
  const c = claudeCalls.at(-1);
  assert.equal(c.key, 'sk-prueba'); assert.equal(c.body.model, 'claude-haiku-5-5');
  assert.ok(!JSON.stringify(c.body).includes('edu@x.com'), 'no se envía el correo');
  assert.ok(!('proposito' in r.j), 'el propósito no llega a la app');
  assert.ok(c.body.output_config.format.schema.required.includes('proposito'));
  assert.equal((await call('POST', '/api/suggest', { name: '' })).status, 400);
  // Renombrar con el mismo propósito: se guarda
  assert.equal((await call('PATCH', '/api/goals/' + id, { name: 'Cardio 40 min' })).status, 200);
  // Cambio mínimo (mayúsculas): no se consulta a la IA
  let n = claudeCalls.length;
  assert.equal((await call('PATCH', '/api/goals/' + id, { name: 'cardio 40 MIN' })).status, 200);
  assert.equal(claudeCalls.length, n);
  // Otro propósito: 409 con el motivo y no cambia nada (ni lo que venía en la misma petición)
  r = await call('PATCH', '/api/goals/' + id, { name: 'Sentadillas', per_week: 4 });
  assert.equal(r.status, 409); assert.equal(r.j.verdict.same, false);
  assert.equal(r.j.verdict.reason, '', 'razón demasiado larga: mejor ninguna que media frase');
  assert.equal(shortReason('Es lectura, no ejercicio.'), 'Es lectura, no ejercicio');
  assert.equal(shortReason('Es fuerza y no cardio, porque trabaja la musculatura de las piernas sin elevar el pulso'), 'Es fuerza y no cardio');
  let g = (await call('GET', '/api/state')).j.goals.find((x) => x.id === id);
  assert.equal(g.name, 'cardio 40 MIN'); assert.notEqual(g.per_week, 4);
  // Si la IA falla, el cambio se permite; la sugerencia da error
  claudeDown = true;
  assert.equal((await call('PATCH', '/api/goals/' + id, { name: 'Sentadillas' })).status, 200);
  assert.equal((await call('POST', '/api/suggest', { name: 'Cardio' })).status, 502);
  claudeDown = false; delete env.ANTHROPIC_API_KEY;
}

// ---------- Repasos: agenda, nivel del día, aviso y ajustes ----------
{
  const { level, avisoText } = await import(ROOT + 'src/repasos.js');
  const { addDays } = await import(ROOT + 'src/rules.js');
  // Nivel: cuánto se repasó, no cómo salió
  assert.equal(level(0, 3, 0), 0); assert.equal(level(1, 3, 0), 1); assert.equal(level(2, 3, 0), 2);
  assert.equal(level(3, 3, 0), 3); assert.equal(level(3, 3, 1), 4); assert.equal(level(1, 2, 0), 2);
  assert.equal(level(0, 0, 1), 4, 'nada previsto y un ★ de reserva: De más'); assert.equal(level(0, 0, 0), 0);
  // Nombres y orden de los proyectos: los de la migración 0006 (antes estaban en el código)
  const AJ = { nombres: { ortopedicas: { nombre: 'Pruebas Ortopédicas', corto: 'Ortopédicas', orden: 1 }, fisiologia: { nombre: 'Fisiología humana', corto: 'Fisiología', orden: 2 } } };
  assert.equal(avisoText({ pend: { fisiologia: 2, ortopedicas: 3 }, late: { ortopedicas: 7, fisiologia: 6 } }, 3, AJ),
    'Hoy: 3 de Ortopédicas, 2 de Fisiología · Ortopédicas: 7 atrasados', 'atrasados solo si pasan de 2 días de máximo');
  assert.equal(avisoText({ pend: {}, late: {} }, 3, AJ), null);
  assert.equal(avisoText({ pend: { anatomia: 2 }, late: {} }, 3, AJ), 'Hoy: 2 de Anatomia', 'sin nombre: el identificador con mayúscula');

  // Sin dueño: nadie ve los repasos
  r = await call('GET', '/api/state'); assert.equal(r.j.repasos, undefined);
  assert.equal((await call('PATCH', '/api/repasos', { max: 2 })).status, 404);
  sql.prepare("INSERT INTO ajustes (clave, valor) VALUES ('dueno', 'Edu@x.com')").run();
  sql.exec(fs.readFileSync(ROOT + 'migrations/0006-nombres-proyectos.sql', 'utf8'));
  const T = today, P = (id, proy, proximo, estrella = 0, caja = 1) => sql.prepare(
    'INSERT INTO puntos (id, proyecto, bloque, titulo, estrella, caja, proximo, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, proy, 'Bloque', 'Punto ' + id, estrella, caja, proximo, addDays(T, -30));
  const R = (id, fecha, resultado = 'acierto', fuera = 0) => sql.prepare(
    'INSERT INTO repasos (punto_id, fecha, resultado, caja_antes, caja_despues, fuera_calendario) VALUES (?, ?, ?, 1, 2, ?)')
    .run(id, fecha, resultado, fuera);
  // Ortopédicas: 5 pendientes (ya repasados alguna vez) y 2 nuevos; Fisiología: 1 pendiente y 3 nuevos
  P('o1', 'ortopedicas', addDays(T, -1), 0, 3); P('o2', 'ortopedicas', addDays(T, -4)); P('o3', 'ortopedicas', addDays(T, -1), 1, 2);
  P('o4', 'ortopedicas', T); P('o5', 'ortopedicas', addDays(T, -1), 0, 1); P('o6', 'ortopedicas', T); P('o7', 'ortopedicas', T, 1);
  for (const id of ['o1', 'o2', 'o3', 'o4', 'o5']) R(id, addDays(T, -20));
  P('f1', 'fisiologia', T); R('f1', addDays(T, -20)); P('f2', 'fisiologia', T); P('f3', 'fisiologia', T, 1); P('f4', 'fisiologia', addDays(T, 5));
  sql.prepare("INSERT INTO puntos (id, proyecto, bloque, titulo, proximo, creado, activo) VALUES ('o9', 'ortopedicas', 'B', 'Retirado', ?, ?, 0)").run(T, T);
  r = await call('GET', '/api/state'); const rep = r.j.repasos;
  assert.ok(rep, 'el dueño ve los repasos (correo sin distinguir mayúsculas)');
  assert.equal((await call('GET', '/api/state', null, 'otra@x.com')).j.repasos, undefined);
  const ag = (d) => sql.prepare('SELECT punto_id FROM agenda WHERE fecha = ? ORDER BY punto_id').all(d).map((x) => x.punto_id);
  // Más atrasado primero; a igual fecha, ★ y luego caja más baja. Las altas solo llenan los huecos.
  assert.deepEqual(ag(T), ['f1', 'f2', 'f3', 'o2', 'o3', 'o5']);
  assert.deepEqual(rep.projects.map((p) => p.id), ['ortopedicas', 'fisiologia']);
  const orto = rep.projects[0], fisio = rep.projects[1];
  assert.equal(orto.name, 'Pruebas Ortopédicas'); assert.equal(orto.items.length, 3); assert.equal(orto.late, 2);
  assert.equal(orto.activos, 7); assert.equal(orto.retirados, 1); assert.equal(orto.nuevos, 2); assert.equal(fisio.late, 0);
  assert.equal(orto.next.length, 7); assert.ok(orto.next.every((n) => n <= 3));
  // Avance: o1 caja 3, o2 1, o3 2, o5 1 (o4 está en caja 1 pero sin repaso de alta: también 1) y el retirado 7; las altas 0
  assert.equal(orto.fijos, 0); assert.ok(Math.abs(orto.avance - (3 + 1 + 2 + 1 + 1 + 7) / (7 * 8)) < 1e-9);
  // Última alta, con la misma cuenta que los próximos días (lo de hoy sin hacer se arrastra): 5 pendientes con
  // 3 al día dejan 1 hueco pasado mañana (o7) y o6 entra al otro
  assert.equal(orto.ultimaAlta, addDays(T, 3)); assert.equal(fisio.ultimaAlta, addDays(T, 1), 'f2 y f3 entran hoy; f4, mañana');
  assert.equal(rep.days[T], undefined); assert.ok(!rep.free.includes(T)); assert.equal(rep.ajustes.hora, '11:00');
  // «Lo que viene»: todos los puntos por grupos, en el orden de la agenda (solo el dueño)
  const L = (await call('GET', '/api/repasos/lista?p=ortopedicas')).j;
  const ids = (g) => L[g].map((x) => x.id);
  assert.deepEqual(ids('late'), ['o1', 'o4'], 'atrasados: los que no entraron hoy, más atrasado primero');
  assert.deepEqual(ids('altas'), ['o7', 'o6'], 'altas: a igual fecha, ★ primero');
  assert.deepEqual(ids('prox'), ['o2', 'o3', 'o5']); assert.ok(L.prox.every((x) => x.hoy));
  assert.deepEqual(ids('ret'), ['o9']); assert.equal(L.name, 'Pruebas Ortopédicas');
  assert.equal(L.late.length, orto.late, 'cuadra con la línea del proyecto');
  assert.equal(L.late.length + L.altas.length + L.prox.length, orto.activos);
  assert.equal(L.altas.length, orto.nuevos); assert.equal(L.altas[0].star, true);
  assert.equal((await call('GET', '/api/repasos/lista?p=ortopedicas', null, 'otra@x.com')).status, 404);
  assert.equal((await call('GET', '/api/repasos/lista?p=%27x')).status, 400);
  // Repasado hoy sin mover `proximo` (el chat guardó el repaso pero no la fecha): no es atrasado hoy ni cuenta en el aviso
  R('o1', T);
  let L2 = (await call('GET', '/api/repasos/lista?p=ortopedicas')).j;
  assert.deepEqual(L2.late.map((x) => x.id), ['o4'], 'o1 ya se repasó hoy: fuera de atrasados');
  assert.ok(L2.prox.some((x) => x.id === 'o1'), 'pasa a programados');
  assert.equal(L2.late.length + L2.altas.length + L2.prox.length, orto.activos, 'no se pierde ninguno');
  assert.equal((await call('GET', '/api/state')).j.repasos.projects[0].late, 1, 'cuadra con la línea del proyecto');
  sql.prepare("DELETE FROM repasos WHERE punto_id = 'o1' AND fecha = ?").run(T);
  // Enlace al proyecto de Claude (url_<proyecto> en ajustes): solo direcciones de proyectos de claude.ai
  assert.equal(orto.url, null);
  sql.prepare("INSERT INTO ajustes (clave, valor) VALUES ('url_ortopedicas', 'https://claude.ai/project/00000000-0000-0000-0000-000000000001'), ('url_fisiologia', 'javascript:alert(1)')").run();
  r = (await call('GET', '/api/state')).j.repasos;
  assert.equal(r.projects[0].url, 'https://claude.ai/project/00000000-0000-0000-0000-000000000001');
  assert.equal(r.projects[1].url, null, 'lo que no es un proyecto de claude.ai no se envía');
  assert.equal(orto.short, 'Ortopédicas'); assert.equal(orto.named, true);

  // Nombres de los proyectos (Ajustes › Proyectos): nombre, corto y enlace, sin repetir los de otro proyecto
  {
    const PP = (x, e) => call('PATCH', '/api/repasos', { proyecto: x }, e);
    const U = 'https://claude.ai/project/00000000-0000-0000-0000-000000000002';
    P('a1', 'anatomia', T); sql.prepare('UPDATE puntos SET bloque = ?, titulo = ? WHERE id = ?').run('Hombro', 'Manguito rotador', 'a1');
    let s = (await call('GET', '/api/state')).j.repasos;
    let an = s.projects.find((p) => p.id === 'anatomia');
    assert.deepEqual([an.name, an.short, an.named], ['Anatomia', 'Anatomia', false], 'sin nombre: el identificador y falta completarlo');
    assert.equal(s.projects.at(-1).id, 'anatomia', 'sin orden: detrás de los que lo tienen');
    assert.equal((await PP({ p: 'anatomia', nombre: 'Anatomía', corto: 'Anatomía' }, 'otra@x.com')).status, 404);
    assert.equal((await PP({ p: 'noexiste', nombre: 'X', corto: 'X' })).status, 400, 'solo proyectos con puntos');
    assert.equal((await PP({ p: 'anatomia', nombre: ' ', corto: 'A' })).status, 400);
    assert.equal((await PP({ p: 'anatomia', nombre: 'Anatomía', corto: 'Anatomía', url: 'https://otra.web/x' })).status, 400, 'solo enlaces de proyectos de claude.ai');
    let r2 = await PP({ p: 'anatomia', nombre: 'Anatomía humana', corto: 'fisiologia' });
    assert.equal(r2.status, 409, 'el corto coincide con otro (sin tildes ni mayúsculas)'); assert.equal(r2.j.choca, 'Fisiología');
    assert.equal((await PP({ p: 'anatomia', nombre: 'Pruebas ortopedicas.', corto: 'Anato' })).status, 409, 'el nombre también');
    assert.equal((await PP({ p: 'anatomia', nombre: '  Anatomía   humana ', corto: 'Anatomía', url: U })).status, 200);
    s = (await call('GET', '/api/state')).j.repasos; an = s.projects.find((p) => p.id === 'anatomia');
    assert.deepEqual([an.name, an.short, an.named, an.url], ['Anatomía humana', 'Anatomía', true, U]);
    assert.equal(sql.prepare("SELECT valor FROM ajustes WHERE clave = 'orden_anatomia'").get().valor, '3', 'detrás de los demás');
    // Cambiar el suyo propio (y quitar el enlace) no choca consigo mismo; el orden no cambia
    assert.equal((await PP({ p: 'anatomia', nombre: 'Anatomía humana', corto: 'Anatomía', url: '' })).status, 200);
    s = (await call('GET', '/api/state')).j.repasos;
    assert.equal(s.projects.find((p) => p.id === 'anatomia').url, null);
    assert.deepEqual(s.projects.slice(0, 3).map((p) => p.id), ['ortopedicas', 'fisiologia', 'anatomia']);
    assert.equal((await call('GET', '/api/repasos/lista?p=anatomia')).j.name, 'Anatomía humana');
    // ✨ Sugerir: solo el identificador, bloques, unos títulos y los nombres de los demás
    const SG = (b, e) => call('POST', '/api/repasos/nombre', b, e);
    assert.equal((await SG({ p: 'anatomia' })).status, 503, 'sin clave');
    env.ANTHROPIC_API_KEY = 'sk-prueba';
    assert.equal((await SG({ p: 'anatomia' }, 'otra@x.com')).status, 404);
    assert.equal((await SG({ p: 'noexiste' })).status, 400);
    r2 = await SG({ p: 'anatomia' });
    assert.equal(r2.status, 200); assert.deepEqual([r2.j.nombre, r2.j.corto, r2.j.choca], ['Anatomía humana', 'Anatomía', null]);
    const sent = JSON.parse(claudeCalls.at(-1).body.messages[0].content.replace(/<\/?datos>/g, ''));
    assert.deepEqual(Object.keys(sent).sort(), ['bloques', 'identificador', 'otros_proyectos', 'titulos']);
    assert.deepEqual(sent.bloques, ['Hombro']); assert.deepEqual(sent.titulos, ['Manguito rotador']);
    assert.deepEqual(sent.otros_proyectos.map((x) => x.corto), ['Ortopédicas', 'Fisiología']);
    claudeDown = true; assert.equal((await SG({ p: 'anatomia' })).status, 502); claudeDown = false;
    delete env.ANTHROPIC_API_KEY;
    sql.prepare("DELETE FROM agenda WHERE punto_id = 'a1'").run(); sql.prepare("DELETE FROM puntos WHERE id = 'a1'").run();
  }
  // Generar otra vez no duplica ni pasa del máximo
  sql.prepare("DELETE FROM ajustes WHERE clave = 'agenda_generada'").run();
  await call('GET', '/api/state'); assert.equal(ag(T).length, 6);
  // Nivel de hoy según lo hecho (de los 6 previstos de los dos proyectos)
  R('o2', T);
  assert.equal((await call('GET', '/api/state')).j.repasos.days[T], 1, '1 de 6: Lo mínimo');
  R('o3', T, 'fallo'); R('o5', T, 'pista');
  assert.equal((await call('GET', '/api/state')).j.repasos.days[T], 2, '3 de 6: A medias (los fallos no bajan el color)');
  R('f1', T); R('f2', T); R('f3', T);
  assert.equal((await call('GET', '/api/state')).j.repasos.days[T], 3, 'todo: Cumplido');
  R('o1', T, 'acierto', 1);
  r = await call('GET', '/api/state');
  assert.equal(r.j.repasos.days[T], 4, 'todo y algo más: De más');
  assert.equal(r.j.repasos.projects[0].items.at(-1).extra, true);
  // Días anteriores: a medias, sin nada previsto (borde discontinuo) y solo reserva (De más)
  const d1 = addDays(T, -1), d2 = addDays(T, -2), d3 = addDays(T, -3);
  sql.prepare('INSERT INTO agenda (fecha, punto_id) VALUES (?, ?), (?, ?), (?, ?)').run(d1, 'o1', d1, 'o4', d3, 'o4');
  R('o1', d1); R('o4', d3); R('f4', addDays(T, -5), 'acierto', 1);
  r = (await call('GET', '/api/state')).j.repasos;
  assert.equal(r.days[d1], 2); assert.ok(r.free.includes(d2)); assert.equal(r.days[d3], 3); assert.equal(r.since, d3);
  assert.equal(r.days[addDays(T, -5)], 4, 'reserva antes de la primera agenda: cuenta igual');

  // Aviso a su hora: una vez al día, solo al dueño y con lo que queda
  sql.prepare('UPDATE goals SET reminder = NULL').run();
  sql.prepare("DELETE FROM repasos WHERE fecha = ? AND punto_id IN ('f2', 'f3')").run(T);
  sql.prepare("INSERT INTO ajustes (clave, valor) VALUES ('hora_aviso', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor").run(now.hm);
  let n0 = pushes.length; await runCron();
  assert.equal(pushes.length, n0 + 1, 'aviso de repasos'); await runCron(); assert.equal(pushes.length, n0 + 1, 'solo una vez al día');
  // Sin nada pendiente: no avisa
  R('f2', T); R('f3', T); sql.prepare("DELETE FROM ajustes WHERE clave = 'aviso_enviado'").run();
  n0 = pushes.length; await runCron(); assert.equal(pushes.length, n0, 'nada pendiente: sin aviso');
  // El cron genera la agenda del día si falta
  sql.prepare("DELETE FROM ajustes WHERE clave = 'agenda_generada'").run(); sql.prepare('DELETE FROM agenda WHERE fecha = ?').run(T);
  await runCron(); assert.ok(ag(T).length > 0);
  assert.equal(sql.prepare("SELECT valor FROM ajustes WHERE clave = 'agenda_generada'").get().valor, T);

  // Ajustes desde la app
  assert.equal((await call('PATCH', '/api/repasos', { hora: '25:00' })).status, 400);
  assert.equal((await call('PATCH', '/api/repasos', { max: 0 })).status, 400);
  assert.equal((await call('PATCH', '/api/repasos', { altas: 1.5 })).status, 400);
  assert.equal((await call('PATCH', '/api/repasos', { hora: '10:30', max: 4, altas: 2 })).status, 200);
  assert.deepEqual((await call('GET', '/api/state')).j.repasos.ajustes, { hora: '10:30', max: 4, altas: 2, descanso: 0 });
  assert.equal((await call('PATCH', '/api/repasos', { hora: null })).status, 200);
  assert.equal((await call('GET', '/api/state')).j.repasos.ajustes.hora, null, 'sin aviso');
  assert.equal((await call('PATCH', '/api/repasos', { max: 3 }, 'otra@x.com')).status, 404);
  // Días de descanso (los dos proyectos a la vez, como mucho 3): ni agenda ni aviso; lo que tocaba pasa al siguiente día
  {
    const { restOn } = await import(ROOT + 'src/rules.js');
    const bit = [0, 1, 2, 3, 4, 5, 6].map((i) => 1 << i).find((b) => restOn(b, T));
    for (const bad of [0b1111, 128, -1, '1', 1.5]) assert.equal((await call('PATCH', '/api/repasos', { descanso: bad })).status, 400, 'descanso ' + bad);
    sql.prepare("INSERT OR IGNORE INTO agenda (fecha, punto_id) VALUES (?, 'o4')").run(T);
    const hechos = new Set(sql.prepare('SELECT punto_id FROM repasos WHERE fecha = ?').all(T).map((x) => x.punto_id));
    const antes = ag(T);
    assert.ok(antes.some((id) => !hechos.has(id)), 'hay algo de hoy sin repasar');
    assert.equal((await call('PATCH', '/api/repasos', { descanso: bit })).status, 200);
    assert.deepEqual(ag(T), antes.filter((id) => hechos.has(id)), 'hoy pasa a descanso: se quita lo que no se ha repasado');
    let s = (await call('GET', '/api/state')).j.repasos;
    assert.equal(s.ajustes.descanso, bit);
    assert.ok(s.projects.every((p) => p.next[6] === 0), 'dentro de 7 días también descansa');
    sql.prepare("DELETE FROM ajustes WHERE clave = 'agenda_generada'").run();
    await call('GET', '/api/state'); assert.deepEqual(ag(T), antes.filter((id) => hechos.has(id)), 'un día de descanso no genera agenda');
    sql.prepare("INSERT INTO ajustes (clave, valor) VALUES ('hora_aviso', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor").run(now.hm);
    sql.prepare("DELETE FROM ajustes WHERE clave = 'aviso_enviado'").run();
    const p0 = pushes.length; await runCron(); assert.equal(pushes.length, p0, 'día de descanso: sin aviso de repasos');
    // Deja de ser de descanso: la agenda de hoy vuelve
    assert.equal((await call('PATCH', '/api/repasos', { descanso: bit === 1 ? 2 : 1, hora: null })).status, 200);
    assert.ok(ag(T).length > antes.filter((id) => hechos.has(id)).length, 'se vuelve a generar la agenda de hoy');
    s = (await call('GET', '/api/state')).j.repasos;
    assert.ok(s.projects.some((p) => p.next.some((n) => n > 0)));
    assert.equal((await call('PATCH', '/api/repasos', { descanso: 0 })).status, 200);
  }
  // Altas: por orden de `proximo` aunque sea futuro (solo ordena) y antes que la ★
  await call('PATCH', '/api/repasos', { altas: 1 });
  P('x1', 'prueba', addDays(T, 10), 1); P('x2', 'prueba', addDays(T, 2));
  sql.prepare("DELETE FROM ajustes WHERE clave = 'agenda_generada'").run();
  r = (await call('GET', '/api/state')).j.repasos;
  assert.ok(ag(T).includes('x2') && !ag(T).includes('x1'));
  assert.equal(r.projects.find((p) => p.id === 'prueba').late, 0, 'las altas en espera no son atrasados');

  // Ritmo: empezados por día con algo previsto, en los 14 días anteriores (y hoy si ya se ha repasado)
  {
    const Q = 'ritmo', A = (id, fecha) => sql.prepare('INSERT OR IGNORE INTO agenda (fecha, punto_id) VALUES (?, ?)').run(fecha, id);
    // Hace 10 días a hace 1: 3 empezados cada día menos uno (hace 5, no repasó: 0); hace 12, sin nada previsto (no cuenta)
    let i = 0;
    for (let d = 10; d >= 1; d--) {
      for (let j = 0; j < 3; j++) { const id = `q${i++}`; P(id, Q, addDays(T, -d)); A(id, addDays(T, -d)); if (d !== 5) R(id, addDays(T, -d)); }
    }
    for (let j = 0; j < 9; j++) P(`qn${j}`, Q, addDays(T, 30)); // por empezar (más los 3 de hace 5 días)
    let q = (await call('GET', '/api/state')).j.repasos.projects.find((p) => p.id === Q);
    assert.equal(q.ritmo.hoy, 27 / 10, '27 empezados en 10 días con algo previsto');
    assert.equal(q.ritmo.antes, 9 / 3, 'una semana atrás: 3 días medidos (hace 10, 9 y 8)');
    assert.equal(q.ritmo.serie.length, 15); assert.equal(q.ritmo.serie[2], null, 'hace 12 días: nada previsto');
    assert.equal(q.ritmo.serie[9], 0, 'hace 5 días: previsto y sin hacer'); assert.equal(q.ritmo.serie[14], null, 'hoy, aún nada');
    // Hoy, con 2 extra empezados: cuenta hoy
    R('qn0', T, 'acierto', 1); R('qn1', T, 'acierto', 1);
    q = (await call('GET', '/api/state')).j.repasos.projects.find((p) => p.id === Q);
    assert.equal(q.ritmo.hoy, 29 / 11); assert.equal(q.ritmo.serie[14], 2);
    // Con menos de 3 días medidos no hay ritmo (la app usa lo previsto)
    P('w1', 'nuevo', T); assert.equal((await call('GET', '/api/state')).j.repasos.projects.find((p) => p.id === 'nuevo').ritmo.hoy, null);
    // Fecha límite: opcional, por proyecto, posterior a hoy; null la quita
    assert.equal(q.limite, null);
    assert.equal((await call('PATCH', '/api/repasos', { limite: { p: Q, fecha: T } })).status, 400, 'hoy no vale');
    assert.equal((await call('PATCH', '/api/repasos', { limite: { p: Q, fecha: '2027-02-30' } })).status, 400);
    assert.equal((await call('PATCH', '/api/repasos', { limite: { p: "x'", fecha: addDays(T, 40) } })).status, 400);
    assert.equal((await call('PATCH', '/api/repasos', { limite: { p: Q, fecha: addDays(T, 40) } })).status, 200);
    assert.equal((await call('GET', '/api/state')).j.repasos.projects.find((p) => p.id === Q).limite, addDays(T, 40));
    assert.equal((await call('PATCH', '/api/repasos', { limite: { p: Q, fecha: null } })).status, 200);
    assert.equal((await call('GET', '/api/state')).j.repasos.projects.find((p) => p.id === Q).limite, null);
  }

  // Buscar por tema (✨): la IA ordena los relacionados; se proponen 3 extra que se puedan pedir
  {
    const B = (b, e) => call('POST', '/api/repasos/buscar', b, e);
    assert.equal((await B({ p: 'ritmo', q: 'hombro' })).status, 503, 'sin clave');
    env.ANTHROPIC_API_KEY = 'sk-prueba';
    assert.equal((await B({ p: 'ritmo', q: 'hombro' }, 'otra@x.com')).status, 404);
    assert.equal((await B({ p: "x'", q: 'hombro' })).status, 400);
    assert.equal((await B({ p: 'ritmo', q: '  ' })).status, 400);
    const L = (await call('GET', '/api/repasos/lista?p=ritmo')).j;
    const r = await B({ p: 'ritmo', q: 'hombro' });
    assert.equal(r.status, 200); assert.equal(r.j.tema, 'hombro');
    const cand = [...L.late, ...L.altas, ...L.prox].map((x) => x.id);
    assert.equal(new Set(r.j.ids).size, r.j.ids.length, 'sin repetidos');
    assert.ok(r.j.ids.length <= 23, 'como mucho 20 relacionados y los propuestos que falten');
    assert.ok(r.j.ids.every((id) => cand.includes(id)));
    assert.equal(r.j.ids[0], cand[cand.length - 1], 'en el orden de la IA');
    const ok = new Set([...L.late.map((x) => x.id), ...[...L.altas, ...L.prox].filter((x) => !x.hoy).map((x) => x.id)]);
    assert.equal(r.j.sugeridos.length, 3); assert.ok(r.j.sugeridos.every((id) => ok.has(id)), 'atrasados, y altas y programados que no son de hoy');
    const propuestos = [...L.late, ...L.altas, ...L.prox].map((x) => x.id).filter((id) => ok.has(id)).slice(0, 2);
    assert.deepEqual(r.j.sugeridos.slice(0, 2), propuestos, 'primero los que propone la IA (sin inventados ni de hoy)');
    assert.equal(r.j.sugeridos[2], r.j.ids.filter((id) => ok.has(id) && !propuestos.includes(id))[0], 'y se completa con el más relacionado');
    assert.ok(r.j.sugeridos.every((id) => r.j.ids.includes(id)), 'los propuestos salen en la lista');
    const sent = JSON.parse(claudeCalls.at(-1).body.messages[0].content.replace(/<\/?datos>/g, ''));
    assert.deepEqual(Object.keys(sent.puntos[0]).sort(), ['bloque', 'id', 'se_puede_pedir', 'titulo'], 'solo id, título, bloque y si se puede pedir');
    claudeDown = true; assert.equal((await B({ p: 'ritmo', q: 'hombro' })).status, 502); claudeDown = false;
    delete env.ANTHROPIC_API_KEY;
  }
}

// Versión: MAYOR.MENOR.ARREGLO, la misma en la app, el service worker y el Worker
{
  const html = fs.readFileSync(ROOT + 'public/index.html', 'utf8');
  // El JavaScript de la página se puede leer (un nombre repetido, p. ej., la dejaría en blanco)
  for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Script(js));
  const SEMVER = '(\\d+\\.\\d+\\.\\d+)';
  const app = html.match(new RegExp("const VERSION='" + SEMVER + "'"))?.[1];
  const sw = fs.readFileSync(ROOT + 'public/sw.js', 'utf8').match(new RegExp("'cuadraditos-v" + SEMVER + "'"))?.[1];
  const wk = fs.readFileSync(ROOT + 'src/worker.js', 'utf8').match(new RegExp("APP_VERSION = '" + SEMVER + "'"))?.[1];
  assert.ok(app && sw && wk, 'las tres versiones deben tener la forma MAYOR.MENOR.ARREGLO (p. ej. 3.15.1)');
  assert.equal(app, sw, 'VERSION de index.html y CACHE de sw.js deben coincidir');
  assert.equal(app, wk, 'VERSION de index.html y APP_VERSION del Worker deben coincidir');
  assert.equal((await call('GET', '/api/state')).j.version, wk);
  assert.ok(fs.readFileSync(ROOT + 'VERSIONES.md', 'utf8').includes('| ' + wk + ' |'), 'VERSIONES.md debe tener una fila para ' + wk);
  // Comparación del aviso «Hay una versión nueva»: número a número, no como texto
  const newer = new Function('return ' + html.match(/function newer\(a,b\)\{.*\}/)[0])();
  assert.equal(newer('3.10.0', '3.9.2'), true);
  assert.equal(newer('3.15.2', '3.15.1'), true);
  assert.equal(newer('4.0.0', '3.15.1'), true);
  assert.equal(newer('3.15.1', '3.15.1'), false);
  assert.equal(newer('3.9.9', '3.15.1'), false);
}
console.log('Todas las pruebas pasan');
