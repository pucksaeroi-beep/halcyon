import { h, icon, clear } from '../ui/h.js';
import { contextMenu } from '../ui/overlay.js';
import { typeInfo, catInfo, catOf, CATEGORIES, portalUrl, regionName } from '../lib/catalog.js';
import { visibleResources, tenantId } from '../main.js';
import { copyText } from '../ui/h.js';

const api = window.halcyon;

export function navTitle(S) {
  if (S.nav === 'all') return 'All resources';
  if (S.nav.startsWith('cat:')) return catInfo(S.nav.slice(4)).label;
  if (S.nav.startsWith('rg:')) return S.nav.slice(3);
  return 'Overview';
}

export function resourceIcon(type, size = '') {
  const t = typeInfo(type);
  return h('span', { class: 'rtile ' + size, style: { '--tint': catInfo(t.cat).tint } }, icon(t.icon));
}

let keyHandler = null;

export function renderList(root, S, A) {
  const list = visibleResources();
  const groupBy = S.app.settings.groupBy || 'type';
  const keepFocus = document.activeElement?.classList.contains('list-filter');
  const caret = keepFocus ? document.activeElement.selectionStart : null;

  const groups = new Map();
  for (const r of list) {
    let k;
    if (groupBy === 'type') k = S.nav.startsWith('cat:') ? typeInfo(r.type).label : catInfo(catOf(r.type)).label;
    else if (groupBy === 'group') k = r.group;
    else k = '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const order = groupBy === 'type' && !S.nav.startsWith('cat:') ? CATEGORIES.map((c) => c.label) : [...groups.keys()].sort((a, b) => a.localeCompare(b));
  const keys = [...groups.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b) || a.localeCompare(b));

  const setGroup = async (g) => { S.app.settings = await api.settings.set({ groupBy: g }); renderList(root, S, A); };
  const search = h('input', { class: 'input list-filter', placeholder: 'Filter by name, type, tag…', value: S.filter, oninput: (e) => A.setFilter(e.target.value) });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (S.filter) A.setFilter(''); search.value = ''; search.blur(); }
    if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); search.blur(); if (list[0] && !S.selected) A.open(list[0].id); }
  });

  const rows = [];
  const body = h('div', { class: 'list-body', tabindex: '0' });
  for (const k of keys) {
    if (k) body.append(h('div', { class: 'list-group' }, h('span', {}, k), h('span', { class: 'muted' }, groups.get(k).length)));
    for (const r of groups.get(k)) {
      const t = typeInfo(r.type);
      const row = h('div', {
        class: 'list-row' + (S.selected === r.id ? ' on' : ''), dataset: { id: r.id },
        onclick: () => A.open(r.id, { nav: S.nav }),
        oncontextmenu: (e) => contextMenu(e, [
          { label: 'Open in Azure Portal', icon: 'external', onClick: () => api.shell.open(portalUrl(r.id, tenantId())) },
          { label: 'Copy Name', icon: 'copy', onClick: () => copyText(r.name, 'Name copied') },
          { label: 'Copy Resource ID', icon: 'copy', onClick: () => copyText(r.id, 'Resource ID copied') },
          '-',
          { label: 'Show Resource Group', icon: 'folder', onClick: () => A.nav('rg:' + r.group) },
        ]),
        title: `${r.name}\n${t.label}${r.kind ? ' · ' + r.kind : ''}\n${r.group} · ${regionName(r.location)}`,
      }, resourceIcon(r.type),
      h('div', { class: 'list-text' },
        h('div', { class: 'list-name ell' }, r.name),
        h('div', { class: 'list-sub ell' }, groupBy === 'group' ? t.label : `${t.label} · ${r.group}`)),
      r.sku ? h('span', { class: 'list-sku ell' }, r.sku) : null);
      rows.push(row);
      body.append(row);
    }
  }
  if (!list.length) {
    body.append(h('div', { class: 'empty' }, S.loading ? h('span', { class: 'spin' }) : icon('search'), h('p', {}, S.loading ? 'Loading resources…' : S.filter ? `Nothing matches “${S.filter}”` : 'No resources here yet.')));
  }

  clear(root).append(
    h('div', { class: 'pane-head drag' },
      h('div', { class: 'pane-title' }, h('span', { class: 'ell' }, navTitle(S)), h('span', { class: 'count' }, list.length)),
      h('div', { class: 'seg sm', title: 'Group by' },
        ...[['type', 'Type'], ['group', 'Group'], ['none', 'None']].map(([k, l]) => h('button', { class: groupBy === k ? 'on' : '', onclick: () => setGroup(k) }, l)))),
    h('div', { class: 'list-search' }, icon('search', 'muted'), search),
    body,
  );
  if (keepFocus) { search.focus(); search.setSelectionRange(caret, caret); }
  root.querySelector('.list-row.on')?.scrollIntoView({ block: 'nearest' });

  // ↑/↓ moves the selection when the list (not an input) has focus
  if (keyHandler) document.removeEventListener('keydown', keyHandler);
  keyHandler = (e) => {
    if (!root.isConnected || document.querySelector('.modal-back, .menu') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (!root.contains(document.activeElement) && document.activeElement !== document.body) return;
    e.preventDefault();
    const ids = list.map((r) => r.id);
    let i = ids.indexOf(S.selected);
    i = e.key === 'ArrowDown' ? Math.min(ids.length - 1, i + 1) : Math.max(0, i - 1);
    if (ids[i]) A.open(ids[i], { nav: S.nav });
  };
  document.addEventListener('keydown', keyHandler);
}
