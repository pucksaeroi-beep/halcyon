'use strict';
// MCP server: permission rules, and real HTTP round trips against the mock cloud (no Azure needed).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { McpServer, classifyRest, denyReason } = require('../electron/mcp.cjs');
const { createMockCloud, MOCK_PROFILES } = require('../electron/mock.cjs');

test('classifyRest: reads, secrets and writes', () => {
  assert.equal(classifyRest('GET', '/subscriptions/x/resources'), 'read');
  assert.equal(classifyRest('GET', 'https://kv-a.vault.azure.net/secrets?api-version=7.4'), 'read');
  assert.equal(classifyRest('GET', 'https://kv-a.vault.azure.net/secrets/db-password'), 'secret');
  assert.equal(classifyRest('POST', '/subscriptions/x/resourceGroups/g/providers/Microsoft.Storage/storageAccounts/a/listKeys'), 'secret');
  assert.equal(classifyRest('POST', '/subscriptions/x/resourceGroups/g/providers/Microsoft.Storage/storageAccounts/a/regenerateKey'), 'write');
  assert.equal(classifyRest('POST', '/subscriptions/x/providers/Microsoft.CostManagement/query'), 'read');
  assert.equal(classifyRest('POST', 'https://api.loganalytics.io/v1/workspaces/w/query'), 'read');
  assert.equal(classifyRest('POST', '/subscriptions/x/resourceGroups/g/providers/Microsoft.DBforPostgreSQL/flexibleServers/p/stop'), 'write');
  for (const m of ['PUT', 'PATCH', 'DELETE']) assert.equal(classifyRest(m, '/subscriptions/x/resourceGroups/g'), 'write');
});

test('denyReason follows the profile policy', () => {
  assert.match(denyReason({ access: 'off' }, 'read', 'P'), /not shared/);
  assert.equal(denyReason({ access: 'read' }, 'read', 'P'), null);
  assert.match(denyReason({ access: 'read' }, 'write', 'P'), /read-only/);
  assert.match(denyReason({ access: 'write' }, 'secret', 'P'), /does not share secrets/);
  assert.equal(denyReason({ access: 'read', secrets: true }, 'secret', 'P'), null);
  assert.equal(denyReason({ access: 'write' }, 'write', 'P'), null);
});

async function boot(policies, { confirm = async () => true } = {}) {
  const cfg = { mcp: { enabled: true, port: 0, token: 'test-token', requireToken: true, policies }, profiles: MOCK_PROFILES };
  const asked = [];
  const srv = new McpServer({ config: () => cfg, cloud: createMockCloud({ latency: 0 }), downloads: () => os.tmpdir(), activity: () => {}, confirm: async (i) => { asked.push(i); return confirm(i); } });
  await srv.start();
  const port = srv.server.address().port;
  let id = 0;
  const rpc = async (method, params, token = 'test-token') => {
    const r = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
    return { status: r.status, body: r.status === 200 ? await r.json() : null };
  };
  const call = async (name, args) => {
    const r = (await rpc('tools/call', { name, arguments: args })).body.result;
    const text = r.content.map((c) => c.text || '').join('\n');
    let json = null; try { json = JSON.parse(r.content[0].text); } catch { /* text */ }
    return { error: !!r.isError, text, json, content: r.content };
  };
  return { srv, rpc, call, asked, stop: () => srv.stop() };
}

const P = MOCK_PROFILES[0].id;

