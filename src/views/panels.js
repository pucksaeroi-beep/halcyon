// Service-specific tabs. Each render(ctx) returns an element and loads its own data.
import { h, icon, clear, fmtBytes, fmtNum, relTime, fmtDate, copyText } from '../ui/h.js';
import { toast, confirmBox, modal } from '../ui/overlay.js';
import { dataTable, secretField, loading, errorBox, jsonTree } from '../ui/table.js';
import { getPath } from '../lib/catalog.js';

const api = window.halcyon;
const act = (ctx, action, args) => api.arm.action(ctx.pid, ctx.id, action, args);

/** Standard "load, then draw" panel with a toolbar and refresh button. */
function panel(ctx, { title, hint, load, draw, tools, permHint }) {
  const body = h('div', { class: 'panel-body' }, loading());
  const run = () => {
    clear(body).append(loading());
    load().then((data) => clear(body).append(draw(data, run))).catch((e) => clear(body).append(errorBox(e, permHint)));
  };
  const root = h('div', { class: 'panel' },
    h('div', { class: 'toolbar' }, h('div', {}, h('div', { class: 'panel-title' }, title), hint ? h('div', { class: 'muted sm' }, hint) : null), h('span', { class: 'grow' }),
      tools ? tools(run) : null,
      h('button', { class: 'icon-btn', title: 'Refresh', onclick: run }, icon('refresh'))),
    body);
  run();
  return root;
}

function keyList(rows) {
  return h('div', { class: 'keys' }, rows.map((k) => h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, k.name), secretField(k.value, { label: k.name + ' copied' }))));
}

