'use strict';

const release = /* @release */ null;
const assets = /* @assets */ {};
const scope = self.registration.scope;
const prefix = 'stega-shell:' + scope + ':';
const cacheName = prefix + release;
const urls = new Map(Object.entries(assets).map(([path, integrity]) => [new URL(path, scope).href, integrity]));
const entry = new URL('index.html', scope).href;

function releaseRequest(url, integrity) {
  return new Request(url, { cache: 'reload', credentials: 'omit', integrity, mode: 'same-origin' });
}

async function releaseResponse(url) {
  const cache = await caches.open(cacheName);
  return (await cache.match(url)) || fetch(releaseRequest(url, urls.get(url)));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll([...urls].map(([url, integrity]) => releaseRequest(url, integrity)));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(prefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'ACTIVATE_RELEASE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    url.search = '';
    if (url.href === scope || url.href === entry) event.respondWith(releaseResponse(entry));
    return;
  }
  if (urls.has(url.href) && !request.headers.has('Range')) event.respondWith(releaseResponse(url.href));
});