test('token is required and tools follow the access level', async () => {
  const t = await boot({ [P]: { access: 'read' } });
  try {
    assert.equal((await t.rpc('tools/list', {}, 'wrong')).status, 401);
    const init = await t.rpc('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(init.body.result.serverInfo.name, 'halcyon');
    const names = (await t.rpc('tools/list')).body.result.tools.map((x) => x.name);
    assert.ok(names.includes('azure_api') && names.includes('blob_list') && names.includes('run_kql'));
    assert.ok(!names.includes('blob_write') && !names.includes('blob_share_link'), 'no write or secret tools when read-only');
  } finally { await t.stop(); }
});

test('read-only profile: browse Azure and blobs, writes and secrets are denied', async () => {
  const t = await boot({ [P]: { access: 'read' } });
  try {
    const profiles = await t.call('list_profiles', {});
    assert.equal(profiles.json.length, 1);
    const res = await t.call('list_resources', { type: 'Microsoft.Storage/storageAccounts' });
    assert.ok(res.json.length >= 1);
    const acc = res.json[0].name;
    const got = await t.call('get_resource', { id: res.json[0].id });
    assert.equal(got.json.name, acc);
    const api = await t.call('azure_api', { method: 'GET', path: res.json[0].id });
    assert.equal(api.json.name, acc);
    const conts = await t.call('blob_list_containers', { storage_account: acc });
    assert.ok(conts.json.containers.length);
    const c = conts.json.containers[0].name;
    const list = await t.call('blob_list', { storage_account: acc, container: c });
    assert.ok(list.json.folders.length + list.json.blobs.length > 0);

    const w = await t.call('blob_write', { storage_account: acc, container: c, name: 'x.txt', text: 'hi' });
    assert.ok(w.error);
    const put = await t.call('azure_api', { method: 'DELETE', path: res.json[0].id });
    assert.ok(put.error && /read-only/.test(put.text));
    const key = await t.call('service_action', { resource_id: res.json[0].id, action: 'storageKeys' });
    assert.ok(key.error && /secrets/.test(key.text));
  } finally { await t.stop(); }
});

test('write profile: blob write / read / download / delete, with a confirmation per change', async () => {
  const t = await boot({ [P]: { access: 'write', confirmWrites: true } });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'halcyon-mcp-'));
  try {
    const acc = (await t.call('list_resources', { type: 'Microsoft.Storage/storageAccounts' })).json[0].name;
    const c = (await t.call('blob_list_containers', { storage_account: acc })).json.containers[0].name;
    assert.ok(!(await t.call('blob_mkdir', { storage_account: acc, container: c, folder: 'ai-notes' })).error);
    const w = await t.call('blob_write', { storage_account: acc, container: c, name: 'ai-notes/hello.md', text: '# สวัสดี' });
    assert.equal(w.json.size, Buffer.byteLength('# สวัสดี'));
    const r = await t.call('blob_read', { storage_account: acc, container: c, name: 'ai-notes/hello.md' });
    assert.match(r.text, /สวัสดี/);
    const d = await t.call('blob_download', { storage_account: acc, container: c, path: 'ai-notes/', local_dir: tmp });
    assert.equal(d.json.count, 1);
    assert.equal(fs.readFileSync(path.join(tmp, 'ai-notes', 'hello.md'), 'utf8'), '# สวัสดี');
    const del = await t.call('blob_delete', { storage_account: acc, container: c, names: ['ai-notes/'] });
    assert.ok(!del.error);
    assert.equal(t.asked.length, 3, 'mkdir, write and delete each asked once');
    assert.ok(t.asked[2].danger);
  } finally { await t.stop(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('a declined change is reported as denied and not applied', async () => {
  const t = await boot({ [P]: { access: 'write' } }, { confirm: async () => false });
  try {
    const acc = (await t.call('list_resources', { type: 'Microsoft.Storage/storageAccounts' })).json[0].name;
    const c = (await t.call('blob_list_containers', { storage_account: acc })).json.containers[0].name;
    const w = await t.call('blob_write', { storage_account: acc, container: c, name: 'nope.txt', text: 'x' });
    assert.ok(w.error && /declined/.test(w.text));
    const list = await t.call('blob_list', { storage_account: acc, container: c });
    assert.ok(!list.json.blobs.some((b) => b.name === 'nope.txt'));
  } finally { await t.stop(); }
});

test('unshared profiles are invisible', async () => {
  const t = await boot({});
  try {
    assert.deepEqual((await t.call('list_profiles', {})).json, []);
    const r = await t.call('list_resources', {});
    assert.ok(r.error && /not shared any/.test(r.text));
  } finally { await t.stop(); }
});

test('file API: list and stream any file type, read-only, same token and policy', async () => {
  const t = await boot({ [P]: { access: 'read' } });
  const port = t.srv.server.address().port;
  const get = (p, { token = 'test-token', method = 'GET', headers = {} } = {}) => fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { authorization: `Bearer ${token}`, ...headers } });
  try {
    assert.equal((await get('/api/profiles', { token: 'nope' })).status, 401);
    const profs = await (await get('/api/profiles')).json();
    assert.deepEqual(profs.map((p) => p.name), ['Personal']);

    const conts = await (await get('/api/containers/stlumenassets')).json();
    assert.ok(conts.containers.some((c) => c.name === 'assets'));

    const top = await (await get('/api/list/stlumenassets/assets')).json();
    assert.ok(top.folders.includes('docs/'));
    assert.ok(top.files.some((f) => f.name === 'robots.txt'));
    const deep = await (await get('/api/list/stlumenassets/assets?prefix=docs/&recursive=true')).json();
    assert.deepEqual(deep.files.map((f) => f.name), ['docs/getting-started.md', 'docs/pricing.csv']);
    assert.equal(deep.files[1].content_type, 'text/csv');

    const csv = await get('/api/file/stlumenassets/assets/docs/pricing.csv');
    assert.equal(csv.status, 200);
    assert.equal(csv.headers.get('content-type'), 'text/csv');
    assert.match(await csv.text(), /^plan,seats,price/);

    // binary (Excel) bytes come back untouched; names with spaces and Thai work when encoded
    const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x10, 0x80]);
    const mock = t.srv.deps.cloud;
    const acc = (await mock.resources({ id: P }, (await mock.subscriptions({ id: P }))[0].id)).find((r) => r.name === 'stlumenassets').id;
    await mock.blobPut({ id: P }, acc, 'assets', 'รายงาน/ยอดขาย Q4.xlsx', bytes);
    const x = await get('/api/file/stlumenassets/assets/' + encodeURIComponent('รายงาน') + '/' + encodeURIComponent('ยอดขาย Q4.xlsx') + '?download');
    assert.equal(x.status, 200);
    assert.match(x.headers.get('content-type'), /spreadsheetml/);
    assert.match(x.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''/);
    assert.deepEqual(Buffer.from(await x.arrayBuffer()), bytes);
    const head = await get('/api/file/stlumenassets/assets/docs/pricing.csv', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(+head.headers.get('content-length'), Buffer.byteLength('plan,seats,price\nfree,1,0\nteam,5,19\nbusiness,25,79\n'));

    assert.equal((await get('/api/file/stlumenassets/assets/missing.txt')).status, 404);
    assert.equal((await get('/api/file/nosuchaccount/assets/a.txt')).status, 404);
    assert.equal((await get('/api/list/stlumenassets/assets', { method: 'DELETE' })).status, 405);
    assert.equal((await get('/api/file/stlumenassets/assets/a.txt', { headers: { 'x-halcyon-profile': 'Work' } })).status, 400);
  } finally { await t.stop(); }
});

test('file API refuses profiles that are not shared, and browser pages', async () => {
  const t = await boot({ [P]: { access: 'off' } });
  const port = t.srv.server.address().port;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/list/stlumenassets/assets`, { headers: { authorization: 'Bearer test-token' } });
    assert.equal(r.status, 400);
    const o = await fetch(`http://127.0.0.1:${port}/api/profiles`, { headers: { authorization: 'Bearer test-token', origin: 'https://evil.example' } });
    assert.equal(o.status, 403);
  } finally { await t.stop(); }
});
