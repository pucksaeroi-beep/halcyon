import { h, icon, clear } from '../ui/h.js';
import { modal, toast, confirmBox } from '../ui/overlay.js';
import { S, actions, render } from '../main.js';
import { profileColor } from '../views/sidebar.js';
import { openProxy, proxyLabel } from './proxy.js';

const api = window.halcyon;

export function openProfiles() {
  const list = h('div', { class: 'prof-list' });
  const draw = () => {
    clear(list).append(S.profiles.map((p, i) => {
      const who = S.who[p.id];
      const status = h('span', { class: 'muted sm ell' }, who ? (who.signedIn ? who.user : 'Signed out') : 'Checking…');
      if (!who) api.profile.whoami(p.id).then((w) => { S.who[p.id] = w; draw(); });
      return h('div', { class: 'prof-row' + (p.id === S.profileId ? ' on' : '') },
        h('span', { class: 'avatar', style: { background: profileColor(p, i) } }, (p.name[0] || '?').toUpperCase()),
        h('div', { class: 'prof-text' },
          h('div', { class: 'strong' }, p.name, p.id === S.profileId ? h('span', { class: 'chip accent sm-chip' }, 'current') : null),
          h('div', { class: 'mono sm muted ell' }, p.configDir + (p.tenant ? `  ·  tenant ${p.tenant}` : '')),
          status),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn sm ghost proxy-chip' + ((p.proxy?.mode || 'system') === 'custom' ? ' on' : ''), title: 'Network: how this profile reaches Azure (proxy / no proxy)', onclick: () => openProxy(p.id, { onSaved: draw }) }, icon('globe'), h('span', { class: 'ell' }, proxyLabel(p))),
        p.id !== S.profileId ? h('button', { class: 'btn sm', onclick: () => { m.close(); actions.selectProfile(p.id); } }, 'Use') : null,
        who?.signedIn
          ? h('button', { class: 'btn sm ghost', onclick: async () => { await actions.logout(p.id); draw(); } }, icon('logout'), 'Sign out')
          : h('button', { class: 'btn sm primary', onclick: async () => { await actions.login(p.id); draw(); } }, icon('login'), 'Sign in'),
        h('button', { class: 'icon-btn', title: 'Remove profile (the CLI folder is kept)', onclick: async () => {
          if (!(await confirmBox({ title: `Remove “${p.name}”?`, message: `Halcyon forgets this profile. The Azure CLI folder ${p.configDir} and its sign-in are left untouched.`, ok: 'Remove', danger: true }))) return;
          S.profiles = await api.profile.remove(p.id);
          if (S.profileId === p.id) { S.profileId = S.profiles[0]?.id || null; if (S.profileId) actions.selectProfile(S.profileId); else render(); }
          draw(); render();
        } }, icon('trash')));
    }));
    if (!S.profiles.length) list.append(h('p', { class: 'muted' }, 'No profiles yet.'));
  };

  const name = h('input', { class: 'input', placeholder: 'Personal' });
  const dir = h('input', { class: 'input mono', placeholder: '~/.azure-personal' });
  const tenant = h('input', { class: 'input mono', placeholder: 'optional — e.g. contoso.onmicrosoft.com' });
  let dirTouched = false;
  dir.addEventListener('input', () => { dirTouched = true; });
  name.addEventListener('input', () => { if (!dirTouched) dir.value = name.value ? '~/.azure-' + name.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : ''; });
  const add = async () => {
    try {
      const p = await api.profile.add({ name: name.value, configDir: dir.value || '~/.azure-' + name.value.toLowerCase(), tenant: tenant.value });
      S.profiles.push(p);
      name.value = ''; dir.value = ''; tenant.value = ''; dirTouched = false;
      draw(); render();
      toast(`Added “${p.name}”. Press Sign in to connect it.`, 'ok');
    } catch (e) { toast(e.message, 'error', 6000); }
  };

  const m = modal({
    title: 'Profiles & sign-in',
    subtitle: 'Each profile is its own Azure CLI folder, so work and personal accounts never mix.',
    width: 640,
    body: h('div', { class: 'form' },
      list,
      h('div', { class: 'sep' }),
      h('div', { class: 'strong' }, 'Add a profile'),
      h('div', { class: 'frow' }, h('label', { class: 'field' }, h('span', {}, 'Name'), name), h('label', { class: 'field' }, h('span', {}, 'CLI folder (AZURE_CONFIG_DIR)'), dir)),
      h('label', { class: 'field' }, h('span', {}, 'Tenant (needed for some personal Microsoft accounts)'), tenant),
      h('p', { class: 'muted sm' }, icon('info'), ' Sign-in opens your browser through ', h('code', {}, 'az login'), '. Halcyon never sees your password; it only asks the CLI for short-lived tokens.'),
      h('div', { class: 'row' }, h('span', { class: 'grow' }), h('button', { class: 'btn primary', onclick: add }, icon('plus'), 'Add Profile'))),
  });
  draw();
}
