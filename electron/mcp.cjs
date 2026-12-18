'use strict';
// Halcyon's MCP server (Streamable HTTP, JSON responses) on 127.0.0.1.
//
// AI clients see only the Azure CLI profiles you share in the AI Access window. Per profile:
//   access   off | read | write     read = GET calls and the read-only actions; write adds PUT / PATCH / DELETE,
//                                   start/stop and blob uploads / deletes
//   secrets  on | off               keys, connection strings, Key Vault secret values and SAS links (off by default)
//   confirm  ask before every write a native dialog shows the call and waits for Allow / Deny
//
// Every call runs with that profile's own Azure CLI sign-in, so Azure RBAC still applies on top of this.
//
// The same server also answers a plain read-only file API for programs (e.g. a Java batch tested on this Mac):
//   GET /api/profiles                                    shared profiles
//   GET /api/containers/{account}                        containers of a storage account
//   GET /api/list/{account}/{container}?prefix=&recursive=true&max=   files (JSON)
//   GET /api/file/{account}/{container}/{blob path}      the file's bytes, any type (HEAD = headers only)
//   POST /api/refresh/{account}[/{container}]?prefix=&download=1   list again into Halcyon's blob cache
//   GET /api/cache                                       what is cached, and refreshes still running
// Same token, same per-profile policy (read is enough); ?profile= or the X-Halcyon-Profile header picks the profile.
//
// Blob cache (on by default, AI Access → "Blob cache"): blob lists and file bytes are served from a local copy
// (blobcache.cjs) that is filled on first use and updated only by halcyon_refresh / POST /api/refresh, so
// containers that rarely change don't wait on Azure. fresh=true on a tool (?fresh=1 or Cache-Control: no-cache
// on the API) skips the cache for one call.
const http = require('http');
const { pipeline } = require('stream/promises');
const crypto = require('crypto');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { contentTypeOf, isTextType, isImageType } = require('./blob.cjs');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const LEVEL = { off: 0, read: 1, write: 2 };

// ---------------- what a call needs ----------------
const ACTION_KIND = {
  kvSecrets: 'read', kvKeys: 'read', pgDatabases: 'read', pgFirewall: 'read', aiDeployments: 'read', aiProjects: 'read',
  sbEntities: 'read', acrRepos: 'read', acrTags: 'read', kql: 'read',
  storageKeys: 'secret', kvSecret: 'secret', aiKeys: 'secret', redisKeys: 'secret', acsKeys: 'secret', sbKeys: 'secret',
  kvSetSecret: 'write', pgStart: 'write', pgStop: 'write', pgAddMyIp: 'write',
};
const ACTION_HELP = {
  kvSecrets: 'Key Vault: secret names, dates and expiry (no values)', kvKeys: 'Key Vault: keys and certificates',
  kvSecret: 'Key Vault: one secret value — args {name}', kvSetSecret: 'Key Vault: create or update a secret — args {name, value}',
  pgDatabases: 'PostgreSQL flexible server: databases', pgFirewall: 'PostgreSQL: firewall rules',
  pgStart: 'PostgreSQL: start the server', pgStop: 'PostgreSQL: stop the server (no compute charge while stopped)',
  pgAddMyIp: 'PostgreSQL: allow an IP — args {ip, name}',
  aiDeployments: 'Foundry / Azure OpenAI: model deployments', aiProjects: 'Foundry: projects and their endpoints', aiKeys: 'Foundry / AI Services: API keys',
  redisKeys: 'Azure Managed Redis: databases, ports and access keys', acsKeys: 'Communication Services: connection strings',
  sbEntities: 'Service Bus: queues and topics with message counts', sbKeys: 'Service Bus: root connection string',
  acrRepos: 'Container Registry: repositories', acrTags: 'Container Registry: tags of a repository — args {repo}',
  storageKeys: 'Storage account: access keys',
  kql: 'Log Analytics workspace / Application Insights: run KQL — args {query, timespan?} (same as run_kql)',
};

/** Classify a raw REST call: 'read', 'secret' (reveals credentials) or 'write'. */
function classifyRest(method, url) {
  method = String(method || 'GET').toUpperCase();
  const u = new URL(url, 'https://management.azure.com');
  const p = u.pathname.replace(/\/$/, '');
  const host = u.hostname.toLowerCase();
  if (method === 'GET' || method === 'HEAD') {
    // GET https://<vault>.vault.azure.net/secrets/<name>[/<version>] returns the value
    if (host.endsWith('.vault.azure.net') && /^\/(secrets|deletedsecrets)\/[^/]+/i.test(p)) return 'secret';
    return 'read';
  }
  if (method === 'POST') {
    if (/\/regenerate\w*$/i.test(p)) return 'write';
    if (/\/(list\w*keys|listconnectionstrings|listcredentials?|listaccountsas|listservicesas|listsecrets|listusercredential|listclustercredential|getaccesstoken)$/i.test(p)) return 'secret';
    if (host === 'api.loganalytics.io' || host === 'api.applicationinsights.io') return 'read';
    if (/\/providers\/Microsoft\.ResourceGraph\/resources$/i.test(p)) return 'read';
    if (/\/providers\/Microsoft\.CostManagement\/(query|forecast)$/i.test(p)) return 'read';
    if (/\/checkNameAvailability$/i.test(p)) return 'read';
  }
  return 'write';
}

/** Does this profile policy allow a call of this kind? Returns null or the reason it is denied. */
function denyReason(policy, kind, profileName) {
  const lvl = LEVEL[policy?.access] || 0;
  if (!lvl) return `Profile "${profileName}" is not shared with AI clients.`;
  if (kind === 'secret' && !policy.secrets) return `Profile "${profileName}" does not share secrets (keys, connection strings, secret values, SAS links). The user can turn on "Secrets" in Halcyon → AI Access.`;
  if (kind === 'write' && lvl < 2) return `Profile "${profileName}" is read-only for AI clients.`;
  return null;
}

