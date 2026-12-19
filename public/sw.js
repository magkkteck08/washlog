const CACHE_NAME = 'washlog-v12';
const PRECACHE_URLS = [
  "/",
  "/worklog",
  "/money",
  "/calendar",
  "/reports",
  "/data",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url, { credentials: 'same-origin', cache: 'no-cache' })
            .then((res) => (res && res.ok ? cache.put(url, res) : undefined))
            .catch(() => undefined),
        ),
      ),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('washlog-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING' || (event.data && event.data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

function fetchWithTimeout(input, init, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(input, { ...(init || {}), signal: controller.signal }).finally(() =>
    clearTimeout(timer),
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const isRsc =
    request.headers.get('RSC') === '1' ||
    request.headers.has('Next-Router-State-Tree') ||
    url.searchParams.has('_rsc');

  // Never serve cached HTML for Next.js RSC fetches and never let them hang
  if (isRsc) {
    event.respondWith(fetchWithTimeout(request, undefined, 1500).catch(() => Response.error()));
    return;
  }

  // Page navigations: fast network-first (1.2s cap) with instant cached shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(request.url, { credentials: 'same-origin' }, 1200)
        .then((res) => {
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('text/html')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (
            (await cache.match(url.pathname)) ||
            (await cache.match(request, { ignoreSearch: true })) ||
            (await cache.match('/')) ||
            Response.error()
          );
        }),
    );
    return;
  }

  // Hashed static assets: cache-first for fast loads
  const isStatic =
    url.pathname.startsWith('/_next/static/') ||
    /\.(?:js|css|png|jpg|jpeg|svg|webp|ico|woff2?|webmanifest)$/i.test(url.pathname);

  if (isStatic) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        });
      }),
    );
    return;
  }

  event.respondWith(
    fetchWithTimeout(request, undefined, 2000)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request).then((c) => c || Response.error())),
  );
});
