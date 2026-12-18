'use strict';
const { app, BrowserWindow, ipcMain, protocol, net, session, dialog, shell, Menu, nativeTheme, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { Store } = require('./store.cjs');
const { discoverProfiles } = require('./az.cjs');
const { McpServer } = require('./mcp.cjs');
const { BlobCache } = require('./blobcache.cjs');
const { PROXY_ENV } = require('./network.cjs');

// Proxies are set per profile in the app; inherited shell variables would otherwise leak into the Azure SDK.
for (const k of PROXY_ENV) delete process.env[k];

app.setName('Halcyon');
// Test hooks: a throwaway data dir, mock Azure, and a scripted run (screenshots, smoke tests).
if (process.env.HALCYON_USER_DATA) app.setPath('userData', process.env.HALCYON_USER_DATA);
const MOCK = process.env.HALCYON_MOCK === '1';
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const DIST = path.join(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([{ scheme: 'halcyon', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let store;
let cloud;
let win = null;
let mcp = null;
let blobCache = null; // local copy of Blob Storage for AI clients and the file API
const activity = []; // recent MCP calls, newest last

const profileOf = (pid) => store.profile(pid);
const notify = (ch, ...a) => win?.webContents.send(ch, ...a);

function handle(ch, fn) {
  ipcMain.handle(ch, async (_e, ...args) => {
    try { return { ok: true, value: await fn(...args) }; } catch (e) { return { ok: false, error: e?.message || String(e) }; }
  });
}

function registerIpc() {
  handle('app:state', () => ({ ...store.data, mock: MOCK, azPath: cloud.azPath(), version: app.getVersion() }));
  handle('settings:set', (patch) => {
    Object.assign(store.data.settings, patch);
    if ('theme' in patch) nativeTheme.themeSource = patch.theme || 'system';
    store.save();
    return store.data.settings;
  });
  handle('state:select', ({ profileId, subscriptionId }) => {
    if (profileId) { profileOf(profileId); store.data.profileId = profileId; }
    if (subscriptionId && store.data.profileId) store.data.subs[store.data.profileId] = subscriptionId;
    store.save();
    return true;
  });
  handle('state:recent', (id) => { store.pushRecent(id); return store.data.recent; });

  handle('profile:add', (p) => store.addProfile(p));
  handle('profile:update', async (id, patch) => {
    const p = store.updateProfile(id, patch);
    if ('proxy' in patch) { await cloud.proxyChanged(p); cloud.forget(p); }
    return p;
  });
  handle('net:proxyTest', (cfg) => cloud.proxyTest(cfg));
  handle('profile:remove', (id) => { store.removeProfile(id); return store.data.profiles; });
  handle('profile:whoami', (id) => cloud.whoami(profileOf(id)));
  handle('profile:login', async (id) => { await cloud.login(profileOf(id)); cloud.forget(profileOf(id)); return cloud.whoami(profileOf(id)); });
  handle('profile:logout', async (id) => { await cloud.logout(profileOf(id)); return true; });

  handle('arm:subscriptions', (pid) => cloud.subscriptions(profileOf(pid)));
  handle('arm:resources', (pid, sub) => cloud.resources(profileOf(pid), sub));
  handle('arm:groups', (pid, sub) => cloud.groups(profileOf(pid), sub));
  handle('arm:resource', (pid, id) => cloud.resource(profileOf(pid), id));
  handle('arm:cost', (pid, sub) => cloud.cost(profileOf(pid), sub));
  handle('arm:action', (pid, id, action, args) => cloud.action(profileOf(pid), id, action, args));

  handle('blob:containers', (pid, acc) => cloud.blobContainers(profileOf(pid), acc));
  handle('blob:createContainer', async (pid, acc, name) => { const r = await cloud.blobCreateContainer(profileOf(pid), acc, name); blobChanged(pid, acc); return r; });
  handle('blob:deleteContainer', async (pid, acc, name) => { const r = await cloud.blobDeleteContainer(profileOf(pid), acc, name); blobChanged(pid, acc); blobChanged(pid, acc, name); return r; });
  handle('blob:list', (pid, acc, c, prefix) => cloud.blobList(profileOf(pid), acc, c, prefix));
  handle('blob:upload', async (pid, acc, c, prefix, paths) => {
    if (!paths?.length) {
      const r = await dialog.showOpenDialog(win, { title: 'Upload to ' + c, properties: ['openFile', 'openDirectory', 'multiSelections'] });
      if (r.canceled || !r.filePaths.length) return null;
      paths = r.filePaths;
    }
    const r = await cloud.blobUpload(profileOf(pid), acc, c, prefix, paths, (p) => notify('blob:progress', { op: 'upload', ...p }));
    blobChanged(pid, acc, c);
    return r;
  });
  handle('blob:download', async (pid, acc, c, names, prefix, into) => {
    const r = await dialog.showOpenDialog(win, { title: into ? `Download “${into}” to…` : 'Download to…', buttonLabel: 'Download Here', defaultPath: app.getPath('downloads'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return null;
    const dest = into ? path.join(r.filePaths[0], path.basename(into)) : r.filePaths[0];
    const files = await cloud.blobDownload(profileOf(pid), acc, c, names, dest, prefix, (p) => notify('blob:progress', { op: 'download', ...p }));
    return { dir: r.filePaths[0], files };
  });
  handle('blob:mkdir', async (pid, acc, c, key) => { const r = await cloud.blobMkdir(profileOf(pid), acc, c, key); blobChanged(pid, acc, c); return r; });
  handle('blob:delete', async (pid, acc, c, names) => { const r = await cloud.blobDelete(profileOf(pid), acc, c, names); blobChanged(pid, acc, c); return r; });
  handle('blob:sas', (pid, acc, c, name, hours) => cloud.blobSas(profileOf(pid), acc, c, name, hours));
  handle('blob:preview', (pid, acc, c, name) => cloud.blobPreview(profileOf(pid), acc, c, name));

  handle('mcp:state', () => mcpState());
  handle('mcp:activity', () => activity);
  handle('mcp:set', async (patch = {}) => {
    const m = store.data.mcp;
    let restart = false;
    if ('enabled' in patch) { m.enabled = !!patch.enabled; restart = true; }
    if ('port' in patch) { const port = Math.max(1024, Math.min(65535, +patch.port || 7433)); if (port !== m.port) { m.port = port; restart = true; } }
    if ('requireToken' in patch) m.requireToken = !!patch.requireToken;
    if (patch.cache) {
      const c = m.cache;
      if ('enabled' in patch.cache) c.enabled = !!patch.cache.enabled;
      if ('maxAgeHours' in patch.cache) c.maxAgeHours = Math.max(0, Math.min(24 * 30, +patch.cache.maxAgeHours || 0));
    }
    if (patch.regenerateToken) m.token = require('crypto').randomBytes(24).toString('base64url');
    if (patch.policy) {
      const { id, value } = patch.policy;
      profileOf(id);
      const cur = m.policies[id] || {};
      const next = { ...cur };
      if ('access' in value) next.access = ['off', 'read', 'write'].includes(value.access) ? value.access : 'off';
      if ('secrets' in value) next.secrets = !!value.secrets;
      if ('confirmWrites' in value) next.confirmWrites = !!value.confirmWrites;
      m.policies[id] = next;
    }
    store.save();
    if (restart) await startMcp();
    return mcpState();
  });

  handle('cache:status', async () => {
    const list = await blobCache.status();
    const names = Object.fromEntries(store.data.profiles.map((p) => [p.id, p.name]));
    return { ...store.data.mcp.cache, dir: blobCache.dir, containers: list.map((c) => ({ ...c, profile: names[c.profile] || c.profile })) };
  });
  handle('cache:clear', async () => { await blobCache.clear(); return true; });
  handle('cache:reveal', () => { fs.mkdirSync(blobCache.dir, { recursive: true }); shell.openPath(blobCache.dir); });

  handle('shell:open', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  handle('shell:reveal', (p) => shell.showItemInFolder(p));
  handle('file:saveText', async (name, text) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), path.basename(String(name))), filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, String(text), 'utf8');
    return r.filePath;
  });
  handle('clipboard:write', (t) => clipboard.writeText(String(t)));
  handle('net:myip', async (pid) => {
    if (MOCK) return '203.0.113.7';
    const f = pid ? await cloud.fetchFor(profileOf(pid)) : fetch;
    const r = await f('https://api.ipify.org?format=json');
    return (await r.json()).ip;
  });
}

// ---------------- MCP (AI access) ----------------
/** A write from the window: the cached copy of that container (or the container list) must be listed again. */
function blobChanged(pid, accountId, container) {
  try { blobCache?.invalidate(profileOf(pid), String(accountId).split('/').pop().toLowerCase(), container).catch(() => {}); } catch { /* ignore */ }
}

function mcpState() {
  const m = store.data.mcp;
  return { ...m, running: !!mcp?.running, url: `http://127.0.0.1:${m.port}/mcp` };
}
async function startMcp() {
  if (mcp?.running) await mcp.stop();
  mcp = new McpServer({
    config: () => ({ mcp: store.data.mcp, profiles: store.data.profiles }),
    cloud,
    blobCache,
    downloads: () => app.getPath('downloads'),
    activity: (e) => { activity.push(e); if (activity.length > 200) activity.shift(); notify('mcp:activity', e); },
    confirm: async ({ profile, title, detail, danger }) => {
      if (process.env.HALCYON_MCP_AUTO_CONFIRM === '1') return true; // test hook
      const opts = { type: danger ? 'warning' : 'question', buttons: ['Deny', 'Allow'], defaultId: 0, cancelId: 0, title: 'AI access', message: `An AI client wants to change Azure (${profile}): ${title}`, detail: String(detail || '').slice(0, 2500) };
      const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
      return r.response === 1;
    },
  });
  if (store.data.mcp.enabled) {
    try { await mcp.start(); } catch (e) {
      store.data.mcp.enabled = false; store.save();
      notify('mcp:error', e.code === 'EADDRINUSE' ? `Port ${store.data.mcp.port} is in use. Pick another port.` : e.message);
    }
  }
}

// ---------------- window ----------------
function createWindow() {
  const b = store.data.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1440, height: b.height || 900, x: b.x, y: b.y, minWidth: 960, minHeight: 600,
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 16 },
    ...(process.env.HALCYON_SCRIPT ? { backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1c1f' : '#f4f5f7' } : { vibrancy: 'sidebar', visualEffectState: 'followWindow', backgroundColor: '#00000000' }),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  const remember = () => { if (!win.isMinimized() && !win.isFullScreen()) { store.data.bounds = win.getBounds(); store.save(); } };
  win.on('resized', remember);
  win.on('moved', remember);
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    const ok = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('halcyon://app/');
    if (!ok) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); }
  });
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadURL('halcyon://app/index.html');
  if (process.env.HALCYON_SCRIPT) win.webContents.once('did-finish-load', () => runScript(process.env.HALCYON_SCRIPT));
}

async function runScript(file) {
  const steps = JSON.parse(fs.readFileSync(file, 'utf8'));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  win.webContents.on('console-message', (e) => { console.log('[renderer]', e.level, e.message, e.sourceId ? e.sourceId.split('/').pop() + ':' + e.lineNumber : ''); });
  await wait(1200);
  for (const st of steps) {
    try {
      if (st.size) win.setContentSize(st.size[0], st.size[1]);
      if (st.theme) nativeTheme.themeSource = st.theme;
      if (st.main) { const r = await eval(`(async () => { ${st.main} })()`); if (r !== undefined) console.log('[main]', JSON.stringify(r)); }
      if (st.eval) { const r = await win.webContents.executeJavaScript(st.eval, true); if (r !== undefined) console.log('[eval]', JSON.stringify(r)); }
      if (st.key) { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: st.key, modifiers: st.mods || [] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: st.key, modifiers: st.mods || [] }); }
      if (st.type) for (const ch of st.type) win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
      await wait(st.wait ?? 400);
      if (st.shot) fs.writeFileSync(st.shot, (await win.webContents.capturePage()).toPNG());
    } catch (e) { console.log('[step error]', e.message); }
  }
  app.exit(0);
}

