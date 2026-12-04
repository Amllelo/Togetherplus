const CACHE_NAME = 'together-static-v3';
const CORE = ['./index.html', './styles.css', './app.js', './firebase-bundle.js'];
const EXTRA = [
  './',
  './manifest.webmanifest',
  './icon.svg',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png',
];
const NETWORK_TIMEOUT = 1500;

const OFFLINE_PAGE =
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Together</title>' +
  '<body style="background:#06080A;color:#F0F6FC;font-family:sans-serif;padding:40px 28px;line-height:1.5"><h2>Together</h2>' +
  '<p>Sin conexión, y la app todavía no se guardó en este dispositivo.</p><p>Ábrela una vez con Internet y después funcionará sin conexión.</p>';

const fresh = (u) => new Request(u, { cache: 'reload' });

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(CORE.map((u) => cache.add(fresh(u)).catch(() => {})));
      await Promise.all(EXTRA.map((u) => cache.add(fresh(u)).catch(() => {})));
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function freshRequest(req) {
  try {
    if (req.mode === 'navigate') {
      return new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    }
    return new Request(req, { cache: 'no-cache' });
  } catch {
    return req;
  }
}

async function cleanResponse(res, req) {
  if (res && res.redirected && req.mode === 'navigate') {
    return new Response(await res.blob(), {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  }
  return res;
}

async function fontHandler(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req, { ignoreVary: true });
  if (cached) {
    fetch(req)
      .then((res) => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      })
      .catch(() => {});
    return cached;
  }
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
  return res;
}

async function appHandler(req) {
  const cache = await caches.open(CACHE_NAME);
  const nav = req.mode === 'navigate';

  const net = fetch(freshRequest(req)).then((res) => {
    const ct = res && res.headers ? res.headers.get('content-type') || '' : '';
    const okToCache = res && res.status === 200 && (!nav || /text\/html/i.test(ct));
    if (okToCache) cache.put(req, res.clone());
    return res;
  });
  net.catch(() => {});

  const fast = await Promise.race([
    net.catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_TIMEOUT)),
  ]);
  if (fast) return cleanResponse(fast, req);

  const cached =
    (await cache.match(req, { ignoreSearch: nav, ignoreVary: true })) ||
    (await caches.match(req, { ignoreSearch: nav, ignoreVary: true }));
  if (cached) return cleanResponse(cached, req);

  if (nav) {
    const shell =
      (await cache.match('./index.html', { ignoreVary: true })) ||
      (await caches.match('./index.html', { ignoreVary: true }));
    if (shell) return cleanResponse(shell, req);
  }

  try {
    return await net;
  } catch {
    if (nav) {
      return new Response(OFFLINE_PAGE, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(fontHandler(req));
  } else if (url.origin === self.location.origin) {
    event.respondWith(appHandler(req));
  }
});
