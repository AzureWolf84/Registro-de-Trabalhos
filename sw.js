// Rede primeiro, cópia guardada só quando não há internet: uma versão nova nunca fica presa.
// Os outros apps dividem este endereço, então só mexe nos caches com o próprio prefixo.
const PREFIX = 'registro-trabalhos-';
const CACHE = `${PREFIX}1.13.0`;
const FILES = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png', './css/app.css', './js/tema.js', './js/core.js', './js/ui.js', './js/vendor/pdf.min.mjs', './js/vendor/pdf.worker.min.mjs', './fontes/barlow-400.woff2', './fontes/barlow-600.woff2', './fontes/barlow-condensed-600.woff2'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = e.request.mode === 'navigate' ? './' : e.request;
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok) await cache.put(key, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(key, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
