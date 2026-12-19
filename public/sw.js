const CACHE_NAME = 'washlog-v15';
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

async function precacheAppShell(cache) {
  const assetUrls = new Set();
  await Promise.allSettled(
    PRECACHE_URLS.map(async (url) => {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-cache' });
      if (!res || !res.ok) return;
      await cache.put(url, res.clone());
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('text/html')) {
        const html = await res.text();
        const matches = html.match(/\/_next\/static\/[a-zA-Z0-9._~+%\/-]+/g) || [];
        for (const asset of matches) assetUrls.add(asset);
      }
    }),
  );
  await Promise.allSettled(
    Array.from(assetUrls).map(async (asset) => {
      const existing = await cache.match(asset, { ignoreSearch: true });
      if (existing) return;
      const res = await fetch(asset, { credentials: 'same-origin' });
      if (res && res.ok) await cache.put(asset, res);
    }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => precacheAppShell(cache))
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

  const isPrefetch =
    request.headers.get('Next-Router-Prefetch') === '1' ||
    request.headers.has('Next-Router-Segment-Prefetch');
  const isRsc =
    request.headers.get('RSC') === '1' ||
    request.headers.has('Next-Router-State-Tree') ||
    url.searchParams.has('_rsc');

  // Let background prefetches finish; fail stalled live-tap RSC requests at 400ms
  if (isRsc) {
    const limit = isPrefetch ? 4000 : 400;
    event.respondWith(fetchWithTimeout(request, undefined, limit).catch(() => Response.error()));
    return;
  }

  // Static page navigations: cache-first for instant switching, refresh in background
  if (request.mode === 'navigate') {
    const refresh = fetchWithTimeout(
      url.pathname,
      { credentials: 'same-origin', cache: 'no-cache' },
      4000,
    )
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        if (res && res.ok && ct.includes('text/html')) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(url.pathname, res.clone());
        }
        return res;
      })
      .catch(() => undefined);

    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(url.pathname, { ignoreSearch: true });
        if (cached) {
          event.waitUntil(refresh);
          return cached;
        }
        const fresh = await refresh;
        if (fresh) return fresh;
        return (await cache.match('/')) || Response.error();
      }),
    );
    return;
  }

  // Hashed static assets: cache-first (ignore ?dpl= query differences on /_next/static/*)
  const isNextStatic = url.pathname.startsWith('/_next/static/');
  const isStatic =
    isNextStatic ||
    /\.(?:js|css|png|jpg|jpeg|svg|webp|ico|woff2?|webmanifest)$/i.test(url.pathname);

  if (isStatic) {
    event.respondWith(
      caches.match(request, { ignoreSearch: isNextStatic }).then((cached) => {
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
    caches.match(request).then(
      (cached) =>
        cached ||
        fetchWithTimeout(request, undefined, 2000)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return res;
          })
          .catch(() => Response.error()),
    ),
  );
});
