// Offline support. scripts/sw.mjs rewrites the two lists below after each build: BOOT is cached when
// the worker installs (enough to start and play World 1), FULL is the rest of the game, fetched only
// when the game runs installed as an app (or the page asks). Anything else is cached as it's used.
const VERSION = 'dev';
const BOOT = [];
const FULL = [];
const CACHE = `jimothy-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(BOOT)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('jimothy-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-all') return;
  event.waitUntil(
    caches.open(CACHE).then(async (c) => {
      for (const url of FULL) {
        if (await c.match(url)) continue;
        try {
          const res = await fetch(url);
          if (res.ok) await c.put(url, res);
        } catch {
          return; // offline again: the rest comes next time
        }
      }
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin || req.headers.has('range')) return;
  if (req.mode === 'navigate') {
    // pages: the network first so a new build shows up, the cached copy when offline
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req, { ignoreVary: true }).then((hit) => hit ?? caches.match('./', { ignoreVary: true }))),
    );
    return;
  }
  // Build-stamped scripts (assets/name-hash.js) never change: the cache first. Everything else
  // (maps, art, sound) keeps its name between releases, so the network first and the cache when
  // offline; that way a new release never mixes its code with last release's levels.
  const stamped = /\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(new URL(req.url).pathname);
  const keep = (res) => {
    if (res.ok && res.status === 200) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  };
  const cached = () => caches.match(req, { ignoreSearch: true, ignoreVary: true });
  event.respondWith(
    stamped
      ? cached().then((hit) => hit ?? fetch(req).then(keep))
      : fetch(req).then(keep).catch(() => cached().then((hit) => hit ?? Response.error())),
  );
});
