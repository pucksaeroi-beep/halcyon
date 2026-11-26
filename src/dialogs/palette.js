// ⌘K: jump to any resource, category or resource group.
import { h, icon, clear } from '../ui/h.js';
import { modal } from '../ui/overlay.js';
import { typeInfo, CATEGORIES, catOf } from '../lib/catalog.js';
import { resourceIcon } from '../views/list.js';

function score(q, text) {
  text = text.toLowerCase();
  if (!q) return 1;
  const i = text.indexOf(q);
  if (i === 0) return 100 - text.length / 100;
  if (i > 0) return 60 - i / 10;
  let ti = 0; // fuzzy: all chars in order
  for (const ch of q) { ti = text.indexOf(ch, ti); if (ti < 0) return 0; ti++; }
  return 20;
}

export function openPalette(S, A) {
  if (document.querySelector('.palette')) return;
  const input = h('input', { class: 'input pal-input', placeholder: 'Jump to a resource, service or group…' });
  const list = h('div', { class: 'pal-list' });
  let items = [];
  let idx = 0;
  const counts = {};
  for (const r of S.resources) counts[catOf(r.type)] = (counts[catOf(r.type)] || 0) + 1;
  const all = [
    { kind: 'nav', label: 'Overview', sub: 'Costs, budget and services', ic: 'home', go: () => A.nav('overview') },
    ...S.resources.map((r) => ({ kind: 'res', label: r.name, sub: `${typeInfo(r.type).label} · ${r.group}`, r, go: () => A.open(r.id, { nav: 'cat:' + catOf(r.type) }) })),
    ...CATEGORIES.filter((c) => counts[c.key]).map((c) => ({ kind: 'nav', label: c.label, sub: `${counts[c.key]} resources`, ic: c.icon, go: () => A.nav('cat:' + c.key) })),
    ...S.groups.map((g) => ({ kind: 'nav', label: g.name, sub: 'Resource group', ic: 'folder', go: () => A.nav('rg:' + g.name) })),
  ];
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    items = all.map((it) => ({ it, s: Math.max(score(q, it.label), q ? score(q, it.sub) * 0.5 : 0) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).slice(0, 40).map((x) => x.it);
    idx = Math.min(idx, Math.max(0, items.length - 1));
    clear(list).append(items.map((it, i) => h('button', {
      class: 'pal-item' + (i === idx ? ' on' : ''), onmousemove: () => { if (idx !== i) { idx = i; draw(); } }, onclick: () => pick(it),
    }, it.r ? resourceIcon(it.r.type, 'sm') : h('span', { class: 'rtile sm', style: { '--tint': '#64748b' } }, icon(it.ic)),
    h('span', { class: 'ell strong' }, it.label), h('span', { class: 'grow' }), h('span', { class: 'muted sm ell' }, it.sub))));
    if (!items.length) list.append(h('p', { class: 'muted pad' }, 'No matches.'));
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const pick = (it) => { m.close(); it.go(); };
  input.addEventListener('input', () => { idx = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    if (e.key === 'Enter' && items[idx]) pick(items[idx]);
  });
  const m = modal({ title: 'Go to', body: h('div', { class: 'palette' }, h('div', { class: 'pal-search' }, icon('search', 'muted'), input), list), width: 600, cls: 'pal-modal' });
  draw();
  setTimeout(() => input.focus(), 20);
}
