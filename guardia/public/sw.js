// Guardiã v5 — service worker: guarda as telas para abrir mesmo com internet fraca
// e mostra as notificações (Web Push) mesmo com o app fechado e a tela apagada.
// A API (/api/) nunca é guardada em cache.
var CACHE = 'guardia-v5-1';
var BASICO = ['/', '/comum.css', '/comum.js', '/config.js', '/vitima/', '/vitima/vitima.js', '/vitima/vitima.css',
  '/base/', '/base/base.js', '/viatura/', '/viatura/viatura.js', '/icones/icone-192.png', '/privacidade/', '/tutorial/'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(BASICO); }).catch(function () {}));
  self.skipWaiting();
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (u.origin === location.origin && u.pathname.indexOf('/api/') === 0) return;
  var cdn = u.hostname === 'cdnjs.cloudflare.com';
  if (u.origin !== location.origin && !cdn) return; // mapas (tiles) vão direto
  // rede primeiro, cache se estiver sem internet
  e.respondWith(fetch(r).then(function (resp) {
    if (resp && (resp.ok || resp.type === 'opaque')) { var cp = resp.clone(); caches.open(CACHE).then(function (c) { c.put(r, cp); }); }
    return resp;
  }).catch(function () { return caches.match(r).then(function (m) { return m || caches.match(u.pathname.replace(/[^/]*$/, '')); }); }));
});

// ---------- Notificações (Web Push) ----------
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { titulo: 'Guardiã', corpo: e.data ? e.data.text() : '' }; }
  var titulo = d.titulo || '🆘 Guardiã Maria da Penha';
  var op = {
    body: d.corpo || 'Toque para abrir.',
    tag: d.tag || 'guardia',
    renotify: true,
    requireInteraction: true,
    vibrate: [700, 250, 700, 250, 700, 250, 1200, 400, 1200],
    icon: '/icones/icone-192.png',
    badge: '/icones/icone-192.png',
    timestamp: Date.now(),
    data: { url: d.url || '/', id: d.id || '', tipo: d.tipo || '' }
  };
  e.waitUntil(self.registration.showNotification(titulo, op).then(function () {
    // avisa as telas abertas para atualizarem na hora
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
      cs.forEach(function (c) { c.postMessage({ tipo: 'push', dados: d }); });
    });
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var dados = e.notification.data || {};
  var destino = new URL(dados.url || '/', self.location.origin);
  var pasta = destino.pathname.replace(/[^/]*$/, ''); // /base/, /viatura/ ou /vitima/
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i], u = new URL(c.url);
      if (u.origin === destino.origin && u.pathname.indexOf(pasta) === 0) {
        c.postMessage({ tipo: dados.tipo === 'cadastro' ? 'abrir-cadastros' : 'abrir-alerta', id: dados.id || '' });
        return c.focus ? c.focus() : c;
      }
    }
    return self.clients.openWindow ? self.clients.openWindow(destino.href) : null;
  }));
});