class McpServer {
  /** deps: { config() → {mcp, profiles}, cloud, confirm(info) → Promise<bool>, activity(entry), downloads() → dir } */
  constructor(deps) {
    this.deps = deps; this.server = null;
    this.cache = new Map();   // profile → all resources (2 min)
    this.who = new Map();     // profile → az account show (2 min)
    this.jobs = [];           // long calls that went on in the background
  }

  /** The blob cache, unless the user switched it off or this call asked for fresh data. */
  blobs(fresh) { return this.deps.blobCache && this.settings.cache?.enabled !== false && !fresh ? this.deps.blobCache : null; }

  async whoami(p) {
    const hit = this.who.get(p.id);
    if (hit && hit.at > Date.now() - 2 * 60 * 1000) return hit.v;
    const v = await this.deps.cloud.whoami(p).catch(() => ({}));
    if (v.signedIn) this.who.set(p.id, { at: Date.now(), v });
    return v;
  }

  /**
   * Wait for a long call up to waitMs (25 s): AI clients give up on slow tool calls and then need a reconnect.
   * Past that, the work goes on in Halcyon and the reply says how to pick up the result.
   */
  async soon(label, work) {
    const job = { label, started: new Date().toISOString(), done: false };
    const t0 = Date.now();
    const p = work.then((r) => { job.done = true; job.ms = Date.now() - t0; job.result = r; return r; },
      (e) => { job.done = true; job.ms = Date.now() - t0; job.error = e.message; throw e; });
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(LATE), this.deps.waitMs ?? 25000); });
    const r = await Promise.race([p, late]).finally(() => clearTimeout(timer));
    if (r !== LATE) return r;
    p.catch(() => {});
    this.jobs.push(job);
    if (this.jobs.length > 20) this.jobs.shift();
    return { still_running: true, job: label, note: 'This takes a while (large container or many files), so Halcyon goes on in the background. Call halcyon_cache_status in a minute: it shows when the job is done and its result. Then repeat the call.' };
  }

  get settings() { return this.deps.config().mcp || {}; }
  policy(id) { return { access: 'off', secrets: false, confirmWrites: true, ...(this.settings.policies?.[id] || {}) }; }
  shared() { return this.deps.config().profiles.filter((p) => this.policy(p.id).access !== 'off'); }

  start() {
    const { port = 7433 } = this.settings;
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this.handle(req, res).catch((e) => { try { res.writeHead(500); res.end(String(e.message)); } catch { /* closed */ } }));
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => { this.server = srv; this.port = port; resolve(port); });
    });
  }
  stop() { return new Promise((r) => { if (!this.server) return r(); this.server.close(() => r()); this.server.closeAllConnections?.(); this.server = null; }); }
  get running() { return !!this.server; }

  async handle(req, res) {
    const send = (code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(body == null ? '' : JSON.stringify(body)); };
    // only this machine, and never a web page in a browser (DNS rebinding / CSRF)
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) return send(403, { error: 'forbidden host' });
    const origin = req.headers.origin;
    if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return send(403, { error: 'forbidden origin' });
    const url = new URL(req.url, 'http://localhost');
    const isApi = url.pathname.startsWith('/api/');
    if (url.pathname !== '/mcp' && !isApi) return send(404, { error: 'not found — the endpoints are /mcp and /api/…' });
    const token = this.settings.token;
    if (token && this.settings.requireToken !== false) {
      const got = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
      const want = Buffer.from(token);
      if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return send(401, { error: 'missing or wrong token (Authorization: Bearer …)' }, { 'WWW-Authenticate': 'Bearer' });
    }
    if (isApi) return this.api(req, res, url, send);
    if (req.method === 'GET') return send(405, null, { Allow: 'POST' });
    if (req.method === 'DELETE') return send(200, null);
    if (req.method !== 'POST') return send(405, null, { Allow: 'POST' });

    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 20e6) return send(413, { error: 'too large' }); }
    let msg;
    try { msg = JSON.parse(body); } catch { return send(400, rpcError(null, -32700, 'Parse error')); }
    const batch = Array.isArray(msg);
    const replies = [];
    for (const m of batch ? msg : [msg]) { const r = await this.rpc(m); if (r) replies.push(r); }
    if (!replies.length) return send(202, null);
    return send(200, batch ? replies : replies[0]);
  }

  async rpc(m) {
    if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return m && m.id != null ? rpcError(m.id, -32600, 'Invalid request') : null;
    const isNote = m.id === undefined || m.id === null;
    try {
      let result;
      switch (m.method) {
        case 'initialize': {
          const want = m.params?.protocolVersion;
          result = {
            protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[1],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'halcyon', title: 'Halcyon Azure explorer', version: require('../package.json').version },
            instructions: INSTRUCTIONS,
          };
          break;
        }
        case 'ping': result = {}; break;
        case 'tools/list': result = { tools: this.tools() }; break;
        case 'tools/call': result = await this.call(m.params?.name, m.params?.arguments || {}); break;
        case 'resources/list': result = { resources: [] }; break;
        case 'prompts/list': result = { prompts: [] }; break;
        default:
          if (m.method.startsWith('notifications/')) return null;
          return isNote ? null : rpcError(m.id, -32601, `Method not found: ${m.method}`);
      }
      return isNote ? null : { jsonrpc: '2.0', id: m.id, result };
    } catch (e) {
      return isNote ? null : rpcError(m.id, -32603, e.message);
    }
  }

  tools() {
    const shared = this.shared();
    const anyWrite = shared.some((p) => this.policy(p.id).access === 'write');
    const anySecret = shared.some((p) => this.policy(p.id).secrets);
    const profile = { type: 'string', description: `Halcyon profile (one Azure CLI sign-in). Shared: ${shared.length ? shared.map((p) => p.name).join(', ') : '(none — the user has not shared any)'}. May be left out when only one is shared.` };
    const account = { type: 'string', description: 'Storage account name (e.g. "stmyapp") or its full resource ID.' };
    const container = { type: 'string', description: 'Container name.' };
    const cacheOn = !!this.blobs(false);
    const fresh = { type: 'boolean', description: cacheOn ? 'true = ask Azure directly instead of Halcyon\'s blob cache (slower; does not update the cache). Leave out normally.' : 'Ignored: the blob cache is off, every call asks Azure.' };
    const ro = { readOnlyHint: true, openWorldHint: true };
    const rw = { destructiveHint: true, openWorldHint: true };
    const obj = (props, req = []) => ({ type: 'object', properties: { profile, ...props }, required: req });
    const t = [
      { name: 'list_profiles', title: 'List shared Azure profiles', description: 'Azure CLI profiles the user shared with you, the signed-in account, and what each allows (read / write / secrets).', inputSchema: { type: 'object', properties: {} }, annotations: ro },
      { name: 'list_subscriptions', title: 'List subscriptions', description: 'Subscriptions the profile can see (id, name, state, tenant, offer).', inputSchema: obj({}), annotations: ro },
      { name: 'list_resources', title: 'List resources', description: 'Resources in a subscription (all subscriptions when left out), optionally filtered by resource group, type (e.g. "Microsoft.Storage/storageAccounts") or a name fragment. Returns id, name, type, group, location, sku, kind and tags.', inputSchema: obj({ subscription: { type: 'string', description: 'Subscription id or name.' }, resource_group: { type: 'string' }, type: { type: 'string' }, name: { type: 'string', description: 'Part of the name (case-insensitive).' } }), annotations: ro },
      { name: 'get_resource', title: 'Get a resource', description: 'Full ARM JSON (properties, sku, tags, identity) of one resource by id. The API version is chosen for you.', inputSchema: obj({ id: { type: 'string', description: 'Full resource id, /subscriptions/…/providers/…' } }, ['id']), annotations: ro },
      { name: 'azure_api', title: 'Call the Azure REST API', description: 'Any Azure Resource Manager call, plus Key Vault (https://<vault>.vault.azure.net/...) and Log Analytics / App Insights query APIs, signed with the profile\'s Azure CLI token. path is an ARM path like /subscriptions/{id}/resourceGroups/{rg}/providers/... or a full https URL. api-version is added for ARM paths when missing. GET is read; POST list* key/credential actions need secrets; PUT/PATCH/DELETE and other POSTs need write access and may ask the user first.', inputSchema: obj({ method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }, path: { type: 'string' }, body: { type: 'object', description: 'JSON body for POST / PUT / PATCH.' } }, ['method', 'path']), annotations: { openWorldHint: true } },
      { name: 'service_action', title: 'Run a Halcyon service action', description: 'Shortcuts Halcyon already knows for common services, so you do not have to find the right REST call. Actions: ' + Object.entries(ACTION_HELP).map(([k, v]) => `${k} (${ACTION_KIND[k]}) — ${v}`).join('; ') + '.', inputSchema: obj({ resource_id: { type: 'string' }, action: { type: 'string', enum: Object.keys(ACTION_KIND) }, args: { type: 'object' } }, ['resource_id', 'action']), annotations: { openWorldHint: true } },
      { name: 'run_kql', title: 'Query logs with KQL', description: 'Run a Kusto (KQL) query against a Log Analytics workspace or an Application Insights component. Returns columns and rows (capped at max_rows).', inputSchema: obj({ resource_id: { type: 'string', description: 'Workspace or Application Insights resource id.' }, query: { type: 'string' }, timespan: { type: 'string', description: 'ISO 8601 duration, default P1D (last day). E.g. PT1H, P7D.' }, max_rows: { type: 'integer', minimum: 1, maximum: 5000 } }, ['resource_id', 'query']), annotations: ro },
      { name: 'blob_list_containers', title: 'List blob containers', description: 'Containers in a storage account.', inputSchema: obj({ storage_account: account, fresh }, ['storage_account']), annotations: ro },
      { name: 'blob_list', title: 'List blobs', description: 'Folders and blobs one level under a prefix (like ls). Use the returned folder prefix to go deeper. Folder marker files (.keep) are hidden.', inputSchema: obj({ storage_account: account, container, prefix: { type: 'string', description: 'Folder path ending in "/", or empty for the container root.' }, max: { type: 'integer', minimum: 1, maximum: 5000, description: 'Default 500.' }, fresh }, ['storage_account', 'container']), annotations: ro },
      { name: 'blob_read', title: 'Read a blob', description: 'Properties of one blob, plus its content when it is text (up to 512 KB) or an image (up to 4 MB). Use blob_download for anything else.', inputSchema: obj({ storage_account: account, container, name: { type: 'string', description: 'Full blob name, e.g. reports/2026/nov.csv' }, fresh }, ['storage_account', 'container', 'name']), annotations: ro },
      { name: 'blob_download', title: 'Download blobs to this Mac', description: 'Download one blob, a whole folder (path ending in "/") or the whole container (path "") into a local folder, keeping the folder structure. Returns the local file paths.', inputSchema: obj({ storage_account: account, container, path: { type: 'string', description: 'Blob name, folder prefix ending in "/", or "" for everything.' }, local_dir: { type: 'string', description: `Absolute folder on this Mac. Default: ${path.join('~/Downloads', 'Halcyon')}` }, fresh }, ['storage_account', 'container', 'path']), annotations: { readOnlyHint: true } },
      { name: 'halcyon_refresh', title: 'Refresh Halcyon\'s blob cache', description: `Blob lists and files come from Halcyon's local copy (${cacheOn ? 'cache is ON' : 'cache is OFF right now — the user switched it off, so reads already go to Azure'}), which is filled on first use and only updated by this tool. Call it when the user says files are new or changed, or when a file is "not in Halcyon's copy". Lists the container (or one folder of it) again from Azure: new and changed files show up, changed files are downloaded again on the next read. Leave out container to refresh the container list and every container already cached. download=true also fetches every file now, so later reads are instant. Reads only from Azure, never changes it.`, inputSchema: obj({ storage_account: account, container: { type: 'string', description: 'Container to list again. Leave out for all cached containers of the account.' }, prefix: { type: 'string', description: 'Only this folder (ending in "/"). Default: the whole container.' }, download: { type: 'boolean', description: 'Also download every file not on this Mac yet. Default false.' } }, ['storage_account']), annotations: { readOnlyHint: true, openWorldHint: true } },
      { name: 'halcyon_cache_status', title: 'Blob cache status', description: 'Is the blob cache on, which containers are cached (files, how many downloaded, when last listed), and refreshes / downloads still running in the background with their results.', inputSchema: { type: 'object', properties: {} }, annotations: ro },
    ];
    if (anyWrite) {
      t.push(
        { name: 'blob_write', title: 'Write a blob from text', description: 'Create or overwrite one blob with the given text (UTF-8). Good for JSON, CSV, Markdown, config files.', inputSchema: obj({ storage_account: account, container, name: { type: 'string' }, text: { type: 'string' }, content_type: { type: 'string', description: 'Default: guessed from the file extension.' } }, ['storage_account', 'container', 'name', 'text']), annotations: rw },
        { name: 'blob_upload', title: 'Upload local files', description: 'Upload files or folders from this Mac into a container folder. Folders keep their structure.', inputSchema: obj({ storage_account: account, container, prefix: { type: 'string', description: 'Target folder ending in "/", or "" for the root.' }, local_paths: { type: 'array', items: { type: 'string' }, description: 'Absolute paths of files or folders.' } }, ['storage_account', 'container', 'local_paths']), annotations: rw },
        { name: 'blob_mkdir', title: 'Create a blob folder', description: 'Create an (empty) folder. Blob Storage has no real folders, so Halcyon writes a hidden .keep marker inside it.', inputSchema: obj({ storage_account: account, container, folder: { type: 'string', description: 'e.g. "reports/2026/"' } }, ['storage_account', 'container', 'folder']), annotations: rw },
        { name: 'blob_delete', title: 'Delete blobs', description: 'Delete blobs. A name ending in "/" deletes that whole folder.', inputSchema: obj({ storage_account: account, container, names: { type: 'array', items: { type: 'string' } } }, ['storage_account', 'container', 'names']), annotations: rw },
        { name: 'blob_create_container', title: 'Create a container', description: 'Create a private container (3–63 lowercase letters, digits, dashes).', inputSchema: obj({ storage_account: account, container }, ['storage_account', 'container']), annotations: rw },
        { name: 'blob_delete_container', title: 'Delete a container', description: 'Delete a container and every blob in it.', inputSchema: obj({ storage_account: account, container }, ['storage_account', 'container']), annotations: rw },
      );
    }
    if (anySecret) t.push({ name: 'blob_share_link', title: 'Make a read-only share link', description: 'A time-limited read-only HTTPS link (SAS) to one blob that anyone with the link can open.', inputSchema: obj({ storage_account: account, container, name: { type: 'string' }, hours: { type: 'integer', minimum: 1, maximum: 168, description: 'Default 24.' } }, ['storage_account', 'container', 'name']), annotations: { openWorldHint: true } });
    return t;
  }

  // ---------------- read-only file API ----------------
  async api(req, res, url, send) {
    const isRefresh = /^\/api\/refresh(\/|$)/.test(url.pathname);
    if (isRefresh ? !['GET', 'POST'].includes(req.method) : req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: isRefresh ? 'Use POST (or GET) for /api/refresh.' : 'The file API is read-only: use GET (or HEAD).' }, { Allow: isRefresh ? 'GET, POST' : 'GET, HEAD' });
    const started = Date.now();
    let parts;
    try { parts = url.pathname.split('/').slice(2).map(decodeURIComponent); } catch { return send(400, { error: 'Bad URL encoding.' }); }
    const [route, account, container, ...rest] = parts;
    const entry = { time: new Date().toISOString(), tool: `api/${route || ''}`, profile: '', target: '', ok: true };
    const log = (e) => {
      entry.ms = Date.now() - started;
      if (e) { entry.ok = false; entry.error = e.message; entry.denied = !!e.denied; }
      this.deps.activity(entry);
    };
    const q = url.searchParams;
    try {
      const { cloud } = this.deps;
      if (route === 'profiles') {
        const out = [];
        for (const p of this.shared()) {
          const who = await this.whoami(p);
          out.push({ name: p.name, signed_in: !!who.signedIn, account: who.user || null, access: this.policy(p.id).access });
        }
        log();
        return send(200, out);
      }
      if (route === 'cache') {
        log();
        return send(200, await this.cacheStatus());
      }
      if (!['containers', 'list', 'file', 'refresh'].includes(route)) throw new UserError('Unknown route. Use /api/profiles, /api/containers/{account}, /api/list/{account}/{container}, /api/file/{account}/{container}/{path}, POST /api/refresh/{account}[/{container}] or /api/cache.', 404);
      const p = this.profile(q.get('profile') || req.headers['x-halcyon-profile']);
      entry.profile = p.name;
      await this.guard(p, 'read');
      if (!account) throw new UserError('Put the storage account name in the URL.');
      const A = await this.account(p, account);
      const acc = A.id;
      const fresh = /^(1|true|yes|)$/i.test(q.get('fresh') ?? 'no') || /no-cache/i.test(String(req.headers['cache-control'] || ''));
      const bc = this.blobs(fresh);
      entry.target = [account, container, rest.join('/')].filter(Boolean).join('/');
      if (bc) entry.cache = true;

      if (route === 'containers') {
        const r = bc ? await bc.containers(p, A) : await cloud.blobContainers(p, acc);
        log();
        return send(200, { account, containers: r.containers.map((c) => ({ name: c.name, modified: iso(c.modified) })), ...src(bc, r) }, cacheHeaders(bc, r));
      }
      if (route === 'refresh') {
        const store = this.deps.blobCache;
        if (!store) throw new UserError('This Halcyon has no blob cache.');
        const download = /^(1|true|yes)$/i.test(q.get('download') || '');
        const work = container
          ? store.refresh(p, A, container, { prefix: normPrefix(q.get('prefix') || rest.join('/')), download })
          : store.refreshAccount(p, A, { download });
        const r = await this.soon(`refresh ${entry.target}`, work);
        log();
        return send(r.still_running ? 202 : 200, r);
      }
      if (!container) throw new UserError('Put the container name in the URL.');

      if (route === 'list') {
        const prefix = String(q.get('prefix') || rest.join('/') || '').replace(/^\/+/, '');
        const recursive = /^(1|true|yes)$/i.test(q.get('recursive') || '');
        const max = Math.min(Math.max(parseInt(q.get('max'), 10) || 5000, 1), 100000);
        const file = (b) => ({ name: b.name, size: b.size, modified: iso(b.modified), content_type: b.contentType || contentTypeOf(b.name) });
        let body;
        let r;
        if (recursive) {
          r = bc ? await bc.listFlat(p, A, container, prefix, max) : await cloud.blobListAll(p, acc, container, prefix, max);
          body = { account, container, prefix, recursive, files: r.blobs.map(file), truncated: !!r.more };
        } else {
          const pre = normPrefix(prefix);
          r = bc ? await bc.list(p, A, container, pre) : await cloud.blobList(p, acc, container, pre);
          body = { account, container, prefix: pre, recursive, folders: r.folders.map((f) => f.prefix), files: r.blobs.slice(0, max).map(file), truncated: !!r.more || r.blobs.length > max };
        }
        Object.assign(body, src(bc, r));
        entry.target += ` (${body.files.length})`;
        log();
        return send(200, body, cacheHeaders(bc, r));
      }

      // route === 'file'
      const name = rest.join('/');
      if (!name || name.endsWith('/')) throw new UserError('Give the full file path after the container, e.g. /api/file/stdev/input/2026/12/report.xlsx');
      const f = bc ? await bc.open(p, A, container, name, { head: req.method === 'HEAD' }) : await cloud.blobOpen(p, acc, container, name, { head: req.method === 'HEAD' });
      const base = name.split('/').pop();
      const headers = {
        'Content-Type': f.contentType, 'Content-Length': f.size,
        'Content-Disposition': `${q.has('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(base)}`,
        'Last-Modified': f.modified ? new Date(f.modified).toUTCString() : undefined, ETag: f.etag ? `"${String(f.etag).replace(/"/g, '')}"` : undefined, 'Content-MD5': f.md5 || undefined,
        ...cacheHeaders(bc, f),
      };
      res.writeHead(200, Object.fromEntries(Object.entries(headers).filter(([, v]) => v != null)));
      if (!f.stream) { res.end(); log(); return; }
      await pipeline(f.stream, res);
      log();
    } catch (e) {
      log(e);
      if (res.headersSent) { res.destroy(); return; }
      const az = e.statusCode || e.status;
      const status = e instanceof UserError ? (e.denied ? 403 : e.status || 400) : az >= 400 && az < 500 && az !== 401 ? az : 502;
      return send(status, { error: e.message, code: e.code || undefined });
    }
  }

  async cacheStatus() {
    const store = this.deps.blobCache;
    const names = Object.fromEntries(this.deps.config().profiles.map((p) => [p.id, p.name]));
    const shared = new Set(this.shared().map((p) => p.id));
    const containers = store ? (await store.status()).filter((c) => shared.has(c.profile)).map((c) => ({ ...c, profile: names[c.profile] || c.profile })) : [];
    return {
      enabled: !!this.blobs(false),
      auto_refresh_hours: this.settings.cache?.maxAgeHours || 0,
      note: this.blobs(false) ? 'Blob lists and files come from this cache. Run halcyon_refresh to pick up new or changed files.' : 'The cache is off: every call asks Azure.',
      containers,
      background_jobs: this.jobs.slice().reverse().map((j) => ({ job: j.label, started: j.started, done: j.done, ms: j.ms, error: j.error, result: j.done && !j.error ? summary(j.result) : undefined })),
    };
  }

  // ---------------- dispatch ----------------
  profile(name) {
    const all = this.shared();
    if (name == null || name === '') {
      if (all.length === 1) return all[0];
      throw new UserError(all.length ? `Say which profile: ${all.map((p) => p.name).join(', ')}.` : 'The user has not shared any Azure profile with AI clients. Ask them to open Halcyon → AI Access (⇧⌘M).');
    }
    const n = String(name).toLowerCase();
    const p = all.find((x) => x.id === name || x.name === name) || all.find((x) => x.name.toLowerCase() === n || x.id.toLowerCase() === n);
    if (!p) throw new UserError(`No shared profile called "${name}". Shared: ${all.map((x) => x.name).join(', ') || 'none'}.`);
    return p;
  }

  async guard(p, kind, info) {
    const pol = this.policy(p.id);
    const why = denyReason(pol, kind, p.name);
    if (why) throw denied(why);
    if (kind === 'write' && pol.confirmWrites !== false) {
      const ok = await this.deps.confirm({ profile: p.name, ...info });
      if (!ok) throw denied('The user declined this change.');
    }
  }

  async allResources(p) {
    const key = p.id;
    const hit = this.cache.get(key);
    if (hit && hit.at > Date.now() - 2 * 60 * 1000) return hit.list;
    const { cloud } = this.deps;
    const subs = await cloud.subscriptions(p);
    // work accounts can have dozens of subscriptions: ask several at once instead of one by one
    const per = await mapLimit(subs, 6, (s) => cloud.resources(p, s.id).catch(() => []));
    const list = [];
    subs.forEach((s, i) => { for (const r of per[i]) list.push({ ...r, subscription: s.id, subscriptionName: s.name }); });
    this.cache.set(key, { at: Date.now(), list, subs });
    return list;
  }

  /**
   * { id, name } of a storage account given by name or id. Names are remembered on disk, then Azure Resource Graph
   * finds a name in one call; walking every subscription is the last resort.
   */
  async account(p, ref) {
    if (!ref) throw new UserError('storage_account is required.');
    ref = String(ref).trim();
    if (/^\/subscriptions\//i.test(ref)) return { id: ref, name: ref.replace(/\/$/, '').split('/').pop() };
    const name = ref.toLowerCase();
    const bc = this.deps.blobCache;
    const known = bc?.accountId(p, name);
    if (known) return { id: known, name };
    let id = null;
    try {
      const q = `resources | where type =~ 'microsoft.storage/storageaccounts' and name =~ '${name.replace(/[^a-z0-9]/g, '')}' | project id`;
      const r = await this.deps.cloud.rest(p, 'POST', '/providers/Microsoft.ResourceGraph/resources?api-version=2021-03-01', { query: q });
      id = (Array.isArray(r?.data) && r.data[0]?.id) || null;
    } catch { /* no Resource Graph access → walk the subscriptions */ }
    if (!id) {
      const hit = (await this.allResources(p)).find((r) => /^Microsoft\.Storage\/storageAccounts$/i.test(r.type) && r.name.toLowerCase() === name);
      id = hit?.id || null;
    }
    if (!id) throw new UserError(`No storage account called "${ref}" in profile "${p.name}". Use list_resources with type Microsoft.Storage/storageAccounts.`, 404);
    bc?.rememberAccount(p, name, id);
    return { id, name };
  }

  async call(name, a) {
    const started = Date.now();
    const entry = { time: new Date().toISOString(), tool: name, profile: a.profile || '', target: '', ok: true };
    try {
      const out = await this.dispatch(name, a, entry);
      entry.ms = Date.now() - started;
      this.deps.activity(entry);
      if (out && out.__content) return { content: out.__content };
      return { content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out) }] };
    } catch (e) {
      entry.ok = false; entry.error = e.message; entry.ms = Date.now() - started;
      entry.denied = e instanceof UserError && !!e.denied;
      this.deps.activity(entry);
      return { content: [{ type: 'text', text: e.message }], isError: true };
    }
  }

  async dispatch(name, a, entry) {
    const { cloud } = this.deps;
    if (name === 'halcyon_cache_status') return this.cacheStatus();
    if (name === 'list_profiles') {
      const out = [];
      for (const p of this.shared()) {
        const pol = this.policy(p.id);
        const who = await this.whoami(p);
        out.push({ name: p.name, signed_in: !!who.signedIn, account: who.user || undefined, access: pol.access, secrets: !!pol.secrets, asks_before_writes: pol.access === 'write' ? pol.confirmWrites !== false : undefined });
      }
      return out;
    }
    const p = this.profile(a.profile);
    entry.profile = p.name;
    const read = (info) => this.guard(p, 'read', info);

    if (name === 'list_subscriptions') {
      await read();
      return (await cloud.subscriptions(p)).map((s) => ({ id: s.id, name: s.name, state: s.state, tenant: s.tenantId, offer: s.offer || undefined }));
    }
    if (name === 'list_resources') {
      await read();
      let list = await this.allResources(p);
      if (a.subscription) { const q = String(a.subscription).toLowerCase(); list = list.filter((r) => r.subscription.toLowerCase() === q || r.subscriptionName.toLowerCase() === q); }
      if (a.resource_group) list = list.filter((r) => r.group?.toLowerCase() === String(a.resource_group).toLowerCase());
      if (a.type) list = list.filter((r) => r.type.toLowerCase() === String(a.type).toLowerCase());
      if (a.name) list = list.filter((r) => r.name.toLowerCase().includes(String(a.name).toLowerCase()));
      entry.target = `${list.length} resources`;
      return list.map((r) => ({ id: r.id, name: r.name, type: r.type, group: r.group, location: r.location, sku: r.sku || undefined, kind: r.kind || undefined, tags: Object.keys(r.tags || {}).length ? r.tags : undefined, subscription: r.subscriptionName }));
    }
    if (name === 'get_resource') {
      await read();
      entry.target = a.id;
      return cloud.resource(p, a.id);
    }
    if (name === 'azure_api') {
      const method = String(a.method || 'GET').toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new UserError('method must be GET, POST, PUT, PATCH or DELETE.');
      const target = String(a.path || '');
      if (!target) throw new UserError('path is required.');
      const kind = classifyRest(method, target);
      entry.target = `${method} ${target.replace(/^https:\/\/management\.azure\.com/i, '')}`;
      await this.guard(p, kind, { title: `${method} request`, detail: `${target}${a.body ? '\n\n' + JSON.stringify(a.body, null, 2).slice(0, 1500) : ''}` });
      const r = await cloud.rest(p, method, target, a.body);
      if (kind === 'write') this.cache.delete(p.id);
      return r ?? { ok: true };
    }
    if (name === 'service_action' || name === 'run_kql') {
      const action = name === 'run_kql' ? 'kql' : a.action;
      const kind = ACTION_KIND[action];
      if (!kind) throw new UserError(`Unknown action "${action}". Known: ${Object.keys(ACTION_KIND).join(', ')}.`);
      const args = name === 'run_kql' ? { query: a.query, timespan: a.timespan } : (a.args || {});
      entry.target = `${action} ${String(a.resource_id || '').split('/').pop()}`;
      await this.guard(p, kind, { title: `${action} on ${String(a.resource_id || '').split('/').pop()}`, detail: `${ACTION_HELP[action]}\n\n${a.resource_id}${Object.keys(args).length ? '\n\n' + JSON.stringify({ ...args, value: args.value != null ? '••••' : undefined }, null, 2) : ''}` });
      const r = await cloud.action(p, a.resource_id, action, args);
      if (action === 'kql' && r?.rows) {
        const max = Math.min(+a.max_rows || 500, 5000);
        return { columns: r.columns, rows: r.rows.slice(0, max), row_count: Math.min(r.rows.length, max), truncated: r.rows.length > max || undefined };
      }
      return r;
    }

    if (name === 'halcyon_refresh') {
      await read();
      const store = this.deps.blobCache;
      if (!store) throw new UserError('This Halcyon has no blob cache.');
      const A = await this.account(p, a.storage_account);
      entry.target = `${A.name}/${a.container || '*'}${a.prefix ? '/' + a.prefix : ''}`;
      const work = a.container
        ? store.refresh(p, A, a.container, { prefix: normPrefix(a.prefix), download: !!a.download })
        : store.refreshAccount(p, A, { download: !!a.download });
      const r = await this.soon(`refresh ${entry.target}`, work);
      return this.blobs(false) ? r : { ...r, note: 'The blob cache is switched off in Halcyon, so other tools still read from Azure directly.' };
    }

    if (name.startsWith('blob_')) {
      const A = await this.account(p, a.storage_account);
      const acc = A.id;
      const accName = A.name;
      const where = `${accName}/${a.container || ''}`;
      const bc = this.blobs(!!a.fresh);
      const changed = () => this.deps.blobCache?.invalidate(p, accName, a.container).catch(() => {});
      entry.target = where;
      if (bc) entry.cache = true;
      switch (name) {
        case 'blob_list_containers': {
          await read();
          const r = bc ? await bc.containers(p, A) : await cloud.blobContainers(p, acc);
          return { auth: r.mode === 'key' ? 'account key' : 'Microsoft Entra ID', containers: r.containers.map((c) => ({ name: c.name, modified: iso(c.modified), public_access: c.publicAccess || undefined })), ...src(bc, r) };
        }
        case 'blob_list': {
          await read();
          const prefix = normPrefix(a.prefix);
          entry.target = `${where}/${prefix}`;
          const r = await this.soon(`list ${where}`, bc ? bc.list(p, A, a.container, prefix) : cloud.blobList(p, acc, a.container, prefix));
          if (r.still_running) return r;
          const max = Math.min(+a.max || 500, 5000);
          return { prefix, folders: r.folders.map((f) => f.prefix), blobs: r.blobs.slice(0, max).map((b) => ({ name: b.name, size: b.size, modified: iso(b.modified), content_type: b.contentType || undefined, tier: b.tier || undefined })), truncated: r.more || r.blobs.length > max || undefined, ...src(bc, r) };
        }
        case 'blob_read': {
          await read();
          entry.target = `${where}/${a.name}`;
          let r;
          if (bc) {
            const s0 = await this.soon(`read ${where}/${a.name}`, bc.stat(p, A, a.container, a.name));
            if (s0.still_running) return s0;
            const { meta } = s0;
            r = { name: a.name, size: meta.size, contentType: meta.contentType, modified: meta.modified, etag: meta.etag, metadata: {}, kind: 'none' };
            const want = (isTextType(meta.contentType) && meta.size <= 512 * 1024) ? 'text' : (isImageType(meta.contentType) && meta.size <= 4 * 1024 * 1024) ? 'image' : null;
            if (want) {
              const f = await bc.file(p, A, a.container, a.name);
              const buf = fs.readFileSync(f.path);
              r = want === 'text' ? { ...r, kind: 'text', text: buf.toString('utf8') } : { ...r, kind: 'image', data: `data:${meta.contentType};base64,${buf.toString('base64')}` };
            }
          } else r = await cloud.blobPreview(p, acc, a.container, a.name);
          const info = { name: r.name, size: r.size, content_type: r.contentType, modified: iso(r.modified), etag: r.etag, tier: r.tier || undefined, md5: r.md5 || undefined, metadata: Object.keys(r.metadata || {}).length ? r.metadata : undefined, source: bc ? 'halcyon cache' : 'azure' };
          if (r.kind === 'text') return { __content: [{ type: 'text', text: JSON.stringify(info) }, { type: 'text', text: r.text }] };
          if (r.kind === 'image' && r.size <= 4 * 1024 * 1024) {
            const [, mime, data] = /^data:([^;]+);base64,(.*)$/s.exec(r.data) || [];
            if (data) return { __content: [{ type: 'text', text: JSON.stringify(info) }, { type: 'image', mimeType: mime, data }] };
          }
          return { ...info, note: 'Binary or large blob: content not included. Use blob_download to save it on this Mac.' };
        }
        case 'blob_download': {
          await read();
          const pth = String(a.path ?? '');
          const dir = expandHome(a.local_dir) || path.join(this.deps.downloads(), 'Halcyon');
          if (!path.isAbsolute(dir)) throw new UserError('local_dir must be an absolute path.');
          const isFolder = pth === '' || pth.endsWith('/');
          const label = isFolder ? (pth ? path.basename(pth.replace(/\/$/, '')) : a.container) : null;
          const dest = isFolder ? path.join(dir, label) : dir;
          const prefix = isFolder ? pth : pth.slice(0, pth.lastIndexOf('/') + 1);
          entry.target = `${where}/${pth} → ${dest}`;
          const r = await this.soon(`download ${where}/${pth} → ${dest}`, (bc ? bc.download(p, A, a.container, [pth], dest, prefix) : cloud.blobDownload(p, acc, a.container, [pth], dest, prefix))
            .then((files) => ({ local_dir: dest, files: (files || []).slice(0, 1000), count: files?.length ?? 0, source: bc ? 'halcyon cache' : 'azure' })));
          return r;
        }
        case 'blob_share_link': {
          entry.target = `${where}/${a.name}`;
          await this.guard(p, 'secret');
          const r = await cloud.blobSas(p, acc, a.container, a.name, a.hours || 24);
          return { url: r.url, expires: iso(r.expires) };
        }
        case 'blob_write': {
          entry.target = `${where}/${a.name}`;
          const text = String(a.text ?? '');
          await this.guard(p, 'write', { title: `Write blob ${a.name}`, detail: `${where}/${a.name}\n${Buffer.byteLength(text)} bytes\n\n${text.slice(0, 600)}${text.length > 600 ? '…' : ''}` });
          const out = await cloud.blobPut(p, acc, a.container, a.name, text, a.content_type);
          changed();
          return out;
        }
        case 'blob_upload': {
          const paths = (a.local_paths || []).map(expandHome);
          if (!paths.length || paths.some((x) => !path.isAbsolute(x))) throw new UserError('local_paths must be absolute paths.');
          const prefix = normPrefix(a.prefix);
          entry.target = `${where}/${prefix}`;
          await this.guard(p, 'write', { title: `Upload ${paths.length} item${paths.length === 1 ? '' : 's'}`, detail: `Into ${where}/${prefix}\n\n${paths.join('\n')}` });
          const out = await cloud.blobUpload(p, acc, a.container, prefix, paths);
          changed();
          return out;
        }
        case 'blob_mkdir': {
          await this.guard(p, 'write', { title: 'Create folder', detail: `${where}/${a.folder}` });
          const k = await cloud.blobMkdir(p, acc, a.container, a.folder);
          changed();
          return { folder: k };
        }
        case 'blob_delete': {
          const names = (a.names || []).map(String).filter(Boolean);
          if (!names.length) throw new UserError('names is empty.');
          entry.target = `${where} (${names.length})`;
          await this.guard(p, 'write', { title: `Delete ${names.length} item${names.length === 1 ? '' : 's'}`, detail: `${where}\n\n${names.slice(0, 30).join('\n')}${names.length > 30 ? `\n…and ${names.length - 30} more` : ''}`, danger: true });
          const n = await cloud.blobDelete(p, acc, a.container, names);
          changed();
          return { deleted: n };
        }
        case 'blob_create_container': {
          await this.guard(p, 'write', { title: 'Create container', detail: where });
          const ok = await cloud.blobCreateContainer(p, acc, a.container);
          await this.deps.blobCache?.invalidate(p, accName);
          return { created: ok };
        }
        case 'blob_delete_container': {
          await this.guard(p, 'write', { title: 'Delete container and everything in it', detail: where, danger: true });
          const ok = await cloud.blobDeleteContainer(p, acc, a.container);
          await this.deps.blobCache?.invalidate(p, accName);
          changed();
          return { deleted: ok };
        }
        default: break;
      }
    }
    throw new UserError(`Unknown tool: ${name}`);
  }
}

