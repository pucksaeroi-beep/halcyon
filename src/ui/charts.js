// Small hand-made SVG charts. One series each, so one hue (the accent) and no legend;
// text uses text tokens; every mark has a hover tooltip.
import { h } from './h.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Column with a 3px rounded top and a flat base on the baseline. */
function colPath(x, y, w, hgt, r = 3) {
  if (hgt <= 0) return '';
  r = Math.min(r, w / 2, hgt);
  return `M${x},${y + hgt} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + hgt} Z`;
}

/**
 * Daily columns. points: [{ label, value }]; fmt formats values for the tooltip and axis.
 * Returns an element that sizes to its container width.
 */
export function columnChart(points, { height = 120, fmt = String, days = 0 } = {}) {
  const wrap = h('div', { class: 'chart' });
  const tip = h('div', { class: 'chart-tip' });
  wrap.append(tip);
  const n = Math.max(points.length, days);
  const draw = () => {
    wrap.querySelector('svg')?.remove();
    const W = Math.max(200, wrap.clientWidth || 400);
    const H = height;
    const top = 8; const bottom = 18; const left = 2; const right = 2;
    const max = Math.max(...points.map((p) => p.value), 0.0001);
    const step = (W - left - right) / Math.max(n, 1);
    const bw = Math.max(2, Math.min(18, step - 2)); // 2px surface gap between neighbours
    const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img' });
    // recessive grid: baseline + half line
    const base = H - bottom;
    svg.append(svgEl('line', { x1: 0, x2: W, y1: base + 0.5, y2: base + 0.5, class: 'axis' }));
    svg.append(svgEl('line', { x1: 0, x2: W, y1: top + (base - top) / 2, y2: top + (base - top) / 2, class: 'grid' }));
    points.forEach((p, i) => {
      const hgt = (p.value / max) * (base - top);
      const x = left + i * step + (step - bw) / 2;
      const path = svgEl('path', { d: colPath(x, base - hgt, bw, hgt), class: 'mark' + (i === points.length - 1 ? ' last' : '') });
      const hit = svgEl('rect', { x: left + i * step, y: 0, width: step, height: H, class: 'hit' });
      hit.addEventListener('mouseenter', () => {
        path.classList.add('hover');
        tip.textContent = '';
        tip.append(h('b', {}, fmt(p.value)), h('span', {}, p.label));
        tip.style.left = Math.min(W - 120, Math.max(0, x + bw / 2 - 50)) + 'px';
        tip.classList.add('in');
      });
      hit.addEventListener('mouseleave', () => { path.classList.remove('hover'); tip.classList.remove('in'); });
      svg.append(path, hit);
    });
    // first / last date labels only (selective labels)
    if (points.length) {
      const a = svgEl('text', { x: left, y: H - 4, class: 'tick' }); a.textContent = points[0].label;
      const b = svgEl('text', { x: W - right, y: H - 4, class: 'tick', 'text-anchor': 'end' }); b.textContent = points.at(-1).label;
      svg.append(a, b);
    }
    wrap.prepend(svg);
  };
  let raf = 0;
  let lastW = 0;
  new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (wrap.clientWidth !== lastW) { lastW = wrap.clientWidth; draw(); } }); }).observe(wrap);
  return wrap;
}

/** Horizontal magnitude bars with the value as text (text ink, never the bar colour). */
export function barList(items, { fmt = String, max } = {}) {
  const top = max ?? Math.max(...items.map((i) => i.value), 0.0001);
  return h('div', { class: 'barlist' }, items.map((it) => h('div', { class: 'bar-row', title: `${it.label}: ${fmt(it.value)}` },
    h('div', { class: 'bar-label ell' }, it.label),
    h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: { width: Math.max(1.5, (it.value / top) * 100) + '%' } })),
    h('div', { class: 'bar-val' }, fmt(it.value)))));
}

/** Budget meter: status shown with a word + icon colour, not colour alone. */
export function meter(value, max) {
  const pct = max > 0 ? value / max : 0;
  const state = pct >= 1 ? 'critical' : pct >= 0.8 ? 'warning' : 'good';
  return h('div', { class: 'meter ' + state },
    h('div', { class: 'meter-track' }, h('div', { class: 'meter-fill', style: { width: Math.min(100, pct * 100) + '%' } })),
    h('div', { class: 'meter-label' }, h('span', { class: 'meter-state' }, state === 'critical' ? 'Over budget' : state === 'warning' ? 'Close to budget' : 'On track'), h('span', { class: 'muted' }, Math.round(pct * 100) + '% used')));
}
