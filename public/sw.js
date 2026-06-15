const CACHE_NAME = 'menu-rapido-v1';
const PRECACHE_URLS = ['/', '/index.html', '/api/menu'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  // Only handle GET requests via cache
  if (req.method !== 'GET') return;
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(networkResp => {
        return networkResp;
      }).catch(() => cached || new Response(null, { status: 504 }));
    })
  );
});