export const PANELS = {
  storageKeys: {
    label: 'Access keys', icon: 'key',
    render: (ctx) => panel(ctx, {
      title: 'Access keys', hint: 'Full access to the account. Prefer short SAS links for sharing.',
      load: async () => {
        const [keys, full] = await Promise.all([act(ctx, 'storageKeys'), ctx.load()]);
        const name = full.name;
        return [...keys.map((k) => ({ name: k.name, value: k.value })),
          { name: 'Connection string', value: `DefaultEndpointsProtocol=https;AccountName=${name};AccountKey=${keys[0].value};EndpointSuffix=core.windows.net` }];
      },
      draw: keyList,
    }),
  },

  secrets: {
    label: 'Secrets', icon: 'lock',
    render: (ctx) => panel(ctx, {
      title: 'Secrets', hint: 'Values are fetched only when you reveal or copy them.',
      permHint: 'Give yourself the “Key Vault Secrets Officer” role on this vault (Access control → Add role assignment), then refresh.',
      load: () => act(ctx, 'kvSecrets'),
      tools: (run) => h('button', { class: 'btn sm', onclick: () => editSecret(ctx, null, run) }, icon('plus'), 'New Secret'),
      draw: (rows, run) => dataTable([
        { key: 'name', label: 'Name', render: (s) => h('span', { class: 'strong' }, s.name) },
        { key: 'value', label: 'Value', nosort: true, render: (s) => secretField(() => act(ctx, 'kvSecret', { name: s.name }).then((x) => x.value), { label: s.name + ' copied' }) },
        { key: 'updated', label: 'Updated', render: (s) => relTime(s.updated) },
        { key: 'expires', label: 'Expires', render: (s) => (s.expires ? h('span', { class: s.expires - Date.now() < 30 * 864e5 ? 'warn-text' : '' }, relTime(s.expires)) : h('span', { class: 'muted' }, 'never')) },
        { key: 'edit', label: '', nosort: true, cls: 'right', render: (s) => h('button', { class: 'btn sm ghost', onclick: () => editSecret(ctx, s.name, run) }, 'New version') },
      ], rows, { empty: 'No secrets in this vault yet.' }),
    }),
  },

  kvKeys: {
    label: 'Keys & certs', icon: 'shield',
    render: (ctx) => panel(ctx, {
      title: 'Keys & certificates', load: () => act(ctx, 'kvKeys'),
      permHint: 'Reading keys and certificates needs the “Key Vault Reader” or “Key Vault Crypto User” role.',
      draw: (rows) => dataTable([
        { key: 'name', label: 'Name', render: (x) => h('span', { class: 'strong' }, x.name) },
        { key: 'kind', label: 'Kind', render: (x) => h('span', { class: 'pill' }, x.kind) },
        { key: 'enabled', label: 'Enabled', render: (x) => (x.enabled ? 'Yes' : 'No') },
        { key: 'updated', label: 'Updated', render: (x) => relTime(x.updated) },
        { key: 'expires', label: 'Expires', render: (x) => (x.expires ? relTime(x.expires) : '—') },
      ], rows, { empty: 'No keys or certificates.' }),
    }),
  },

  pg: {
    label: 'Databases & access', icon: 'database',
    render: (ctx) => {
      const root = h('div', { class: 'stack' });
      root.append(panel(ctx, {
        title: 'Connect', load: () => ctx.load(),
        draw: (full) => {
          const host = full.properties.fullyQualifiedDomainName;
          const user = full.properties.administratorLogin || 'postgres';
          const lines = [
            ['psql', `psql "host=${host} port=5432 dbname=postgres user=${user} sslmode=require"`],
            ['URL', `postgresql://${user}@${host}:5432/postgres?sslmode=require`],
          ];
          return h('div', { class: 'keys' }, lines.map(([k, v]) => h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, k), h('code', { class: 'ell grow' }, v), h('button', { class: 'icon-btn sm', title: 'Copy', onclick: () => copyText(v, k + ' copied') }, icon('copy')))),
            full.properties.network?.publicNetworkAccess === 'Disabled' ? h('p', { class: 'muted sm' }, icon('info'), ' Public access is off: connect from inside the virtual network (private access).') : null);
        },
      }));
      root.append(panel(ctx, {
        title: 'Databases', load: () => act(ctx, 'pgDatabases'),
        draw: (rows) => dataTable([{ key: 'name', label: 'Name', render: (d) => h('span', { class: 'strong' }, d.name) }, { key: 'charset', label: 'Charset' }, { key: 'collation', label: 'Collation' }], rows),
      }));
      root.append(panel(ctx, {
        title: 'Firewall rules', hint: 'Only used when public access is on.',
        load: () => act(ctx, 'pgFirewall'),
        tools: (run) => h('button', { class: 'btn sm', onclick: async () => {
          const ip = await api.net.myip(ctx.pid);
          if (!(await confirmBox({ title: 'Allow your IP?', message: `Add a firewall rule for ${ip} so this Mac can reach the server.`, ok: 'Add Rule' }))) return;
          try { await act(ctx, 'pgAddMyIp', { ip }); toast('Rule added for ' + ip, 'ok'); run(); } catch (e) { toast(e.message, 'error', 6000); }
        } }, icon('plus'), 'Allow My IP'),
        draw: (rows) => dataTable([{ key: 'name', label: 'Name' }, { key: 'start', label: 'From', cls: 'mono' }, { key: 'end', label: 'To', cls: 'mono' }], rows, { empty: 'No firewall rules.' }),
      }));
      return root;
    },
  },

  aiDeploy: {
    label: 'Deployments', icon: 'brain',
    render: (ctx) => panel(ctx, {
      title: 'Model deployments', hint: 'Use the deployment name as the “model” in API calls.',
      load: () => act(ctx, 'aiDeployments'),
      draw: (rows) => dataTable([
        { key: 'name', label: 'Deployment', render: (d) => h('span', { class: 'strong copyable', title: 'Click to copy', onclick: () => copyText(d.name, 'Deployment name copied') }, d.name) },
        { key: 'model', label: 'Model', render: (d) => `${d.model || '—'}${d.version ? ' · ' + d.version : ''}` },
        { key: 'format', label: 'Provider' },
        { key: 'sku', label: 'Type' },
        { key: 'capacity', label: 'Capacity', cls: 'num', sort: (d) => d.capacity, render: (d) => (d.capacity != null ? fmtNum(d.capacity) + 'K TPM' : '—') },
        { key: 'state', label: 'State', render: (d) => h('span', { class: 'pill ' + (d.state === 'Succeeded' ? 'ok' : '') }, d.state || '—') },
      ], rows, { empty: 'No models deployed yet. Deploy one in the Foundry portal (ai.azure.com).' }),
    }),
  },

  aiProjects: {
    label: 'Projects', icon: 'box',
    render: (ctx) => panel(ctx, {
      title: 'Foundry projects', load: () => act(ctx, 'aiProjects'),
      draw: (rows) => (rows.length ? h('div', { class: 'keys' }, rows.map((p) => h('div', { class: 'key-row' }, h('div', { class: 'key-name strong' }, p.name),
        h('code', { class: 'ell grow' }, Object.values(p.endpoints || {})[0] || '—'),
        Object.values(p.endpoints || {})[0] ? h('button', { class: 'icon-btn sm', title: 'Copy endpoint', onclick: () => copyText(Object.values(p.endpoints)[0], 'Endpoint copied') }, icon('copy')) : null,
        h('button', { class: 'btn sm', onclick: () => ctx.A.open(p.id) }, 'Open'))))
        : h('p', { class: 'muted' }, 'No projects in this resource.')),
    }),
  },

  aiKeys: {
    label: 'Keys', icon: 'key',
    render: (ctx) => panel(ctx, {
      title: 'Keys & endpoint', hint: 'Send the key in the “api-key” header.',
      load: async () => {
        const [keys, full] = await Promise.all([act(ctx, 'aiKeys'), ctx.load()]);
        return [{ name: 'Endpoint', plain: full.properties.endpoint }, ...keys];
      },
      draw: (rows) => h('div', { class: 'keys' }, rows.map((k) => h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, k.name),
        k.plain ? [h('code', { class: 'ell grow' }, k.plain), h('button', { class: 'icon-btn sm', title: 'Copy', onclick: () => copyText(k.plain, 'Endpoint copied') }, icon('copy'))] : secretField(k.value, { label: k.name + ' copied' })))),
    }),
  },

  redis: {
    label: 'Access keys', icon: 'key',
    render: (ctx) => panel(ctx, {
      title: 'Databases & keys', load: async () => ({ dbs: await act(ctx, 'redisKeys'), full: await ctx.load() }),
      draw: ({ dbs, full }) => h('div', { class: 'stack' }, dbs.map((d) => {
        const host = full.properties.hostName;
        const port = d.port || full.properties.sslPort || 6380;
        const conn = `rediss://:${d.primary || '<key>'}@${host}:${port}`;
        return h('div', { class: 'keys' },
          h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, 'Database'), h('span', { class: 'strong grow' }, d.database), d.clustering ? h('span', { class: 'chip' }, d.clustering) : null, d.evictionPolicy ? h('span', { class: 'chip' }, d.evictionPolicy) : null),
          h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, 'Host'), h('code', { class: 'grow ell' }, `${host}:${port}`), h('button', { class: 'icon-btn sm', onclick: () => copyText(`${host}:${port}`, 'Host copied') }, icon('copy'))),
          d.primary ? h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, 'Primary key'), secretField(d.primary)) : h('p', { class: 'muted sm' }, 'Access keys are turned off for this database (Entra ID only).'),
          d.secondary ? h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, 'Secondary key'), secretField(d.secondary)) : null,
          d.primary ? h('div', { class: 'key-row' }, h('div', { class: 'key-name' }, 'Connection URL'), secretField(conn, { label: 'Connection URL copied' })) : null);
      })),
    }),
  },

  acsKeys: {
    label: 'Keys', icon: 'key',
    render: (ctx) => panel(ctx, { title: 'Keys & connection strings', load: () => act(ctx, 'acsKeys'), draw: keyList }),
  },

  sb: {
    label: 'Queues & topics', icon: 'inbox',
    render: (ctx) => {
      const root = h('div', { class: 'stack' });
      root.append(panel(ctx, {
        title: 'Queues & topics', load: () => act(ctx, 'sbEntities'),
        draw: (rows) => dataTable([
          { key: 'name', label: 'Name', render: (x) => h('span', { class: 'strong' }, x.name) },
          { key: 'kind', label: 'Kind', render: (x) => h('span', { class: 'pill' }, x.kind) },
          { key: 'active', label: 'Active msgs', cls: 'num', render: (x) => (x.active != null ? fmtNum(x.active) : x.subscriptions != null ? `${x.subscriptions} subs` : '—') },
          { key: 'dead', label: 'Dead-letter', cls: 'num', render: (x) => (x.dead ? h('span', { class: 'warn-text' }, fmtNum(x.dead)) : x.dead === 0 ? '0' : '—') },
          { key: 'sizeBytes', label: 'Size', cls: 'num', render: (x) => fmtBytes(x.sizeBytes) },
          { key: 'status', label: 'Status' },
        ], rows, { empty: 'No queues or topics yet.' }),
      }));
      root.append(panel(ctx, { title: 'Connection string', hint: 'RootManageSharedAccessKey — full control. Create narrower policies for apps.', load: () => act(ctx, 'sbKeys'), draw: (rows) => (rows.length ? keyList(rows) : h('p', { class: 'muted' }, 'No shared access policy found.')) }));
      return root;
    },
  },

  acr: {
    label: 'Repositories', icon: 'container',
    render: (ctx) => {
      const tagsBox = h('div', { class: 'acr-tags' });
      const showTags = async (repo) => {
        clear(tagsBox).append(loading(`Loading tags of ${repo}…`));
        try {
          const full = await ctx.load();
          const tags = await act(ctx, 'acrTags', { repo });
          clear(tagsBox).append(h('div', { class: 'panel-title' }, repo), dataTable([
            { key: 'name', label: 'Tag', render: (t) => h('span', { class: 'strong' }, t.name) },
            { key: 'updated', label: 'Updated', render: (t) => relTime(t.updated) },
            { key: 'digest', label: 'Digest', cls: 'mono ell' },
            { key: 'pull', label: '', nosort: true, cls: 'right', render: (t) => h('button', { class: 'btn sm ghost', onclick: () => copyText(`docker pull ${full.properties.loginServer}/${repo}:${t.name}`, 'Pull command copied') }, icon('copy'), 'docker pull') },
          ], tags));
        } catch (e) { clear(tagsBox).append(errorBox(e)); }
      };
      return h('div', { class: 'stack' }, panel(ctx, {
        title: 'Repositories', hint: 'Click a repository to see its tags.', load: () => act(ctx, 'acrRepos'),
        permHint: 'Pulling the list needs the “AcrPull” role (or Owner) on the registry.',
        draw: (rows) => dataTable([{ key: 'name', label: 'Repository', render: (x) => h('span', { class: 'strong' }, x.name) }], rows, { onRow: (x) => showTags(x.name), rowClass: () => 'clickable', empty: 'No images pushed yet.' }),
      }), tagsBox);
    },
  },

  kql: {
    label: 'Logs', icon: 'terminal',
    render: (ctx) => kqlPanel(ctx),
  },
};

