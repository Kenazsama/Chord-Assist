/* Service worker: app offline.
   Estrategia red-primero para que las actualizaciones lleguen siempre,
   con la copia en caché como respaldo cuando no hay conexión. */

const CACHE = 'chord-assist-v4';
const ASSETS = [
  './',
  './index.html',
  './buy.html',
  './css/styles.css',
  './js/theory.js',
  './js/i18n.js',
  './js/audio.js',
  './js/samples.js',
  './js/midi.js',
  './js/app.js',
  './manifest.webmanifest',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS).catch(() => { /* si falta uno, seguimos */ }))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; // PayPal, Resend, etc.

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(event.request)
        .then((cached) => cached || caches.match('./index.html')))
  );
});
