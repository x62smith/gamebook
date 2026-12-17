// Caches the app so it opens instantly and works with no signal.
// When you change any app file, bump this version so phones pick up the update.
const CACHE = 'gamebook-v14';
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './manifest.webmanifest',
  './firebase-config.js', './sync.js', './icon-180.png', './icon-192.png', './icon-512.png'
];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's own short-term cache, so we always store the newest files.
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(ASSETS.map(a => c.add(new Request(a, { cache: 'reload' }))))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

// Serve from the saved copy right away, and check the server for a newer copy in the background.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const network = fetch(e.request, { cache: 'no-cache' })
      .then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; })
      .catch(() => null);
    if (cached) { e.waitUntil(network); return cached; }
    return (await network) || cache.match('./index.html');
  }));
});
