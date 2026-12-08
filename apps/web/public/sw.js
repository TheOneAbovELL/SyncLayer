/* App-shell cache so the SPA can load (and documents and boards can open from local storage) while offline.
 * Never caches API, WebSocket or any cross-origin traffic: authenticated data is not stored by the worker. */
const CACHE = 'sl-shell-v3';
const isPrivate = (path) => /^\/(api|collab|events)(\/|$)/.test(path);

/* Precache the shell and every asset it references (including lazily loaded chunks) so the very first offline reload works. */
async function precache() {
  const cache = await caches.open(CACHE);
  const page = await fetch('/', { cache: 'no-store' });
  await cache.put('/index.html', page.clone());
  const html = await page.text();
  const found = new Set(['/theme-init.js', ...(html.match(/\/assets\/[\w.-]+/g) || [])]);
  for (const url of [...found].filter((u) => u.endsWith('.js') || u.endsWith('.css'))) {
    const res = await fetch(url);
    if (!res.ok) continue;
    await cache.put(url, res.clone());
    for (const name of (await res.text()).match(/assets\/[\w-]+\.(?:js|css|woff2)/g) || []) found.add('/' + name);
  }
  await Promise.all([...found].map(async (u) => (await cache.match(u)) || cache.add(u).catch(() => undefined)));
}
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(precache().catch(() => undefined));
});
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || isPrivate(url.pathname)) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((r) => {
          const c = r.clone();
          caches.open(CACHE).then((x) => x.put('/index.html', c));
          return r;
        })
        .catch(() => caches.match('/index.html')),
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((r) => {
          if (r.ok) {
            const c = r.clone();
            caches.open(CACHE).then((x) => x.put(req, c));
          }
          return r;
        }),
    ),
  );
});
