/* Service worker de Gym Log: caché de la app para uso offline.
   Si cambias algún archivo y lo subes a GitHub, sube también el número de CACHE
   (gymlog-v4, v5…) para que el iPhone descargue la versión nueva. */
const CACHE = 'gymlog-v4';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './exercises.js', './manifest.json'].concat(
  ['press-banca', 'press-inclinado', 'aperturas', 'fondos', 'triceps-polea', 'press-frances', 'sentadilla', 'prensa', 'peso-muerto-rumano', 'curl-femoral', 'extension-cuad', 'gemelos', 'jalon', 'remo-barra', 'remo-polea', 'curl-barra-z', 'curl-martillo', 'press-militar', 'elev-laterales']
    .map((n) => './img/' + n + '.svg')
);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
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
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Stale-while-revalidate: responde al instante desde caché y actualiza en segundo plano.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
      return hit || network;
    })
  );
});
