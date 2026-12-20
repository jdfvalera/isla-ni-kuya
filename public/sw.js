// Offline app shell. Pages: network first, always revalidated (GitHub Pages lets browsers reuse a
// page for 10 minutes otherwise), falling back to the cached app after 3 s for weak island signal.
// Built assets have hashed names, so they're cached forever. version.json always comes from the
// network. Other origins (Firebase, Google Drive, the upload script) are left alone.
const CACHE = 'sq-shell-v2';
const scope = new URL(self.registration.scope);
const SHELL = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'].map(
  (p) => new URL(p, scope).href,
);

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== scope.origin) return;
  if (url.pathname.endsWith('/version.json')) return;

  if (req.mode === 'navigate') {
    e.respondWith(networkFirst(req, new URL('./', scope).href));
  } else if (url.pathname.includes('/assets/')) {
    e.respondWith(cacheFirst(req));
  } else {
    e.respondWith(staleWhileRevalidate(req));
  }
});

async function networkFirst(req, shellUrl) {
  const cache = await caches.open(CACHE);
  // Fetch by URL: a navigation Request can't be re-issued with different cache options.
  const network = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
    // Safari refuses a redirected response for a navigation, so hand back a plain copy.
    const plain = res.redirected ? new Response(res.body, { status: res.status, headers: res.headers }) : res;
    if (plain.ok) cache.put(shellUrl, plain.clone());
    return plain;
  });
  network.catch(() => {}); // a late failure after the timeout already answered isn't an error
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
  } catch {
    /* offline: fall through to the cache */
  }
  return (await cache.match(shellUrl)) ?? network;
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const network = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit ?? network;
}
