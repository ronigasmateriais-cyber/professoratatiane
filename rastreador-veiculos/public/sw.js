// Service worker mínimo: permite instalar o painel como app.
// Não guarda nada em cache: API, GPS e mapas vão sempre direto para a internet.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function () {});
