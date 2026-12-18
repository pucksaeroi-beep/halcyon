'use strict';
// Blob Storage explorer. Uses the account key when the account allows it (works for any Owner/Contributor),
// and falls back to an Entra ID token + user-delegation SAS when shared keys are switched off.
const fs = require('fs');
const path = require('path');
const {
  BlobServiceClient, StorageSharedKeyCredential, generateBlobSASQueryParameters, BlobSASPermissions, SASProtocol,
} = require('@azure/storage-blob');

const TYPES = {
  '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json', '.xml': 'application/xml',
  '.html': 'text/html', '.htm': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.log': 'text/plain',
  '.yaml': 'application/yaml', '.yml': 'application/yaml', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.pdf': 'application/pdf',
  '.zip': 'application/zip', '.gz': 'application/gzip', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.tsv': 'text/tab-separated-values',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xls': 'application/vnd.ms-excel',
  '.xlsm': 'application/vnd.ms-excel.sheet.macroEnabled.12', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.parquet': 'application/vnd.apache.parquet', '.avro': 'application/avro', '.tar': 'application/x-tar', '.7z': 'application/x-7z-compressed',
};
const contentTypeOf = (name) => TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
/** The stored content type, unless it is missing or the generic octet-stream: then guess from the extension. */
const betterType = (ct, name) => (ct && ct !== 'application/octet-stream' ? ct : contentTypeOf(name));
const isTextType = (ct = '') => /^text\/|json|xml|yaml|javascript|csv|markdown/.test(ct);
const isImageType = (ct = '') => /^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(ct);

/** Blob name for a local file under an upload root: keeps sub-folders, always forward slashes. */
function blobNameFor(prefix, root, file) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  return (prefix || '') + rel;
}

/** All files under the given paths, each paired with the folder its relative name should start from. */
function collectFiles(paths) {
  const out = [];
  const walk = (dir, root) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.DS_Store') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, root);
      else if (e.isFile()) out.push({ file: p, root });
    }
  };
  for (const p of paths) {
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, path.dirname(p));
    else out.push({ file: p, root: path.dirname(p) });
  }
  return out;
}

/** Blob Storage has no real folders: a folder exists while a blob is inside it. New folders get this empty marker. */
const FOLDER_MARKER = '.keep';
const isMarker = (name) => name === FOLDER_MARKER || name.endsWith('/' + FOLDER_MARKER);

/** Normalised folder key ("a/b/") for a new folder, or throws on a bad name. */
function folderKey(key) {
  const parts = String(key || '').split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p.includes('\\'))) throw new Error('That folder name isn’t allowed.');
  return parts.join('/') + '/';
}

/** Valid container name per Azure rules. Returns an error message or null. */
function containerNameError(n) {
  if (!/^[a-z0-9](?!.*--)[a-z0-9-]{1,61}[a-z0-9]$/.test(n || '')) return 'Use 3–63 lowercase letters, digits and single dashes; start and end with a letter or digit.';
  return null;
}

/** Azure refused who we are (as opposed to "not found" or a network error). */
const isAuthError = (e) => e && (e.statusCode === 401 || e.statusCode === 403);

/** Azure's terse 403s, explained in terms of what to check. */
function explainAuth(e, c, profile) {
  const code = e.code || e.details?.errorCode || '';
  const first = String(e.message || '').split('\n')[0].trim();
  const who = `profile "${profile.name}" (${c.mode === 'key' ? 'account key' : 'Microsoft Entra ID'})`;
  let hint;
  if (/AuthorizationPermissionMismatch/i.test(code)) hint = `${who} can see ${c.name} but has no data role on it. Ask for "Storage Blob Data Reader" (read) or "Storage Blob Data Contributor" on the account or container, or a role that may list the account keys.`;
  else if (/AuthorizationFailure/i.test(code)) hint = `${c.name} refused the request from this network: its firewall or private endpoint does not allow this Mac's address (check VPN and the proxy setting of ${who.split(' (')[0]}). If the Halcyon window can open the same files, check that this call uses the same profile as the window.`;
  else if (/KeyBasedAuthenticationNotPermitted/i.test(code)) hint = `${c.name} does not allow account keys and ${who} has no data role. Ask for "Storage Blob Data Reader".`;
  else hint = `${who} is not allowed to do this on ${c.name}.`;
  const err = new Error(`${first || 'Not authorized'}${code ? ` [${code}]` : ''} — ${hint}`);
  err.statusCode = e.statusCode; err.code = code || undefined;
  return err;
}

