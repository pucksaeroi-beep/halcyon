import { h, icon, clear } from '../ui/h.js';
import { contextMenu } from '../ui/overlay.js';
import { CATEGORIES, catOf } from '../lib/catalog.js';

const api = window.halcyon;
const initials = (s = '') => s.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const COLORS = ['#2f7cf6', '#8b5cf6', '#ec4899', '#f97316', '#10b981', '#0ea5e9', '#eab308'];
export const profileColor = (p, i = 0) => p?.color || COLORS[(i + (p?.id || '').length) % COLORS.length];

export function renderSidebar(root, S, A) {
  const p = S.profiles.find((x) => x.id === S.profileId);
  const who = S.who[S.profileId];
  const sub = S.subscriptions.find((s) => s.id === S.subId);
  const counts = {};
  for (const r of S.resources) counts[catOf(r.type)] = (counts[catOf(r.type)] || 0) + 1;
  const rgCounts = {};
  for (const r of S.resources) rgCounts[r.group.toLowerCase()] = (rgCounts[r.group.toLowerCase()] || 0) + 1;

  const item = (key, ic, label, count, tint) => h('button', {
    class: 'nav-item' + (S.nav === key ? ' on' : ''), onclick: () => A.nav(key), title: label,
  }, h('span', { class: 'nav-ic', style: tint ? { '--tint': tint } : null }, icon(ic)), h('span', { class: 'nav-label ell' }, label), count != null ? h('span', { class: 'nav-count' }, count) : null);

  const profileBtn = h('button', {
    class: 'profile-btn',
    onclick: (e) => contextMenu({ anchor: e.currentTarget }, [
      { header: 'Profiles' },
      ...S.profiles.map((x) => ({ label: x.name, checked: x.id === S.profileId, onClick: () => x.id !== S.profileId && A.selectProfile(x.id) })),
      '-',
      who?.signedIn ? { label: 'Sign in Again…', icon: 'login', onClick: () => A.login() } : { label: 'Sign in with Browser…', icon: 'login', onClick: () => A.login() },
      who?.signedIn ? { label: 'Sign Out', icon: 'logout', onClick: () => A.logout() } : null,
      { label: 'Manage Profiles…', icon: 'users', kbd: '⌘,', onClick: () => A.profiles() },
    ]),
  },
  h('span', { class: 'avatar', style: { background: profileColor(p, S.profiles.indexOf(p)) } }, initials(who?.user || p?.name)),
  h('span', { class: 'profile-text' },
    h('span', { class: 'profile-name ell' }, p?.name || 'No profile'),
    h('span', { class: 'profile-user ell' }, who?.signedIn ? who.user : who ? 'Signed out' : 'Checking…')),
  icon('chevronUpDown', 'muted'));

  const subBtn = h('button', {
    class: 'sub-btn', disabled: !S.subscriptions.length,
    onclick: (e) => contextMenu({ anchor: e.currentTarget }, [
      { header: 'Subscriptions' },
      ...S.subscriptions.map((s) => ({ label: s.name, checked: s.id === S.subId, onClick: () => s.id !== S.subId && A.selectSub(s.id) })),
    ]),
    title: sub ? `${sub.name}\n${sub.id}` : '',
  }, icon('key', 'muted'), h('span', { class: 'ell grow' }, sub?.name || (S.loading ? 'Loading…' : 'No subscription')), S.subscriptions.length > 1 ? icon('chevronUpDown', 'muted') : null);

  const cats = CATEGORIES.filter((c) => counts[c.key]);
  const groups = S.groups.filter((g) => rgCounts[g.name.toLowerCase()] || S.groups.length < 12);

  clear(root).append(
    h('div', { class: 'sb-top drag' }),
    h('div', { class: 'sb-account' }, profileBtn, subBtn),
    h('nav', { class: 'sb-scroll' },
      item('overview', 'home', 'Overview'),
      item('all', 'grid', 'All resources', S.resources.length || null),
      cats.length ? h('div', { class: 'sb-head' }, 'Services') : null,
      cats.map((c) => item('cat:' + c.key, c.icon, c.label, counts[c.key], c.tint)),
      groups.length ? h('div', { class: 'sb-head' }, 'Resource groups') : null,
      groups.map((g) => item('rg:' + g.name, 'folder', g.name, rgCounts[g.name.toLowerCase()] || 0)),
      h('div', { class: 'sb-head' }, 'Help'),
      item('guide', 'info', 'Guide'),
      h('button', { class: 'nav-item', onclick: () => window.__halcyon.command('mcp'), title: 'AI access (MCP) — ⇧⌘M' }, h('span', { class: 'nav-ic', style: { '--tint': '#a855f7' } }, icon('brain')), h('span', { class: 'nav-label ell' }, 'AI access (MCP)'))),
    h('div', { class: 'sb-foot' },
      S.loading ? h('span', { class: 'spin' }) : h('span', { class: 'dot' + (S.error ? ' err' : who?.signedIn ? ' on' : '') }),
      h('span', { class: 'sm muted ell grow' }, S.loading ? 'Loading…' : S.error ? 'Error' : who?.signedIn ? `${S.resources.length} resources` : 'Not signed in'),
      S.app?.mock ? h('span', { class: 'tag demo', title: 'HALCYON_MOCK=1 — fake data' }, 'Demo') : null,
      h('button', { class: 'icon-btn', title: 'Theme', onclick: (e) => themeMenu(e, S) }, icon(themeIcon(S))),
      h('button', { class: 'icon-btn', title: 'Refresh (⌘R)', onclick: () => A.refresh() }, icon('refresh'))),
  );
}

const themeIcon = (S) => ({ light: 'sun', dark: 'moon' })[S.app?.settings?.theme] || 'monitor';
function themeMenu(e, S) {
  const set = async (t) => {
    S.app.settings = await api.settings.set({ theme: t });
    if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    window.__halcyon.render();
  };
  const cur = S.app.settings.theme || 'system';
  contextMenu({ anchor: e.currentTarget }, [
    { header: 'Appearance' },
    { label: 'Match System', checked: cur === 'system', onClick: () => set('system') },
    { label: 'Light', checked: cur === 'light', onClick: () => set('light') },
    { label: 'Dark', checked: cur === 'dark', onClick: () => set('dark') },
  ]);
}
