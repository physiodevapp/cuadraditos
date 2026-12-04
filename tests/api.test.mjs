// Prueba local del Worker: D1 simulado con node:sqlite, Access con una clave RSA propia y FCM simulado.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import assert from 'assert';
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
globalThis.fetch = async (url, o) => {
  if (String(url).includes('/cdn-cgi/access/certs')) return new Response(JSON.stringify({ keys: [jwk] }));
  if (String(url).startsWith('https://fcm.googleapis.com/')) { pushes.push({ url, o }); return new Response('', { status: 201 }); }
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
// Versión: la misma en la app, el service worker y el Worker
{
  const app = fs.readFileSync(ROOT + 'public/index.html', 'utf8').match(/const VERSION='(\d+)'/)[1];
  const sw = fs.readFileSync(ROOT + 'public/sw.js', 'utf8').match(/cuadraditos-v(\d+)/)[1];
  const wk = fs.readFileSync(ROOT + 'src/worker.js', 'utf8').match(/APP_VERSION = '(\d+)'/)[1];
  assert.equal(app, sw, 'VERSION de index.html y CACHE de sw.js deben coincidir');
  assert.equal(app, wk, 'VERSION de index.html y APP_VERSION del Worker deben coincidir');
  assert.equal((await call('GET', '/api/state')).j.version, wk);
}
console.log('Todas las pruebas pasan');
