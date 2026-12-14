import './styles/app.css';
import { h, icon, clear, $ } from './ui/h.js';
import { toast, closeMenus } from './ui/overlay.js';
import { renderSidebar } from './views/sidebar.js';
import { renderList } from './views/list.js';
import { renderOverview } from './views/overview.js';
import { renderDetail } from './views/detail.js';
import { openProfiles } from './dialogs/profiles.js';
import { openPalette } from './dialogs/palette.js';
import { openMcp } from './dialogs/mcp.js';
import { renderGuide, openGuide } from './views/guide.js';
import { catOf, portalUrl } from './lib/catalog.js';

const api = window.halcyon;

/** App state. Views read it and call the actions below; nothing else mutates it. */
export const S = {
  app: null,
  profiles: [],
  profileId: null,
  who: {}, // profileId → whoami
  subscriptions: [],
  subId: null,
  resources: [],
  groups: [],
  loading: false,
  error: null,
  nav: 'overview', // overview | all | guide | cat:<key> | rg:<name>
  selected: null, // resource id
  filter: '',
  sidebar: true,
};

const el = {};

export const profile = () => S.profiles.find((p) => p.id === S.profileId);
export const sub = () => S.subscriptions.find((s) => s.id === S.subId);
export const tenantId = () => sub()?.tenantId || S.who[S.profileId]?.tenantId;

export function visibleResources() {
  let list = S.resources;
  if (S.nav.startsWith('cat:')) list = list.filter((r) => catOf(r.type) === S.nav.slice(4));
  else if (S.nav.startsWith('rg:')) list = list.filter((r) => r.group.toLowerCase() === S.nav.slice(3).toLowerCase());
  const q = S.filter.trim().toLowerCase();
  if (q) list = list.filter((r) => [r.name, r.type, r.group, r.location, r.kind, r.sku, ...Object.entries(r.tags || {}).flat()].some((x) => x && String(x).toLowerCase().includes(q)));
  return list;
}

// ---------------- actions ----------------
export const actions = {
  async selectProfile(id) {
    S.profileId = id;
    S.subscriptions = []; S.subId = null; S.resources = []; S.groups = []; S.selected = null; S.error = null;
    await api.state.select({ profileId: id });
    render();
    await loadProfile();
  },
  async selectSub(id) {
    S.subId = id;
    S.selected = null;
    await api.state.select({ subscriptionId: id });
    await loadResources();
  },
  nav(n) {
    S.nav = n;
    if (n === 'overview' || n === 'guide') S.selected = null;
    else if (S.selected && !visibleResources().some((r) => r.id === S.selected)) S.selected = null;
    render();
  },
  open(id, { nav } = {}) {
    const r = S.resources.find((x) => x.id === id);
    if (nav) S.nav = nav;
    if (S.nav === 'overview' || !visibleResources().some((x) => x.id === id)) { S.filter = ''; S.nav = r ? 'cat:' + catOf(r.type) : 'all'; }
    S.selected = id;
    api.state.recent(id).then((rec) => { S.app.recent = rec; });
    render();
  },
  close() { S.selected = null; render(); },
  setFilter(q) { S.filter = q; renderListOnly(); },
  refresh: () => loadResources(true),
  async login(id = S.profileId) {
    toast('Opening the Microsoft sign-in page in your browser…', 'info', 5000);
    try {
      S.who[id] = await api.profile.login(id);
      if (id === S.profileId) await loadProfile();
      else render();
      toast('Signed in as ' + (S.who[id].user || 'your account'), 'ok');
    } catch (e) { toast(e.message, 'error', 6000); }
  },
  async logout(id = S.profileId) {
    await api.profile.logout(id);
    S.who[id] = { signedIn: false };
    if (id === S.profileId) { S.subscriptions = []; S.resources = []; S.subId = null; S.selected = null; }
    render();
  },
  profiles: () => openProfiles(),
  toggleSidebar() { S.sidebar = !S.sidebar; document.body.classList.toggle('no-sidebar', !S.sidebar); },
  portal() {
    const id = S.selected || (S.subId ? `/subscriptions/${S.subId}` : null);
    if (id) api.shell.open(S.selected ? portalUrl(S.selected, tenantId()) : `https://portal.azure.com/#@${tenantId() || ''}/resource${id}/overview`);
    else api.shell.open('https://portal.azure.com');
  },
};

// ---------------- loading ----------------
async function loadProfile() {
  const p = profile();
  if (!p) { render(); return; }
  S.loading = true; S.error = null; render();
  S.who[p.id] = await api.profile.whoami(p.id);
  if (!S.who[p.id].signedIn) { S.loading = false; render(); return; }
  try {
    S.subscriptions = await api.arm.subscriptions(p.id);
  } catch (e) {
    S.error = e.message; S.loading = false; render(); return;
  }
  const saved = S.app.subs?.[p.id];
  S.subId = S.subscriptions.find((s) => s.id === saved)?.id || S.subscriptions.find((s) => s.id === S.who[p.id].subscriptionId)?.id || S.subscriptions[0]?.id || null;
  await loadResources();
}

let loadSeq = 0;
async function loadResources(manual = false) {
  const seq = ++loadSeq;
  if (!S.subId) { S.loading = false; render(); return; }
  S.loading = true; S.error = null; render();
  try {
    const [res, groups] = await Promise.all([api.arm.resources(S.profileId, S.subId), api.arm.groups(S.profileId, S.subId)]);
    if (seq !== loadSeq) return;
    S.resources = res; S.groups = groups; S.version = (S.version || 0) + 1;
    if (S.selected && !res.some((r) => r.id === S.selected)) S.selected = null;
    if (manual) toast(`${res.length} resources`, 'ok', 1400);
  } catch (e) {
    if (seq !== loadSeq) return;
    S.error = e.message; S.resources = []; S.groups = [];
  }
  S.loading = false;
  render();
}

