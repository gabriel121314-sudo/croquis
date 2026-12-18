// Service worker: la app funciona sin internet una vez cargada.
// Estrategia: intenta la red (con tiempo límite) para tener siempre la última versión;
// si no hay red o tarda demasiado, usa la copia guardada.
const CACHE = 'croquis-v12';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/main.js',
  'js/geom.js',
  'js/settings.js',
  'js/model.js',
  'js/view.js',
  'js/render.js',
  'js/topology.js',
  'js/rooms.js',
  'js/move.js',
  'js/openings.js',
  'js/resize.js',
  'js/stairs.js',
  'js/join.js',
  'js/calc.js',
  'js/pdf.js',
  'js/cross.js',
  'js/attach.js',
  'js/labels.js',
  'js/copy.js',
  'js/store.js',
  'js/toolbar.js',
  'js/icons.js',
  'js/dialog.js',
  'js/format.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    // cache: 'no-cache' = siempre consulta al servidor si hay versión nueva
    Promise.race([fetch(req, { cache: 'no-cache' }), timeout(3000)])
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
