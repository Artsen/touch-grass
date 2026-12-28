/* Touch Grass service worker — Cloudflare Pages safe.
   v1.0.1 fixes a redirected-response cache bug caused by Pages canonicalizing
   /index.html -> /. We now cache the canonical scope URL itself and reject
   redirects during precache so a login/canonical redirect can never be stored
   as the offline app shell.

   The part of VERSION after the + is a fingerprint of every cached file. This
   worker answers from its cache first, so a release that keeps the old VERSION
   never reaches anyone who has already visited. After any change run
   `node check.mjs --stamp`. The check that runs before each deploy fails if
   that was forgotten. The number before the + is the release people see. */
'use strict';
const VERSION = '1.2.0+6a6cd722';
const BASE = self.registration.scope;
const PREFIX = 'touch-grass:' + BASE + ':';
const CACHE_NAME = PREFIX + VERSION;

// Cloudflare Pages redirects /index.html to /. Cache the canonical URL, not
// index.html, because browsers reject a redirected Response when a service
// worker later serves it as a navigation.
const APP_SHELL = new URL('./', BASE).href;
const INDEX_URL = new URL('index.html', BASE).href;
const FILES = [
  APP_SHELL,
  new URL('field.js', BASE).href,
  new URL('visitors/rabbit.js', BASE).href,
  new URL('surfaces/grass.js', BASE).href,
  new URL('surfaces/snow.js', BASE).href,
  new URL('surfaces/frost.js', BASE).href,
  new URL('surfaces/water.js', BASE).href,
  new URL('surfaces/ice.js', BASE).href,
  new URL('app.js', BASE).href,
  new URL('manifest.webmanifest', BASE).href,
  new URL('icons/icon-192.png', BASE).href,
  new URL('icons/icon-512.png', BASE).href,
  new URL('icons/maskable-512.png', BASE).href,
  new URL('icons/apple-touch-icon.png', BASE).href,
  new URL('icons/favicon.svg', BASE).href,
  new URL('icons/favicon-32.png', BASE).href
];
const ASSETS = new Set(FILES.slice(1));
const BASE_PATH = new URL(BASE).pathname;
const INDEX_PATH = new URL(INDEX_URL).pathname;

function cleanRequest(url) {
  return new Request(url, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'reload',
    redirect: 'error'
  });
}

async function fetchClean(url) {
  const response = await fetch(cleanRequest(url));
  if (!response.ok || response.redirected || response.type === 'opaqueredirect') {
    throw new Error('Refusing redirected or failed response for ' + url);
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      // Do this manually rather than cache.addAll(): addAll follows redirects,
      // which is exactly how /index.html -> / became poisoned in v1.0.0.
      for (const url of FILES) {
        const response = await fetchClean(url);
        await cache.put(url, response);
      }
    } catch (error) {
      await caches.delete(CACHE_NAME);
      throw error;
    }
  })());
  // Updated workers wait so the open app is never replaced mid-stroke.
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Only the app root/index navigation and known app assets are intercepted.
  const entry = request.mode === 'navigate' &&
    (url.pathname === BASE_PATH || url.pathname === INDEX_PATH);
  const exactAsset = ASSETS.has(url.href);
  if (!entry && !exactAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const key = entry ? APP_SHELL : request;
    let cached = await cache.match(key);

    // Belt-and-suspenders protection if an older/broken response somehow
    // survives external cache migration.
    if (cached?.redirected || cached?.type === 'opaqueredirect') {
      await cache.delete(key);
      cached = undefined;
    }
    if (cached) return cached;

    // Storage can be evicted. Refill only from a clean, non-redirected fetch.
    try {
      const response = await fetchClean(entry ? APP_SHELL : url.href);
      await cache.put(key, response.clone());
      return response;
    } catch (error) {
      // Never return a followed redirect from inside the service worker. If a
      // Cloudflare Access login or another redirect is in front of the app,
      // fail clearly instead of poisoning the offline cache.
      if (entry) {
        return new Response(
          '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Touch Grass</title><style>html,body{height:100%;margin:0;background:#0b150b;color:#bacd73;font:16px/1.5 system-ui}body{display:grid;place-items:center;text-align:center;padding:24px;box-sizing:border-box}</style><main><strong>Touch Grass could not load.</strong><br>Reconnect and reload the app.</main>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      throw error;
    }
  })());
});

self.addEventListener('message', event => {
  if (event.source?.url && !event.source.url.startsWith(BASE)) return;
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  } else if (event.data?.type === 'CACHE_STATUS') {
    event.waitUntil((async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        const responses = await Promise.all(FILES.map(url => cache.match(url)));
        const complete = responses.every(response =>
          !!response && !response.redirected && response.type !== 'opaqueredirect');
        event.ports[0]?.postMessage({ complete, version: VERSION });
      } catch {
        event.ports[0]?.postMessage({ complete: false, version: VERSION });
      }
    })());
  }
});
