'use strict';
// Azure Resource Manager client + the per-service actions Halcyon offers.
// Plain fetch with CLI tokens: no Azure SDK for ARM, so each call is one readable HTTP request.

const ARM = 'https://management.azure.com';
// The Portal dashboards API answers 502 to a bare one-word User-Agent such as Node's default "node".
const UA = `Halcyon/${require('../package.json').version} (macOS)`;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const subOf = (id) => (/\/subscriptions\/([^/]+)/i.exec(id) || [])[1];
const groupOf = (id) => (/\/resourceGroups\/([^/]+)/i.exec(id) || [])[1];

/** "Microsoft.Storage/storageAccounts/blobServices" → ["Microsoft.Storage", "storageAccounts/blobServices"] */
function splitType(type) {
  const i = type.indexOf('/');
  return [type.slice(0, i), type.slice(i + 1)];
}

/** Newest stable API version (lists from ARM are newest-first, but don't rely on that). */
function pickApiVersion(versions = []) {
  const sorted = [...versions].sort().reverse();
  return sorted.find((v) => !/preview|beta|alpha/i.test(v)) || sorted[0];
}

/** Resource type of a full ID, including child types: .../servers/a/databases/b → Microsoft.DBforPostgreSQL/servers/databases */
function typeOfId(id) {
  const m = /\/providers\/([^/]+)\/(.+)$/i.exec(id);
  if (!m) return /\/resourceGroups\/[^/]+$/i.test(id) ? 'Microsoft.Resources/resourceGroups' : null;
  const parts = m[2].split('/');
  const names = [];
  for (let i = 0; i < parts.length; i += 2) names.push(parts[i]);
  return `${m[1]}/${names.join('/')}`;
}

function normResource(r) {
  return {
    id: r.id, name: r.name, type: r.type, kind: r.kind || null, location: r.location, group: groupOf(r.id),
    sku: r.sku ? (r.sku.name || r.sku.tier || null) : null, tags: r.tags || {},
    createdTime: r.createdTime || null, changedTime: r.changedTime || null, identity: r.identity?.type || null,
  };
}

/** Cost Management query result → rows of objects. */
function costRows(res) {
  const cols = (res?.properties?.columns || []).map((c) => c.name);
  return (res?.properties?.rows || []).map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]])));
}

/** Turn a Cost Management "by service" + "daily" pair into what the Overview shows. */
function summarizeCost(byServiceRes, dailyRes) {
  const svc = costRows(byServiceRes);
  const daily = costRows(dailyRes);
  const currency = svc[0]?.Currency || daily[0]?.Currency || 'USD';
  const byService = svc.map((r) => ({ name: r.ServiceName || 'Other', cost: +r.Cost || +r.PreTaxCost || 0 }))
    .filter((r) => r.cost > 0.00001).sort((a, b) => b.cost - a.cost);
  const days = new Map();
  for (const r of daily) {
    const d = String(r.UsageDate);
    const key = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
    days.set(key, (days.get(key) || 0) + (+r.Cost || +r.PreTaxCost || 0));
  }
  return {
    currency,
    total: byService.reduce((s, r) => s + r.cost, 0),
    byService,
    daily: [...days.entries()].sort().map(([date, cost]) => ({ date, cost })),
  };
}

/** Cost Management refuses some offers (new Free Trials) and rate-limits hard; say so plainly. */
function friendlyCostError(e) {
  const m = e?.message || String(e);
  if (/offer type|not supported|WebDirect|AIRS/i.test(m)) return 'Azure does not offer the cost API for this subscription type (common on new Free Trials). Your budget below still tracks spending.';
  if (e?.status === 429 || /too many|throttl/i.test(m)) return 'Cost Management is busy (rate limit). Try again in a minute.';
  if (e?.status === 403 || /AuthorizationFailed|RBAC/i.test(m)) return 'You need the “Cost Management Reader” role on this subscription to see costs.';
  return m;
}

/** Log Analytics / App Insights query response → { columns, rows } of the first table. */
function kqlTable(res) {
  const t = res?.tables?.[0];
  if (!t) return { columns: [], rows: [] };
  return { columns: t.columns.map((c) => ({ name: c.name, type: c.type })), rows: t.rows };
}

