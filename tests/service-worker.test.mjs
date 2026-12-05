import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const dist = new URL('../dist/', import.meta.url);
const code = await readFile(new URL('sw.js', dist), 'utf8');
const scope = 'https://example.test/repo/';
const cachePrefix = 'stega-shell:' + scope + ':';
const existing = cachePrefix + 'old';
const other = 'stega-shell:https://example.test/another/:old';

function worker() {
  const handlers = new Map();
  const cacheEntries = new Map([[existing, new Map()], [other, new Map()]]);
  const network = [];
  let online = true;
  let corrupt = false;
  let claimed = 0;
  let skipped = 0;

  async function fetch(request) {
    network.push(request.url);
    if (!online) throw new Error('Offline');
    const path = new URL(request.url).pathname.slice('/repo/'.length);
    const bytes = await readFile(new URL(path, dist));
    const hash = 'sha384-' + createHash('sha384').update(bytes).digest('base64');
    if (hash !== request.integrity || (corrupt && path === 'app.js')) throw new Error('Integrity mismatch');
    return new Response(bytes);
  }

  const caches = {
    async open(name) {
      if (!cacheEntries.has(name)) cacheEntries.set(name, new Map());
      const cache = cacheEntries.get(name);
      return {
        async addAll(requests) {
          const verified = await Promise.all(requests.map(async (request) => [request.url, await fetch(request)]));
          for (const [url, response] of verified) cache.set(url, response);
        },
        async match(url) { return cache.get(url)?.clone(); },
      };
    },
    async keys() { return [...cacheEntries.keys()]; },
    async delete(name) { return cacheEntries.delete(name); },
  };
  const self = {
    registration: { scope },
    location: new URL(scope),
    addEventListener: (type, callback) => handlers.set(type, callback),
    clients: { async claim() { claimed++; } },
    async skipWaiting() { skipped++; },
  };
  runInNewContext(code, { self, caches, fetch, Request, URL });
  return {
    trigger(type, properties = {}) {
      let result;
      const capture = (promise) => { result = promise; };
      handlers.get(type)({ ...properties, waitUntil: capture, respondWith: capture });
      return result;
    },
    setOffline() { online = false; },
    setCorrupt() { corrupt = true; },
    get cacheNames() { return [...cacheEntries.keys()]; },
    get network() { return network.slice(); },
    get claimed() { return claimed; },
    get skipped() { return skipped; },
  };
}

test('cache lifecycle, offline app shell and strict GET allowlist under a repository path', async () => {
  const app = worker();
  await app.trigger('install');
  assert.ok(app.cacheNames.includes(existing));
  assert.equal(app.claimed, 0);
  assert.ok(app.network.length > 20);
  assert.ok(app.network.every((url) => url.startsWith(scope)));
  await app.trigger('activate');
  assert.equal(app.cacheNames.includes(existing), false);
  assert.ok(app.cacheNames.includes(other));
  assert.equal(app.claimed, 1);
  app.setOffline();
  const initial = app.network.length;
  const request = (url, properties = {}) => ({ method: 'GET', mode: 'same-origin', url, headers: new Headers(), ...properties });
  const load = await app.trigger('fetch', { request: request(scope + '?ref=bookmark', { mode: 'navigate' }) });
  assert.match(await load.text(), /<title>STEGA<\/title>/);
  const script = await app.trigger('fetch', { request: request(scope + 'app.js') });
  assert.ok((await script.text()).length > 1_000);
  for (const excluded of [
    request(scope + 'app.js?arbitrary=data'), request(scope + 'input.png'), request('https://foreign.test/app.js'),
    request(scope + 'app.js', { method: 'POST' }), request(scope + 'app.js', { headers: new Headers({ Range: 'bytes=0-12' }) }),
  ]) assert.equal(app.trigger('fetch', { request: excluded }), undefined);
  assert.equal(app.network.length, initial);
  assert.equal(app.trigger('message', { data: { type: 'OTHER' } }), undefined);
  await app.trigger('message', { data: { type: 'ACTIVATE_RELEASE' } });
  assert.equal(app.skipped, 1);
});

test('failed precache discards the new release and preserves the preceding release', async () => {
  const app = worker();
  app.setCorrupt();
  await assert.rejects(app.trigger('install'), /Integrity mismatch/);
  assert.deepEqual(app.cacheNames, [existing, other]);
  assert.equal(app.claimed, 0);
});
