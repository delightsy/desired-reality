// Rede primeiro, cache só quando estiver offline. Nada da API passa por aqui.
const CACHE = 'desired-reality-v4';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/192.png',
  'js/app.js', 'js/api.js', 'js/db.js', 'js/prompt.js', 'js/game.js', 'js/research.js', 'js/vision.js', 'js/claude.js', 'js/starters.js', 'js/format.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('desired-reality-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache' }); // nunca usa versão velha guardada pelo navegador
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request)) || Response.error();
    }
  })());
});