class UserError extends Error { constructor(msg, status) { super(msg); if (status) this.status = status; } }
function denied(msg) { const e = new UserError(msg); e.denied = true; return e; }
function rpcError(id, code, message) { return { jsonrpc: '2.0', id, error: { code, message } }; }
const iso = (t) => (t ? new Date(t).toISOString() : undefined);
const LATE = Symbol('late');
/** Where a listing came from, for the reply. */
const src = (bc, r) => (bc ? { source: 'halcyon cache', cache_refreshed: iso(r.refreshed) } : { source: 'azure' });
const cacheHeaders = (bc, r) => (bc ? { 'X-Halcyon-Cache': r.cache || 'hit', 'X-Halcyon-Cache-Refreshed': iso(r.refreshed) } : { 'X-Halcyon-Cache': 'off' });
/** A background job's result, short enough to read (a download lists up to 1000 paths). */
const summary = (r) => (r && Array.isArray(r.files) ? { ...r, files: r.files.slice(0, 20), more_files: r.files.length > 20 ? r.files.length - 20 : undefined } : r);
async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
const normPrefix = (p) => { p = String(p || '').replace(/^\/+/, ''); return p && !p.endsWith('/') ? p + '/' : p; };
const expandHome = (p) => (p ? String(p).replace(/^~(?=\/|$)/, os.homedir()) : p);

const INSTRUCTIONS = `Halcyon is the user's Azure explorer for macOS. It shares only the Azure CLI profiles the user opened for AI access; each is read-only or read-write, and may or may not share secrets (keys, connection strings, secret values, SAS links).
Start with list_profiles, then list_resources to find ids. Prefer get_resource, service_action, run_kql and the blob_* tools; use azure_api for anything else in Azure Resource Manager (it fills in the api-version for you).
Blob Storage has no real folders: names contain "/" and blob_list shows one level at a time.
Blob lists and files usually come from Halcyon's local cache (see "source" in replies), filled on first use. If the user says files are new or changed, or a file is "not in Halcyon's copy", call halcyon_refresh first (or pass fresh=true for one live call). If a reply says still_running, call halcyon_cache_status a little later instead of retrying at once.
Changes may need the user's approval in a dialog. If a call is denied, tell the user what you needed instead of trying a way around it.`;

module.exports = { McpServer, classifyRest, denyReason, ACTION_KIND };