class BlobExplorer {
  constructor(arm) {
    this.arm = arm;
    this.clients = new Map(); // accountId → { svc, mode, name, key? }
  }

  /** The cached client for an account: the account key when allowed, else an Entra ID token. */
  async client(profile, accountId) {
    const k = await this.cacheKey(profile, accountId);
    if (this.clients.has(k)) return this.clients.get(k);
    const c = (await this.make(profile, accountId, 'key').catch(() => null)) || (await this.make(profile, accountId, 'entra'));
    this.clients.set(k, c);
    return c;
  }

  async cacheKey(profile, accountId) {
    const opts = this.arm.net ? await this.arm.net.sdkOptions(profile) : {};
    return `${profile.configDir}|${accountId}|${opts.proxyOptions?.port || ''}`;
  }

  /** A client in one auth mode ('key' needs listKeys permission and shared keys switched on). */
  async make(profile, accountId, mode) {
    const opts = this.arm.net ? await this.arm.net.sdkOptions(profile) : {};
    const acc = await this.arm.resource(profile, accountId);
    const name = acc.name;
    const endpoint = (acc.properties?.primaryEndpoints?.blob || `https://${name}.blob.core.windows.net/`).replace(/\/$/, '');
    if (mode === 'key') {
      if (acc.properties?.allowSharedKeyAccess === false) throw new Error('Shared key access is switched off on this account.');
      const keys = await this.arm.action(profile, accountId, 'storageKeys');
      const cred = new StorageSharedKeyCredential(name, keys[0].value);
      return { svc: new BlobServiceClient(endpoint, cred, opts), mode: 'key', name, cred };
    }
    const az = this.arm.az;
    const tokenCred = {
      getToken: async () => {
        const token = await az.token(profile, 'https://storage.azure.com/');
        return { token, expiresOnTimestamp: Date.now() + 30 * 60 * 1000 };
      },
    };
    return { svc: new BlobServiceClient(endpoint, tokenCred, opts), mode: 'entra', name };
  }

  /**
   * Run fn(client). When Azure refuses it (401/403), try the other sign-in mode once — key ↔ Entra ID — and keep
   * whichever works; otherwise throw an error that says why and what to ask for.
   */
  async run(profile, accountId, fn) {
    const c = await this.client(profile, accountId);
    try { return await fn(c); } catch (e) {
      if (!isAuthError(e)) throw e;
      const alt = await this.make(profile, accountId, c.mode === 'key' ? 'entra' : 'key').catch(() => null);
      if (alt) {
        try {
          const r = await fn(alt);
          this.clients.set(await this.cacheKey(profile, accountId), alt);
          return r;
        } catch (e2) { if (!isAuthError(e2)) throw e2; }
      }
      throw explainAuth(e, c, profile);
    }
  }

  async containers(profile, accountId) {
    return this.run(profile, accountId, async ({ svc, mode }) => {
      const out = [];
      for await (const c of svc.listContainers({ includeMetadata: false })) {
        out.push({ name: c.name, modified: c.properties.lastModified?.getTime() || null, publicAccess: c.properties.publicAccess || null, lease: c.properties.leaseState });
      }
      return { mode, containers: out };
    });
  }

  async createContainer(profile, accountId, name) {
    const err = containerNameError(name);
    if (err) throw new Error(err);
    const { svc } = await this.client(profile, accountId);
    await svc.getContainerClient(name).create();
    return true;
  }

  async deleteContainer(profile, accountId, name) {
    const { svc } = await this.client(profile, accountId);
    await svc.getContainerClient(name).delete();
    return true;
  }

  async list(profile, accountId, container, prefix = '', limit = 5000) {
    return this.run(profile, accountId, (c) => this.listWith(c, container, prefix, limit));
  }

