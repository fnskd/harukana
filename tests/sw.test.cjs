'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf8');
const VERSION = 'harukana-v7-travel-20261202-5';

function worker(scope = 'https://example.test/harukana/') {
  const handlers = {};
  const stores = new Map();
  const calls = [];
  let network = async request => new Response(`source:${key(request)}`, { status: 200 });
  let skipped = 0, claimed = 0;
  const key = input => typeof input === 'string' ? input : input.url;
  const fetch = async request => { calls.push(key(request)); return network(request); };
  const caches = {
    async has(name) { return stores.has(name); },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const map = stores.get(name);
      return {
        async match(request) { const value = map.get(key(request)); return value && value.clone(); },
        async put(request, response) { map.set(key(request), response.clone()); },
        async addAll(requests) {
          // Cache.addAll batches the cache mutation: failed downloads commit nothing.
          const responses = await Promise.all(requests.map(fetch));
          if (responses.some(response => !response.ok)) throw new TypeError('Bad response');
          requests.forEach((request, i) => map.set(key(request), responses[i].clone()));
        },
      };
    },
  };
  const self = {
    registration: { scope }, location: new URL(scope),
    addEventListener(name, callback) { handlers[name] = callback; },
    async skipWaiting() { skipped++; },
    clients: { async claim() { claimed++; } },
  };
  vm.runInNewContext(source, { self, caches, fetch, URL, Request, Response, Headers, Map, console });
  const prefix = `harukana-shell:${encodeURIComponent(new URL(scope).pathname)}:`;
  const shell = prefix + VERSION;
  async function dispatch(name, extras = {}) {
    const jobs = [];
    let response;
    handlers[name]({
      ports: [], data: null, waitUntil(promise) { jobs.push(promise); },
      respondWith(promise) { response = promise; }, ...extras,
    });
    await Promise.all(jobs);
    return response ? await response : undefined;
  }
  async function route(relative, options = {}) {
    return dispatch('fetch', { request: { url: new URL(relative, scope).href, method: 'GET', mode: 'cors', ...options } });
  }
  async function status(type = 'TRAVEL_CACHE_STATUS') {
    let result;
    await dispatch('message', { data: { type }, ports: [{ postMessage(value) { result = value; } }] });
    return JSON.parse(JSON.stringify(result));
  }
  return { scope, prefix, shell, stores, calls, caches, dispatch, route, status,
    setNetwork(fn) { network = fn; }, get skipped() { return skipped; }, get claimed() { return claimed; } };
}

test('install atomically caches the complete travel app and reports readiness', async () => {
  const w = worker();
  const before = await w.status();
  assert.equal(before.ready, false);
  assert.equal(w.stores.size, 0, 'status query must not create an empty cache');
  await w.dispatch('install');
  assert.equal(w.stores.get(w.shell).size, 20);
  const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../manifest.json'), 'utf8'));
  for (const icon of manifest.icons) {
    assert.ok(w.stores.get(w.shell).has(new URL(icon.src, w.scope).href), `manifest icon ${icon.src} must work offline`);
  }
  assert.equal(w.skipped, 1);
  const status = await w.status();
  assert.equal(status.ready, true);
  assert.equal(status.version, VERSION);
  assert.deepEqual(status.missing, []);
});

test('public shell installs from real repository files without a private recording', async () => {
  const w = worker();
  w.setNetwork(async request => {
    const relative = new URL(request.url).pathname.slice(new URL(w.scope).pathname.length) || 'index.html';
    const file = path.resolve(__dirname, '..', relative);
    assert.ok(fs.existsSync(file), `required offline asset exists: ${relative}`);
    assert.ok(!relative.startsWith('recordings/'), 'personal recordings must not be a shell dependency');
    return new Response(fs.readFileSync(file));
  });
  await w.dispatch('install');
  assert.equal((await w.status()).ready, true);
  assert.equal(w.stores.get(w.shell).size, 20);
  assert.ok(w.stores.get(w.shell).has(`${w.scope}recordings.js`));
  assert.ok(w.stores.get(w.shell).has(`${w.scope}recordings.css`));
});

test('HTTP error during install preserves old app and rejects new installation', async () => {
  const w = worker();
  const old = await w.caches.open('harukana-v7');
  await old.put(`${w.scope}app.js`, new Response('original'));
  w.setNetwork(async request => new Response('body', { status: request.url.endsWith('travel-core.js') ? 404 : 200 }));
  await assert.rejects(w.dispatch('install'), /Bad response/);
  assert.equal(w.stores.has(w.shell), false);
  assert.equal(w.skipped, 0);
  assert.equal(await (await old.match(`${w.scope}app.js`)).text(), 'original');
});