function send(cmd, arg) { win?.webContents.send('menu', cmd, arg); }
function buildMenu() {
  const t = [
    { label: 'Halcyon', submenu: [
      { role: 'about' }, { type: 'separator' },
      { label: 'Profiles & Sign-in…', accelerator: 'Cmd+,', click: () => send('profiles') },
      { label: 'AI Access (MCP)…', accelerator: 'Cmd+Shift+M', click: () => send('mcp') },
      { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'File', submenu: [
      { label: 'Upload…', accelerator: 'Cmd+U', click: () => send('upload') },
      { label: 'New Folder…', accelerator: 'Cmd+Shift+N', click: () => send('mkdir') },
      { label: 'Close Panel', accelerator: 'Cmd+W', click: () => send('close') }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' },
      { label: 'Find Resource…', accelerator: 'Cmd+K', click: () => send('find') },
      { label: 'Filter List', accelerator: 'Cmd+F', click: () => send('filter') }] },
    { label: 'View', submenu: [
      { label: 'Overview', accelerator: 'Cmd+1', click: () => send('nav', 'overview') },
      { label: 'All Resources', accelerator: 'Cmd+2', click: () => send('nav', 'all') },
      { label: 'Toggle Sidebar', accelerator: 'Cmd+B', click: () => send('toggle-sidebar') },
      { type: 'separator' },
      { label: 'Refresh', accelerator: 'Cmd+R', click: () => send('refresh') },
      { label: 'Open in Azure Portal', accelerator: 'Cmd+Shift+O', click: () => send('portal') },
      { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
      { label: 'Developer Tools', accelerator: 'Alt+Cmd+I', click: () => win?.webContents.toggleDevTools() }] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [{ label: 'Halcyon Guide', accelerator: 'Cmd+?', click: () => send('guide') }, { type: 'separator' }, { label: 'Halcyon on GitHub', click: () => shell.openExternal('https://github.com/pucksaeroi-beep/halcyon') }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

app.whenReady().then(() => {
  let mock = null;
  if (MOCK) mock = require('./mock.cjs');
  store = new Store(app.getPath('userData'), { seedProfiles: () => (MOCK ? mock.MOCK_PROFILES : discoverProfiles()) });
  cloud = MOCK ? mock.createMockCloud() : require('./cloud.cjs').createCloud({ systemLookup: (u) => session.defaultSession.resolveProxy(u) });
  blobCache = new BlobCache({ dir: path.join(app.getPath('userData'), 'blob-cache'), cloud, maxAge: () => (store.data.mcp.cache?.maxAgeHours || 0) * 3600 * 1000 });
  if (store.data.settings.theme && store.data.settings.theme !== 'system') nativeTheme.themeSource = store.data.settings.theme;
  protocol.handle('halcyon', (req) => {
    const u = new URL(req.url);
    const p = path.normalize(path.join(DIST, decodeURIComponent(u.pathname)));
    if (!p.startsWith(DIST)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(p).toString());
  });
  registerIpc();
  buildMenu();
  createWindow();
  startMcp();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { mcp?.stop(); cloud?.stop?.(); });
