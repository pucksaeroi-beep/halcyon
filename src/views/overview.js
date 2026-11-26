import { h, icon, clear, fmtMoney, copyText } from '../ui/h.js';
import { columnChart, barList, meter } from '../ui/charts.js';
import { CATEGORIES, catOf, typeInfo, regionName } from '../lib/catalog.js';
import { resourceIcon } from './list.js';

const api = window.halcyon;
const costCache = new Map(); // `${profile}|${sub}` → { at, data }

export function renderOverview(S, A) {
  const sub = S.subscriptions.find((s) => s.id === S.subId);
  const who = S.who[S.profileId];
  const counts = {};
  for (const r of S.resources) counts[catOf(r.type)] = (counts[catOf(r.type)] || 0) + 1;
  const regions = [...new Set(S.resources.map((r) => r.location).filter((l) => l && l !== 'global'))];
  const offer = sub?.offer || '';
  const plan = /FreeTrial/i.test(offer) ? 'Free Trial' : /MSDN|VS/i.test(offer) ? 'Visual Studio' : /PayAsYouGo|MS-AZR-0003P/i.test(offer) ? 'Pay-As-You-Go' : /Sponsored|Student/i.test(offer) ? 'Sponsored' : null;

  const costBox = h('div', { class: 'card cost-card' }, h('div', { class: 'card-head' }, h('span', {}, 'Cost this month'), h('span', { class: 'spin' })));
  const budgetBox = h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Budget')));
  const svcBox = h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Cost by service')));

  const recent = (S.app.recent || []).map((id) => S.resources.find((r) => r.id === id)).filter(Boolean).slice(0, 6);
  const rgCounts = {};
  for (const r of S.resources) rgCounts[r.group] = (rgCounts[r.group] || 0) + 1;

  const page = h('div', { class: 'overview' },
    h('div', { class: 'ov-head drag' },
      h('div', {},
        h('h1', {}, sub?.name || 'Overview'),
        h('div', { class: 'ov-sub' },
          plan ? h('span', { class: 'chip accent' }, plan) : null,
          who?.user ? h('span', { class: 'chip' }, icon('user'), who.user) : null,
          sub ? h('button', { class: 'chip mono click', title: 'Copy subscription ID', onclick: () => copyText(sub.id, 'Subscription ID copied') }, sub.id, icon('copy')) : null)),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn', onclick: () => A.portal() }, icon('external'), 'Azure Portal')),
    h('div', { class: 'ov-grid' },
      costBox,
      h('div', { class: 'ov-col' },
        h('div', { class: 'card stat-card' },
          h('div', { class: 'card-head' }, h('span', {}, 'Resources')),
          h('div', { class: 'stat-row' },
            stat(S.resources.length, 'resources'),
            stat(S.groups.length, 'groups'),
            stat(regions.length, regions.length === 1 ? 'region' : 'regions', regions.map(regionName).join(', ')))),
        budgetBox),
    ),
    h('div', { class: 'ov-grid' },
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Services')),
        h('div', { class: 'tiles' }, CATEGORIES.filter((c) => counts[c.key]).map((c) => h('button', { class: 'tile', style: { '--tint': c.tint }, onclick: () => A.nav('cat:' + c.key) },
          h('span', { class: 'rtile' }, icon(c.icon)), h('span', { class: 'tile-label' }, c.label), h('span', { class: 'tile-count' }, counts[c.key])))),
        !S.resources.length ? h('p', { class: 'muted pad' }, S.loading ? 'Loading…' : 'This subscription has no resources yet.') : null),
      svcBox),
    h('div', { class: 'ov-grid' },
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Recently opened')),
        recent.length ? h('div', { class: 'mini-list' }, recent.map((r) => h('button', { class: 'mini-row', onclick: () => A.open(r.id) }, resourceIcon(r.type, 'sm'), h('span', { class: 'ell grow' }, r.name), h('span', { class: 'muted sm ell' }, typeInfo(r.type).label))))
          : h('p', { class: 'muted pad' }, 'Resources you open show up here. Press ⌘K to jump to any resource.')),
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('span', {}, 'Resource groups')),
        h('div', { class: 'mini-list' }, S.groups.map((g) => h('button', { class: 'mini-row', onclick: () => A.nav('rg:' + g.name) }, h('span', { class: 'rtile sm', style: { '--tint': '#64748b' } }, icon('folder')), h('span', { class: 'ell grow' }, g.name), h('span', { class: 'muted sm' }, regionName(g.location)), h('span', { class: 'nav-count' }, rgCounts[g.name] || 0)))))),
  );

  loadCost(S, costBox, budgetBox, svcBox);
  return page;
}

