'use strict';
// A local copy of Blob Storage for AI clients (MCP) and the file API.
//
// Containers that rarely change don't need a round trip to Azure on every call: the first read of a container
// lists it once into an index, and file bytes are downloaded the first time they are asked for. After that,
// lists and reads come from this Mac. `refresh()` (the halcyon_refresh tool, POST /api/refresh/…) lists the
// container again: new and changed files show up, files whose ETag changed are dropped from disk and fetched
// again on the next read. Nothing here ever writes to Azure.
//
// Layout:  <dir>/<profile>/<account>/containers.json
//          <dir>/<profile>/<account>/<container>/index.json   { refreshed, blobs: { name: {s,m,e,t,r,l} } }
//          <dir>/<profile>/<account>/<container>/files/<sha1(name)>
//          <dir>/accounts.json                                 profile → storage account name → resource id
// s size · m modified (ms) · e ETag · t content type · r tier · l ETag of the bytes on disk (when downloaded)
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { isMarker, betterType } = require('./blob.cjs');

const LIST_LIMIT = 500000;
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex');
const safe = (s) => String(s).replace(/[^\w.-]/g, '_');
const tag = (e) => String(e || '').replace(/"/g, '');
const exists = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const iso = (t) => (t ? new Date(t).toISOString() : null);

class NotCached extends Error {
  constructor(msg) { super(msg); this.statusCode = 404; this.code = 'NotInCache'; }
}

class BlobCache {
  /** cloud: the same surface the window uses · maxAge(): ms after which an index is listed again (0 = only on refresh) */
  constructor({ dir, cloud, maxAge = () => 0 }) {
    this.dir = dir;
    this.cloud = cloud;
    this.maxAge = maxAge;
    this.mem = new Map();      // index folder → index
    this.pending = new Map();  // refreshes / downloads in flight, so parallel calls share one
    this.timers = new Map();   // index folder → debounced save
    this.accounts = null;
  }

  folder(p, accName, container) { return path.join(this.dir, safe(p.id), safe(accName), ...(container ? [safe(container)] : [])); }
  filePath(folder, name) { return path.join(folder, 'files', hash(name)); }

  // ---------------- storage account ids (looking one up across many subscriptions is slow) ----------------
  accountMap() {
    if (!this.accounts) { try { this.accounts = JSON.parse(fs.readFileSync(path.join(this.dir, 'accounts.json'), 'utf8')); } catch { this.accounts = {}; } }
    return this.accounts;
  }
  accountId(p, name) { return this.accountMap()[p.id]?.[String(name).toLowerCase()] || null; }
  rememberAccount(p, name, id) {
    const m = this.accountMap();
    (m[p.id] ||= {})[String(name).toLowerCase()] = id;
    this.write(path.join(this.dir, 'accounts.json'), m).catch(() => {});
  }
  forgetAccount(p, name) { const m = this.accountMap(); if (m[p.id]) delete m[p.id][String(name).toLowerCase()]; }

  // ---------------- index ----------------
  async write(file, data) {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data));
    await fsp.rename(tmp, file);
  }

  async load(folder) {
    if (this.mem.has(folder)) return this.mem.get(folder);
    try {
      const ix = JSON.parse(await fsp.readFile(path.join(folder, 'index.json'), 'utf8'));
      this.mem.set(folder, ix);
      return ix;
    } catch { return null; }
  }

  async save(folder, ix) {
    clearTimeout(this.timers.get(folder)); this.timers.delete(folder);
    this.mem.set(folder, ix);
    await this.write(path.join(folder, 'index.json'), ix);
  }

  /** Save soon: downloads mark files as cached one by one, and the index can be large. */
  touch(folder, ix) {
    if (this.timers.has(folder)) return;
    this.timers.set(folder, setTimeout(() => { this.timers.delete(folder); this.write(path.join(folder, 'index.json'), ix).catch(() => {}); }, 400));
  }

  stale(ix) {
    if (!ix || ix.dirty) return true;
    const age = +this.maxAge() || 0;
    return age > 0 && Date.now() - ix.refreshed > age;
  }

  /** The container's index; listed from Azure first when there is none yet (or it is too old / was changed). */
  async index(p, a, container) {
    const folder = this.folder(p, a.name, container);
    const ix = await this.load(folder);
    if (!this.stale(ix)) return ix;
    await this.refresh(p, a, container);
    return this.load(folder);
  }

  /**
   * List the container (or one folder of it) again. Keeps downloaded files whose ETag did not change.
   * a = { id, name } of the storage account. download: also fetch every file that is not on disk yet.
   */
  async refresh(p, a, container, { prefix = '', download = false } = {}) {
    if (!container) throw new Error('container is required.');
    const folder = this.folder(p, a.name, container);
    const key = `refresh|${folder}|${prefix}|${download}`;
    if (this.pending.has(key)) return this.pending.get(key);
    const job = (async () => {
      const started = Date.now();
      const old = await this.load(folder);
      if (!old) prefix = ''; // the first listing covers the whole container
      const prev = old?.blobs || {};
      const r = await this.cloud.blobListAll(p, a.id, container, prefix, LIST_LIMIT);
      const blobs = {};
      for (const [n, b] of Object.entries(prev)) if (!n.startsWith(prefix)) blobs[n] = b;
      let added = 0, changed = 0, removed = 0;
      for (const b of r.blobs) {
        const e = tag(b.etag) || `${b.modified}:${b.size}`;
        const was = prev[b.name];
        const entry = { s: b.size, m: b.modified, e, t: b.contentType || null, r: b.tier || null };
        if (!was) added++;
        else if (was.e !== e) changed++;
        else if (was.l) entry.l = was.l;
        blobs[b.name] = entry;
      }
      for (const n of Object.keys(prev)) if (n.startsWith(prefix) && !blobs[n]) removed++;
      for (const [n, b] of Object.entries(prev)) if (b.l && !blobs[n]?.l) await fsp.rm(this.filePath(folder, n), { force: true });
      const ix = { v: 1, account: a.name, container, refreshed: Date.now(), truncated: !!r.more, blobs };
      if (old && prefix) { ix.refreshed = old.refreshed; ix.prefixes = { ...(old.prefixes || {}), [prefix]: Date.now() }; }
      await this.save(folder, ix);
      let downloaded = 0, bytes = 0;
      if (download) {
        for (const [n, b] of Object.entries(ix.blobs)) {
          if (!n.startsWith(prefix) || (b.l === b.e && exists(this.filePath(folder, n)))) continue;
          await this.fetch(p, a, container, n, ix);
          downloaded++; bytes += b.s || 0;
        }
        await this.save(folder, ix);
      }
      const files = Object.keys(ix.blobs).filter((n) => n.startsWith(prefix)).length;
      return { account: a.name, container, prefix, files, added, changed, removed, downloaded, downloaded_bytes: bytes, truncated: !!r.more || undefined, refreshed: iso(Date.now()), ms: Date.now() - started };
    })().finally(() => this.pending.delete(key));
    this.pending.set(key, job);
    return job;
  }

  /** Mark a container as changed (after a write through Halcyon): the next read lists it again. */
  async invalidate(p, accName, container) {
    if (!container) {
      this.mem.delete(path.join(this.folder(p, accName), 'containers.json'));
      await fsp.rm(path.join(this.folder(p, accName), 'containers.json'), { force: true });
      return;
    }
    const folder = this.folder(p, accName, container);
    const ix = await this.load(folder);
    if (ix) { ix.dirty = true; await this.save(folder, ix); }
  }

  // ---------------- reads ----------------
  async containers(p, a) {
    const file = path.join(this.folder(p, a.name), 'containers.json');
    let c = this.mem.get(file);
    if (!c) { try { c = JSON.parse(await fsp.readFile(file, 'utf8')); } catch { c = null; } }
    if (this.stale(c)) c = await this.refreshContainers(p, a);
    this.mem.set(file, c);
    return c;
  }

  async refreshContainers(p, a) {
    const r = await this.cloud.blobContainers(p, a.id);
    const c = { refreshed: Date.now(), mode: r.mode, containers: r.containers };
    const file = path.join(this.folder(p, a.name), 'containers.json');
    await this.write(file, c);
    this.mem.set(file, c);
    return c;
  }

  /** Refresh the container list and every container of this account that is already cached. */
  async refreshAccount(p, a, { download = false } = {}) {
    const c = await this.refreshContainers(p, a);
    const out = [];
    for (const { name } of c.containers) {
      if (await this.load(this.folder(p, a.name, name))) out.push(await this.refresh(p, a, name, { download }));
    }
    return { account: a.name, containers: c.containers.length, refreshed: out };
  }

  /** One level under a prefix, like the live list. */
  async list(p, a, container, prefix = '') {
    const ix = await this.index(p, a, container);
    const folders = new Set();
    const blobs = [];
    for (const [n, b] of Object.entries(ix.blobs)) {
      if (!n.startsWith(prefix)) continue;
      const rest = n.slice(prefix.length);
      const i = rest.indexOf('/');
      if (i >= 0) folders.add(prefix + rest.slice(0, i + 1));
      else if (!isMarker(n)) blobs.push({ name: n, base: rest, size: b.s, modified: b.m, contentType: b.t, tier: b.r, cached: b.l === b.e });
    }
    return {
      folders: [...folders].sort().map((f) => ({ prefix: f, name: f.slice(prefix.length, -1) })),
      blobs: blobs.sort((x, y) => x.base.localeCompare(y.base)), more: false, refreshed: ix.refreshed,
    };
  }

  /** Every file under a prefix, all levels deep. */
  async listFlat(p, a, container, prefix = '', limit = 5000) {
    const ix = await this.index(p, a, container);
    const all = Object.keys(ix.blobs).filter((n) => n.startsWith(prefix) && !isMarker(n)).sort();
    return {
      blobs: all.slice(0, limit).map((n) => { const b = ix.blobs[n]; return { name: n, size: b.s, modified: b.m, contentType: b.t, tier: b.r }; }),
      more: all.length > limit || !!ix.truncated, refreshed: ix.refreshed,
    };
  }

  /** What the index knows about one file; throws a 404 that says how to pick up new files. */
  async stat(p, a, container, name) {
    const ix = await this.index(p, a, container);
    const b = ix.blobs[name];
    if (!b) throw new NotCached(`"${name}" is not in Halcyon's copy of ${a.name}/${container} (listed ${iso(ix.refreshed)}). If the file is new, refresh first (halcyon_refresh, or POST /api/refresh/${a.name}/${container}), or ask with fresh=true.`);
    const folder = this.folder(p, a.name, container);
    return { ix, b, folder, cached: b.l === b.e && exists(this.filePath(folder, name)), meta: { size: b.s, contentType: betterType(b.t, name), etag: b.e, modified: b.m, md5: null } };
  }

  /** Download one file into the cache (once), returns its local path. */
  async fetch(p, a, container, name, ix) {
    const folder = this.folder(p, a.name, container);
    const b = ix.blobs[name];
    const fp = this.filePath(folder, name);
    if (b.l === b.e && exists(fp)) return fp;
    const key = `file|${fp}`;
    if (this.pending.has(key)) return this.pending.get(key);
    const job = (async () => {
      const f = await this.cloud.blobOpen(p, a.id, container, name);
      await fsp.mkdir(path.dirname(fp), { recursive: true });
      const tmp = `${fp}.${crypto.randomBytes(4).toString('hex')}.part`;
      try {
        await pipeline(f.stream, fs.createWriteStream(tmp));
        await fsp.rename(tmp, fp);
      } catch (e) { await fsp.rm(tmp, { force: true }); throw e; }
      // the file may have changed since the last listing: what we downloaded is the newest
      if (f.etag) b.e = tag(f.etag);
      b.s = fs.statSync(fp).size;
      if (f.modified) b.m = f.modified;
      b.l = b.e;
      this.touch(folder, ix);
      return fp;
    })().finally(() => this.pending.delete(key));
    this.pending.set(key, job);
    return job;
  }

  /** Same shape as the live open(): headers, plus a stream from the local copy. */
  async open(p, a, container, name, { head = false } = {}) {
    const s = await this.stat(p, a, container, name);
    const out = { ...s.meta, cache: s.cached ? 'hit' : 'miss', refreshed: s.ix.refreshed, stream: null };
    if (head) return out;
    const fp = await this.fetch(p, a, container, name, s.ix);
    return { ...out, size: fs.statSync(fp).size, etag: s.b.e, stream: fs.createReadStream(fp) };
  }

  /** Local path of one file (downloaded into the cache when needed). */
  async file(p, a, container, name) {
    const s = await this.stat(p, a, container, name);
    return { path: await this.fetch(p, a, container, name, s.ix), meta: s.meta, cached: s.cached };
  }

  /** Copy files (a name, or a folder ending in "/", or "" for everything) out of the cache into destDir. */
  async download(p, a, container, names, destDir, prefix = '') {
    const ix = await this.index(p, a, container);
    const all = new Set();
    for (const n of names) {
      if (n === '' || n.endsWith('/')) { for (const k of Object.keys(ix.blobs)) if (k.startsWith(n) && !isMarker(k)) all.add(k); }
      else { await this.stat(p, a, container, n); all.add(n); }
    }
    const written = [];
    fs.mkdirSync(destDir, { recursive: true });
    for (const n of all) {
      const rel = n.startsWith(prefix) ? n.slice(prefix.length) : n;
      const dest = path.join(destDir, ...rel.split('/'));
      if (!path.resolve(dest).startsWith(path.resolve(destDir) + path.sep)) continue; // no "../" escapes
      const fp = await this.fetch(p, a, container, n, ix);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(fp, dest);
      written.push(dest);
    }
    return written;
  }

  // ---------------- housekeeping ----------------
  /** Every cached container: how many files, how many on disk, when it was listed. */
  async status() {
    const out = [];
    const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };
    for (const pid of dirs(this.dir)) {
      for (const acc of dirs(path.join(this.dir, pid))) {
        for (const c of dirs(path.join(this.dir, pid, acc))) {
          const ix = await this.load(path.join(this.dir, pid, acc, c));
          if (!ix) continue;
          let files = 0, onDisk = 0, bytes = 0;
          for (const b of Object.values(ix.blobs)) { files++; if (b.l) { onDisk++; bytes += b.s || 0; } }
          out.push({ profile: pid, account: ix.account || acc, container: ix.container || c, files, downloaded: onDisk, downloaded_bytes: bytes, refreshed: iso(ix.refreshed), needs_refresh: !!ix.dirty || undefined });
        }
      }
    }
    return out;
  }

  async clear() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.mem.clear();
    this.accounts = null;
    await fsp.rm(this.dir, { recursive: true, force: true });
  }
}

module.exports = { BlobCache, NotCached };
