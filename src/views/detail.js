import { h, icon, clear, fmtDate, relTime, copyText } from '../ui/h.js';
import { contextMenu } from '../ui/overlay.js';
import { typeInfo, catInfo, getPath, nameFromId, portalUrl, regionName } from '../lib/catalog.js';
import { jsonTree, dataTable, secretField, loading, errorBox } from '../ui/table.js';
import { resourceIcon } from './list.js';
import { tenantId, sub } from '../main.js';
import { PANELS, headerActions } from './panels.js';
import { blobPanel } from './blobs.js';

const api = window.halcyon;
const lastTab = new Map(); // type → tab key

export function renderDetail(S, A) {
  const r = S.resources.find((x) => x.id === S.selected);
  if (!r) {
    return h('div', { class: 'empty detail-empty' }, h('div', { class: 'empty-art soft' }, icon('box')),
      h('p', {}, S.resources.length ? 'Select a resource to see its details.' : 'Nothing selected'),
      h('p', { class: 'muted sm' }, h('kbd', {}, '⌘K'), ' jump to any resource  ·  ', h('kbd', {}, '↑'), h('kbd', {}, '↓'), ' move through the list'));
  }
  const t = typeInfo(r.type);
  const ctx = { S, A, r, pid: S.profileId, id: r.id, t, full: null };
  ctx.load = () => (ctx.full ||= api.arm.resource(S.profileId, r.id).catch((e) => { ctx.full = null; throw e; }));
  ctx.reload = () => { ctx.full = null; return ctx.load(); };

  const tabs = [{ key: 'overview', label: 'Overview', icon: 'info' }];
  for (const k of t.tabs || []) if (k === 'blobs') tabs.push({ key: 'blobs', label: 'Containers', icon: 'bucket' }); else if (PANELS[k]) tabs.push({ key: k, label: PANELS[k].label, icon: PANELS[k].icon });
  tabs.push({ key: 'json', label: 'JSON', icon: 'code' });
  let cur = lastTab.get(r.type) || (t.tabs?.[0] === 'blobs' ? 'blobs' : 'overview');
  if (!tabs.some((x) => x.key === cur)) cur = 'overview';

  const body = h('div', { class: 'detail-body' });
  const tabBar = h('div', { class: 'tabs' });
  const actionsBox = h('div', { class: 'head-actions' });
  const show = (key) => {
    cur = key;
    lastTab.set(r.type, key);
    clear(tabBar).append(tabs.map((x) => h('button', { class: 'tab' + (x.key === key ? ' on' : ''), onclick: () => show(x.key) }, icon(x.icon), x.label)));
    clear(body);
    body.className = 'detail-body tab-' + key;
    if (key === 'overview') body.append(overviewTab(ctx));
    else if (key === 'json') body.append(jsonTab(ctx));
    else if (key === 'blobs') body.append(blobPanel(ctx));
    else body.append(PANELS[key].render(ctx));
  };

  const head = h('div', { class: 'detail-head drag' },
    resourceIcon(r.type, 'lg'),
    h('div', { class: 'dh-text' },
      h('div', { class: 'dh-name' }, h('span', { class: 'ell' }, r.name), h('button', { class: 'icon-btn sm', title: 'Copy name', onclick: () => copyText(r.name, 'Name copied') }, icon('copy'))),
      h('div', { class: 'dh-sub' },
        h('span', { class: 'chip', style: { '--tint': catInfo(t.cat).tint } }, t.label),
        t.sub ? h('span', { class: 'muted ell' }, t.sub(r)) : r.kind ? h('span', { class: 'muted' }, r.kind) : null,
        h('span', { class: 'chip' }, icon('globe'), regionName(r.location)),
        h('button', { class: 'chip click', title: 'Show resource group', onclick: () => A.nav('rg:' + r.group) }, icon('folder'), r.group))),
    h('span', { class: 'grow' }),
    actionsBox,
    h('button', { class: 'btn', title: 'Open in Azure Portal (⇧⌘O)', onclick: () => api.shell.open(portalUrl(r.id, tenantId())) }, icon('external'), 'Portal'),
    h('button', { class: 'icon-btn', title: 'More', onclick: (e) => contextMenu({ anchor: e.currentTarget }, [
      { label: 'Copy Resource ID', icon: 'copy', onClick: () => copyText(r.id, 'Resource ID copied') },
      { label: 'Copy Name', icon: 'copy', onClick: () => copyText(r.name, 'Name copied') },
      '-',
      { label: 'Reload', icon: 'refresh', kbd: '⌘R', onClick: () => { ctx.full = null; show(cur); } },
      { label: 'Close', icon: 'x', kbd: '⌘W', onClick: () => A.close() },
    ]) }, icon('more')));

  headerActions(ctx, actionsBox, () => show(cur));
  const onRefresh = () => { if (!body.isConnected) return document.removeEventListener('halcyon:refresh', onRefresh); ctx.full = null; show(cur); };
  document.addEventListener('halcyon:refresh', onRefresh);

  const root = h('div', { class: 'detail' }, head, tabBar, body);
  show(cur);
  return root;
}

