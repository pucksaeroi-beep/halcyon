'use strict';
// Each profile's network route: macOS proxy settings, no proxy, or a custom proxy. Every Azure call of a
// profile (Azure CLI, REST, Blob SDK) goes through one local bridge on 127.0.0.1 that applies the rule,
// so the three clients always agree.
const { ProxyBridge, normalize, resolveProxy, testProxy } = require('./proxy.cjs');

const PROXY_ENV = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'];

class Network {
  constructor({ systemLookup } = {}) {
    this.lookup = systemLookup; // (url) → Chromium-style answer, e.g. session.resolveProxy
    this.routes = new Map(); // profileId → { cfg, bridge, agent, fetch }
  }

  cfg(profile) { return normalize(profile?.proxy || { mode: 'system' }); }

  route(profile) {
    let r = this.routes.get(profile.id);
    if (!r) {
      r = { cfg: null, bridge: null, agent: null, fetch: null };
      r.bridge = new ProxyBridge((host, port) => resolveProxy(r.cfg, host, port, this.lookup));
      this.routes.set(profile.id, r);
    }
    r.cfg = this.cfg(profile);
    return r;
  }

  /** Local bridge URL for the profile, or null when it connects directly. */
  async bridgeUrl(profile) {
    if (this.cfg(profile).mode === 'none') return null;
    return this.route(profile).bridge.start();
  }

  /** Environment for the Azure CLI: point it at the bridge, or force it direct. */
  async env(profile, base = process.env) {
    const env = { ...base };
    for (const k of PROXY_ENV) delete env[k];
    const url = await this.bridgeUrl(profile);
    if (url) { env.HTTPS_PROXY = url; env.HTTP_PROXY = url; env.NO_PROXY = ''; } else env.NO_PROXY = '*'; // '*' also stops Python reading the macOS proxy
    return env;
  }

  /** Options for the Azure Storage SDK clients. */
  async sdkOptions(profile) {
    const url = await this.bridgeUrl(profile);
    if (!url) return {};
    const u = new URL(url);
    return { proxyOptions: { host: `http://${u.hostname}`, port: +u.port } };
  }

  /** fetch() that takes the profile's route. Errors from the proxy keep their own message. */
  async fetch(profile) {
    const url = await this.bridgeUrl(profile);
    if (!url) return globalThis.fetch;
    const r = this.route(profile);
    if (!r.fetch) {
      const { ProxyAgent, fetch } = require('undici');
      r.agent = new ProxyAgent({ uri: url, proxyTunnel: true });
      r.fetch = async (u, opts = {}) => {
        const t0 = Date.now();
        try { return await fetch(u, { ...opts, dispatcher: r.agent }); } catch (e) {
          const le = r.bridge.lastError;
          if (le && le.at >= t0 - 50) { const err = new Error(le.message); err.proxy = true; throw err; }
          throw e;
        }
      };
    }
    return r.fetch;
  }

  /** Forget the route after the profile's proxy setting changes. */
  async reset(profile) {
    const r = this.routes.get(profile.id);
    if (!r) return;
    this.routes.delete(profile.id);
    r.agent?.close().catch(() => {});
    await r.bridge.stop();
  }

  async stopAll() { await Promise.all([...this.routes.values()].map((r) => r.bridge.stop())); this.routes.clear(); }

  /** Try a proxy setting against the hosts Halcyon needs. */
  async test(cfg) {
    const hosts = ['management.azure.com', 'login.microsoftonline.com'];
    const results = [];
    for (const h of hosts) results.push({ host: h, ...(await testProxy(cfg, h, 443, this.lookup)) });
    return results;
  }
}

module.exports = { Network, PROXY_ENV };
