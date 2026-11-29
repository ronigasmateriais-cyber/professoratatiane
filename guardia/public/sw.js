// Guardiã v4 — service worker simples: guarda as telas para abrir mesmo com internet fraca.
// A API (/api/) nunca é guardada em cache.
var CACHE = 'guardia-v4-1';
var BASICO = ['/', '/comum.css', '/comum.js', '/config.js', '/vitima/', '/vitima/vitima.js', '/vitima/vitima.css',
  '/base/', '/base/base.js', '/viatura/', '/viatura/viatura.js', '/icones/icone-192.png'];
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
