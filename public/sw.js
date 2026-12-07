// Service worker: offline support.
// * Game data and the page are fetched network-first, so data updates show up as soon as you are online;
//   the cached copy is used only when offline.
// * Hashed build assets (assets/*) never change, so they are served cache-first.
// * Game artwork (art/*.webp) is cache-first too: images are only fetched once, as screens show them.
//   The art list (art/manifest.json) is network-first like the data. Bump CACHE when the art changes.
const CACHE = 'coc-tracker-v2';
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './data/game-data.json', './data/verification.json', './art/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const art = url.pathname.includes('/art/') && !url.pathname.endsWith('.json');
  if (url.pathname.includes('/assets/') || art) event.respondWith(cacheFirst(event.request));
  else event.respondWith(networkFirst(event.request));
});