test('connection loss during install cannot leave an apparently ready partial shell', async () => {
  const w = worker();
  w.setNetwork(async request => {
    if (request.url.endsWith('vocab-data.js')) throw new TypeError('offline');
    return new Response('ok');
  });
  await assert.rejects(w.dispatch('install'), /offline/);
  assert.equal((await w.status()).ready, false);
  assert.equal(w.stores.has(w.shell), false);
});

test('activation removes only older caches owned by the exact current scope', async () => {
  const w = worker();
  const keep = ['harukana-v7', 'harukana-audio', 'harukana-fonts', 'some-other-app', w.prefix + 'unknown-data',
    'harukana-shell:%2Fother%2F:harukana-v7-travel-20261201-1'];
  for (const name of [...keep, w.prefix + 'harukana-v7-travel-20261201-1']) await w.caches.open(name);
  await w.dispatch('install');
  await w.dispatch('activate');
  assert.deepEqual((await w.caches.keys()).sort(), [...keep, w.shell].sort());
  assert.equal(w.claimed, 1);
});

test('offline scope root and query-bearing shell assets use the same immutable version', async () => {
  const w = worker();
  await w.dispatch('install');
  w.calls.length = 0;
  w.setNetwork(async () => { throw new TypeError('offline'); });
  for (const location of ['./', './index.html?x=1', './app.js?v=ignored', './travel-core.js', './travel.css', './vocab-data.js']) {
    const response = await w.route(location);
    assert.equal(response.status, 200, location);
    assert.match(await response.text(), /^source:https:\/\/example\.test\/harukana\//);
  }
  assert.deepEqual(w.calls, [], 'cache hits must not background-update individual files');
});

test('root-scope deployment also caches and serves relative shell assets', async () => {
  const w = worker('https://example.test/');
  await w.dispatch('install');
  w.setNetwork(async () => { throw new TypeError('offline'); });
  assert.equal((await w.route('./index.html')).status, 200);
  assert.equal((await w.route('./vocab-data.js')).status, 200);
});

test('POST, other origins/scopes, and unlisted data endpoints are never cached', async () => {
  const w = worker();
  await w.dispatch('install');
  const size = w.stores.get(w.shell).size;
  assert.equal(await w.route('./app.js', { method: 'POST' }), undefined);
  assert.equal(await w.route('https://other.test/harukana/app.js'), undefined);
  assert.equal(await w.route('https://example.test/other/app.js'), undefined);
  assert.equal(await w.route('./api/private-records'), undefined);
  assert.equal(w.stores.get(w.shell).size, size);
});

test('unknown offline navigation returns to the scope index without broken relative paths', async () => {
  for (const scope of ['https://example.test/', 'https://example.test/harukana/', 'https://example.test/apps/harukana/']) {
    const w = worker(scope);
    await w.dispatch('install');
    w.setNetwork(async () => { throw new TypeError('offline'); });
    const response = await w.route('./nested/path', { mode: 'navigate' });
    assert.equal(response.status, 302);
    const landing = response.headers.get('Location');
    assert.equal(landing, `${w.scope}index.html`);
    assert.equal((await w.route(landing, { mode: 'navigate' })).status, 200);
    for (const asset of ['app.js', 'travel-core.js', 'travel.css', 'vocab-data.js']) {
      assert.equal((await w.route(new URL(asset, landing).href)).status, 200, `${scope} ${asset}`);
    }
  }
});

test('uncached offline responses are real Responses, including audio and navigation', async () => {
  const w = worker();
  w.setNetwork(async () => { throw new TypeError('offline'); });
  for (const [location, options] of [
    ['./app.js', {}], ['./audio/missing.mp3', {}], ['./nested', { mode: 'navigate' }],
    ['https://fonts.googleapis.com/css2?family=Missing', {}],
  ]) {
    const response = await w.route(location, options);
    assert.ok(response instanceof Response);
    assert.equal(response.status, 503);
  }
});

test('downloaded original audio survives activation and plays from cache offline', async () => {
  const w = worker();
  const audio = await w.caches.open('harukana-audio');
  await audio.put(`${w.scope}audio/w/example.mp3`, new Response('MP3 bytes'));
  await w.dispatch('install');
  await w.dispatch('activate');
  w.calls.length = 0;
  w.setNetwork(async () => { throw new TypeError('offline'); });
  assert.equal(await (await w.route('./audio/w/example.mp3')).text(), 'MP3 bytes');
  assert.equal(w.calls.length, 0);
});

test('runtime audio caches successful full responses and never stores HTTP failures', async () => {
  const w = worker();
  w.setNetwork(async () => new Response('missing', { status: 404 }));
  assert.equal((await w.route('./audio/example.mp3')).status, 404);
  assert.equal(w.stores.get('harukana-audio').size, 0);
  w.setNetwork(async () => new Response('bytes', { status: 200 }));
  assert.equal((await w.route('./audio/example.mp3')).status, 200);
  assert.equal(w.stores.get('harukana-audio').size, 1);
});

test('evicted shell file is reported missing and is not silently patched with another build', async () => {
  const w = worker();
  await w.dispatch('install');
  w.stores.get(w.shell).delete(`${w.scope}app.js`);
  w.setNetwork(async () => new Response('potential next build'));
  assert.equal(await (await w.route('./app.js')).text(), 'potential next build');
  const status = await w.status();
  assert.equal(status.ready, false);
  assert.deepEqual(status.missing, ['./app.js']);
});

test('re-installing an already complete version does not replace individual files', async () => {
  const w = worker();
  await w.dispatch('install');
  w.calls.length = 0;
  w.setNetwork(async () => new Response('changed without version bump'));
  await w.dispatch('install');
  assert.equal(w.calls.length, 0);
  assert.equal(await (await w.route('./app.js')).text(), `source:${w.scope}app.js`);
});

test('status messages without a port and unrelated messages do nothing', async () => {
  const w = worker();
  await w.dispatch('message', { data: { type: 'TRAVEL_CACHE_STATUS' } });
  await w.dispatch('message', { data: { type: 'DELETE_ALL' } });
  assert.equal(w.stores.size, 0);
});

test('explicit preparation is a no-op when the current version is already complete', async () => {
  const w = worker();
  await w.dispatch('install');
  w.calls.length = 0;
  w.setNetwork(async () => new Response('changed without version bump'));
  const result = await w.status('TRAVEL_CACHE_PREPARE');
  assert.equal(result.type, 'TRAVEL_CACHE_PREPARE');
  assert.equal(result.ready, true);
  assert.equal(result.error, null);
  assert.equal(w.calls.length, 0);
  assert.equal(await (await w.route('./app.js')).text(), `source:${w.scope}app.js`);
});

test('explicit preparation repairs an evicted file by atomically reloading the whole shell', async () => {
  const w = worker();
  await w.dispatch('install');
  w.stores.get(w.shell).delete(`${w.scope}app.js`);
  w.calls.length = 0;
  w.setNetwork(async request => {
    assert.equal(request.cache, 'reload');
    return new Response(`recovered:${request.url}`);
  });
  const result = await w.status('TRAVEL_CACHE_PREPARE');
  assert.equal(result.ready, true);
  assert.deepEqual(result.missing, []);
  assert.equal(result.error, null);
  assert.equal(w.calls.length, 20);
  assert.equal(await (await w.route('./app.js')).text(), `recovered:${w.scope}app.js`);
  assert.equal(await (await w.route('./vocab-data.js')).text(), `recovered:${w.scope}vocab-data.js`);
});

test('failed preparation preserves every remaining old shell response and reports the real missing file', async () => {
  const w = worker();
  await w.dispatch('install');
  const oldCache = w.stores.get(w.shell);
  oldCache.delete(`${w.scope}app.js`);
  const oldKeys = [...oldCache.keys()];
  w.setNetwork(async request => new Response('must not partly commit', {
    status: request.url.endsWith('travel-core.js') ? 503 : 200,
  }));
  const result = await w.status('TRAVEL_CACHE_PREPARE');
  assert.equal(result.ready, false);
  assert.deepEqual(result.missing, ['./app.js']);
  assert.ok(result.error);
  assert.deepEqual([...w.stores.get(w.shell).keys()], oldKeys);
  assert.equal(await (await w.route('./vocab-data.js')).text(), `source:${w.scope}vocab-data.js`);
});

test('preparation after complete eviction restores the app and preserves original audio and unrelated caches', async () => {
  const w = worker();
  await w.dispatch('install');
  await w.caches.delete(w.shell);
  for (const name of ['harukana-v7', 'harukana-audio', 'harukana-fonts', 'unrelated']) {
    await (await w.caches.open(name)).put(`${w.scope}${name}`, new Response('keep me'));
  }
  const result = await w.status('TRAVEL_CACHE_PREPARE');
  assert.equal(result.ready, true);
  for (const name of ['harukana-v7', 'harukana-audio', 'harukana-fonts', 'unrelated']) {
    assert.equal(w.stores.get(name).size, 1);
  }
});

test('simultaneous preparation requests share one atomic download batch', async () => {
  const w = worker();
  const [first, second] = await Promise.all([
    w.status('TRAVEL_CACHE_PREPARE'), w.status('TRAVEL_CACHE_PREPARE'),
  ]);
  assert.equal(first.ready, true);
  assert.equal(second.ready, true);
  assert.equal(w.calls.length, 20);
});

