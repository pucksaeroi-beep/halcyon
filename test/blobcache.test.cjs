'use strict';
// Blob cache for AI clients + the file API, against the mock cloud (no Azure needed).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { McpServer } = require('../electron/mcp.cjs');
const { BlobCache } = require('../electron/blobcache.cjs');
const { BlobExplorer, explainAuth } = require('../electron/blob.cjs');
const { createMockCloud, MOCK_PROFILES } = require('../electron/mock.cjs');

const P = MOCK_PROFILES[0].id;

/** Mock cloud that counts the calls that would go to Azure. */
function countingCloud(opts) {
  const cloud = createMockCloud({ latency: 0, ...opts });
  const calls = {};
  for (const k of ['blobContainers', 'blobList', 'blobListAll', 'blobOpen', 'blobPreview', 'blobDownload', 'rest', 'subscriptions', 'resources']) {
    const fn = cloud[k];
    cloud[k] = (...a) => { calls[k] = (calls[k] || 0) + 1; return fn.apply(cloud, a); };
  }
  return { cloud, calls };
}

async function boot({ cache = { enabled: true }, waitMs, slow = 0 } = {}) {
  const { cloud, calls } = countingCloud();
  if (slow) { const f = cloud.blobListAll; cloud.blobListAll = async (...a) => { await new Promise((r) => setTimeout(r, slow)); return f(...a); }; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'halcyon-cache-'));
  const cfg = { mcp: { enabled: true, port: 0, token: 't', requireToken: true, policies: { [P]: { access: 'write', confirmWrites: false } }, cache }, profiles: MOCK_PROFILES };
  const blobCache = new BlobCache({ dir: path.join(dir, 'cache'), cloud });
  const srv = new McpServer({ config: () => cfg, cloud, blobCache, waitMs, downloads: () => dir, activity: () => {}, confirm: async () => true });
  await srv.start();
  const port = srv.server.address().port;
  let id = 0;
  const call = async (name, args = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) });
    const res = (await r.json()).result;
    let json = null; try { json = JSON.parse(res.content[0].text); } catch { /* text */ }
    return { error: !!res.isError, text: res.content.map((c) => c.text || '').join('\n'), json, content: res.content };
  };
  const get = (p, init = {}) => fetch(`http://127.0.0.1:${port}${p}`, { ...init, headers: { authorization: 'Bearer t', ...(init.headers || {}) } });
  const accId = async () => (await cloud.resources({ id: P }, (await cloud.subscriptions({ id: P }))[0].id)).find((r) => r.name === 'stlumenassets').id;
  return { srv, cloud, calls, call, get, cfg, dir, blobCache, accId, stop: async () => { await srv.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const A = { storage_account: 'stlumenassets', container: 'assets' };

test('lists come from the cache after the first call; new files need a refresh (or fresh=true)', async () => {
  const t = await boot();
  try {
    const first = await t.call('blob_list', { ...A, prefix: 'docs/' });
    assert.equal(first.json.source, 'halcyon cache');
    assert.ok(first.json.blobs.some((b) => b.name === 'docs/pricing.csv'));
    assert.equal(t.calls.blobListAll, 1);
    await t.call('blob_list', A);
    await t.call('blob_list', { ...A, prefix: 'docs/' });
    assert.equal(t.calls.blobListAll, 1, 'no more listing from Azure');
    assert.equal(t.calls.blobList || 0, 0);

    // a new file appears in Azure behind Halcyon's back
    await t.cloud.blobPut({ id: P }, await t.accId(), 'assets', 'docs/new.md', '# new');
    assert.ok(!(await t.call('blob_list', { ...A, prefix: 'docs/' })).json.blobs.some((b) => b.name === 'docs/new.md'));
    const live = await t.call('blob_list', { ...A, prefix: 'docs/', fresh: true });
    assert.equal(live.json.source, 'azure');
    assert.ok(live.json.blobs.some((b) => b.name === 'docs/new.md'));
    const miss = await t.call('blob_read', { ...A, name: 'docs/new.md' });
    assert.ok(miss.error);
    assert.match(miss.text, /not in Halcyon's copy.*halcyon_refresh/s);

    const r = await t.call('halcyon_refresh', A);
    assert.equal(r.json.added, 1);
    assert.equal(r.json.removed, 0);
    const read = await t.call('blob_read', { ...A, name: 'docs/new.md' });
    assert.equal(read.content[1].text, '# new');
  } finally { await t.stop(); }
});

test('file bytes are downloaded once; a changed file is fetched again after refresh', async () => {
  const t = await boot();
  try {
    const one = await t.call('blob_read', { ...A, name: 'docs/pricing.csv' });
    assert.match(one.content[1].text, /^plan,seats/);
    await t.call('blob_read', { ...A, name: 'docs/pricing.csv' });
    assert.equal(t.calls.blobOpen, 1, 'second read from disk');

    await new Promise((r) => setTimeout(r, 5));
    await t.cloud.blobPut({ id: P }, await t.accId(), 'assets', 'docs/pricing.csv', 'plan,seats,price\nnew,1,1\n');
    assert.match((await t.call('blob_read', { ...A, name: 'docs/pricing.csv' })).content[1].text, /^plan,seats,price\nfree/, 'still the cached copy');
    const r = await t.call('halcyon_refresh', { ...A, prefix: 'docs/' });
    assert.equal(r.json.changed, 1);
    assert.match((await t.call('blob_read', { ...A, name: 'docs/pricing.csv' })).content[1].text, /new,1,1/);
    assert.equal(t.calls.blobOpen, 2);

    // download a folder out of the cache
    const out = path.join(t.dir, 'out');
    const d = await t.call('blob_download', { ...A, path: 'docs/', local_dir: out });
    assert.equal(d.json.count, 2);
    assert.equal(d.json.source, 'halcyon cache');
    assert.match(fs.readFileSync(path.join(out, 'docs', 'pricing.csv'), 'utf8'), /new,1,1/);

    const st = await t.call('halcyon_cache_status');
    assert.equal(st.json.enabled, true);
    const c = st.json.containers.find((x) => x.container === 'assets');
    assert.equal(c.profile, 'Personal');
    assert.ok(c.downloaded >= 2);
  } finally { await t.stop(); }
});

test('writes through Halcyon show up without a manual refresh', async () => {
  const t = await boot();
  try {
    await t.call('blob_list', A);
    await t.call('blob_write', { ...A, name: 'notes/today.txt', text: 'hi' });
    const l = await t.call('blob_list', { ...A, prefix: 'notes/' });
    assert.deepEqual(l.json.blobs.map((b) => b.name), ['notes/today.txt']);
    await t.call('blob_delete', { ...A, names: ['notes/'] });
    assert.deepEqual((await t.call('blob_list', { ...A, prefix: 'notes/' })).json.blobs, []);
  } finally { await t.stop(); }
});

test('cache switched off: every call goes to Azure', async () => {
  const t = await boot({ cache: { enabled: false } });
  try {
    const l = await t.call('blob_list', A);
    assert.equal(l.json.source, 'azure');
    await t.call('blob_list', A);
    assert.equal(t.calls.blobList, 2);
    assert.equal(t.calls.blobListAll || 0, 0);
    const res = await t.get('/api/file/stlumenassets/assets/docs/pricing.csv');
    assert.equal(res.headers.get('x-halcyon-cache'), 'off');
  } finally { await t.stop(); }
});

test('file API: cache headers, 404 with a hint, refresh over HTTP, ?fresh=1', async () => {
  const t = await boot();
  try {
    const a = await t.get('/api/file/stlumenassets/assets/docs/pricing.csv');
    assert.equal(a.status, 200);
    assert.equal(a.headers.get('x-halcyon-cache'), 'miss');
    await a.text();
    const b = await t.get('/api/file/stlumenassets/assets/docs/pricing.csv');
    assert.equal(b.headers.get('x-halcyon-cache'), 'hit');
    assert.match(await b.text(), /^plan,seats/);
    assert.ok(b.headers.get('x-halcyon-cache-refreshed'));

    await t.cloud.blobPut({ id: P }, await t.accId(), 'assets', 'in/batch-01.csv', 'a,b\n1,2\n');
    const nf = await t.get('/api/file/stlumenassets/assets/in/batch-01.csv');
    assert.equal(nf.status, 404);
    assert.match((await nf.json()).error, /api\/refresh/);
    const live = await t.get('/api/file/stlumenassets/assets/in/batch-01.csv?fresh=1');
    assert.equal(live.status, 200);
    assert.equal(live.headers.get('x-halcyon-cache'), 'off');
    await live.text();

    assert.equal((await t.get('/api/refresh/stlumenassets/assets', { method: 'DELETE' })).status, 405);
    const rf = await t.get('/api/refresh/stlumenassets/assets', { method: 'POST' });
    assert.equal(rf.status, 200);
    assert.equal((await rf.json()).added, 1);
    const list = await (await t.get('/api/list/stlumenassets/assets?prefix=in/&recursive=true')).json();
    assert.deepEqual(list.files.map((f) => f.name), ['in/batch-01.csv']);
    assert.equal(list.source, 'halcyon cache');
    const cache = await (await t.get('/api/cache')).json();
    assert.ok(cache.containers.some((c) => c.container === 'assets'));
  } finally { await t.stop(); }
});

test('a slow refresh answers before the AI client times out and finishes in the background', async () => {
  const t = await boot({ waitMs: 30, slow: 150 });
  try {
    const r = await t.call('halcyon_refresh', A);
    assert.equal(r.json.still_running, true);
    let st = await t.call('halcyon_cache_status');
    assert.equal(st.json.background_jobs[0].done, false);
    await new Promise((ok) => setTimeout(ok, 250));
    st = await t.call('halcyon_cache_status');
    assert.equal(st.json.background_jobs[0].done, true);
    assert.ok(st.json.background_jobs[0].result.files > 0);
    const l = await t.call('blob_list', A); // the index is there now: no wait
    assert.equal(l.json.source, 'halcyon cache');
  } finally { await t.stop(); }
});

test('storage account names: Resource Graph first, then remembered on disk', async () => {
  const t = await boot();
  try {
    const id = await t.accId();
    t.cloud.rest = async (p, method, url, body) => { t.calls.graph = (t.calls.graph || 0) + 1; assert.match(url, /ResourceGraph/); assert.match(body.query, /stlumenassets/); return { data: [{ id }] }; };
    t.calls.subscriptions = 0;
    await t.call('blob_list_containers', { storage_account: 'stlumenassets' });
    assert.equal(t.calls.graph, 1);
    assert.equal(t.calls.subscriptions, 0, 'did not walk every subscription');
    await t.call('blob_list_containers', { storage_account: 'STLUMENASSETS' });
    assert.equal(t.calls.graph, 1, 'remembered');
    const again = new BlobCache({ dir: t.blobCache.dir, cloud: t.cloud });
    assert.equal(again.accountId({ id: P }, 'stlumenassets'), id, 'kept on disk for the next launch');
  } finally { await t.stop(); }
});

test('blob auth: a 403 with one sign-in mode is retried with the other, and kept', async () => {
  const deny = (code) => Object.assign(new Error('This request is not authorized to perform this operation.\nRequestId:x'), { statusCode: 403, code });
  const bx = new BlobExplorer({ net: null });
  const modes = [];
  bx.make = async (_p, _id, mode) => ({ mode, name: 'stx', svc: { mode } });
  bx.client = async () => bx.clients.get('k') || { mode: 'key', name: 'stx', svc: { mode: 'key' } };
  bx.cacheKey = async () => 'k';
  const r = await bx.run({ name: 'Work' }, 'id', async (c) => { modes.push(c.mode); if (c.mode === 'key') throw deny('AuthorizationFailure'); return 'ok'; });
  assert.equal(r, 'ok');
  assert.deepEqual(modes, ['key', 'entra']);
  assert.equal(bx.clients.get('k').mode, 'entra');

  // both refused → an error that says what to check
  await assert.rejects(bx.run({ name: 'Work' }, 'id', async () => { throw deny('AuthorizationPermissionMismatch'); }), /Storage Blob Data Reader/);
  const e = explainAuth(deny('AuthorizationFailure'), { mode: 'key', name: 'stx' }, { name: 'Work' });
  assert.match(e.message, /\[AuthorizationFailure\].*firewall.*same profile/s);
  assert.equal(e.statusCode, 403);
});
