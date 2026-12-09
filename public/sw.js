// Offline support. scripts/sw.mjs rewrites the lists below after each build: BOOT is cached when
// the worker installs (enough to start and play all of World 1), FULL is the rest of the game, fetched
// only when the game runs installed as an app (or the page asks). Anything else is cached as it's used.
// HASHES has each file's hash, so an update keeps the files that didn't change.
const VERSION = 'dev';
const BOOT = [];
const FULL = [];
const HASHES = {};
const CACHE = `jimothy-${VERSION}`;
/** How long the network gets before a cached copy is used instead (a stalled connection never fails). */
const SLOW_MS = 3000;

// cache: 'reload' skips the browser's HTTP cache, which can still hold the last release's copy
const fresh = (url) => new Request(url, { cache: 'reload' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** First 16 hex digits of a response's SHA-256, as scripts/sw.mjs writes them. */
async function digest(res) {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.arrayBuffer()));
  return [...sum.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Before the last release's cache is deleted: copy over every file this release didn't change, and
 * list the ones it held that did change, to fetch again. That way an app that had every world offline
 * still has them after an update, without downloading them all again.
 */
async function carryOver(c) {
  const kept = new Set();
  const changed = new Set();
  try {
    for (const name of await caches.keys()) {
      if (!name.startsWith('jimothy-') || name === CACHE) continue;
      const old = await caches.open(name);
      for (const url of [...BOOT, ...FULL]) {
        if (kept.has(url)) continue;
        const hit = await old.match(url, { ignoreVary: true });
        if (!hit) continue;
        if (hit.ok && (await digest(hit.clone())) === HASHES[url]) {
          await c.put(url, hit);
          kept.add(url);
          changed.delete(url);
        } else changed.add(url);
      }
    }
  } catch {
    /* nothing carried over: everything is fetched as if new */
  }
  return { kept, changed: [...changed].filter((u) => FULL.includes(u)) };
}

/** Fetch whichever of these files the cache doesn't have yet, stopping at the first network failure. */
async function fill(c, urls) {
  for (const url of urls) {
    if (await c.match(url)) continue;
    try {
      const res = await fetch(fresh(url));
      if (res.ok) await c.put(url, res);
    } catch {
      return; // offline again: the rest comes next time
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const c = await caches.open(CACHE);
      const { kept, changed } = await carryOver(c);
      await c.addAll(BOOT.filter((u) => !kept.has(u)).map(fresh));
      await fill(c, changed);
      await self.skipWaiting();
    })(),
  );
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
  event.waitUntil(caches.open(CACHE).then((c) => fill(c, FULL)));
});

/**
 * The network's answer (`live`), or once it has taken SLOW_MS or failed, the cached copy. With no
 * cached copy it keeps waiting on the network; `res` is undefined only if both come up empty.
 */
async function networkOr(event, net, cached) {
  event.waitUntil(net.then(() => {}, () => {}));
  const first = await Promise.race([net.then((res) => ({ res }), () => ({ failed: true })), wait(SLOW_MS).then(() => ({}))]);
  if (first.res) return { res: first.res, live: true };
  const hit = await cached();
  if (hit) return { res: hit };
  if (first.failed) return {};
  const res = await net.catch(() => undefined);
  return { res, live: Boolean(res) };
}

/**
 * Pages that came from a newer release than this worker (a deploy this worker hasn't been replaced by yet).
 * Their maps and art always wait for the network: last release's cached copy could mismatch the new code.
 */
const newer = new Set();

/** What a link that isn't the game (the launch page, say) shows when there's no connection. */
const offlinePage = () =>
  new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offline</title>' +
      `<p style="font:16px sans-serif;padding:16px">You're offline right now. <a href="${self.registration.scope}">Open the game</a>, it plays without a connection.</p>`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } },
  );

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;
  if (req.mode === 'navigate') {
    // pages: the network first, past the HTTP cache, so a new build shows up; the cached copy when
    // offline or stalled. Only the game's own address falls back to the game; other pages get a note.
    const scope = new URL(self.registration.scope).pathname;
    const isGame = url.pathname === scope || url.pathname === `${scope}index.html`;
    const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' });
    const cached = () =>
      caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit ?? (isGame ? caches.match('./', { ignoreVary: true }) : undefined));
    event.respondWith(
      networkOr(event, net, cached).then(async ({ res, live }) => {
        if (!res) return offlinePage();
        if (live && res.ok) {
          const copy = res.clone();
          if (isGame && event.resultingClientId && HASHES['./'] && (await digest(res.clone())) !== HASHES['./']) newer.add(event.resultingClientId);
          event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
        }
        return res;
      }),
    );
    return;
  }
  // Build-stamped scripts (assets/name-hash.js) never change: the cache first. Everything else
  // (maps, art, sound) keeps its name between releases, so the network first and the cache when
  // offline or stalled; that way a new release never mixes its code with last release's levels.
  const stamped = /\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(url.pathname);
  const keep = (res) => {
    if (res.ok && res.status === 200) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  };
  const cached = () => caches.match(req, { ignoreSearch: true, ignoreVary: true });
  const fallback = () => cached().then((hit) => hit ?? Response.error());
  event.respondWith(
    stamped
      ? cached().then((hit) => hit ?? fetch(req).then(keep))
      : newer.has(event.clientId)
        ? fetch(req).then(keep, fallback)
        : networkOr(event, fetch(req).then(keep), cached).then(({ res }) => res ?? Response.error()),
  );
});