  async listWith({ svc }, container, prefix, limit) {
    const cc = svc.getContainerClient(container);
    const folders = [];
    const blobs = [];
    let more = false;
    for await (const item of cc.listBlobsByHierarchy('/', { prefix })) {
      if (folders.length + blobs.length >= limit) { more = true; break; }
      if (item.kind === 'prefix') folders.push({ prefix: item.name, name: item.name.slice(prefix.length).replace(/\/$/, '') });
      else if (isMarker(item.name)) continue;
      else blobs.push({
        name: item.name, base: item.name.slice(prefix.length), size: item.properties.contentLength,
        modified: item.properties.lastModified?.getTime() || null, contentType: item.properties.contentType || null,
        tier: item.properties.accessTier || null,
      });
    }
    return { folders, blobs, more };
  }

  /** Every blob under a prefix, all levels deep (the file API's recursive list). */
  async listFlat(profile, accountId, container, prefix = '', limit = 5000) {
    return this.run(profile, accountId, (c) => this.listFlatWith(c, container, prefix, limit));
  }

  async listFlatWith({ svc }, container, prefix, limit) {
    const cc = svc.getContainerClient(container);
    const blobs = [];
    let more = false;
    for await (const item of cc.listBlobsFlat({ prefix })) {
      if (isMarker(item.name)) continue;
      if (blobs.length >= limit) { more = true; break; }
      blobs.push({
        name: item.name, size: item.properties.contentLength, modified: item.properties.lastModified?.getTime() || null,
        contentType: item.properties.contentType || null, tier: item.properties.accessTier || null, etag: item.properties.etag || null,
      });
    }
    return { blobs, more };
  }

  /** One blob as a stream (or only its properties with head: true), for the file API. */
  async open(profile, accountId, container, name, { head = false } = {}) {
    const r = await this.run(profile, accountId, ({ svc }) => {
      const bc = svc.getContainerClient(container).getBlobClient(name);
      return head ? bc.getProperties() : bc.download();
    });
    return {
      size: r.contentLength, contentType: betterType(r.contentType, name), etag: r.etag || null,
      modified: r.lastModified?.getTime() || null, md5: r.contentMD5 ? Buffer.from(r.contentMD5).toString('base64') : null,
      stream: head ? null : r.readableStreamBody,
    };
  }

  /** Every blob name under a prefix (for deleting / downloading a folder). */
  async namesUnder(cc, prefix) {
    const out = [];
    for await (const b of cc.listBlobsFlat({ prefix })) out.push(b.name);
    return out;
  }

  async expand(cc, names) {
    const all = [];
    for (const n of names) {
      if (n === '' || n.endsWith('/')) all.push(...(await this.namesUnder(cc, n)));
      else all.push(n);
    }
    return [...new Set(all)];
  }

  async upload(profile, accountId, container, prefix, paths, onProgress = () => {}) {
    const { svc } = await this.client(profile, accountId);
    const cc = svc.getContainerClient(container);
    const files = collectFiles(paths);
    const total = files.reduce((s, f) => s + fs.statSync(f.file).size, 0);
    let doneBytes = 0;
    let done = 0;
    for (const f of files) {
      const name = blobNameFor(prefix, f.root, f.file);
      const size = fs.statSync(f.file).size;
      const base = doneBytes;
      await cc.getBlockBlobClient(name).uploadFile(f.file, {
        blobHTTPHeaders: { blobContentType: contentTypeOf(name) },
        onProgress: (p) => onProgress({ file: name, done, count: files.length, bytes: base + p.loadedBytes, total }),
      });
      doneBytes += size;
      done++;
      onProgress({ file: name, done, count: files.length, bytes: doneBytes, total });
    }
    return { count: files.length, bytes: total };
  }

  async download(profile, accountId, container, names, destDir, prefix = '', onProgress = () => {}) {
    // the first file decides the sign-in mode (run() retries the other one on 401/403); the rest reuse it
    let cc, used;
    const all = await this.run(profile, accountId, async (c) => {
      used = c;
      cc = c.svc.getContainerClient(container);
      const list = (await this.expand(cc, names)).filter((n) => !isMarker(n));
      if (list.length) await cc.getBlobClient(list[0]).getProperties();
      return list;
    });
    const written = [];
    fs.mkdirSync(destDir, { recursive: true });
    for (let i = 0; i < all.length; i++) {
      const rel = all[i].startsWith(prefix) ? all[i].slice(prefix.length) : all[i];
      const dest = path.join(destDir, ...rel.split('/'));
      if (!path.resolve(dest).startsWith(path.resolve(destDir) + path.sep)) continue; // no "../" escapes
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      try { await cc.getBlobClient(all[i]).downloadToFile(dest); } catch (e) { throw isAuthError(e) ? explainAuth(e, used, profile) : e; }
      written.push(dest);
      onProgress({ file: all[i], done: i + 1, count: all.length });
    }
    return written;
  }

