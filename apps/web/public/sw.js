/*
 * Mentroo's service worker: Mentroo opens without a connection. It keeps the app's code, PDF.js
 * and fonts as they're fetched, and the app's pages (signed out or offline they show your boards
 * and PDFs on this device). Everything else (the API, sign-in, calls) needs the network and isn't touched.
 * Bump VERSION when the caching rules change.
 */
const VERSION = 'v4';
const STATIC = `mentroo-static-${VERSION}`;
const PAGES = `mentroo-pages-${VERSION}`;
/** Pages that work offline. Kept by path (their `?id=` is read in the page). */
const OFFLINE_PAGES = [
  '/dashboard',
  '/dashboard/books',
  '/dashboard/replays',
  '/dashboard/shared',
  '/dashboard/deleted',
  '/local',
  '/local/board',
  '/local/book',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(PAGES)
      .then((c) => Promise.allSettled(OFFLINE_PAGES.map((p) => c.add(p))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('mentroo-') && k !== STATIC && k !== PAGES)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Files whose names change with their content: once kept, always good. */
const immutable = (url) =>
  url.pathname.startsWith('/_next/static/') ||
  url.pathname.startsWith('/pdfjs/') ||
  url.pathname.startsWith('/fonts/');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only our own pages and files; never the API, storage or sign-in.
  if (url.origin !== self.location.origin) return;
  // Range requests (a book read in pieces) aren't cached.
  if (req.headers.has('range')) return;
  // The app's own page data for links within it (Next's RSC requests): not a page. Offline they
  // fail, and the app then loads the page in full, which is kept.
  if (req.headers.has('rsc') || url.searchParams.has('_rsc')) return;

  if (immutable(url)) {
    event.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  const offlinePage = OFFLINE_PAGES.includes(url.pathname);
  // The app fetching an offline page ahead of time (to keep it): network first, then kept.
  if (offlinePage && req.mode !== 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(PAGES).then((c) => c.put(url.pathname, res.clone()));
          return res;
        })
        .catch(() =>
          caches
            .open(PAGES)
            .then((c) => c.match(url.pathname))
            .then((hit) => hit ?? Response.error()),
        ),
    );
    return;
  }
  if (req.mode === 'navigate') {
    // Fresh from the network when online; the kept copy when not.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (offlinePage && res.ok)
            caches.open(PAGES).then((c) => c.put(url.pathname, res.clone()));
          return res;
        })
        .catch(async () => {
          const c = await caches.open(PAGES);
          return (
            (await c.match(url.pathname)) ??
            (await c.match('/dashboard')) ??
            new Response('You’re offline.', {
              status: 503,
              headers: { 'content-type': 'text/plain' },
            })
          );
        }),
    );
    return;
  }

  // Icons, the manifest and other small files: network first, kept copy when offline.
  if (url.pathname.startsWith('/brand/') || /\.(svg|png|ico|webmanifest)$/.test(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(STATIC).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit ?? Response.error())),
    );
  }
});
