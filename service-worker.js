const CACHE_NAME = 'puff-tracker-shell-v42';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/database.js',
  './js/migration.js',
  './js/statistics.js',
  './js/puff-engine.js',
  './js/charts.js',
  './js/backup.js',
  './js/settings.js',
  './js/haptics.js',
  './js/animations.js',
  './js/grouping.js',
  './js/periods.js',
  './js/swipes.js',
  './js/features.js',
  './js/sync.js',
  './js/ui.js',
  './assets/icon.svg',
  './assets/icon-180.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/splash-13-pro-max.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Bypass stale HTTP disk cache so every file in a release matches atomically.
    const requests = APP_SHELL.map(url => new Request(url, { cache: 'reload' }));
    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('puff-tracker-shell-') && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/tests/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (request.mode === 'navigate') {
      const cachedPage = await cache.match(request, { ignoreSearch: true }) || await cache.match('./index.html');
      if (cachedPage) return cachedPage;
      try {
        const response = await fetch(request);
        if (response.ok) cache.put('./index.html', response.clone());
        return response;
      } catch {
        return (await cache.match('./index.html')) || Response.error();
      }
    }
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