function stat(n, label, title) {
  return h('div', { class: 'stat', title: title || null }, h('div', { class: 'stat-num' }, n), h('div', { class: 'stat-label' }, label));
}

async function loadCost(S, costBox, budgetBox, svcBox) {
  if (!S.subId) return;
  const key = `${S.profileId}|${S.subId}`;
  let data = costCache.get(key)?.at > Date.now() - 10 * 60 * 1000 ? costCache.get(key).data : null;
  if (!data) {
    try {
      data = await api.arm.cost(S.profileId, S.subId);
      costCache.set(key, { at: Date.now(), data });
    } catch (e) {
      clear(costBox).append(h('div', { class: 'card-head' }, h('span', {}, 'Cost this month')), h('p', { class: 'muted note' }, icon('info'), h('span', {}, e.message)));
      clear(svcBox).append(h('div', { class: 'card-head' }, h('span', {}, 'Cost by service')), h('p', { class: 'muted pad' }, '—'));
      clear(budgetBox).append(h('div', { class: 'card-head' }, h('span', {}, 'Budget')), h('p', { class: 'muted pad' }, '—'));
      return;
    }
  }
  const money = (n) => fmtMoney(n, data.currency);
  const month = new Date().toLocaleDateString('en-GB', { month: 'long' });
  const dayLabel = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const last = data.daily.at(-1);
  const b = data.budgets[0];

  if (data.costError) {
    clear(costBox).append(h('div', { class: 'card-head' }, h('span', {}, `Cost this month · ${month}`)),
      b?.spent != null ? h('div', { class: 'hero-num' }, money(b.spent), h('span', { class: 'hero-sub' }, `from budget “${b.name}”`)) : null,
      h('p', { class: 'muted note' }, icon('info'), h('span', {}, data.costError)));
  } else {
    clear(costBox).append(
      h('div', { class: 'card-head' }, h('span', {}, `Cost this month · ${month}`), h('span', { class: 'muted sm' }, 'Actual, may lag up to 24 h')),
      h('div', { class: 'hero-num' }, money(data.total), last ? h('span', { class: 'hero-sub' }, `${money(last.cost)} on ${dayLabel(last.date)}`) : null),
      data.daily.length ? columnChart(data.daily.map((d) => ({ label: dayLabel(d.date), value: d.cost })), { fmt: money, height: 130 }) : h('p', { class: 'muted' }, 'No usage recorded yet this month.'),
    );
  }

  clear(svcBox).append(h('div', { class: 'card-head' }, h('span', {}, 'Cost by service')),
    data.byService.length ? barList(data.byService.slice(0, 8).map((s) => ({ label: s.name, value: s.cost })), { fmt: money })
      : h('p', { class: 'muted pad' }, data.costError ? 'Not available for this subscription.' : 'Nothing billed yet.'));

  const spent = b ? b.spent ?? data.total ?? 0 : 0;
  clear(budgetBox).append(h('div', { class: 'card-head' }, h('span', {}, 'Budget'), b ? h('span', { class: 'muted sm' }, b.name) : null),
    b ? [h('div', { class: 'budget-num' }, h('b', {}, money(spent)), h('span', { class: 'muted' }, ` of ${money(b.amount)}${b.timeGrain === 'Monthly' ? ' this month' : ''}`)), meter(spent, b.amount)]
      : h('p', { class: 'muted pad' }, 'No budget yet. Create one in the Azure Portal → Cost Management → Budgets to get an email before you spend too much.'));
}