// ---------------- render ----------------
function layout() {
  document.body.append(
    h('div', { class: 'app' },
      el.side = h('aside', { class: 'sidebar' }),
      el.main = h('main', { class: 'content' })),
  );
}

let lastDetailKey = null;
export function render(force = false) {
  renderSidebar(el.side, S, actions);
  const key = `${S.nav}|${S.selected}|${S.subId}|${S.profileId}|${S.version || 0}`;
  if (S.nav === 'guide') {
    if (force || key !== lastDetailKey || !el.main.querySelector('.guide')) clear(el.main).append(renderGuide(actions));
    lastDetailKey = key;
    return;
  }
  const signedOut = profile() && S.who[S.profileId] && !S.who[S.profileId].signedIn;
  if (!profile() || signedOut || (S.error && !S.resources.length)) {
    lastDetailKey = null;
    clear(el.main).append(renderEmpty(signedOut));
    return;
  }
  if (S.nav === 'overview') {
    if (key !== lastDetailKey || !el.main.querySelector('.overview')) clear(el.main).append(renderOverview(S, actions));
    lastDetailKey = key;
    return;
  }
  if (!el.main.querySelector('.split')) {
    clear(el.main).append(h('div', { class: 'split' }, el.list = h('section', { class: 'list-pane' }), el.detail = h('section', { class: 'detail-pane' })));
    lastDetailKey = null;
  }
  renderListOnly();
  if (key !== lastDetailKey) {
    lastDetailKey = key;
    clear(el.detail).append(renderDetail(S, actions));
  }
}

function renderListOnly() { if (el.list?.isConnected) renderList(el.list, S, actions); }

function renderEmpty(signedOut) {
  const p = profile();
  if (!S.app.azPath) {
    return h('div', { class: 'empty big' }, h('div', { class: 'empty-art' }, icon('terminal')), h('h2', {}, 'Azure CLI is not installed'),
      h('p', {}, 'Halcyon signs in through the Azure CLI, so it never sees your password.'),
      h('pre', { class: 'cmd' }, 'brew install azure-cli'),
      h('p', { class: 'muted sm' }, 'Installed with pip or in a venv? Halcyon finds it when `az` works in Terminal.'),
      h('button', { class: 'btn', onclick: () => location.reload() }, icon('refresh'), 'Check again'));
  }
  if (!p) {
    return h('div', { class: 'empty big' }, h('div', { class: 'empty-art' }, icon('users')), h('h2', {}, 'Add a profile'),
      h('p', {}, 'A profile is one Azure CLI sign-in. Keep work and personal accounts apart by giving each its own folder.'),
      h('button', { class: 'btn primary', onclick: () => openProfiles() }, icon('plus'), 'Add Profile'));
  }
  if (signedOut) {
    return h('div', { class: 'empty big' }, h('div', { class: 'empty-art' }, icon('login')), h('h2', {}, `Sign in to “${p.name}”`),
      h('p', {}, 'Your browser opens the Microsoft sign-in page. Halcyon then uses the Azure CLI token stored in ', h('code', {}, p.configDir), '.'),
      h('button', { class: 'btn primary', onclick: () => actions.login() }, icon('login'), 'Sign in with Browser'),
      h('button', { class: 'link', onclick: () => openProfiles() }, 'Manage profiles…'));
  }
  return h('div', { class: 'empty big' }, h('div', { class: 'empty-art warn' }, icon('warning')), h('h2', {}, 'Could not load Azure'),
    h('p', { class: 'err-box' }, S.error),
    h('div', { class: 'row gap' }, h('button', { class: 'btn primary', onclick: () => loadResources() }, icon('refresh'), 'Try Again'), h('button', { class: 'btn', onclick: () => actions.login() }, icon('login'), 'Sign in Again')));
}

// ---------------- menu & keys ----------------
api.on.menu((cmd, arg) => command(cmd, arg));
function command(cmd, arg) {
  closeMenus();
  if (cmd === 'profiles') openProfiles();
  else if (cmd === 'find') openPalette(S, actions);
  else if (cmd === 'filter') { if (S.nav === 'overview') actions.nav('all'); setTimeout(() => $('.list-search input')?.focus(), 30); }
  else if (cmd === 'nav') actions.nav(arg);
  else if (cmd === 'refresh') { document.dispatchEvent(new CustomEvent('halcyon:refresh')); actions.refresh(); }
  else if (cmd === 'portal') actions.portal();
  else if (cmd === 'toggle-sidebar') actions.toggleSidebar();
  else if (cmd === 'close') { if (document.querySelector('.modal-back')) return; if (S.selected) actions.close(); }
  else if (cmd === 'upload') document.dispatchEvent(new CustomEvent('halcyon:upload'));
  else if (cmd === 'mkdir') document.dispatchEvent(new CustomEvent('halcyon:mkdir'));
  else if (cmd === 'mcp') openMcp();
  else if (cmd === 'guide') openGuide();
}
api.on.mcpError((msg) => toast(msg, 'error', 7000));

// Don't let a file dropped outside a drop zone navigate the window away.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

async function boot() {
  S.app = await api.app.state();
  S.profiles = S.app.profiles;
  S.profileId = S.app.profileId;
  if (S.app.mock) document.body.classList.add('mock');
  const theme = S.app.settings.theme;
  if (theme && theme !== 'system') document.documentElement.dataset.theme = theme;
  layout();
  render();
  document.body.classList.add('ready');
  await loadProfile();
}
window.__halcyon = { S, actions, render, command };
boot();
