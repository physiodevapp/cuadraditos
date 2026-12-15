// Service worker de Cuadraditos: abre rápido sin red y enseña los recordatorios.
const CACHE = 'cuadraditos-v3.15.2';
const SHELL = ['/', '/manifest.json', '/icon-192.png', '/icon-badge.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Primero red; si falla, la copia guardada. Nunca se guardan redirecciones de Access ni errores.
  e.respondWith(fetch(req).then((r) => {
    if (r.ok && r.type === 'basic' && !r.redirected) {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
    }
    return r;
  }).catch(() => caches.match(req, { ignoreSearch: url.pathname === '/' }).then((m) => m || Response.error())));
});

// Recordatorio: {title, body, tag, goal, day}; aviso de repasos: {title, body, tag, open: 'rep'} (sin acciones)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) {}
  const opts = {
    body: d.body || '', tag: d.tag || 'cuadraditos', renotify: true,
    icon: '/icon-192.png', badge: '/icon-badge.png',
    data: { goal: d.goal || d.open || null, day: d.day || null },
  };
  if (d.goal) opts.actions = [{ action: 'done', title: 'Hecho' }, { action: 'open', title: 'Elegir esfuerzo' }];
  e.waitUntil(self.registration.showNotification(d.title || 'Cuadraditos', opts));
});

function openApp(goal, day) {
  const target = '/' + (goal ? `?goal=${encodeURIComponent(goal)}&day=${encodeURIComponent(day || '')}` : '');
  return clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    const w = ws.find((c) => new URL(c.url).origin === location.origin);
    if (w) { w.postMessage({ type: 'open', goal, day }); return w.focus(); }
    return clients.openWindow(target);
  });
}

self.addEventListener('notificationclick', (e) => {
  const { goal, day } = e.notification.data || {};
  e.notification.close();
  if (e.action === 'done' && goal && day) {
    // «Hecho» = Cumplido (3). Si la sesión de Access ha caducado, se abre la app.
    e.waitUntil(fetch('/api/days', {
      method: 'PUT', credentials: 'same-origin', redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal, day, level: 3 }),
    }).then((r) => {
      if (!r.ok) return openApp(goal, day);
      return clients.matchAll({ type: 'window' }).then((ws) => ws.forEach((w) => w.postMessage({ type: 'refresh' })));
    }).catch(() => openApp(goal, day)));
    return;
  }
  e.waitUntil(openApp(goal, day));
});
