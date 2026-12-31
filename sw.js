/* MADA · Deja en el móvil los archivos del enlace del cliente y de la lista de la compra, para abrirlos sin cobertura.
   Solo archivos públicos de esta web: ni datos ni respuestas de Google pasan por aquí (cada página guarda lo suyo).
   Se registra con el ámbito de portal.html y de lista.html: los cuestionarios nunca pasan por él.
   Son dos, uno por ámbito, y cada uno guarda y borra solo su caja: con la misma, el que se renovaba dejaba al otro sin abrir.
   VERSION = huella de ARCHIVOS, y al instalar se comprueba: si la red da archivos de dos versiones mezclados, no se instala. Al tocar cualquiera: node tests/sw_version.js --fix */
'use strict';
var VERSION = '8a59f3686504';
var ARCHIVOS = ['portal.html', 'portal.css', 'portal.js', 'portal_pagina.js', 'lista.html', 'lista.css', 'lista.js',
  'portal/courier-prime.woff2', 'portal/montserrat.woff2', 'portal/papel.jpg', 'portal/logo.svg', 'portal/mancha.svg'];
var BASE = new URL('./', self.location.href).href, MIAS = 'mada-' + self.registration.scope.slice(BASE.length) + '-', CAJA = MIAS + VERSION;

self.addEventListener('install', function (e) {     // todos o ninguno: si falta uno, sigue la versión anterior entera
  e.waitUntil(caches.open(CAJA).then(function (c) {
    return Promise.all(ARCHIVOS.map(function (f) {
      return fetch(new Request(BASE + f, { cache: 'reload' })).then(function (r) {
        if (!r.ok) throw new Error(f);
        return r.clone().arrayBuffer().then(function (b) { return { f: f, r: r, b: b }; });
      });
    })).then(function (xs) {
      var nombres = new TextEncoder(), trozos = [];
      xs.forEach(function (x) { trozos.push(nombres.encode(x.f + '\0'), x.b); });
      return new Blob(trozos).arrayBuffer().then(function (b) { return crypto.subtle.digest('SHA-256', b); }).then(function (h) {
        var hex = [].map.call(new Uint8Array(h), function (n) { return ('0' + n.toString(16)).slice(-2); }).join('');
        if (hex.slice(0, 12) !== VERSION) throw new Error('archivos de otra versión');
        return Promise.all(xs.map(function (x) { return c.put(BASE + x.f, x.r); }));
      });
    });
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (k) {
    return Promise.all(k.filter(function (x) { return x.indexOf(MIAS) === 0 && x !== CAJA; }).map(function (x) { return caches.delete(x); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = e.request.url.split(/[?#]/)[0];
  if (e.request.method !== 'GET' || u.indexOf(BASE) !== 0 || ARCHIVOS.indexOf(u.slice(BASE.length)) < 0) return;
  e.respondWith(caches.open(CAJA).then(function (c) { return c.match(u); }).then(function (r) { return r || fetch(e.request); }));
});