function editSecret(ctx, name, done) {
  const nameIn = h('input', { class: 'input mono', value: name || '', placeholder: 'my-secret', disabled: !!name });
  const valIn = h('textarea', { class: 'input mono area', rows: 4, placeholder: 'Value' });
  const save = async () => {
    try { await act(ctx, 'kvSetSecret', { name: nameIn.value.trim(), value: valIn.value }); m.close(); toast('Secret saved', 'ok'); done(); } catch (e) { toast(e.message, 'error', 6000); }
  };
  const m = modal({
    title: name ? `New version of “${name}”` : 'New secret', subtitle: 'The old value stays available as a previous version.',
    body: h('div', { class: 'form' }, h('label', { class: 'field' }, h('span', {}, 'Name'), nameIn), h('label', { class: 'field' }, h('span', {}, 'Value'), valIn)),
    foot: [h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: save }, 'Save')],
    width: 480,
  });
  setTimeout(() => (name ? valIn : nameIn).focus(), 30);
}

function kqlPanel(ctx) {
  const sample = ctx.t.kqlSample || 'search *\n| take 50';
  const editor = h('textarea', { class: 'input mono kql-input', spellcheck: 'false', value: sample });
  editor.value = sample;
  const range = h('select', { class: 'input sm' }, [['PT1H', 'Last hour'], ['P1D', 'Last 24 hours'], ['P7D', 'Last 7 days'], ['P30D', 'Last 30 days']].map(([v, l]) => h('option', { value: v, selected: v === 'P1D' }, l)));
  const out = h('div', { class: 'kql-out' }, h('p', { class: 'muted' }, 'Write a KQL query and press ', h('kbd', {}, '⌘↩'), '.'));
  const status = h('span', { class: 'muted sm' });
  const run = async () => {
    clear(out).append(loading('Running query…'));
    status.textContent = '';
    try {
      const res = await act(ctx, 'kql', { query: editor.value, timespan: range.value });
      status.textContent = `${res.rows.length} rows · ${res.ms} ms`;
      const cols = res.columns.map((c, i) => ({ key: i, label: c.name, cls: /int|real|long|decimal/.test(c.type) ? 'num' : '', sort: (row) => row[i], render: (row) => fmtCell(row[i], c.type) }));
      clear(out).append(dataTable(cols, res.rows, { empty: 'No rows.', cls: 'compact' }));
    } catch (e) { clear(out).append(errorBox(e, 'Querying logs needs the “Log Analytics Reader” role.')); }
  };
  editor.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    if (e.key === 'Tab') { e.preventDefault(); editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end'); }
  });
  return h('div', { class: 'panel kql' },
    h('div', { class: 'toolbar' }, h('div', { class: 'panel-title' }, 'Logs (KQL)'), h('span', { class: 'grow' }), status, range, h('button', { class: 'btn primary sm', onclick: run }, icon('play'), 'Run')),
    editor, out);
}

