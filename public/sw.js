// Serves the build's assets/ from a cache. Their names carry a content hash, so a cached file never goes
// stale, while GitHub Pages gives every file a new ETag on each deploy and would make returning players
// download the whole game again. Everything else (index.html, the sync server) goes to the network as usual.
const CACHE = 'assets-v1';
// shortcut: old versions are dropped oldest-first past this count, even if still in use (they are then
// fetched again); switch to pruning by the current build's file list if that ever matters.
const MAX_ENTRIES = 400;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Audio elements fetch in ranges, and the partial (206) answer can't be put in a cache: the failed put
  // failed the whole request, so the sound clips never played. Ranges go to the network as usual.
  if (request.headers.has('range')) return;
  if (!url.pathname.startsWith(new URL('assets/', self.registration.scope).pathname)) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) {
          try {
            await cache.put(request, response.clone());
            const keys = await cache.keys();
            await Promise.all(keys.slice(0, keys.length - MAX_ENTRIES).map((key) => cache.delete(key)));
          } catch {
            // Full storage: the file is served all the same, and fetched again next time.
          }
        }
        return response;
      })
      // Storage that can't even be opened must not stop the game either.
      .catch(() => fetch(request)),
  );
});
