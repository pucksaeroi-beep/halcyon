// Network settings for one profile: macOS proxy, no proxy, or a custom HTTP / SOCKS5 proxy, plus a no-proxy list.
import { h, icon, clear } from '../ui/h.js';
import { modal, toast } from '../ui/overlay.js';
import { S } from '../main.js';

const api = window.halcyon;
export const DEFAULT_NO_PROXY = 'localhost, 127.0.0.1, ::1, *.local';
const MODES = [['system', 'macOS settings'], ['none', 'No proxy'], ['custom', 'Custom proxy']];

/** Short label for a profile's route, e.g. "macOS proxy", "No proxy", "proxy.corp:8080". */
export function proxyLabel(p) {
  const c = p?.proxy || { mode: 'system' };
  if (c.mode === 'none') return 'No proxy';
  if (c.mode === 'custom') return String(c.url || '').replace(/^[a-z0-9]+:\/\//i, '').replace(/^[^@/]*@/, '') || 'Custom proxy';
  return 'macOS proxy';
}

export function openProxy(profileId, { onSaved } = {}) {
  const p = S.profiles.find((x) => x.id === profileId);
  if (!p) return;
  const c = { mode: 'system', url: '', noProxy: DEFAULT_NO_PROXY, user: '', pass: '', ...(p.proxy || {}) };

  const url = h('input', { class: 'input mono', value: c.url, placeholder: 'http://proxy.example.com:8080  or  socks5://127.0.0.1:1080', spellcheck: false });
  const user = h('input', { class: 'input', value: c.user, placeholder: 'optional', autocomplete: 'off' });
  const pass = h('input', { class: 'input', value: c.pass, type: 'password', placeholder: 'optional', autocomplete: 'off' });
  const noProxy = h('textarea', { class: 'input area mono', rows: 2, spellcheck: false }, c.noProxy);
  const modeBox = h('div', {});
  const fields = h('div', { class: 'form' });
  const result = h('div', { class: 'proxy-result' });

  const current = () => ({ mode: c.mode, url: url.value.trim(), user: user.value.trim(), pass: pass.value, noProxy: noProxy.value.trim() });

  function draw() {
    clear(modeBox).append(h('div', { class: 'seg' }, MODES.map(([v, l]) => h('button', { class: c.mode === v ? 'on' : '', onclick: () => { c.mode = v; clear(result); draw(); } }, l))));
    const note = {
      system: 'Follows System Settings → Network → Proxies, including automatic proxy (PAC) files and the bypass list there. With no proxy set on this Mac, connections go direct.',
      none: 'Every call goes straight to Azure, even if this Mac has a proxy set.',
      custom: 'Every call goes through this proxy, except the hosts listed below.',
    }[c.mode];
    clear(fields).append(h('p', { class: 'muted sm pad0' }, icon('info'), ' ', note));
    if (c.mode === 'custom') fields.append(h('label', { class: 'field' }, h('span', {}, 'Proxy address (http://, https:// or socks5://)'), url));
    if (c.mode !== 'none') {
      fields.append(
        h('div', { class: 'frow' }, h('label', { class: 'field' }, h('span', {}, 'User name (if the proxy asks)'), user), h('label', { class: 'field' }, h('span', {}, 'Password'), pass)),
        h('label', { class: 'field' }, h('span', {}, 'No proxy for (comma separated: hosts, *.domain, .domain, IPs, 10.0.0.0/8, host:port)'), noProxy),
      );
    }
  }

  async function test() {
    clear(result).append(h('div', { class: 'muted sm' }, icon('refresh'), ' Testing…'));
    try {
      const rows = await api.net.proxyTest(current());
      clear(result).append(rows.map((r) => h('div', { class: 'proxy-row ' + (r.ok ? 'ok' : 'bad') },
        icon(r.ok ? 'check' : 'warning'), h('span', { class: 'mono' }, r.host),
        h('span', { class: 'muted' }, r.ok ? `via ${r.via} · ${r.ms} ms` : r.error))));
    } catch (e) { clear(result).append(h('div', { class: 'err-text sm' }, e.message)); }
  }

  async function save() {
    try {
      const next = await api.profile.update(p.id, { proxy: current() });
      Object.assign(p, next);
      toast(`${p.name}: ${proxyLabel(p)}`, 'ok');
      m.close();
      onSaved?.(p);
    } catch (e) { toast(e.message, 'error', 6000); }
  }

  draw();
  const m = modal({
    title: `Network · ${p.name}`,
    subtitle: 'How this profile reaches Azure. The Azure CLI, the REST API and Blob Storage all use the same route.',
    width: 600,
    cls: 'proxy-modal',
    body: h('div', { class: 'form' }, modeBox, fields, result),
    foot: [h('button', { class: 'btn', onclick: test }, icon('globe'), 'Test Connection'), h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: save }, 'Save')],
  });
}
