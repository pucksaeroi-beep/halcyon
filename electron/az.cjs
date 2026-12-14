'use strict';
// Azure CLI bridge. Every profile is one AZURE_CONFIG_DIR, so a work login and a personal login never mix.
// Halcyon never sees a password: `az login` opens the browser, and we only ask the CLI for short-lived tokens.
const { execFile, execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const AZ_CANDIDATES = ['/opt/homebrew/bin/az', '/usr/local/bin/az', '/usr/bin/az'];
// pip / pipx / venv installs in the home folder (e.g. python3 -m venv ~/azure-cli-venv && pip install azure-cli)
const HOME_CANDIDATES = ['.local/bin/az', 'azure-cli-venv/bin/az', '.azure-cli-venv/bin/az', 'azure-cli/bin/az', '.venv/bin/az', 'venv/bin/az'];

const isExe = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };

/** Ask the user's login shell where az is, so anything their .zshrc / .zprofile puts on PATH works too. */
function shellLookup(env = process.env) {
  const shell = env.SHELL && path.isAbsolute(env.SHELL) ? env.SHELL : '/bin/zsh';
  try {
    const out = execFileSync(shell, ['-ilc', 'command -v az'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('/')).pop() || null;
  } catch { return null; }
}

/**
 * Finder-launched apps get a tiny PATH, so look in the usual places first:
 * $HALCYON_AZ, Homebrew, pip/pipx/venv folders in home, this process's PATH, and finally the login shell's PATH.
 */
function findAz({ env = process.env, home = os.homedir(), lookup = shellLookup, candidates = AZ_CANDIDATES } = {}) {
  if (env.HALCYON_AZ && isExe(env.HALCYON_AZ)) return env.HALCYON_AZ;
  for (const p of candidates) if (isExe(p)) return p;
  for (const rel of HOME_CANDIDATES) { const p = path.join(home, rel); if (isExe(p)) return p; }
  for (const dir of (env.PATH || '').split(':')) {
    const p = dir && path.join(dir, 'az');
    if (p && isExe(p)) return p;
  }
  const p = lookup(env);
  return p && isExe(p) ? p : null;
}

const expandHome = (p) => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

/** Profiles to offer on first run: the default ~/.azure plus every ~/.azure-<name> that holds a login. */
function discoverProfiles(home = os.homedir()) {
  const out = [{ id: 'default', name: 'Default', configDir: '~/.azure' }];
  let names = [];
  try { names = fs.readdirSync(home); } catch { /* ignore */ }
  for (const n of names.sort()) {
    const m = /^\.azure-([\w.-]+)$/.exec(n);
    if (!m) continue;
    const dir = path.join(home, n);
    if (!fs.existsSync(path.join(dir, 'azureProfile.json')) && !fs.existsSync(path.join(dir, 'msal_token_cache.json'))) continue;
    out.push({ id: m[1].toLowerCase(), name: m[1][0].toUpperCase() + m[1].slice(1), configDir: '~/' + n });
  }
  return out;
}

class AzCli {
  constructor({ bin = findAz(), net = null } = {}) {
    this.bin = bin;
    this.net = net;
    this.tokens = new Map(); // `${dir}|${resource}|${tenant}` → { token, exp }
    this.pending = new Map();
  }

  async env(profile) {
    const base = this.net ? await this.net.env(profile) : process.env;
    const env = { ...base, AZURE_CONFIG_DIR: expandHome(profile.configDir), AZURE_CORE_ONLY_SHOW_ERRORS: '1', AZURE_CORE_NO_COLOR: '1', AZURE_CORE_COLLECT_TELEMETRY: '0' };
    env.PATH = ['/opt/homebrew/bin', '/usr/local/bin', env.PATH].filter(Boolean).join(':');
    return env;
  }

  async run(profile, args, { timeout = 60000 } = {}) {
    if (!this.bin) throw new Error('Azure CLI (az) is not installed. Install it with: brew install azure-cli');
    const env = await this.env(profile);
    return new Promise((resolve, reject) => {
      execFile(this.bin, [...args, '-o', 'json'], { env, timeout, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message).trim().split('\n').filter((l) => !/^WARNING/.test(l)).join('\n');
          const e = new Error(cleanAzError(msg) || 'az failed');
          e.signedOut = /az login|AADSTS|expired|refresh token|Please run 'az login'|not logged in/i.test(msg);
          return reject(e);
        }
        const out = String(stdout).trim();
        try { resolve(out ? JSON.parse(out) : null); } catch { resolve(out); }
      });
    });
  }

  async whoami(profile) {
    try {
      const a = await this.run(profile, ['account', 'show'], { timeout: 20000 });
      return { signedIn: true, user: a.user?.name, userType: a.user?.type, tenantId: a.tenantId, subscriptionId: a.id };
    } catch (e) {
      return { signedIn: false, error: e.message };
    }
  }

  async subscriptions(profile) {
    const list = await this.run(profile, ['account', 'list', '--all']);
    return (list || []).map((s) => ({ id: s.id, name: s.name, tenantId: s.tenantId, state: s.state, isDefault: s.isDefault, user: s.user?.name }));
  }

  /** Opens the browser sign-in. Resolves when the CLI has finished. */
  async login(profile, { tenant } = {}) {
    if (!this.bin) throw new Error('Azure CLI (az) is not installed. Install it with: brew install azure-cli');
    const args = ['login', '--allow-no-subscriptions', '-o', 'none'];
    if (tenant) args.push('--tenant', tenant);
    fs.mkdirSync(expandHome(profile.configDir), { recursive: true });
    const env = await this.env(profile);
    return new Promise((resolve, reject) => {
      const p = spawn(this.bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let err = '';
      p.stderr.on('data', (d) => { err += d; });
      const timer = setTimeout(() => { p.kill(); reject(new Error('Sign-in timed out after 5 minutes.')); }, 5 * 60 * 1000);
      p.on('close', (code) => {
        clearTimeout(timer);
        this.forget(profile);
        code === 0 ? resolve(true) : reject(new Error(cleanAzError(err) || 'Sign-in was cancelled.'));
      });
    });
  }

  async logout(profile) {
    this.forget(profile);
    await this.run(profile, ['logout']).catch(() => {});
    return true;
  }

  forget(profile) {
    const dir = expandHome(profile.configDir);
    for (const k of [...this.tokens.keys()]) if (k.startsWith(dir + '|')) this.tokens.delete(k);
  }

  /** Bearer token for a resource (ARM, storage, vault, Log Analytics…), cached until 5 minutes before expiry. */
  async token(profile, resource = 'https://management.azure.com/', tenant) {
    const key = `${expandHome(profile.configDir)}|${resource}|${tenant || ''}`;
    const hit = this.tokens.get(key);
    if (hit && hit.exp - Date.now() > 5 * 60 * 1000) return hit.token;
    if (this.pending.has(key)) return this.pending.get(key);
    const args = ['account', 'get-access-token', '--resource', resource];
    if (tenant) args.push('--tenant', tenant);
    const p = this.run(profile, args, { timeout: 30000 }).then((t) => {
      const exp = t.expires_on ? t.expires_on * 1000 : Date.parse(t.expiresOn) || Date.now() + 30 * 60 * 1000;
      this.tokens.set(key, { token: t.accessToken, exp });
      return t.accessToken;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, p);
    return p;
  }
}

function cleanAzError(s) {
  return String(s || '')
    .replace(/^ERROR:\s*/gm, '')
    .split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join(' ')
    .slice(0, 600);
}

module.exports = { AzCli, findAz, shellLookup, discoverProfiles, expandHome, cleanAzError };
