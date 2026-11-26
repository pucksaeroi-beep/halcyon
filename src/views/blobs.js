// Blob Storage browser: containers on the left, a Finder-like file list, preview on the right.
import { h, icon, clear, fmtBytes, relTime, fmtDate, copyText } from '../ui/h.js';
import { toast, confirmBox, promptBox, contextMenu, popover } from '../ui/overlay.js';
import { loading, errorBox } from '../ui/table.js';

const api = window.halcyon;
const lastContainer = new Map(); // accountId → container
const SAS_CHOICES = [[1, '1 hour'], [24, '1 day'], [24 * 7, '7 days']];

function fileIcon(name, ct = '') {
  if (/^image\//.test(ct) || /\.(png|jpe?g|gif|webp|svg|heic)$/i.test(name)) return 'image';
  if (/^video\//.test(ct) || /\.(mp4|mov|webm)$/i.test(name)) return 'film';
  if (/zip|gzip|tar|\.gz$|\.dump|\.rdb$/i.test(ct + name)) return 'archive';
  if (/^text\/|json|xml|yaml|csv|markdown/.test(ct) || /\.(txt|md|json|csv|log|ya?ml|html?)$/i.test(name)) return 'fileText';
  return 'file';
}

export function blobPanel(ctx) {
  const st = {
    containers: null, mode: null, container: lastContainer.get(ctx.id) || null, prefix: '',
    items: null, sel: new Set(), anchor: null, filter: '', preview: null, busy: null,
  };
  const left = h('div', { class: 'bl-containers' });
  const main = h('div', { class: 'bl-main' });
  const side = h('div', { class: 'bl-side' });
  const root = h('div', { class: 'blob' }, left, main, side);

  const call = (fn, ...a) => api.blob[fn](ctx.pid, ctx.id, ...a);

  // ---------- containers ----------
  async function loadContainers(select) {
    clear(left).append(loading());
    try {
      const r = await call('containers');
      st.containers = r.containers; st.mode = r.mode;
      if (select) st.container = select;
      if (!st.containers.some((c) => c.name === st.container)) st.container = (st.containers.find((c) => !c.name.startsWith('$')) || st.containers[0])?.name || null;
      drawContainers();
      if (st.container) openContainer(st.container); else drawMain();
    } catch (e) {
      clear(left);
      clear(main).append(errorBox(e, 'Reading blobs needs “Storage Blob Data Contributor”, or permission to list the account keys.'));
    }
  }

  function drawContainers() {
    clear(left).append(
      h('div', { class: 'bl-head' }, h('span', {}, 'Containers'), h('button', { class: 'icon-btn sm', title: 'New container', onclick: newContainer }, icon('plus'))),
      h('div', { class: 'bl-clist' }, st.containers.map((c) => h('button', {
        class: 'bl-citem' + (c.name === st.container ? ' on' : ''), title: c.name,
        onclick: () => openContainer(c.name),
        oncontextmenu: (e) => contextMenu(e, [
          { label: 'Copy Container URL', icon: 'link', onClick: () => copyText(blobUrl(c.name, ''), 'URL copied') },
          '-',
          { label: 'Delete Container…', icon: 'trash', danger: true, onClick: () => deleteContainer(c.name) },
        ]),
      }, icon(c.name === '$web' ? 'globe' : 'bucket'), h('span', { class: 'ell' }, c.name), c.publicAccess ? h('span', { class: 'pill warn', title: 'Anyone with the URL can read' }, 'public') : null))),
      !st.containers.length ? h('p', { class: 'muted sm pad0' }, 'No containers yet.') : null,
      h('div', { class: 'bl-mode muted sm', title: st.mode === 'key' ? 'Signed with the account key (listed through your Azure role)' : 'Signed with your Entra ID token' }, icon(st.mode === 'key' ? 'key' : 'user'), st.mode === 'key' ? 'Account key' : 'Entra ID'),
    );
  }

  const blobUrl = (c, name) => `https://${ctx.r.name}.blob.core.windows.net/${c}/${name}`;

  async function newContainer() {
    const name = await promptBox({ title: 'New container', label: 'Name (lowercase letters, digits, dashes)', ok: 'Create' });
    if (!name) return;
    try { await call('createContainer', name.trim()); toast(`Created ${name}`, 'ok'); loadContainers(name.trim()); } catch (e) { toast(e.message, 'error', 6000); }
  }

  async function deleteContainer(name) {
    const ok = await confirmBox({ title: `Delete container “${name}”?`, message: 'Every blob inside is deleted too. This cannot be undone.', ok: 'Delete', danger: true });
    if (!ok) return;
    try { await call('deleteContainer', name); toast(`Deleted ${name}`, 'ok'); if (st.container === name) st.container = null; loadContainers(); } catch (e) { toast(e.message, 'error', 6000); }
  }

  // ---------- listing ----------
  function openContainer(name, prefix = '') {
    st.container = name; st.prefix = prefix; st.sel.clear(); st.anchor = null; st.preview = null; st.filter = '';
    lastContainer.set(ctx.id, name);
    drawContainers();
    load();
  }

  let seq = 0;
  async function load() {
    const my = ++seq;
    st.items = null;
    drawMain();
    try {
      const r = await call('list', st.container, st.prefix);
      if (my !== seq) return;
      st.items = [
        ...r.folders.map((f) => ({ key: f.prefix, folder: true, name: f.name })),
        ...r.blobs.map((b) => ({ key: b.name, folder: false, name: b.base, size: b.size, modified: b.modified, contentType: b.contentType, tier: b.tier })),
      ];
      st.more = r.more;
    } catch (e) {
      if (my !== seq) return;
      st.items = [];
      st.error = e;
    }
    drawMain();
    drawSide();
  }

  const visible = () => (st.items || []).filter((i) => !st.filter || i.name.toLowerCase().includes(st.filter.toLowerCase()));
  const selected = () => (st.items || []).filter((i) => st.sel.has(i.key));

  function drawMain() {
    if (!st.container) {
      clear(main).append(h('div', { class: 'empty' }, h('div', { class: 'empty-art soft' }, icon('bucket')), h('p', {}, 'Create a container to start uploading files.'), h('button', { class: 'btn primary', onclick: newContainer }, icon('plus'), 'New Container')));
      clear(side);
      return;
    }
    const crumbs = [h('button', { class: 'crumb', onclick: () => openContainer(st.container) }, icon('bucket'), st.container)];
    let acc = '';
    for (const part of st.prefix.split('/').filter(Boolean)) {
      acc += part + '/';
      const p = acc;
      crumbs.push(h('span', { class: 'crumb-sep' }, icon('chevronRight')), h('button', { class: 'crumb', onclick: () => openContainer(st.container, p) }, part));
    }
    const filter = h('input', { class: 'input sm bl-filter', placeholder: 'Filter', value: st.filter, oninput: (e) => { st.filter = e.target.value; drawRows(); } });
    const toolbar = h('div', { class: 'bl-toolbar' }, h('div', { class: 'crumbs' }, crumbs), actionsBar(filter));

    const rowsBox = h('div', { class: 'bl-rows', tabindex: '0' });
    const status = h('div', { class: 'bl-status' });
    const dropWhere = h('b', {}, `${st.container}/${st.prefix}`);
    const dropHint = h('div', { class: 'drop-hint' }, icon('upload'), h('div', {}, 'Drop to upload to ', dropWhere));
    const body = h('div', { class: 'bl-body' },
      h('div', { class: 'bl-thead' }, h('span', { class: 'c-name' }, 'Name'), h('span', { class: 'c-size' }, 'Size'), h('span', { class: 'c-mod' }, 'Modified'), h('span', { class: 'c-tier' }, 'Tier')),
      rowsBox, dropHint);

    // drag & drop upload: anywhere in the list, or onto a folder row to upload into that folder
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const folderRow = (e) => e.target.closest?.('.bl-row.folder[data-key]');
    const markTarget = (row) => { for (const r of rowsBox.querySelectorAll('.bl-row.drop-into')) if (r !== row) r.classList.remove('drop-into'); row?.classList.add('drop-into'); };
    body.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; body.classList.add('dropping'); });
    body.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; body.classList.remove('dropping'); markTarget(null); } });
    body.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
      const row = folderRow(e);
      markTarget(row);
      dropWhere.textContent = `${st.container}/${row ? row.dataset.key : st.prefix}`;
    });
    body.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); depth = 0; body.classList.remove('dropping');
      const row = folderRow(e);
      markTarget(null);
      const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
      if (paths.length) upload(paths, row ? row.dataset.key : st.prefix);
      else toast('Nothing to upload: drop files or folders from Finder.', 'error');
    });
    rowsBox.addEventListener('keydown', onKey);

    clear(main).append(toolbar, body, status, st.busy ? progressBar() : null);
    drawRows();

    function drawRows() {
      if (!st.items) { clear(rowsBox).append(loading()); status.textContent = ''; return; }
      if (st.error) { const e = st.error; st.error = null; clear(rowsBox).append(errorBox(e)); return; }
      const list = visible();
      clear(rowsBox);
      if (st.prefix) rowsBox.append(h('div', { class: 'bl-row up', ondblclick: goUp, onclick: goUp }, h('span', { class: 'c-name' }, icon('folder'), h('span', {}, '..')), h('span', {}), h('span', {}), h('span', {})));
      for (const it of list) {
        rowsBox.append(h('div', {
          class: 'bl-row' + (st.sel.has(it.key) ? ' on' : '') + (it.folder ? ' folder' : ''), dataset: { key: it.key },
          onclick: (e) => select(it, e),
          ondblclick: () => (it.folder ? openContainer(st.container, it.key) : null),
          oncontextmenu: (e) => { if (!st.sel.has(it.key)) select(it, {}); rowMenu(e, it); },
          title: it.key,
        },
        h('span', { class: 'c-name' }, icon(it.folder ? 'folder' : fileIcon(it.name, it.contentType), it.folder ? 'folder-ic' : ''), h('span', { class: 'ell' }, it.name)),
        h('span', { class: 'c-size' }, it.folder ? '—' : fmtBytes(it.size)),
        h('span', { class: 'c-mod', title: it.modified ? fmtDate(it.modified) : '' }, it.folder ? '' : relTime(it.modified)),
        h('span', { class: 'c-tier' }, it.tier ? h('span', { class: 'pill ' + (it.tier || '').toLowerCase() }, it.tier) : '')));
      }
      if (!list.length) rowsBox.append(h('div', { class: 'empty small' }, icon(st.filter ? 'search' : 'upload'), h('p', {}, st.filter ? `Nothing matches “${st.filter}”` : 'This folder is empty. Drop files or folders here, or press Upload.')));
      updateStatus();
    }
    function updateStatus() {
      if (!st.items) return;
      const list = visible();
      const blobs = list.filter((i) => !i.folder);
      const total = blobs.reduce((s, b) => s + (b.size || 0), 0);
      const sel = selected();
      status.textContent = sel.length ? `${sel.length} selected` : `${list.filter((i) => i.folder).length} folders · ${blobs.length} files · ${fmtBytes(total)}${st.more ? ' · showing first 5,000' : ''}`;
    }
    main.redraw = drawRows;
    main.updateStatus = updateStatus;
  }

  /** Toolbar buttons; redrawn on its own when the selection changes. */
  function actionsBar(filter) {
    const sel = selected();
    const files = sel.filter((i) => !i.folder);
    const here = st.prefix ? st.prefix.split('/').filter(Boolean).pop() : st.container;
    return h('div', { class: 'bl-actions' },
      filter,
      h('button', { class: 'btn sm primary', onclick: () => upload(), title: 'Upload files or folders (⌘U) — or drop them here' }, icon('upload'), 'Upload'),
      h('button', { class: 'btn sm', onclick: newFolder, title: 'New folder (⇧⌘N)' }, icon('folderPlus'), h('span', { class: 'lbl' }, 'New Folder')),
      h('button', { class: 'btn sm', onclick: download, title: sel.length ? 'Download the selected items' : `Download all of “${here}”` }, icon('download'), h('span', { class: 'lbl' }, sel.length ? 'Download' : 'Download Folder')),
      h('button', { class: 'btn sm', disabled: files.length !== 1, onclick: (e) => shareMenu(e.currentTarget, files[0]), title: 'Share a read-only link' }, icon('link'), h('span', { class: 'lbl' }, 'Share Link')),
      h('button', { class: 'icon-btn', title: 'Delete', disabled: !sel.length, onclick: remove }, icon('trash')),
      h('button', { class: 'icon-btn', title: 'Refresh', onclick: load }, icon('refresh')));
  }

  /** Update selection highlight and toolbar without rebuilding the rows. */
  function refreshSelection() {
    for (const row of main.querySelectorAll('.bl-row[data-key]')) row.classList.toggle('on', st.sel.has(row.dataset.key));
    const bar = main.querySelector('.bl-actions');
    if (bar) bar.replaceWith(actionsBar(bar.querySelector('.bl-filter')));
    main.updateStatus?.();
  }

  function goUp() {
    const parts = st.prefix.split('/').filter(Boolean);
    parts.pop();
    openContainer(st.container, parts.length ? parts.join('/') + '/' : '');
  }

  function select(it, e) {
    const list = visible();
    if (e.shiftKey && st.anchor) {
      const a = list.findIndex((x) => x.key === st.anchor);
      const b = list.findIndex((x) => x.key === it.key);
      if (!e.metaKey) st.sel.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) st.sel.add(list[i].key);
    } else if (e.metaKey) {
      st.sel.has(it.key) ? st.sel.delete(it.key) : st.sel.add(it.key);
      st.anchor = it.key;
    } else {
      st.sel.clear(); st.sel.add(it.key); st.anchor = it.key;
    }
    refreshSelection();
    drawSide();
  }

  function onKey(e) {
    const list = visible();
    if (!list.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      let i = list.findIndex((x) => x.key === st.anchor);
      i = e.key === 'ArrowDown' ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
      select(list[i], { shiftKey: e.shiftKey });
      main.querySelector('.bl-rows')?.focus();
      main.querySelector('.bl-row.on')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      const it = list.find((x) => x.key === st.anchor);
      if (it?.folder) openContainer(st.container, it.key);
    } else if (e.key === 'Backspace' && e.metaKey) { remove(); }
    else if (e.key === 'Backspace' && st.prefix) { goUp(); }
    else if (e.key === 'a' && e.metaKey) { e.preventDefault(); list.forEach((x) => st.sel.add(x.key)); refreshSelection(); drawSide(); }
  }

  function rowMenu(e, it) {
    const sel = selected();
    const one = sel.length === 1 ? sel[0] : null;
    contextMenu(e, [
      one?.folder ? { label: 'Open', icon: 'folder', onClick: () => openContainer(st.container, one.key) } : null,
      one?.folder ? { label: 'Upload Into This Folder…', icon: 'upload', onClick: () => upload(null, one.key) } : null,
      { label: sel.length > 1 ? `Download ${sel.length} Items…` : one?.folder ? 'Download Folder…' : 'Download…', icon: 'download', onClick: download },
      one && !one.folder ? { label: 'Copy Share Link (1 day)', icon: 'link', onClick: () => share(one, 24) } : null,
      one ? { label: 'Copy URL', icon: 'copy', onClick: () => copyText(blobUrl(st.container, one.key), 'URL copied') } : null,
      one ? { label: 'Copy Path', icon: 'copy', onClick: () => copyText(one.key, 'Path copied') } : null,
      '-',
      { label: sel.length > 1 ? `Delete ${sel.length} Items…` : 'Delete…', icon: 'trash', danger: true, onClick: remove },
    ]);
  }

  // ---------- side preview ----------
  let pseq = 0;
  async function drawSide() {
    const sel = selected();
    const one = sel.length === 1 && !sel[0].folder ? sel[0] : null;
    root.classList.toggle('with-side', !!one);
    if (!one) { clear(side); return; }
    const my = ++pseq;
    clear(side).append(h('div', { class: 'pv-head' }, icon(fileIcon(one.name, one.contentType)), h('span', { class: 'ell strong' }, one.name),
      h('button', { class: 'icon-btn sm', title: 'Close', onclick: () => { st.sel.clear(); refreshSelection(); drawSide(); } }, icon('x'))), loading());
    let p;
    try { p = await call('preview', st.container, one.key); } catch (e) { if (my === pseq) clear(side).append(errorBox(e)); return; }
    if (my !== pseq) return;
    const view = p.kind === 'image' ? h('div', { class: 'pv-img' }, h('img', { src: p.data, alt: p.name }))
      : p.kind === 'text' ? h('pre', { class: 'pv-text' }, p.text.length > 20000 ? p.text.slice(0, 20000) + '\n…' : p.text)
        : h('div', { class: 'pv-none' }, icon(fileIcon(p.name, p.contentType)), h('span', { class: 'muted sm' }, p.size > 8e6 ? 'Too large to preview' : 'No preview'));
    clear(side).append(
      h('div', { class: 'pv-head' }, icon(fileIcon(one.name, one.contentType)), h('span', { class: 'ell strong', title: one.key }, one.name),
        h('button', { class: 'icon-btn sm', title: 'Close', onclick: () => { st.sel.clear(); refreshSelection(); drawSide(); } }, icon('x'))),
      view,
      h('div', { class: 'pv-actions' },
        h('button', { class: 'btn sm', onclick: download }, icon('download'), 'Download'),
        h('button', { class: 'btn sm', onclick: (e) => shareMenu(e.currentTarget, one) }, icon('link'), 'Share Link')),
      h('dl', { class: 'kv small' },
        [['Size', fmtBytes(p.size)], ['Type', p.contentType], ['Tier', p.tier || '—'], ['Modified', fmtDate(p.modified)], ['Created', fmtDate(p.created)], ['ETag', p.etag], p.md5 ? ['MD5', p.md5] : null]
          .filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', { class: 'ell', title: String(v ?? '') }, v ?? '—')]),
        Object.entries(p.metadata || {}).map(([k, v]) => [h('dt', {}, k), h('dd', { class: 'ell' }, v)])),
      h('div', { class: 'id-line' }, h('code', { class: 'ell', title: p.url }, p.url), h('button', { class: 'icon-btn sm', title: 'Copy URL (needs a SAS link to open from outside)', onclick: () => copyText(p.url, 'URL copied') }, icon('copy'))));
  }

  // ---------- actions ----------
  async function upload(paths, into = st.prefix) {
    if (!st.container || st.busy) return;
    st.busy = { op: 'upload', done: 0, count: 0 };
    drawMain();
    try {
      const r = await call('upload', st.container, into, paths || null);
      if (r) toast(`Uploaded ${r.count} file${r.count === 1 ? '' : 's'}${r.bytes ? ' · ' + fmtBytes(r.bytes) : ''}`, 'ok');
    } catch (e) { toast(e.message, 'error', 7000); }
    st.busy = null;
    load();
  }

  /** Downloads the selection; with nothing selected, the whole folder (or container) you're in. */
  async function download() {
    if (st.busy || !st.container) return;
    const sel = selected();
    // Nothing selected → the current folder, saved as a folder of the same name.
    const names = sel.length ? sel.map((i) => i.key) : [st.prefix];
    const into = sel.length ? '' : (st.prefix ? st.prefix.split('/').filter(Boolean).pop() : st.container);
    st.busy = { op: 'download', done: 0, count: 0 };
    drawMain();
    try {
      const r = await call('download', st.container, names, st.prefix, into);
      if (r) {
        if (!r.files.length) toast('Nothing to download: the folder is empty.');
        else toast(`Downloaded ${r.files.length} file${r.files.length === 1 ? '' : 's'}`, 'ok');
        if (r.files[0]) api.shell.reveal(r.files[0]);
      }
    } catch (e) { toast(e.message, 'error', 7000); }
    st.busy = null;
    drawMain();
  }

  async function newFolder() {
    if (!st.container) return;
    const name = (await promptBox({ title: 'New folder', label: `Inside ${st.container}/${st.prefix}`, ok: 'Create' }))?.trim();
    if (!name) return;
    if (/[\\/]/.test(name) || name === '.' || name === '..') { toast('A folder name can’t contain / or \\.', 'error'); return; }
    try {
      const key = await call('mkdir', st.container, st.prefix + name);
      toast(`Created folder ${name}`, 'ok');
      openContainer(st.container, key);
    } catch (e) { toast(e.message, 'error', 7000); }
  }

  async function remove() {
    const sel = selected();
    if (!sel.length) return;
    const folders = sel.filter((i) => i.folder).length;
    const what = sel.length === 1 ? `“${sel[0].name}”${sel[0].folder ? ' and everything inside it' : ''}` : `${sel.length} items${folders ? ' (including everything inside the folders)' : ''}`;
    const ok = await confirmBox({ title: 'Delete from Azure?', message: `Delete ${what} from ${st.container}? This cannot be undone unless soft delete is on.`, ok: 'Delete', danger: true });
    if (!ok) return;
    try {
      const n = await call('delete', st.container, sel.map((i) => i.key));
      toast(`Deleted ${n} blob${n === 1 ? '' : 's'}`, 'ok');
      st.sel.clear();
      load();
    } catch (e) { toast(e.message, 'error', 7000); }
  }

  async function share(it, hours) {
    try {
      const r = await call('sas', st.container, it.key, hours);
      await copyText(r.url, `Read-only link copied · expires ${relTime(r.expires)}`);
    } catch (e) { toast(e.message, 'error', 7000); }
  }

  function shareMenu(anchor, it) {
    const pop = popover(anchor, h('div', { class: 'share-pop' },
      h('div', { class: 'strong' }, 'Share a read-only link'),
      h('p', { class: 'muted sm' }, 'Anyone with the link can download this file until it expires.'),
      h('div', { class: 'share-btns' }, SAS_CHOICES.map(([hrs, label]) => h('button', { class: 'btn sm', onclick: () => { pop.close(); share(it, hrs); } }, label)))));
  }

  function progressBar() {
    const b = st.busy;
    const pct = b.total ? Math.round((b.bytes / b.total) * 100) : b.count ? Math.round((b.done / b.count) * 100) : 0;
    return h('div', { class: 'bl-progress' }, h('span', { class: 'spin' }),
      h('span', { class: 'ell grow' }, `${b.op === 'upload' ? 'Uploading' : 'Downloading'} ${b.count ? `${b.done}/${b.count}` : '…'} ${b.file ? '· ' + b.file : ''}`),
      h('div', { class: 'meter-track sm' }, h('div', { class: 'meter-fill', style: { width: pct + '%' } })));
  }

  const off = api.on.blobProgress((p) => {
    if (!root.isConnected) { off(); return; }
    if (!st.busy) return;
    Object.assign(st.busy, p);
    main.querySelector('.bl-progress')?.replaceWith(progressBar());
  });
  const onUpload = () => { if (!root.isConnected) return document.removeEventListener('halcyon:upload', onUpload); upload(); };
  document.addEventListener('halcyon:upload', onUpload);
  const onMkdir = () => { if (!root.isConnected) return document.removeEventListener('halcyon:mkdir', onMkdir); newFolder(); };
  document.addEventListener('halcyon:mkdir', onMkdir);

  loadContainers();
  return root;
}