  /** Creates an empty folder (a zero-byte marker blob inside it). Returns the folder key. */
  async mkdir(profile, accountId, container, key) {
    const k = folderKey(key);
    const { svc } = await this.client(profile, accountId);
    await svc.getContainerClient(container).getBlockBlobClient(k + FOLDER_MARKER).upload('', 0, { blobHTTPHeaders: { blobContentType: 'application/x-directory-marker' } });
    return k;
  }

  /** Write one blob from text or bytes (used by the MCP blob_write tool). */
  async put(profile, accountId, container, name, body, contentType) {
    if (!name || name.endsWith('/')) throw new Error('Give the blob a file name, e.g. reports/today.json');
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
    const { svc } = await this.client(profile, accountId);
    await svc.getContainerClient(container).getBlockBlobClient(name).uploadData(buf, { blobHTTPHeaders: { blobContentType: contentType || contentTypeOf(name) } });
    return { name, size: buf.length };
  }

  async remove(profile, accountId, container, names) {
    const { svc } = await this.client(profile, accountId);
    const cc = svc.getContainerClient(container);
    const all = await this.expand(cc, names);
    for (const n of all) await cc.getBlobClient(n).deleteIfExists({ deleteSnapshots: 'include' });
    return all.length;
  }

  async sas(profile, accountId, container, name, hours = 24) {
    const c = await this.client(profile, accountId);
    const startsOn = new Date(Date.now() - 5 * 60 * 1000);
    const expiresOn = new Date(Date.now() + Math.min(Math.max(+hours || 1, 1), 24 * 7) * 3600 * 1000);
    const opts = { containerName: container, blobName: name, permissions: BlobSASPermissions.parse('r'), startsOn, expiresOn, protocol: SASProtocol.Https };
    let q;
    if (c.mode === 'key') q = generateBlobSASQueryParameters(opts, c.cred);
    else {
      const udk = await c.svc.getUserDelegationKey(startsOn, expiresOn);
      q = generateBlobSASQueryParameters(opts, udk, c.name);
    }
    const url = c.svc.getContainerClient(container).getBlobClient(name).url;
    return { url: `${url}?${q.toString()}`, expires: expiresOn.getTime() };
  }

  async preview(profile, accountId, container, name) {
    const { svc } = await this.run(profile, accountId, async (c) => { await c.svc.getContainerClient(container).getBlobClient(name).getProperties(); return c; });
    const bc = svc.getContainerClient(container).getBlobClient(name);
    const p = await bc.getProperties();
    const ct = p.contentType && p.contentType !== 'application/octet-stream' ? p.contentType : contentTypeOf(name);
    const info = {
      name, size: p.contentLength, contentType: ct, modified: p.lastModified?.getTime(), created: p.createdOn?.getTime(),
      etag: p.etag, tier: p.accessTier, md5: p.contentMD5 ? Buffer.from(p.contentMD5).toString('base64') : null, metadata: p.metadata || {}, url: bc.url,
    };
    if (isImageType(ct) && p.contentLength <= 8 * 1024 * 1024) {
      const buf = await bc.downloadToBuffer();
      return { ...info, kind: 'image', data: `data:${ct};base64,${buf.toString('base64')}` };
    }
    if (isTextType(ct) && p.contentLength <= 512 * 1024) {
      const buf = await bc.downloadToBuffer();
      return { ...info, kind: 'text', text: buf.toString('utf8') };
    }
    return { ...info, kind: 'none' };
  }

  forget(accountId) { for (const k of [...this.clients.keys()]) if (k.endsWith('|' + accountId)) this.clients.delete(k); }
}

module.exports = { BlobExplorer, explainAuth, isAuthError, FOLDER_MARKER, isMarker, folderKey, contentTypeOf, betterType, isTextType, isImageType, blobNameFor, collectFiles, containerNameError };