function fmtCell(v, type) {
  if (v == null || v === '') return h('span', { class: 'muted' }, '—');
  if (type === 'datetime') return h('span', { title: v }, fmtDate(v));
  if (typeof v === 'object') return h('span', { class: 'mono sm ell', title: JSON.stringify(v) }, JSON.stringify(v));
  return String(v);
}

/** Buttons shown next to “Portal” in the header for some types. */
export function headerActions(ctx, box, refresh) {
  if (!/microsoft\.dbforpostgresql\/flexibleservers/i.test(ctx.r.type)) return;
  const draw = async () => {
    clear(box);
    let full;
    try { full = await ctx.load(); } catch { return; }
    const state = full.properties.state;
    const stopped = /stopped/i.test(state);
    const busy = /starting|stopping|updating/i.test(state);
    box.append(h('button', {
      class: 'btn', disabled: busy, title: stopped ? 'Start the server' : 'Stop the server to save money (Azure restarts it after 7 days)',
      onclick: async () => {
        const ok = await confirmBox({ title: stopped ? `Start ${ctx.r.name}?` : `Stop ${ctx.r.name}?`, message: stopped ? 'The server takes a few minutes to start.' : 'Compute billing pauses while stopped (storage is still billed). Azure starts it again automatically after 7 days.', ok: stopped ? 'Start' : 'Stop' });
        if (!ok) return;
        try {
          toast(stopped ? 'Starting… this takes a few minutes' : 'Stopping… this takes a few minutes', 'info', 5000);
          await act(ctx, stopped ? 'pgStart' : 'pgStop');
          ctx.full = null; await draw(); refresh();
        } catch (e) { toast(e.message, 'error', 6000); }
      },
    }, icon(stopped ? 'play' : 'stop'), busy ? state : stopped ? 'Start' : 'Stop'));
  };
  draw();
}
