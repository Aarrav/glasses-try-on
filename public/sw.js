// Offline support. Only the app's own files are cached: photos and measurements
// live in the page's storage and never pass through here.
const VERSION = 'v1'; // bump when an unhashed file (model, wasm, font, icon) changes
const CACHE = `frame-finder-${VERSION}`;
const ROOT = new URL('./', self.location).href;
const STATIC = /^(assets|wasm|models|fonts|icons)\//;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('frame-finder-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(ROOT) || request.headers.has('range')) return;
  if (request.mode === 'navigate') e.respondWith(networkFirst(request));
  else if (STATIC.test(request.url.slice(ROOT.length))) e.respondWith(cacheFirst(request));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(ROOT, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(ROOT);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  // A full disk must not break the page, so a failed write is ignored.
  if (res.status === 200) cache.put(request, res.clone()).catch(() => {});
  return res;
}
