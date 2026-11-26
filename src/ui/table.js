// Simple sortable tables, masked secret fields and the JSON tree.
import { h, icon, clear, copyText } from './h.js';

/**
 * cols: [{ key, label, render?(row) → Node|string, sort?(row) → value, cls?, width? }]
 * opts: { onRow(row, e), onContext(row, e), rowClass(row), empty }
 */
export function dataTable(cols, rows, opts = {}) {
  let sortKey = opts.sortKey || null;
  let dir = 1;
  const tbody = h('tbody');
  const val = (c, r) => (c.sort ? c.sort(r) : r[c.key]);
  const fill = () => {
    let list = rows;
    if (sortKey) {
      const c = cols.find((x) => x.key === sortKey);
      list = [...rows].sort((a, b) => {
        const x = val(c, a); const y = val(c, b);
        if (x == null) return 1; if (y == null) return -1;
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
      });
    }
    clear(tbody).append(list.map((r) => h('tr', {
      class: opts.rowClass?.(r) || '',
      onclick: opts.onRow ? (e) => opts.onRow(r, e) : null,
      ondblclick: opts.onDouble ? (e) => opts.onDouble(r, e) : null,
      oncontextmenu: opts.onContext ? (e) => opts.onContext(r, e) : null,
    }, cols.map((c) => h('td', { class: c.cls || '' }, c.render ? c.render(r) : r[c.key] ?? '—')))));
    if (!list.length) tbody.append(h('tr', { class: 'empty-row' }, h('td', { colspan: cols.length }, opts.empty || 'Nothing here.')));
  };
  const head = h('tr', {}, cols.map((c) => h('th', {
    class: (c.cls || '') + (c.nosort ? '' : ' sortable'), style: c.width ? { width: c.width } : null,
    onclick: c.nosort ? null : () => { if (sortKey === c.key) dir = -dir; else { sortKey = c.key; dir = 1; } fill(); },
  }, c.label)));
  fill();
  const table = h('table', { class: 'dtable' + (opts.cls ? ' ' + opts.cls : '') }, h('thead', {}, head), tbody);
  table.refill = (next) => { rows = next; fill(); };
  return table;
}

/** A value hidden behind dots until revealed; copy works without revealing. */
export function secretField(getValue, { label = 'Copied', reveal = true } = {}) {
  let shown = false;
  let cached = typeof getValue === 'string' ? getValue : null;
  const get = async () => (cached ??= await getValue());
  const text = h('span', { class: 'secret-text mono ell' }, '••••••••••••••••');
  const eye = h('button', { class: 'icon-btn sm', title: 'Show' }, icon('eye'));
  eye.onclick = async () => {
    shown = !shown;
    text.textContent = shown ? await get() : '••••••••••••••••';
    text.classList.toggle('shown', shown);
    clear(eye).append(icon(shown ? 'eyeOff' : 'eye'));
  };
  return h('span', { class: 'secret' }, text, reveal ? eye : null,
    h('button', { class: 'icon-btn sm', title: 'Copy', onclick: async () => copyText(await get(), label) }, icon('copy')));
}

/** Collapsible JSON viewer. Values become text nodes, never HTML. */
export function jsonTree(value, { open = 2 } = {}) {
  const node = (k, v, depth) => {
    const keyEl = k != null ? h('span', { class: 'j-key' }, JSON.stringify(k).slice(1, -1), h('span', { class: 'j-punct' }, ': ')) : null;
    if (v && typeof v === 'object') {
      const arr = Array.isArray(v);
      const entries = arr ? v.map((x, i) => [i, x]) : Object.entries(v);
      if (!entries.length) return h('div', { class: 'j-line' }, keyEl, h('span', { class: 'j-punct' }, arr ? '[]' : '{}'));
      const kids = h('div', { class: 'j-kids' });
      let built = false;
      const build = () => { if (!built) { built = true; kids.append(entries.map(([ck, cv]) => node(arr ? null : ck, cv, depth + 1))); } };
      const wrap = h('div', { class: 'j-node' + (depth < open ? ' open' : '') });
      const toggle = h('button', { class: 'j-toggle', onclick: () => { build(); wrap.classList.toggle('open'); } }, icon('chevronRight'));
      if (depth < open) build();
      wrap.append(h('div', { class: 'j-line' }, toggle, keyEl, h('span', { class: 'j-punct' }, arr ? '[' : '{'), h('span', { class: 'j-sum' }, arr ? ` ${entries.length} items ` : ` ${entries.length} keys `), h('span', { class: 'j-punct j-close' }, arr ? ']' : '}')), kids);
      return wrap;
    }
    const cls = v === null ? 'j-null' : typeof v === 'string' ? 'j-str' : typeof v === 'number' ? 'j-num' : 'j-bool';
    return h('div', { class: 'j-line leaf' }, keyEl, h('span', { class: cls }, v === null ? 'null' : typeof v === 'string' ? JSON.stringify(v) : String(v)));
  };
  return h('div', { class: 'json' }, node(null, value, 0));
}

export function loading(text = 'Loading…') { return h('div', { class: 'loading' }, h('span', { class: 'spin' }), h('span', {}, text)); }

export function errorBox(e, hint) {
  const msg = e?.message || String(e);
  const perm = /AuthorizationFailed|Forbidden|403|does not have (secrets|keys|certificates) list permission|not authorized|ForbiddenByRbac/i.test(msg);
  return h('div', { class: 'error-card' }, icon('warning'),
    h('div', {}, h('b', {}, perm ? 'No permission' : 'Something went wrong'), h('p', {}, msg),
      perm && hint ? h('p', { class: 'muted' }, hint) : null));
}
