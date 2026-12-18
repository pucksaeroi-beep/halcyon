'use strict';
// A fake Azure for demos, screenshots and tests (HALCYON_MOCK=1). Every name, key and number here is made up.
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { contentTypeOf, isTextType, isImageType, blobNameFor, collectFiles, containerNameError, FOLDER_MARKER, isMarker, folderKey } = require('./blob.cjs');

const SUB_A = '00000000-1111-4222-8333-444444444444';
const SUB_B = '00000000-5555-4666-8777-888888888888';
const TENANT = '00000000-aaaa-4bbb-8ccc-dddddddddddd';
const rg = (sub, g) => `/subscriptions/${sub}/resourceGroups/${g}`;
const day = 86400000;
const NOW = Date.UTC(2026, 10, 26, 9, 30);

function res(sub, group, type, name, extra = {}) {
  return { id: `${rg(sub, group)}/providers/${type}/${name}`, name: name.split('/').pop(), type, location: extra.location || 'southeastasia', group, kind: extra.kind || null, sku: extra.sku || null, tags: extra.tags || {}, createdTime: new Date(NOW - (extra.age || 20) * day).toISOString(), changedTime: new Date(NOW - (extra.changed || 2) * day).toISOString(), identity: null, properties: extra.properties || {} };
}

