'use strict';
// Run with: node --test tests/module-contracts.test.cjs
// Offline ABI checks only. A passing module may still have an unavailable upstream.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.GUOAPP_MODULES_ROOT || path.resolve(__dirname, '..');
const capabilityExports = {
  search: ['search'], account: ['account'], suggestions: ['suggestions'],
  recommendations: ['validRecommendation', 'recommendations'],
  danmaku: ['danmakuIds', 'danmaku'], devices: ['devices'], rankings: ['rankingPage'],
  seasons: ['seasons'], cover: ['coverAddress'], coverDecrypt: ['coverDecrypt'],
  metadata: ['needsExtraMetadata', 'extraMetadata'], catalogState: ['catalogState', 'restoreCatalogState'],
  mediaAuth: ['mediaAuthorization', 'rejectMediaAuthorization'],
  live: ['liveCategories', 'liveChannels', 'liveNow', 'livePrograms'],
  comic: ['comicPages'], novel: ['novelText'], library: ['libraryItems', 'libraryWrite'],
};

const entries = fs.readdirSync(root, {withFileTypes: true})
  .filter(e => e.isDirectory() && fs.existsSync(path.join(root, e.name, 'manifest.json')))
  .map(e => e.name).sort();
const read = (id, name) => fs.readFileSync(path.join(root, id, name), 'utf8');
const run = (ctx, src, filename) => new vm.Script(src, {filename}).runInContext(ctx, {timeout: 1500});

function load(id, fixture) {
  const ctx = vm.createContext(Object.create(null), {codeGeneration: {strings: false, wasm: false}});
  // All fixture values/functions live inside the context. No Node globals, real fetch, or credentials.
  run(ctx, `
    const exports = {}; const module = {exports};
    const fixture = ${JSON.stringify(fixture || null)};
    let requestCount = 0;
    const host = {
      source: ${JSON.stringify(id)}, log() {}, settings: () => ({}),
      cacheGet: () => '', cacheSet() {}, loadState: () => '', saveState() {},
      dramaId: id => host.source + ':' + id, chapterId: (id, key) => host.source + ':' + id + ':' + key,
      hexDecode: s => Uint8Array.from(s.match(/../g) || [], b => parseInt(b, 16)),
      utf8Encode: s => Uint8Array.from(unescape(encodeURIComponent(s)), c => c.charCodeAt(0)),
      fetch(request) {
        requestCount++;
        if (!fixture || !request.url.includes(fixture.match)) throw new Error('Unexpected request in offline fixture');
        return {status: 200, body: JSON.stringify(fixture.body)};
      },
    };
  `, 'host-fixture');
  run(ctx, '(function(module, exports, host) {"use strict";\n' + read(id, 'main.js') +
      '\n})(module, exports, host)', id + '/main.js');
  return ctx;
}

// Use the synchronous, JSON-serialized export contract used by guoapp's native moduleInvoker.
function invoke(ctx, name, ...args) {
  const result = run(ctx, `(() => {
    const fn = module.exports[${JSON.stringify(name)}];
    if (typeof fn !== 'function') throw new Error('Missing export: ' + ${JSON.stringify(name)});
    const result = fn.apply(module.exports, ${JSON.stringify(args)});
    if (result instanceof Promise) throw new Error('Module returned a Promise');
    return JSON.stringify(result === undefined ? null : result);
  })()`, 'module-invoker');
  return JSON.parse(result);
}

test('every module loads and every declared capability has callable exports', t => {
  assert.ok(entries.length > 0, 'no module manifests found');
  const failures = [];
  for (const id of entries) {
    try {
      const manifest = JSON.parse(read(id, 'manifest.json'));
      assert.equal(manifest.id, id);
      const ctx = load(id);
      const methods = JSON.parse(run(ctx,
        "JSON.stringify(Object.keys(module.exports).filter(k => typeof module.exports[k] === 'function'))",
        'inspect-exports'));
      const required = ['validCategory', 'categories', 'catalogPage', 'detail'];
      if (!manifest.comic && !manifest.novel) required.push('resolveMedia');
      for (const cap of manifest.capabilities || []) {
        assert.ok(Object.hasOwn(capabilityExports, cap), 'unrecognized capability: ' + cap);
        required.push(...capabilityExports[cap]);
      }
      const missing = required.filter(key => !methods.includes(key));
      if (missing.length) failures.push(id + ': ' + missing.join(', '));
    } catch (error) {
      failures.push(id + ': ' + error.message);
    }
  }
  t.diagnostic(entries.length + ' modules checked; ' + failures.length + ' with contract failures');
  assert.deepEqual(failures, []);
});

test('cover repair without a cover export falls back to real detail with synthetic metadata', () => {
  const id = 'duanjuhe';
  const manifest = JSON.parse(read(id, 'manifest.json'));
  const cover = 'https://fixture.invalid/poster.jpg';
  const ctx = load(id, {match: 'ids=123', body: {list: [{
    vod_id: '123', vod_name: 'Offline fixture', vod_pic: cover,
    vod_play_url: '1$https://fixture.invalid/unrequested.m3u8',
  }]}});
  // Mirrors nativeCoverAddress: if cover is advertised, the host does NOT try detail on failure.
  const result = manifest.capabilities.includes('cover')
    ? invoke(ctx, 'coverAddress', {id: id + ':dt:123'}, 'dt:123')
    : invoke(ctx, 'detail', 'dt:123').drama.cover;
  assert.equal(result, cover);
  assert.equal(run(ctx, 'requestCount', 'request-count'), 1);
});

test('recommendation validation accepts the first page and emitted offsets without requesting data', () => {
  const ctx = load('xlovecam');
  for (const value of [null, 0, 21, '21']) {
    assert.equal(invoke(ctx, 'validRecommendation', 'find_drama', value), null);
  }
  for (const value of [-1, 1.25, '12a', '', {}, 9007199254740992]) {
    assert.throws(() => invoke(ctx, 'validRecommendation', 'find_drama', value), /分页游标/);
  }
  assert.equal(run(ctx, 'requestCount', 'request-count'), 0);
});
