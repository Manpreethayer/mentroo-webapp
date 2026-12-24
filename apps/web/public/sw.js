/*
 * Mentroo's service worker: Mentroo opens without a connection. It keeps the app's code, PDF.js
 * and fonts as they're fetched, and the app's pages (signed out or offline they show your boards
 * and PDFs on this device). Everything else (the API, sign-in, calls) needs the network and isn't touched.
 * Bump VERSION for incompatible cache formats. Revalidate individual entries on read.
 */
// Register each release separately so cached navigation never advertises disabled features.
const release = new URL(self.location.href).searchParams.get('features') ?? '';
const enabled = new Set(release.split(','));
const VERSION = `v9-${release}`;
const STATIC = `mentroo-static-${VERSION}`;
const PAGES = `mentroo-pages-${VERSION}`;
/** Pages that work offline. Kept by path (their `?id=` is read in the page). */
const OFFLINE_PAGES = [
  '/dashboard',
  ...(enabled.has('books') ? ['/dashboard/books'] : []),
  ...(enabled.has('recordings') ? ['/dashboard/replays'] : []),
  '/dashboard/collections',
  '/dashboard/collections/shared',
  '/dashboard/collection',
  '/dashboard/shared',
  '/dashboard/deleted',
  '/local',
  '/local/board',
  ...(enabled.has('books') ? ['/local/book'] : []),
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

const staticAsset = (url) =>
  url.pathname.startsWith('/_next/static/') ||
  url.pathname.startsWith('/pdfjs/') ||
  url.pathname.startsWith('/fonts/');

// A production worker can still control a local dev server on the same port.
// Next dev reuses chunk URLs. Never pin those responses, even from older caches.
const reusable = (url, response) =>
  !url.pathname.startsWith('/_next/static/') ||
  /(?:^|,)\s*immutable\s*(?:,|$)/i.test(response.headers.get('cache-control') ?? '');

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

  if (staticAsset(url)) {
    event.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit && reusable(url, hit)) return hit;
        const res = await fetch(req, hit ? { cache: 'reload' } : undefined);
        if (res.ok && reusable(url, res)) {
          event.waitUntil(c.put(req, res.clone()).catch(() => {}));
        } else if (hit) {
          event.waitUntil(c.delete(req).catch(() => {}));
        }
        return res;
      }),
    );
    return;
  }

  const offlinePage = OFFLINE_PAGES.includes(url.pathname);
  // Clone while the response is still readable. A later cache lookup can finish
  // after the browser has already consumed the response body.
  const keepPage = (res) => {
    if (offlinePage && res.ok) {
      const copy = res.clone();
      event.waitUntil(
        caches
          .open(PAGES)
          .then((c) => c.put(url.pathname, copy))
          .catch(() => {}),
      );
    }
    return res;
  };
  // The app fetching an offline page ahead of time (to keep it): network first, then kept.
  if (offlinePage && req.mode !== 'navigate') {
    event.respondWith(
      fetch(req)
        .then(keepPage)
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
        .then(keepPage)
        .catch(async () => {
          // Don't silently replace an account board with an unrelated dashboard.
          if (url.pathname.startsWith('/b/')) {
            return new Response(
              `<!doctype html><html lang="en"><meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <title>Offline · Mentroo</title>
              <style>
                body{margin:0;background:#faf9f5;color:#222824;font:16px/1.55 system-ui;display:grid;place-items:center;min-height:100dvh}
                main{max-width:23rem;margin:1rem;padding:2rem;border:1px solid #dddeda;border-radius:24px;background:white;box-shadow:0 12px 40px #2228240a}
                strong{color:#28725a}h1{font-size:1.55rem;margin:1rem 0 0}p{color:#52605b}
                a,button{font:inherit;font-weight:600;color:#22614d}button{background:#22614d;color:white;border:0;padding:.65rem 1rem;border-radius:12px;cursor:pointer}footer{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
              </style>
              <main><strong>Mentroo</strong><h1>You’re offline</h1>
              <p>Reconnect to open this board and sync changes. You can still work on boards saved on this device.</p>
              <footer><button onclick="location.reload()">Try again</button><a href="/dashboard">Device boards</a></footer></main>
              <script>addEventListener('online', () => location.reload(), { once: true })</script></html>`,
              {
                headers: {
                  'content-type': 'text/html; charset=utf-8',
                  'cache-control': 'no-store',
                },
              },
            );
          }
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
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(
              caches
                .open(STATIC)
                .then((c) => c.put(req, copy))
                .catch(() => {}),
            );
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit ?? Response.error())),
    );
  }
});
