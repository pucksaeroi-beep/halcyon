'use strict';
// Settings live in one JSON file in the app's userData folder. No secrets are stored here:
// sign-ins stay in each profile's Azure CLI folder.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalize: normalizeProxy, parseProxy } = require('./proxy.cjs');

const DEFAULTS = {
  profiles: [],
  profileId: null,
  subs: {}, // profileId → subscriptionId
  settings: { theme: 'system', groupBy: 'type', sasHours: 24 },
  recent: [], // recently opened resource ids
  // policies: profileId → {access, secrets, confirmWrites} · cache: serve blob lists/files to AI + file API from a local copy
  mcp: { enabled: false, port: 7433, requireToken: true, token: null, policies: {}, cache: { enabled: true, maxAgeHours: 0 } },
  bounds: null,
};

class Store {
  constructor(dir, { seedProfiles = () => [] } = {}) {
    this.file = path.join(dir, 'halcyon.json');
    fs.mkdirSync(dir, { recursive: true });
    let data = {};
    try { data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run */ }
    this.data = { ...structuredClone(DEFAULTS), ...data, settings: { ...DEFAULTS.settings, ...(data.settings || {}) }, mcp: { ...DEFAULTS.mcp, ...(data.mcp || {}) } };
    this.data.mcp.cache = { ...DEFAULTS.mcp.cache, ...(this.data.mcp.cache || {}) };
    if (!this.data.mcp.token) this.data.mcp.token = crypto.randomBytes(24).toString('base64url');
    if (!this.data.profiles.length) this.data.profiles = seedProfiles();
    if (!this.data.profiles.find((p) => p.id === this.data.profileId)) this.data.profileId = this.data.profiles[0]?.id || null;
    this.save();
  }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  profile(id) {
    const p = this.data.profiles.find((x) => x.id === id);
    if (!p) throw new Error('Profile not found');
    return p;
  }

  addProfile({ name, configDir, tenant }) {
    name = String(name || '').trim();
    configDir = String(configDir || '').trim();
    if (!name) throw new Error('Give the profile a name.');
    if (!/^~?\/[\w./ -]+$/.test(configDir)) throw new Error('The folder must be an absolute path such as ~/.azure-personal');
    if (this.data.profiles.some((p) => p.configDir === configDir)) throw new Error('A profile already uses that folder.');
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile';
    while (this.data.profiles.some((p) => p.id === id)) id += '-2';
    const p = { id, name, configDir, ...(tenant ? { tenant: String(tenant).trim() } : {}) };
    this.data.profiles.push(p);
    this.save();
    return p;
  }

  updateProfile(id, patch) {
    const p = this.profile(id);
    for (const k of ['name', 'tenant', 'color']) if (k in patch) p[k] = patch[k] ? String(patch[k]).trim() : undefined;
    if ('proxy' in patch) {
      const proxy = normalizeProxy(patch.proxy);
      if (proxy.mode === 'custom') parseProxy(proxy.url); // throws a readable error for a bad address
      p.proxy = proxy;
    }
    this.save();
    return p;
  }

  removeProfile(id) {
    this.data.profiles = this.data.profiles.filter((p) => p.id !== id);
    delete this.data.subs[id];
    delete this.data.mcp.policies[id];
    if (this.data.profileId === id) this.data.profileId = this.data.profiles[0]?.id || null;
    this.save();
  }

  pushRecent(id) {
    this.data.recent = [id, ...this.data.recent.filter((x) => x !== id)].slice(0, 12);
    this.save();
  }
}

module.exports = { Store, DEFAULTS };