// ---------------- overview tab ----------------
function overviewTab(ctx) {
  const { r, t } = ctx;
  const box = h('div', { class: 'ov-tab' }, loading());
  ctx.load().then((full) => {
    const hl = (t.highlights || []).map((f) => ({ ...f, value: getPath(full, f.path) })).filter((f) => f.value != null && f.value !== '');
    const sid = sub();
    const essentials = [
      ['Resource group', r.group], ['Location', regionName(r.location)], ['Subscription', sid?.name || ''],
      ['Type', r.type], r.kind ? ['Kind', r.kind] : null, r.sku ? ['SKU', r.sku] : null,
      full.properties?.provisioningState ? ['Provisioning', full.properties.provisioningState] : null,
      r.createdTime ? ['Created', `${fmtDate(r.createdTime)} (${relTime(r.createdTime)})`] : null,
      r.changedTime ? ['Last changed', relTime(r.changedTime)] : null,
      full.identity?.type ? ['Identity', full.identity.type] : null,
    ].filter(Boolean);

    // generic types: show the simple top-level properties so the page is never empty
    const extra = t.generic || !hl.length
      ? Object.entries(full.properties || {}).filter(([, v]) => v != null && typeof v !== 'object' && String(v).length < 200).slice(0, 12)
      : [];

    const tags = Object.entries(full.tags || r.tags || {}).filter(([k]) => !k.startsWith('hidden-'));
    clear(box).append(
      hl.length ? h('section', { class: 'hl-grid' }, hl.map((f) => highlight(f))) : null,
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Essentials')),
        h('dl', { class: 'kv' }, essentials.map(([k, v]) => [h('dt', {}, k), h('dd', { class: 'ell', title: String(v) }, v)]))),
      extra.length ? h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Properties')),
        h('dl', { class: 'kv' }, extra.map(([k, v]) => [h('dt', {}, humanize(k)), h('dd', { class: 'ell mono-ish', title: String(v) }, String(v))]))) : null,
      (t.tables || []).map((tb) => tableCard(tb, getPath(full, tb.path))),
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Tags')),
        tags.length ? h('div', { class: 'tags' }, tags.map(([k, v]) => h('span', { class: 'tagchip' }, icon('tag'), h('b', {}, k), v ? ' ' + v : ''))) : h('p', { class: 'muted pad0' }, 'No tags.')),
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Resource ID')),
        h('div', { class: 'id-line' }, h('code', { class: 'ell' }, r.id), h('button', { class: 'icon-btn sm', title: 'Copy', onclick: () => copyText(r.id, 'Resource ID copied') }, icon('copy')))),
    );
  }).catch((e) => clear(box).append(errorBox(e)));
  return box;
}

function highlight(f) {
  let v = f.value;
  let display = Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
  if (f.idname) display = nameFromId(display);
  const good = /^(Ready|Running|Succeeded|Active|available|Enabled|Approved)$/i.test(display);
  const bad = /^(Stopped|Failed|Disabled|Deleting|Rejected)$/i.test(display) && /State|Status|Connection/i.test(f.label);
  return h('div', { class: 'hl' + (f.mono ? ' wide' : '') },
    h('div', { class: 'hl-label' }, f.label),
    h('div', { class: 'hl-value' },
      f.secret ? secretField(String(v)) : h('span', { class: (f.mono ? 'mono ' : '') + 'ell' + (good ? ' good' : bad ? ' bad' : ''), title: String(v) }, good || bad ? h('span', { class: 'dot ' + (good ? 'on' : 'err') }) : null, display),
      f.copy && !f.secret ? h('button', { class: 'icon-btn sm', title: 'Copy', onclick: () => copyText(String(v), f.label + ' copied') }, icon('copy')) : null));
}

function tableCard(tb, rows) {
  rows = Array.isArray(rows) ? rows : [];
  if (tb.sort) rows = [...rows].sort((a, b) => (getPath(a, tb.sort) ?? 0) - (getPath(b, tb.sort) ?? 0));
  const cols = tb.cols.map(([path, label, kind]) => ({
    key: path, label, sort: (row) => getPath(row, path),
    render: (row) => {
      const v = getPath(row, path);
      if (v == null || v === '') return h('span', { class: 'muted' }, '—');
      if (kind === 'idname') return h('span', { title: v }, nameFromId(v));
      if (kind === 'access') return h('span', { class: 'pill ' + (v === 'Allow' ? 'ok' : 'bad') }, v);
      return Array.isArray(v) ? v.join(', ') : String(v);
    },
  }));
  return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, tb.title), h('span', { class: 'muted sm' }, rows.length)),
    dataTable(cols, rows, { empty: 'None' }));
}

const humanize = (k) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

// ---------------- JSON tab ----------------
function jsonTab(ctx) {
  const box = h('div', { class: 'json-tab' }, loading());
  ctx.load().then((full) => {
    clear(box).append(
      h('div', { class: 'toolbar' }, h('span', { class: 'muted sm' }, 'Full resource from Azure Resource Manager'), h('span', { class: 'grow' }),
        h('button', { class: 'btn sm', onclick: () => copyText(JSON.stringify(full, null, 2), 'JSON copied') }, icon('copy'), 'Copy JSON')),
      jsonTree(full, { open: 2 }));
  }).catch((e) => clear(box).append(errorBox(e)));
  return box;
}