function buildResources() {
  const S = SUB_A;
  const G = 'rg-lumen-dev';
  const N = 'rg-lumen-network';
  const vnet = `${rg(S, N)}/providers/Microsoft.Network/virtualNetworks/vnet-lumen`;
  return [
    res(S, G, 'Microsoft.CognitiveServices/accounts', 'ai-lumen', { kind: 'AIServices', sku: 'S0', tags: { env: 'dev', app: 'lumen' }, properties: { endpoint: 'https://ai-lumen.cognitiveservices.azure.com/', customSubDomainName: 'ai-lumen', provisioningState: 'Succeeded', publicNetworkAccess: 'Enabled', endpoints: { 'OpenAI Language Model Instance API': 'https://ai-lumen.openai.azure.com/', 'AI Foundry API': 'https://ai-lumen.services.ai.azure.com/' } } }),
    res(S, G, 'Microsoft.CognitiveServices/accounts/projects', 'ai-lumen/lumen-chat', { properties: { provisioningState: 'Succeeded', displayName: 'Lumen Chat', endpoints: { 'AI Foundry API': 'https://ai-lumen.services.ai.azure.com/api/projects/lumen-chat' } } }),
    res(S, G, 'Microsoft.Storage/storageAccounts', 'stlumenassets', { kind: 'StorageV2', sku: 'Standard_LRS', tags: { env: 'dev' }, age: 1, properties: { accessTier: 'Hot', minimumTlsVersion: 'TLS1_2', allowBlobPublicAccess: false, supportsHttpsTrafficOnly: true, primaryEndpoints: { blob: 'https://stlumenassets.blob.core.windows.net/', file: 'https://stlumenassets.file.core.windows.net/', queue: 'https://stlumenassets.queue.core.windows.net/', table: 'https://stlumenassets.table.core.windows.net/' }, statusOfPrimary: 'available', provisioningState: 'Succeeded' } }),
    res(S, G, 'Microsoft.Storage/storageAccounts', 'stlumenlogs', { kind: 'StorageV2', sku: 'Standard_LRS', properties: { accessTier: 'Cool', minimumTlsVersion: 'TLS1_2', allowBlobPublicAccess: false, primaryEndpoints: { blob: 'https://stlumenlogs.blob.core.windows.net/' }, statusOfPrimary: 'available', provisioningState: 'Succeeded' } }),
    res(S, G, 'Microsoft.DBforPostgreSQL/flexibleServers', 'psql-lumen', { sku: 'Standard_B1ms', tags: { env: 'dev' }, properties: { fullyQualifiedDomainName: 'psql-lumen.postgres.database.azure.com', version: '16', state: 'Ready', administratorLogin: 'lumenadmin', storage: { storageSizeGB: 32, autoGrow: 'Disabled', tier: 'P4' }, backup: { backupRetentionDays: 7, geoRedundantBackup: 'Disabled' }, highAvailability: { mode: 'Disabled' }, network: { publicNetworkAccess: 'Disabled', delegatedSubnetResourceId: `${vnet}/subnets/snet-db` }, availabilityZone: '1' } }),
    res(S, G, 'Microsoft.Cache/redisEnterprise', 'redis-lumen', { sku: 'Balanced_B0', properties: { hostName: 'redis-lumen.southeastasia.redis.azure.net', provisioningState: 'Succeeded', resourceState: 'Running', minimumTlsVersion: '1.2', highAvailability: 'Disabled' } }),
    res(S, G, 'Microsoft.KeyVault/vaults', 'kv-lumen', { tags: { env: 'dev' }, properties: { vaultUri: 'https://kv-lumen.vault.azure.net/', sku: { family: 'A', name: 'standard' }, enableRbacAuthorization: true, enableSoftDelete: true, softDeleteRetentionInDays: 90, publicNetworkAccess: 'Enabled', tenantId: TENANT } }),
    res(S, G, 'Microsoft.Communication/CommunicationServices', 'acs-lumen', { location: 'global', properties: { hostName: 'acs-lumen.asiapacific.communication.azure.com', dataLocation: 'Asia Pacific', provisioningState: 'Succeeded', linkedDomains: [] } }),
    res(S, G, 'Microsoft.Communication/EmailServices', 'email-lumen', { location: 'global', properties: { dataLocation: 'Asia Pacific', provisioningState: 'Succeeded' } }),
    res(S, G, 'Microsoft.OperationalInsights/workspaces', 'log-lumen', { properties: { customerId: '7d1f0c2e-0000-4000-8000-00000000c0de', retentionInDays: 30, sku: { name: 'PerGB2018' }, workspaceCapping: { dailyQuotaGb: 0.5 }, provisioningState: 'Succeeded' } }),
    res(S, G, 'Microsoft.Insights/components', 'appi-lumen', { kind: 'web', properties: { AppId: '5a5a5a5a-0000-4000-8000-0000000000a1', InstrumentationKey: '11111111-2222-4333-8444-555555555555', ConnectionString: 'InstrumentationKey=11111111-2222-4333-8444-555555555555;IngestionEndpoint=https://southeastasia-1.in.applicationinsights.azure.com/', Application_Type: 'web', WorkspaceResourceId: `${rg(S, G)}/providers/Microsoft.OperationalInsights/workspaces/log-lumen`, RetentionInDays: 90 } }),
    res(S, G, 'microsoft.insights/metricalerts', 'alert-psql-cpu', { location: 'global', properties: { description: 'CPU above 80% for 5 minutes', severity: 2, enabled: true, evaluationFrequency: 'PT1M', windowSize: 'PT5M', criteria: { allOf: [{ name: 'cpu', metricName: 'cpu_percent', operator: 'GreaterThan', threshold: 80, timeAggregation: 'Average' }] }, actions: [{ actionGroupId: `${rg(S, G)}/providers/microsoft.insights/actionGroups/ag-oncall` }] } }),
    res(S, G, 'microsoft.insights/actiongroups', 'ag-oncall', { location: 'global', properties: { groupShortName: 'oncall', enabled: true, emailReceivers: [{ name: 'Owner', emailAddress: 'owner@example.com', status: 'Enabled' }], smsReceivers: [], webhookReceivers: [] } }),
    res(S, N, 'Microsoft.Network/virtualNetworks', 'vnet-lumen', { properties: { addressSpace: { addressPrefixes: ['10.40.0.0/16'] }, subnets: [
      { name: 'snet-app', properties: { addressPrefix: '10.40.1.0/24', networkSecurityGroup: { id: `${rg(S, N)}/providers/Microsoft.Network/networkSecurityGroups/nsg-lumen-app` }, routeTable: { id: `${rg(S, N)}/providers/Microsoft.Network/routeTables/rt-lumen` } } },
      { name: 'snet-db', properties: { addressPrefix: '10.40.2.0/24', delegations: [{ name: 'pg', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }] } },
      { name: 'snet-pe', properties: { addressPrefix: '10.40.3.0/24', privateEndpointNetworkPolicies: 'Disabled' } }], provisioningState: 'Succeeded' } }),
    res(S, N, 'Microsoft.Network/networkSecurityGroups', 'nsg-lumen-app', { properties: { securityRules: [
      { name: 'allow-https-in', properties: { priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: 'Internet', sourcePortRange: '*', destinationAddressPrefix: '10.40.1.0/24', destinationPortRange: '443' } },
      { name: 'allow-vnet-pg', properties: { priority: 200, direction: 'Outbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: '10.40.1.0/24', sourcePortRange: '*', destinationAddressPrefix: '10.40.2.0/24', destinationPortRange: '5432' } },
      { name: 'deny-all-in', properties: { priority: 4000, direction: 'Inbound', access: 'Deny', protocol: '*', sourceAddressPrefix: '*', sourcePortRange: '*', destinationAddressPrefix: '*', destinationPortRange: '*' } }] } }),
    res(S, N, 'Microsoft.Network/routeTables', 'rt-lumen', { properties: { disableBgpRoutePropagation: false, routes: [
      { name: 'to-internet', properties: { addressPrefix: '0.0.0.0/0', nextHopType: 'Internet' } },
      { name: 'to-onprem', properties: { addressPrefix: '192.168.0.0/16', nextHopType: 'VirtualNetworkGateway' } }] } }),
    res(S, N, 'Microsoft.Network/privateEndpoints', 'pe-kv-lumen', { properties: { subnet: { id: `${vnet}/subnets/snet-pe` }, privateLinkServiceConnections: [{ name: 'kv', properties: { privateLinkServiceId: `${rg(S, G)}/providers/Microsoft.KeyVault/vaults/kv-lumen`, groupIds: ['vault'], privateLinkServiceConnectionState: { status: 'Approved' } } }], customDnsConfigs: [{ fqdn: 'kv-lumen.vault.azure.net', ipAddresses: ['10.40.3.4'] }] } }),
    res(S, N, 'Microsoft.Network/networkInterfaces', 'pe-kv-lumen.nic.6c1f', { properties: { ipConfigurations: [{ name: 'privateEndpointIpConfig', properties: { privateIPAddress: '10.40.3.4', privateIPAllocationMethod: 'Dynamic', subnet: { id: `${vnet}/subnets/snet-pe` } } }], macAddress: '', enableAcceleratedNetworking: false } }),
    res(S, G, 'Microsoft.ManagedIdentity/userAssignedIdentities', 'id-lumen-app', { properties: { clientId: '9c0ffee0-0000-4000-8000-0000000000aa', principalId: '9c0ffee0-0000-4000-8000-0000000000bb', tenantId: TENANT } }),
    res(S, G, 'Microsoft.Portal/dashboards', 'dash-lumen', { tags: { 'hidden-title': 'Lumen overview' }, properties: { lenses: [{ order: 0, parts: [{}, {}, {}, {}] }] } }),
    res(S, G, 'Microsoft.ServiceBus/namespaces', 'sb-lumen', { sku: 'Standard', properties: { serviceBusEndpoint: 'https://sb-lumen.servicebus.windows.net:443/', status: 'Active', minimumTlsVersion: '1.2', zoneRedundant: false, provisioningState: 'Succeeded' } }),
    res(S, G, 'Microsoft.ContainerRegistry/registries', 'crlumen', { sku: 'Basic', properties: { loginServer: 'crlumen.azurecr.io', adminUserEnabled: false, publicNetworkAccess: 'Enabled', provisioningState: 'Succeeded' } }),
    // second subscription: a little sandbox
    res(SUB_B, 'rg-sandbox', 'Microsoft.Storage/storageAccounts', 'stsandbox01', { kind: 'StorageV2', sku: 'Standard_LRS', properties: { accessTier: 'Hot', primaryEndpoints: { blob: 'https://stsandbox01.blob.core.windows.net/' }, statusOfPrimary: 'available' } }),
    res(SUB_B, 'rg-sandbox', 'Microsoft.Web/staticSites', 'swa-sandbox', { location: 'eastasia', sku: 'Free', properties: { defaultHostname: 'gentle-sea-0a1b2c3d4.azurestaticapps.net' } }),
  ];
}

const svg = (bg, fg, text) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${fg}"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><circle cx="500" cy="110" r="60" fill="#fff" opacity=".35"/><path d="M0 330 C160 250 300 380 640 280 V400 H0Z" fill="#fff" opacity=".25"/><text x="40" y="360" font-family="-apple-system,Helvetica" font-size="34" font-weight="700" fill="#fff">${text}</text></svg>`);

function buildBlobs() {
  const t = (d) => NOW - d * day;
  const file = (body, d, tier = 'Hot') => ({ body: Buffer.isBuffer(body) ? body : Buffer.from(body), modified: t(d), tier });
  const big = (n, d, tier) => ({ body: Buffer.alloc(0), size: n, modified: t(d), tier });
  return {
    'stlumenassets': {
      assets: {
        'brand/hero-sunrise.svg': file(svg('#ff9a5a', '#e8436a', 'Sunrise'), 3),
        'brand/hero-ocean.svg': file(svg('#2f7cf6', '#14b8a6', 'Ocean'), 3),
        'brand/logo-mark.svg': file(svg('#0ea5e9', '#6366f1', 'Lumen'), 9),
        'docs/getting-started.md': file('# Getting started\n\nWelcome to **Lumen**.\n\n1. Upload images to `assets/brand`\n2. Share a link with a 24-hour SAS URL\n3. Done!\n', 5),
        'docs/pricing.csv': file('plan,seats,price\nfree,1,0\nteam,5,19\nbusiness,25,79\n', 12),
        'config/app.json': file(JSON.stringify({ name: 'lumen', theme: 'auto', features: { chat: true, search: true, voice: false }, regions: ['southeastasia', 'eastasia'] }, null, 2), 1),
        'videos/intro-1080p.mp4': big(48_312_004, 14, 'Cool'),
        'videos/intro-720p.mp4': big(21_906_118, 14, 'Cool'),
        'robots.txt': file('User-agent: *\nDisallow:\n', 30),
        'favicon.ico': big(15_086, 30),
      },
      backups: {
        'postgres/lumen-2026-11-24.dump.gz': big(182_442_119, 2, 'Cool'),
        'postgres/lumen-2026-11-25.dump.gz': big(183_015_771, 1, 'Cool'),
        'postgres/lumen-2026-11-26.dump.gz': big(183_904_502, 0.2, 'Cool'),
        'redis/snapshot-2026-11-20.rdb': big(9_441_920, 6, 'Cold'),
      },
      uploads: {
        'user-42/avatar.svg': file(svg('#a855f7', '#ec4899', 'A'), 0.5),
        'user-42/receipt-0091.pdf': big(88_210, 0.5),
        'user-77/notes.txt': file('Remember: rotate the storage key every 90 days.\n', 4),
      },
      '$web': { 'index.html': file('<!doctype html><title>Lumen</title><h1>Hello from a static site</h1>\n', 7) },
    },
    'stlumenlogs': { 'insights-logs-auditevent': { 'y=2026/m=11/d=26/h=09/m=00/PT1H.json': file('{"time":"2026-11-26T09:00:00Z","category":"AuditEvent"}\n', 0.1, 'Cool') } },
    'stsandbox01': { scratch: { 'hello.txt': file('hello from the sandbox\n', 1) } },
  };
}

function createMockCloud({ latency = 120 } = {}) {
  const resources = buildResources();
  const blobs = buildBlobs();
  const secrets = new Map([['postgres-password', 'demo-only-not-real'], ['openai-key', 'sk-demo-0000'], ['storage-connection', 'DefaultEndpointsProtocol=https;AccountName=stlumenassets;AccountKey=ZGVtbw==']]);
  const pgState = { 'psql-lumen': 'Ready' };
  const etagOf = (b) => `"0x${Number(b.modified).toString(16).toUpperCase()}${b.body.length}"`;
  const wait = () => new Promise((r) => setTimeout(r, latency));
  const find = (id) => { const r = resources.find((x) => x.id.toLowerCase() === id.toLowerCase()); if (!r) throw new Error('Resource not found'); return r; };
  const acc = (id) => blobs[find(id).name] || (blobs[find(id).name] = {});
  const cont = (id, c) => { const a = acc(id); if (!a[c]) { const e = new Error(`The container ${c} does not exist.`); e.statusCode = 404; throw e; } return a[c]; };
  const sizeOf = (b) => b.size ?? b.body.length;

  const actions = {
    storageKeys: () => [{ name: 'key1', value: 'bW9jay1rZXktb25lLWRlbW8tb25seQ==', permissions: 'FULL' }, { name: 'key2', value: 'bW9jay1rZXktdHdvLWRlbW8tb25seQ==', permissions: 'FULL' }],
    kvSecrets: () => [...secrets.keys()].sort().map((name, i) => ({ name, enabled: true, updated: NOW - (i + 1) * 3 * day, expires: i === 1 ? NOW + 40 * day : null, contentType: null })),
    kvSecret: (id, { name }) => ({ name, value: secrets.get(name) }),
    kvSetSecret: (id, { name, value }) => { if (!/^[0-9a-zA-Z-]{1,127}$/.test(name || '')) throw new Error('Secret names use letters, digits and dashes only.'); secrets.set(name, value); return true; },
    kvKeys: () => [{ kind: 'key', name: 'cmk-storage', enabled: true, updated: NOW - 30 * day }, { kind: 'certificate', name: 'lumen-app-tls', enabled: true, updated: NOW - 60 * day, expires: NOW + 305 * day }],
    pgDatabases: () => [{ name: 'lumen', charset: 'UTF8', collation: 'en_US.utf8' }, { name: 'lumen_test', charset: 'UTF8', collation: 'en_US.utf8' }, { name: 'postgres', charset: 'UTF8', collation: 'en_US.utf8' }],
    pgFirewall: () => [],
    pgStart: (id) => { pgState[find(id).name] = 'Ready'; find(id).properties.state = 'Ready'; return true; },
    pgStop: (id) => { pgState[find(id).name] = 'Stopped'; find(id).properties.state = 'Stopped'; return true; },
    pgAddMyIp: () => true,
    aiKeys: () => [{ name: 'key1', value: 'f00dfeed0000demo0000key00000001' }, { name: 'key2', value: 'f00dfeed0000demo0000key00000002' }],
    aiDeployments: () => [
      { name: 'gpt-4.1-mini', model: 'gpt-4.1-mini', version: '2025-04-14', format: 'OpenAI', sku: 'GlobalStandard', capacity: 50, state: 'Succeeded' },
      { name: 'text-embedding-3-small', model: 'text-embedding-3-small', version: '1', format: 'OpenAI', sku: 'Standard', capacity: 120, state: 'Succeeded' },
      { name: 'whisper', model: 'whisper', version: '001', format: 'OpenAI', sku: 'Standard', capacity: 3, state: 'Succeeded' },
    ],
    aiProjects: () => [{ name: 'lumen-chat', id: resources[1].id, endpoints: resources[1].properties.endpoints }],
    redisKeys: () => [{ database: 'default', port: 10000, primary: 'cmVkaXMtZGVtby1wcmltYXJ5', secondary: 'cmVkaXMtZGVtby1zZWNvbmRhcnk=', clustering: 'OSSCluster', evictionPolicy: 'VolatileLRU', accessKeysAuthentication: 'Enabled' }],
    acsKeys: () => [{ name: 'Primary connection string', value: 'endpoint=https://acs-lumen.asiapacific.communication.azure.com/;accesskey=ZGVtby1vbmx5' }, { name: 'Primary key', value: 'ZGVtby1vbmx5' }],
    sbEntities: () => [
      { kind: 'queue', name: 'orders', active: 12, dead: 0, sizeBytes: 48_120, status: 'Active' },
      { kind: 'queue', name: 'emails', active: 0, dead: 3, sizeBytes: 9_880, status: 'Active' },
      { kind: 'topic', name: 'events', subscriptions: 2, sizeBytes: 2_048, status: 'Active' },
    ],
    sbKeys: () => [{ name: 'Primary connection string', value: 'Endpoint=sb://sb-lumen.servicebus.windows.net/;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=ZGVtbw==' }],
    acrRepos: () => [{ name: 'lumen/api' }, { name: 'lumen/web' }, { name: 'lumen/worker' }],
    acrTags: (id, { repo }) => [{ name: 'latest', digest: 'sha256:9f2c…a1', updated: new Date(NOW - day).toISOString() }, { name: '1.4.2', digest: 'sha256:9f2c…a1', updated: new Date(NOW - day).toISOString() }, { name: '1.4.1', digest: 'sha256:51be…0c', updated: new Date(NOW - 6 * day).toISOString() }].map((t) => ({ ...t, repo })),
    kql: (id, { query }) => {
      const rows = [];
      const ops = ['GET /api/chat', 'POST /api/upload', 'GET /health', 'GET /api/search', 'POST /api/login'];
      for (let i = 0; i < 14; i++) rows.push([new Date(NOW - i * 7 * 60000).toISOString(), ops[i % ops.length], [200, 200, 200, 201, 500, 200, 404][i % 7], Math.round(40 + ((i * 37) % 180)), 'web-0' + (i % 3)]);
      return { columns: [{ name: 'TimeGenerated', type: 'datetime' }, { name: 'Name', type: 'string' }, { name: 'ResultCode', type: 'int' }, { name: 'DurationMs', type: 'real' }, { name: 'AppRoleInstance', type: 'string' }], rows: /\|\s*take\s+(\d+)/i.test(query) ? rows.slice(0, +/\|\s*take\s+(\d+)/i.exec(query)[1]) : rows, ms: 312 };
    },
  };

  const self = {
    mock: true,
    azPath: () => '/opt/homebrew/bin/az',
    async whoami(p) { await wait(); return p.id === 'work' ? { signedIn: true, user: 'alex@contoso.example', tenantId: TENANT, subscriptionId: SUB_B } : { signedIn: true, user: 'alex@example.com', tenantId: TENANT, subscriptionId: SUB_A }; },
    async login() { await wait(); return true; },
    async logout() { return true; },
    async subscriptions(p) {
      await wait();
      return p.id === 'work'
        ? [{ id: SUB_B, name: 'Sandbox', state: 'Enabled', tenantId: TENANT, offer: 'MSDN_2014-09-01' }]
        : [{ id: SUB_A, name: 'Azure subscription 1', state: 'Enabled', tenantId: TENANT, offer: 'FreeTrial_2014-09-01' }, { id: SUB_B, name: 'Sandbox', state: 'Enabled', tenantId: TENANT, offer: 'MSDN_2014-09-01' }];
    },
    async resources(p, sub) {
      await wait();
      return resources.filter((r) => r.id.includes(sub)).map(({ properties, ...r }) => r).sort((a, b) => a.name.localeCompare(b.name));
    },
    async groups(p, sub) {
      await wait();
      return [...new Set(resources.filter((r) => r.id.includes(sub)).map((r) => r.group))].sort().map((g) => ({ id: rg(sub, g), name: g, location: 'southeastasia', state: 'Succeeded', tags: {} }));
    },
    async resource(p, id) { await wait(); const r = find(id); return { id: r.id, name: r.name, type: r.type, location: r.location, kind: r.kind, sku: r.sku ? { name: r.sku } : undefined, tags: r.tags, properties: structuredClone(r.properties) }; },
    async cost(p, sub) {
      await wait();
      if (sub === SUB_B) return { currency: 'USD', total: 0.18, byService: [{ name: 'Storage', cost: 0.18 }], daily: [], budgets: [] };
      const byService = [
        { name: 'Azure Database for PostgreSQL', cost: 1.62 }, { name: 'Foundry Models', cost: 0.94 }, { name: 'Redis Cache', cost: 0.41 },
        { name: 'Log Analytics', cost: 0.22 }, { name: 'Storage', cost: 0.14 }, { name: 'Container Registry', cost: 0.09 },
      ];
      const daily = [];
      for (let d = 1; d <= 26; d++) daily.push({ date: `2026-11-${String(d).padStart(2, '0')}`, cost: +(0.04 + ((d * 7) % 11) / 100 + (d > 18 ? 0.05 : 0)).toFixed(3) });
      const total = byService.reduce((s, x) => s + x.cost, 0);
      return { currency: 'USD', total, byService, daily, budgets: [{ name: 'monthly-5usd', amount: 5, timeGrain: 'Monthly', spent: total, unit: 'USD' }] };
    },
    async action(p, id, action, args = {}) {
      await wait();
      const fn = actions[action];
      if (!fn) throw new Error(`Unknown action ${action}`);
      return fn(id, args);
    },
    async blobContainers(p, id) {
      await wait();
      return { mode: 'key', containers: Object.keys(acc(id)).sort().map((name, i) => ({ name, modified: NOW - (i + 1) * 2 * day, publicAccess: null, lease: 'available' })) };
    },
    async blobCreateContainer(p, id, name) { const e = containerNameError(name); if (e) throw new Error(e); const a = acc(id); if (a[name]) throw new Error('The specified container already exists.'); a[name] = {}; return true; },
    async blobDeleteContainer(p, id, name) { delete acc(id)[name]; return true; },
    async blobList(p, id, c, prefix = '') {
      await wait();
      const all = cont(id, c);
      const folders = new Map();
      const out = [];
      for (const [name, b] of Object.entries(all)) {
        if (!name.startsWith(prefix)) continue;
        const rest = name.slice(prefix.length);
        const i = rest.indexOf('/');
        if (i >= 0) folders.set(rest.slice(0, i), prefix + rest.slice(0, i + 1));
        else if (isMarker(name)) continue;
        else out.push({ name, base: rest, size: sizeOf(b), modified: b.modified, contentType: contentTypeOf(name), tier: b.tier || 'Hot' });
      }
      return { folders: [...folders.entries()].sort().map(([n, pfx]) => ({ name: n, prefix: pfx })), blobs: out.sort((a, b) => a.base.localeCompare(b.base)), more: false };
    },
    async blobUpload(p, id, c, prefix, paths, onProgress = () => {}) {
      const all = cont(id, c);
      const files = collectFiles(paths);
      let i = 0;
      for (const f of files) {
        const name = blobNameFor(prefix, f.root, f.file);
        all[name] = { body: fs.readFileSync(f.file), modified: Date.now(), tier: 'Hot' };
        onProgress({ file: name, done: ++i, count: files.length });
      }
      return { count: files.length };
    },
    async blobDownload(p, id, c, names, dest, prefix = '', onProgress = () => {}) {
      const all = cont(id, c);
      const list = names.flatMap((n) => (n === '' || n.endsWith('/') ? Object.keys(all).filter((k) => k.startsWith(n)) : [n])).filter((n) => !isMarker(n));
      const written = [];
      fs.mkdirSync(dest, { recursive: true });
      for (const n of list) {
        const out = path.join(dest, ...n.slice(n.startsWith(prefix) ? prefix.length : 0).split('/'));
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, all[n].body.length ? all[n].body : Buffer.from('(demo placeholder)\n'));
        written.push(out);
        onProgress({ file: n, done: written.length, count: list.length });
      }
      return written;
    },
    async blobPut(p, id, c, name, body, type) { if (!name || name.endsWith('/')) throw new Error('Give the blob a file name, e.g. reports/today.json'); const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8'); cont(id, c)[name] = { body: buf, modified: Date.now(), tier: 'Hot' }; return { name, size: buf.length }; },
    /** azure_api in demo mode: GET of a known resource id or a subscription's resource list; anything else is echoed. */
    async rest(p, method, url, body) {
      await wait();
      const path = new URL(url, 'https://management.azure.com').pathname.replace(/\/$/, '');
      if (method === 'GET') {
        const r = resources.find((x) => x.id.toLowerCase() === path.toLowerCase());
        if (r) return self.resource(p, r.id);
        const m = /^\/subscriptions\/([^/]+)(\/resourceGroups\/([^/]+))?\/resources$/i.exec(path);
        if (m) return { value: (await self.resources(p, m[1])).filter((x) => !m[3] || x.group.toLowerCase() === m[3].toLowerCase()) };
        throw new Error(`(demo) No mock data for GET ${path}`);
      }
      return { demo: true, method, path, body: body ?? null };
    },
    async blobMkdir(p, id, c, key) { const k = folderKey(key); cont(id, c)[k + FOLDER_MARKER] = { body: Buffer.alloc(0), modified: Date.now(), tier: 'Hot' }; return k; },
    async blobDelete(p, id, c, names) {
      const all = cont(id, c);
      let n = 0;
      for (const name of names) for (const k of Object.keys(all)) if (k === name || (name.endsWith('/') && k.startsWith(name))) { delete all[k]; n++; }
      return n;
    },
    async blobSas(p, id, c, name, hours = 24) {
      const exp = new Date(Date.now() + hours * 3600000);
      return { url: `https://${find(id).name}.blob.core.windows.net/${c}/${name.split('/').map(encodeURIComponent).join('/')}?sv=2025-05-05&se=${encodeURIComponent(exp.toISOString().slice(0, 19) + 'Z')}&sr=b&sp=r&spr=https&sig=DEMO`, expires: exp.getTime() };
    },
    async blobPreview(p, id, c, name) {
      await wait();
      const b = cont(id, c)[name];
      if (!b) throw new Error('The specified blob does not exist.');
      const ct = contentTypeOf(name);
      const info = { name, size: sizeOf(b), contentType: ct, modified: b.modified, created: b.modified, etag: '"0x8DD0DEMO"', tier: b.tier || 'Hot', md5: null, metadata: {}, url: `https://${find(id).name}.blob.core.windows.net/${c}/${name}` };
      if (b.body.length && isImageType(ct)) return { ...info, kind: 'image', data: `data:${ct};base64,${b.body.toString('base64')}` };
      if (b.body.length && isTextType(ct)) return { ...info, kind: 'text', text: b.body.toString('utf8') };
      return { ...info, kind: 'none' };
    },
    async blobListAll(p, id, c, prefix = '', limit = 5000) {
      await wait();
      const all = Object.entries(cont(id, c)).filter(([n]) => n.startsWith(prefix) && !isMarker(n)).sort(([a], [b]) => a.localeCompare(b));
      return { blobs: all.slice(0, limit).map(([name, b]) => ({ name, size: sizeOf(b), modified: b.modified, contentType: contentTypeOf(name), tier: b.tier || 'Hot', etag: etagOf(b) })), more: all.length > limit };
    },
    async blobOpen(p, id, c, name, { head = false } = {}) {
      await wait();
      const b = cont(id, c)[name];
      if (!b || isMarker(name)) { const e = new Error('The specified blob does not exist.'); e.statusCode = 404; throw e; }
      const body = b.body.length ? b.body : Buffer.from('(demo placeholder)\n');
      return { size: body.length, contentType: contentTypeOf(name), etag: etagOf(b), modified: b.modified, md5: null, stream: head ? null : Readable.from([body]) };
    },
    forget() {},
    async proxyChanged() {},
    async proxyTest(cfg) {
      await wait();
      const mode = cfg?.mode || 'system';
      const via = mode === 'custom' ? String(cfg.url || '').replace(/\/\/[^@/]*@/, '//') : 'direct';
      return ['management.azure.com', 'login.microsoftonline.com'].map((host, i) => ({ host, ok: true, via, ms: 84 + i * 37 }));
    },
    async fetchFor() { return fetch; },
    stop() {},
  };
  return self;
}

const MOCK_PROFILES = [
  { id: 'personal', name: 'Personal', configDir: '~/.azure-personal' },
  { id: 'work', name: 'Work', configDir: '~/.azure' },
];

module.exports = { createMockCloud, MOCK_PROFILES, SUB_A, SUB_B };
