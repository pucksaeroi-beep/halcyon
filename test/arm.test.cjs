'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pickApiVersion, typeOfId, splitType, subOf, groupOf, summarizeCost, kqlTable, normResource, Arm } = require('../electron/arm.cjs');

const SUB = '00000000-1111-4222-8333-444444444444';
const base = `/subscriptions/${SUB}/resourceGroups/rg-x/providers`;

test('pickApiVersion prefers the newest stable version', () => {
  assert.equal(pickApiVersion(['2023-01-01', '2024-05-01-preview', '2023-11-01', '2022-01-01']), '2023-11-01');
  assert.equal(pickApiVersion(['2024-05-01-preview']), '2024-05-01-preview');
});

test('typeOfId handles child resources and resource groups', () => {
  assert.equal(typeOfId(`${base}/Microsoft.Storage/storageAccounts/st1`), 'Microsoft.Storage/storageAccounts');
  assert.equal(typeOfId(`${base}/Microsoft.DBforPostgreSQL/flexibleServers/pg/databases/app`), 'Microsoft.DBforPostgreSQL/flexibleServers/databases');
  assert.equal(typeOfId(`${base}/Microsoft.Cache/redisEnterprise/r/databases/default`), 'Microsoft.Cache/redisEnterprise/databases');
  assert.equal(typeOfId(`/subscriptions/${SUB}/resourceGroups/rg-x`), 'Microsoft.Resources/resourceGroups');
  assert.deepEqual(splitType('Microsoft.Storage/storageAccounts/blobServices'), ['Microsoft.Storage', 'storageAccounts/blobServices']);
  assert.equal(subOf(`${base}/a/b/c`), SUB);
  assert.equal(groupOf(`${base}/a/b/c`), 'rg-x');
});

test('normResource keeps the fields the list needs', () => {
  const r = normResource({ id: `${base}/Microsoft.KeyVault/vaults/kv`, name: 'kv', type: 'Microsoft.KeyVault/vaults', location: 'southeastasia', sku: { name: 'standard' }, tags: { env: 'dev' } });
  assert.equal(r.group, 'rg-x');
  assert.equal(r.sku, 'standard');
  assert.deepEqual(r.tags, { env: 'dev' });
});

test('summarizeCost groups services and days', () => {
  const bySvc = { properties: { columns: [{ name: 'Cost' }, { name: 'ServiceName' }, { name: 'Currency' }], rows: [[0.5, 'Storage', 'USD'], [1.25, 'Azure Database for PostgreSQL', 'USD'], [0, 'Bandwidth', 'USD']] } };
  const daily = { properties: { columns: [{ name: 'Cost' }, { name: 'UsageDate' }, { name: 'Currency' }], rows: [[0.2, 20261102, 'USD'], [0.1, 20261101, 'USD'], [0.3, 20261102, 'USD']] } };
  const s = summarizeCost(bySvc, daily);
  assert.equal(s.currency, 'USD');
  assert.equal(s.byService.length, 2, 'zero-cost services are dropped');
  assert.equal(s.byService[0].name, 'Azure Database for PostgreSQL');
  assert.equal(s.total, 1.75);
  assert.deepEqual(s.daily, [{ date: '2026-11-01', cost: 0.1 }, { date: '2026-11-02', cost: 0.5 }]);
});

test('kqlTable reads the first table', () => {
  const t = kqlTable({ tables: [{ columns: [{ name: 'a', type: 'string' }], rows: [['x'], ['y']] }] });
  assert.deepEqual(t.columns, [{ name: 'a', type: 'string' }]);
  assert.equal(t.rows.length, 2);
  assert.deepEqual(kqlTable({}), { columns: [], rows: [] });
});

test('Arm.child resolves the child type api-version and follows nextLink', async () => {
  const calls = [];
  const az = { token: async () => 't' };
  const arm = new Arm(az);
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    calls.push(url);
    const body = url.includes('/providers/Microsoft.DBforPostgreSQL?')
      ? { resourceTypes: [{ resourceType: 'flexibleServers', apiVersions: ['2024-08-01', '2022-12-01'] }, { resourceType: 'flexibleServers/firewallRules', apiVersions: ['2023-06-01-preview', '2022-12-01'] }] }
      : url.includes('page2') ? { value: [{ name: 'b' }] } : { value: [{ name: 'a' }], nextLink: 'https://management.azure.com/next?page2' };
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  try {
    const id = `${base}/Microsoft.DBforPostgreSQL/flexibleServers/pg`;
    const rows = await arm.child({ configDir: '~/.x' }, id, 'firewallRules');
    assert.deepEqual(rows.map((r) => r.name), ['a', 'b']);
    assert.ok(calls.some((u) => u.includes('/firewallRules?api-version=2022-12-01')), calls.join('\n'));
  } finally { global.fetch = realFetch; }
});

test('Arm.req turns ARM errors into readable messages', async () => {
  const arm = new Arm({ token: async () => 't' });
  const realFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 403, text: async () => JSON.stringify({ error: { code: 'AuthorizationFailed', message: 'The client does not have authorization' } }) });
  try {
    await assert.rejects(arm.req({ configDir: '~/.x' }, 'GET', '/subscriptions'), (e) => e.status === 403 && e.code === 'AuthorizationFailed' && /authorization/.test(e.message));
  } finally { global.fetch = realFetch; }
});

test('unknown actions are refused', async () => {
  const arm = new Arm({ token: async () => 't' });
  await assert.rejects(arm.action({}, '/x', 'deleteEverything'), /Unknown action/);
});

test('cost errors become plain advice', () => {
  const { friendlyCostError } = require('../electron/arm.cjs');
  assert.match(friendlyCostError(new Error("Given subscription x doesn't have valid WebDirect/AIRS offer type.")), /Free Trial/);
  assert.match(friendlyCostError(Object.assign(new Error('Too many requests'), { status: 429 })), /rate limit/);
});