class Arm {
  constructor(az, { net = null } = {}) {
    this.az = az;
    this.net = net;
    this.versions = new Map(); // `${sub}|${ns}` → provider resourceTypes
    this.tenants = new Map(); // subscriptionId → tenantId
  }

  async req(profile, method, url, { body, sub, resource, tenant } = {}) {
    const t = tenant || (sub && this.tenants.get(sub)) || undefined;
    const token = await this.az.token(profile, resource || 'https://management.azure.com/', t);
    const full = url.startsWith('http') ? url : ARM + url;
    const fetch = this.net ? await this.net.fetch(profile) : globalThis.fetch;
    for (let attempt = 0; ; attempt++) {
      let r;
      try {
        r = await fetch(full, {
          method,
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': UA },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (e) {
        // "fetch failed" = DNS/TLS/socket hiccup; safe to retry reads.
        if (method === 'GET' && attempt < 2) { await sleep(800 * (attempt + 1)); continue; }
        throw e;
      }
      if (r.status === 429 && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
      const text = await r.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (!r.ok) {
        const msg = data?.error?.message || data?.message || (typeof data === 'string' && data) || `HTTP ${r.status}`;
        const e = new Error(String(msg).slice(0, 500));
        e.status = r.status;
        e.code = data?.error?.code;
        throw e;
      }
      if (r.status === 202 && !data) return { accepted: true };
      return data;
    }
  }

  async list(profile, url, opts = {}) {
    const out = [];
    let next = url;
    for (let page = 0; next && page < 50; page++) {
      const d = await this.req(profile, 'GET', next, opts);
      out.push(...(d?.value || []));
      next = d?.nextLink || null;
    }
    return out;
  }

  async apiVersion(profile, sub, type) {
    const [ns, rest] = splitType(type);
    const key = `${sub}|${ns.toLowerCase()}`;
    if (!this.versions.has(key)) {
      const p = this.req(profile, 'GET', `/subscriptions/${sub}/providers/${ns}?api-version=2021-04-01`, { sub })
        .then((d) => d.resourceTypes || []);
      this.versions.set(key, p);
      p.catch(() => this.versions.delete(key));
    }
    const types = await this.versions.get(key);
    const t = types.find((x) => x.resourceType.toLowerCase() === rest.toLowerCase());
    if (!t) throw new Error(`Unknown resource type ${type}`);
    return pickApiVersion(t.apiVersions);
  }

  // -------- reads --------
  async subscriptions(profile) {
    const subs = await this.list(profile, '/subscriptions?api-version=2022-12-01');
    for (const s of subs) this.tenants.set(s.subscriptionId, s.tenantId);
    return subs.map((s) => ({ id: s.subscriptionId, name: s.displayName, state: s.state, tenantId: s.tenantId, offer: s.subscriptionPolicies?.quotaId || null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async resources(profile, sub) {
    const list = await this.list(profile, `/subscriptions/${sub}/resources?api-version=2021-04-01&$expand=createdTime,changedTime`, { sub });
    return list.map(normResource).sort((a, b) => a.name.localeCompare(b.name));
  }

  async groups(profile, sub) {
    const list = await this.list(profile, `/subscriptions/${sub}/resourcegroups?api-version=2021-04-01`, { sub });
    return list.map((g) => ({ id: g.id, name: g.name, location: g.location, state: g.properties?.provisioningState, tags: g.tags || {} }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async resource(profile, id) {
    const sub = subOf(id);
    const v = await this.apiVersion(profile, sub, typeOfId(id));
    return this.req(profile, 'GET', `${id}?api-version=${v}`, { sub });
  }

  async child(profile, id, childPath, method = 'GET', body) {
    const sub = subOf(id);
    const childType = typeOfId(id) + '/' + childPath.split('/').filter((_, i) => i % 2 === 0).join('/');
    const v = await this.apiVersion(profile, sub, childType).catch(() => this.apiVersion(profile, sub, typeOfId(id)));
    const url = `${id}/${childPath}?api-version=${v}`;
    return method === 'GET' ? this.list(profile, url, { sub }) : this.req(profile, method, url, { sub, body });
  }

  async post(profile, id, action, body) {
    const sub = subOf(id);
    const v = await this.apiVersion(profile, sub, typeOfId(id));
    return this.req(profile, 'POST', `${id}/${action}?api-version=${v}`, { sub, body });
  }

  async cost(profile, sub) {
    const q = (granularity, grouping) => this.req(profile, 'POST', `/subscriptions/${sub}/providers/Microsoft.CostManagement/query?api-version=2023-03-01`, {
      sub,
      body: { type: 'ActualCost', timeframe: 'MonthToDate', dataset: { granularity, aggregation: { Cost: { name: 'Cost', function: 'Sum' } }, ...(grouping ? { grouping } : {}) } },
    });
    let out;
    try {
      const [bySvc, daily] = await Promise.all([q('None', [{ type: 'Dimension', name: 'ServiceName' }]), q('Daily')]);
      out = summarizeCost(bySvc, daily);
    } catch (e) {
      out = { currency: 'USD', total: null, byService: [], daily: [], costError: friendlyCostError(e) };
    }
    out.budgets = await this.list(profile, `/subscriptions/${sub}/providers/Microsoft.Consumption/budgets?api-version=2023-05-01`, { sub })
      .then((b) => b.map((x) => ({ name: x.name, amount: x.properties.amount, timeGrain: x.properties.timeGrain, spent: x.properties.currentSpend?.amount ?? null, unit: x.properties.currentSpend?.unit || out.currency })))
      .catch(() => []);
    if (out.total == null && out.budgets[0]?.unit) out.currency = out.budgets[0].unit;
    return out;
  }

  /**
   * One raw Azure REST call (the MCP azure_api tool). `url` is an ARM path ("/subscriptions/…") or a full https URL
   * on a known Azure API host. Without ?api-version, ARM paths get the newest stable version for that resource type.
   */
  async rest(profile, method, url, body) {
    const u = new URL(url, ARM);
    const aud = audienceFor(u.hostname);
    if (!aud) throw new Error(`Halcyon only calls Azure API hosts (management.azure.com, *.vault.azure.net, api.loganalytics.io, api.applicationinsights.io), not ${u.hostname}.`);
    if (aud === ARM + '/' && !u.searchParams.has('api-version')) {
      const sub = subOf(u.pathname);
      const type = typeOfId(u.pathname.replace(/\/$/, ''));
      let v = '2022-12-01';
      if (sub && type && !/^Microsoft\.Resources\//i.test(type)) {
        // ".../storageAccounts/x/listKeys" → try "storageAccounts/listKeys", then "storageAccounts"
        v = null;
        for (let t = type; t.split('/').length >= 2 && !v; t = t.split('/').slice(0, -1).join('/')) v = await this.apiVersion(profile, sub, t).catch(() => null);
        if (!v) throw new Error(`Could not pick an api-version for ${type}. Add ?api-version=… to the path.`);
      } else if (/\/resourceGroups\/[^/]+\/?$|\/resourcegroups\/?$/i.test(u.pathname)) v = '2021-04-01';
      else if (/\/resources\/?$/i.test(u.pathname)) v = '2021-04-01';
      u.searchParams.set('api-version', v);
    }
    const sub = subOf(u.pathname);
    return this.req(profile, method, u.toString(), { body, sub, resource: aud });
  }

  // -------- per-service actions (allowlisted) --------
  async action(profile, id, action, args = {}) {
    const fn = ACTIONS[action];
    if (!fn) throw new Error(`Unknown action ${action}`);
    return fn.call(this, profile, id, args);
  }
}

/** Token audience for an Azure API host, or null for hosts Halcyon won't call. */
function audienceFor(host) {
  host = String(host).toLowerCase();
  if (host === 'management.azure.com') return ARM + '/';
  if (host.endsWith('.vault.azure.net')) return 'https://vault.azure.net';
  if (host === 'api.loganalytics.io') return 'https://api.loganalytics.io';
  if (host === 'api.applicationinsights.io') return 'https://api.applicationinsights.io';
  return null;
}

const vaultUriOf = async (self, profile, id) => (await self.resource(profile, id)).properties.vaultUri.replace(/\/$/, '');

const ACTIONS = {
  // Storage
  async storageKeys(profile, id) { return (await this.post(profile, id, 'listKeys')).keys.map((k) => ({ name: k.keyName, value: k.value, permissions: k.permissions })); },

  // Key Vault (data plane — needs "Key Vault Secrets User" or an access policy)
  async kvSecrets(profile, id) {
    const base = await vaultUriOf(this, profile, id);
    const list = await this.list(profile, `${base}/secrets?api-version=7.4&maxresults=25`, { resource: 'https://vault.azure.net' });
    return list.map((s) => ({ name: s.id.split('/').pop(), enabled: s.attributes?.enabled, updated: s.attributes?.updated ? s.attributes.updated * 1000 : null, expires: s.attributes?.exp ? s.attributes.exp * 1000 : null, contentType: s.contentType || null }));
  },
  async kvSecret(profile, id, { name }) {
    const base = await vaultUriOf(this, profile, id);
    const s = await this.req(profile, 'GET', `${base}/secrets/${encodeURIComponent(name)}?api-version=7.4`, { resource: 'https://vault.azure.net' });
    return { name, value: s.value };
  },
  async kvSetSecret(profile, id, { name, value }) {
    if (!/^[0-9a-zA-Z-]{1,127}$/.test(name || '')) throw new Error('Secret names use letters, digits and dashes only.');
    const base = await vaultUriOf(this, profile, id);
    await this.req(profile, 'PUT', `${base}/secrets/${encodeURIComponent(name)}?api-version=7.4`, { resource: 'https://vault.azure.net', body: { value: String(value ?? '') } });
    return true;
  },
  async kvKeys(profile, id) {
    const base = await vaultUriOf(this, profile, id);
    const keys = await this.list(profile, `${base}/keys?api-version=7.4`, { resource: 'https://vault.azure.net' }).catch(() => []);
    const certs = await this.list(profile, `${base}/certificates?api-version=7.4`, { resource: 'https://vault.azure.net' }).catch(() => []);
    return [
      ...keys.map((k) => ({ kind: 'key', name: k.kid.split('/').pop(), enabled: k.attributes?.enabled, updated: k.attributes?.updated * 1000 })),
      ...certs.map((c) => ({ kind: 'certificate', name: c.id.split('/').pop(), enabled: c.attributes?.enabled, updated: c.attributes?.updated * 1000, expires: c.attributes?.exp ? c.attributes.exp * 1000 : null })),
    ];
  },

  // PostgreSQL flexible server
  async pgDatabases(profile, id) { return (await this.child(profile, id, 'databases')).map((d) => ({ name: d.name, charset: d.properties?.charset, collation: d.properties?.collation })); },
  async pgFirewall(profile, id) { return (await this.child(profile, id, 'firewallRules')).map((r) => ({ name: r.name, start: r.properties.startIpAddress, end: r.properties.endIpAddress })); },
  async pgStart(profile, id) { await this.post(profile, id, 'start'); return true; },
  async pgStop(profile, id) { await this.post(profile, id, 'stop'); return true; },
  async pgAddMyIp(profile, id, { ip, name }) {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip || '')) throw new Error('Not an IPv4 address');
    const rule = (name || `halcyon-${ip.replace(/\./g, '-')}`).replace(/[^\w-]/g, '-');
    await this.child(profile, id, `firewallRules/${rule}`, 'PUT', { properties: { startIpAddress: ip, endIpAddress: ip } });
    return true;
  },

  // Cognitive Services / AI Foundry
  async aiKeys(profile, id) { const k = await this.post(profile, id, 'listKeys'); return [{ name: 'key1', value: k.key1 }, { name: 'key2', value: k.key2 }]; },
  async aiDeployments(profile, id) {
    return (await this.child(profile, id, 'deployments')).map((d) => ({
      name: d.name, model: d.properties?.model?.name, version: d.properties?.model?.version, format: d.properties?.model?.format,
      sku: d.sku?.name, capacity: d.sku?.capacity, state: d.properties?.provisioningState,
    }));
  },
  async aiProjects(profile, id) { return (await this.child(profile, id, 'projects').catch(() => [])).map((p) => ({ name: p.name, id: p.id, endpoints: p.properties?.endpoints || {} })); },

  // Redis
  async redisKeys(profile, id) {
    if (/redisEnterprise/i.test(id)) {
      const dbs = await this.child(profile, id, 'databases');
      const out = [];
      for (const db of dbs) {
        const k = await this.post(profile, db.id, 'listKeys').catch(() => null);
        out.push({ database: db.name, port: db.properties?.port, primary: k?.primaryKey || null, secondary: k?.secondaryKey || null, clustering: db.properties?.clusteringPolicy, evictionPolicy: db.properties?.evictionPolicy, accessKeysAuthentication: db.properties?.accessKeysAuthentication });
      }
      return out;
    }
    const k = await this.post(profile, id, 'listKeys');
    return [{ database: 'default', primary: k.primaryKey, secondary: k.secondaryKey }];
  },

  // Communication Services
  async acsKeys(profile, id) {
    const k = await this.post(profile, id, 'listKeys');
    return [{ name: 'Primary connection string', value: k.primaryConnectionString }, { name: 'Primary key', value: k.primaryKey }, { name: 'Secondary connection string', value: k.secondaryConnectionString }];
  },

  // Service Bus
  async sbEntities(profile, id) {
    const [queues, topics] = await Promise.all([this.child(profile, id, 'queues').catch(() => []), this.child(profile, id, 'topics').catch(() => [])]);
    return [
      ...queues.map((q) => ({ kind: 'queue', name: q.name, active: q.properties?.countDetails?.activeMessageCount ?? q.properties?.messageCount, dead: q.properties?.countDetails?.deadLetterMessageCount, sizeBytes: q.properties?.sizeInBytes, status: q.properties?.status })),
      ...topics.map((t) => ({ kind: 'topic', name: t.name, subscriptions: t.properties?.subscriptionCount, sizeBytes: t.properties?.sizeInBytes, status: t.properties?.status })),
    ];
  },
  async sbKeys(profile, id) {
    const k = await this.post(profile, `${id}/AuthorizationRules/RootManageSharedAccessKey`, 'listKeys').catch(() => null);
    return k ? [{ name: 'Primary connection string', value: k.primaryConnectionString }, { name: 'Primary key', value: k.primaryKey }] : [];
  },

  // Container Registry (the data plane is easiest through the CLI, which handles the token exchange)
  async acrRepos(profile, id) {
    const name = id.split('/').pop();
    const repos = await this.az.run(profile, ['acr', 'repository', 'list', '-n', name, '--subscription', subOf(id)]);
    return (repos || []).map((r) => ({ name: r }));
  },
  async acrTags(profile, id, { repo }) {
    const name = id.split('/').pop();
    const tags = await this.az.run(profile, ['acr', 'repository', 'show-tags', '-n', name, '--repository', repo, '--detail', '--orderby', 'time_desc', '--subscription', subOf(id)]);
    return (tags || []).map((t) => ({ name: t.name, digest: t.digest, updated: t.lastUpdateTime }));
  },

  // Log Analytics / Application Insights (KQL)
  async kql(profile, id, { query, timespan = 'P1D' }) {
    const r = await this.resource(profile, id);
    const isAi = /microsoft\.insights\/components/i.test(id);
    const url = isAi
      ? `https://api.applicationinsights.io/v1/apps/${r.properties.AppId}/query`
      : `https://api.loganalytics.io/v1/workspaces/${r.properties.customerId}/query`;
    const t0 = Date.now();
    const res = await this.req(profile, 'POST', url, { body: { query, timespan }, resource: isAi ? 'https://api.applicationinsights.io' : 'https://api.loganalytics.io' });
    return { ...kqlTable(res), ms: Date.now() - t0 };
  },

  // Generic children shown as tables (subnets, NSG rules, routes…) come from the resource body itself.
};

module.exports = { Arm, ACTIONS, audienceFor, friendlyCostError, pickApiVersion, typeOfId, splitType, subOf, groupOf, normResource, summarizeCost, costRows, kqlTable };
