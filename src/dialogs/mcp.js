// AI access: Halcyon's MCP server and what each Azure profile lets AI clients do.
import { h, icon, clear, fmtMs } from '../ui/h.js';
import { modal, toast } from '../ui/overlay.js';
import { S } from '../main.js';
import { profileColor } from '../views/sidebar.js';
import { openGuide } from '../views/guide.js';

const api = window.halcyon;
const ACCESS = [['off', 'Off'], ['read', 'Read only'], ['write', 'Read & write']];

export async function openMcp(pre = {}) {
  let m = await api.mcp.state();
  let sel = pre.profileId || S.profiles.find((p) => (m.policies?.[p.id]?.access || 'off') !== 'off')?.id || S.profileId || S.profiles[0]?.id;
  let showToken = false;
  let clientTab = 'code';

  const head = h('div', { class: 'mcp-head' });
  const profList = h('div', { class: 'mcp-conns' });
  const editor = h('div', { class: 'mcp-policy' });
  const activity = h('div', { class: 'mcp-activity' });

  const pol = (id) => ({ access: 'off', secrets: false, confirmWrites: true, ...(m.policies?.[id] || {}) });
  async function set(patch) {
    try { m = await api.mcp.set(patch); } catch (e) { toast(e.message, 'error'); }
    drawHead(); drawProfiles(); drawPolicy();
  }
  const setPolicy = (id, value) => set({ policy: { id, value } });

  function drawHead() {
    clear(head);
    const sw = h('button', { class: 'switch' + (m.enabled ? ' on' : ''), role: 'switch', 'aria-checked': String(!!m.enabled), title: m.enabled ? 'Turn the MCP server off' : 'Turn the MCP server on', onclick: () => set({ enabled: !m.enabled }) }, h('i'));
    const port = h('input', { class: 'input sm mono port-in', value: m.port, type: 'number', min: 1024, max: 65535 });
    port.addEventListener('change', () => set({ port: +port.value }));
    const shared = S.profiles.filter((p) => pol(p.id).access !== 'off').length;
    head.append(
      h('div', { class: 'mcp-server' }, sw, h('div', {},
        h('div', { class: 'mcp-state' }, h('span', { class: 'dot' + (m.enabled && m.running ? ' on' : '') }), m.enabled && m.running ? 'MCP server running' : 'MCP server off', h('span', { class: 'muted' }, ` · ${shared} profile${shared === 1 ? '' : 's'} shared`)),
        h('div', { class: 'muted mono sm' }, m.url))),
      h('span', { class: 'grow' }),
      h('label', { class: 'inline' }, h('span', { class: 'muted' }, 'Port'), port),
      h('div', { class: 'inline' }, h('span', { class: 'muted' }, 'Token'), h('code', { class: 'token' }, showToken ? m.token : '•'.repeat(18)),
        h('button', { class: 'icon-btn', title: showToken ? 'Hide' : 'Show', onclick: () => { showToken = !showToken; drawHead(); } }, icon(showToken ? 'eyeOff' : 'eye')),
        h('button', { class: 'icon-btn', title: 'New token (AI clients must be set up again)', onclick: () => set({ regenerateToken: true }) }, icon('refresh'))));
    const cmd = clientTab === 'code'
      ? `claude mcp add --transport http halcyon ${m.url} --header "Authorization: Bearer ${m.token}"`
      : JSON.stringify({ mcpServers: { halcyon: { type: 'http', url: m.url, headers: { Authorization: `Bearer ${m.token}` } } } }, null, 2);
    const shown = showToken ? cmd : cmd.split(m.token).join('•'.repeat(10));
    head.append(h('div', { class: 'mcp-client' },
      h('div', { class: 'seg sm' }, [['code', 'Claude Code'], ['json', 'Other clients (JSON)']].map(([k, l]) => h('button', { class: clientTab === k ? 'on' : '', onclick: () => { clientTab = k; drawHead(); } }, l))),
      h('pre', { class: 'mcp-cmd mono' }, shown),
      h('button', { class: 'btn sm', onclick: () => { api.clipboard.write(cmd); toast('Copied — paste it in a terminal', 'ok'); } }, icon('copy'), 'Copy')));
  }

  function drawProfiles() {
    clear(profList).append(h('div', { class: 'mcp-sub' }, 'Azure profiles'));
    S.profiles.forEach((p, i) => {
      const a = pol(p.id);
      profList.append(h('button', { class: 'mcp-conn' + (sel === p.id ? ' on' : ''), onclick: () => { sel = p.id; drawProfiles(); drawPolicy(); } },
        h('span', { class: 'avatar sm', style: { background: profileColor(p, i) } }, (p.name[0] || '?').toUpperCase()),
        h('span', { class: 'ell' }, p.name), h('span', { class: 'grow' }),
        a.access !== 'off' && a.secrets ? h('span', { class: 'acc-scope', title: 'Secrets shared' }, icon('key')) : null,
        h('span', { class: 'acc ' + a.access }, a.access === 'off' ? 'Off' : a.access === 'read' ? 'Read' : 'Write')));
    });
    if (!S.profiles.length) profList.append(h('div', { class: 'muted pad' }, 'Add a profile first (⌘,).'));
  }

  function drawPolicy() {
    clear(editor);
    const p = S.profiles.find((x) => x.id === sel);
    if (!p) return;
    const a = pol(p.id);
    const seg = (items, cur, onPick) => h('div', { class: 'seg' }, items.map(([v, l]) => h('button', { class: cur === v ? 'on' : '', onclick: () => onPick(v) }, l)));
    const who = S.who[p.id];
    editor.append(h('div', { class: 'pol-title' }, h('b', {}, p.name), h('span', { class: 'muted sm mono ell' }, p.configDir), who?.user ? h('span', { class: 'muted sm ell' }, '· ' + who.user) : null),
      h('div', { class: 'opt-row' }, h('span', { class: 'opt-l' }, 'AI clients can'), seg(ACCESS, a.access, (v) => setPolicy(p.id, { access: v }))));
    const note = {
      off: 'Hidden from AI clients.',
      read: 'List subscriptions and resources, read any resource, run GET calls on the Azure REST API, query logs with KQL, browse and download blobs. Nothing in Azure can change.',
      write: 'Everything in read, plus PUT / PATCH / DELETE calls, start and stop servers, set Key Vault secrets, and upload, write and delete blobs.',
    }[a.access];
    editor.append(h('div', { class: 'pol-note ' + a.access }, icon(a.access === 'write' ? 'warning' : a.access === 'read' ? 'shield' : 'lock'), h('span', {}, note)));
    if (a.access === 'off') return;
    const cb = (checked, label, small, on) => {
      const box = h('input', { type: 'checkbox', checked });
      box.addEventListener('change', () => on(box.checked));
      return h('label', { class: 'check' }, box, h('span', {}, label), small ? h('small', { class: 'muted' }, small) : null);
    };
    editor.append(cb(!!a.secrets, 'Share secrets', '(account keys, connection strings, Key Vault secret values, SAS share links)', (v) => setPolicy(p.id, { secrets: v })));
    if (a.access === 'write') editor.append(cb(a.confirmWrites !== false, 'Ask me before every change', '(a dialog shows the call and waits for Allow / Deny)', (v) => setPolicy(p.id, { confirmWrites: v })));
    editor.append(h('p', { class: 'muted sm pad0' }, icon('info'), ' Calls run with this profile\'s own Azure CLI sign-in, so Azure permissions (RBAC) still apply on top.'));
  }

  async function drawActivity(list) {
    clear(activity).append(h('div', { class: 'mcp-sub' }, 'Recent AI activity'));
    const items = (list || await api.mcp.activity()).slice(-60).reverse();
    if (!items.length) { activity.append(h('div', { class: 'muted pad' }, 'Nothing yet. Calls from AI clients show up here.')); return; }
    for (const e of items) activity.append(h('div', { class: 'act-row' + (e.ok ? '' : e.denied ? ' denied' : ' err'), title: e.error || e.target || '' },
      h('span', { class: 'muted' }, new Date(e.time).toLocaleTimeString('en-GB')), h('span', { class: 'tag mcp ell' }, e.tool), h('span', { class: 'ell' }, e.profile),
      h('span', { class: 'mono ell' }, e.target || ''), h('span', { class: e.ok ? 'ok-text' : 'err-text' }, e.ok ? 'ok' : e.denied ? 'denied' : 'error'), h('span', { class: 'muted' }, fmtMs(e.ms))));
  }

  drawHead(); drawProfiles(); drawPolicy(); drawActivity();
  const offAct = api.on.mcpActivity(() => drawActivity());
  modal({
    title: 'AI access (MCP)',
    subtitle: 'Let Claude Code and other AI clients work with Azure and Blob Storage through Halcyon — only the profiles you share.',
    width: 860,
    cls: 'mcp-modal',
    onClose: () => offAct(),
    body: h('div', { class: 'form' }, head, h('div', { class: 'mcp-main' }, profList, editor), activity,
      h('div', { class: 'row' },
        h('span', { class: 'muted sm ell grow' }, 'Programs on this Mac can also read Blob files over HTTP at ', h('code', {}, m.url.replace(/\/mcp$/, '/api/…'))),
        h('button', { class: 'link nowrap', onclick: () => openGuide('api') }, icon('code'), 'File API guide'),
        h('button', { class: 'link nowrap', onclick: () => openGuide('mcp') }, icon('info'), 'AI guide'))),
  });
}
