// The four graphs, drawn with plain SVG/HTML (no libraries). Colors come from CSS variables (light and dark).
import { h } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const kid of kids) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
};
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const duration = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);
const dayLabel = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Graph 1: tasks completed per day (missed ones stacked on top, lighter). */
export function barChart(perDay) {
  const W = 600; const H = 190; const L = 30; const B = 24; const T = 8;
  const max = Math.max(1, ...perDay.map((d) => d.done + d.missed));
  const top = max <= 4 ? max : Math.ceil(max / 2) * 2;
  const slot = (W - L) / perDay.length;
  const bw = Math.max(4, Math.min(28, slot * 0.6));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const total = perDay.reduce((n, d) => n + d.done, 0);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': `Tasks completed per day: ${total} in the last ${perDay.length} days` });
  for (const v of [0, Math.round(top / 2), top].filter((x, i, a) => a.indexOf(x) === i)) {
    root.append(svg('line', { x1: L, x2: W, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 6, y: y(v) + 4, class: 'axis', 'text-anchor': 'end' }, v));
  }
  const every = perDay.length <= 14 ? 1 : perDay.length <= 30 ? 5 : 15;
  perDay.forEach((d, i) => {
    const x = L + slot * i + (slot - bw) / 2;
    const g = svg('g', {}, svg('title', {}, `${dayLabel(d.date)}: ${d.done} done, ${d.missed} missed`));
    if (d.done) g.append(svg('rect', { x, y: y(d.done), width: bw, height: y(0) - y(d.done), rx: 3, class: 'bar-done' }));
    if (d.missed) g.append(svg('rect', { x, y: y(d.done + d.missed), width: bw, height: y(d.done) - y(d.done + d.missed), rx: 3, class: 'bar-missed' }));
    root.append(g);
    if (i % every === 0 || i === perDay.length - 1) root.append(svg('text', { x: x + bw / 2, y: H - 6, class: 'axis', 'text-anchor': 'middle' }, perDay.length <= 7 ? dayLabel(d.date) : d.date.slice(8)));
  });
  return root;
}

/** Graph 2: time by category (estimated minutes of finished tasks), as labeled bars. */
export function categoryBars(list) {
  if (!list.length) return h('p', { class: 'muted' }, 'Finish a task and your time by category will show here.');
  const max = list[0].minutes;
  return h('ul', { class: 'catbars' }, list.map((c) => {
    const fill = h('span', { class: `catfill cat-${c.category}` });
    fill.style.width = `${Math.max(3, (c.minutes / max) * 100)}%`;
    return h('li', {}, h('span', { class: 'catname' }, cap(c.category)), h('span', { class: 'cattrack' }, fill), h('span', { class: 'catmin' }, duration(c.minutes)));
  }));
}

/** Graph 3: completion % as a ring. */
export function ring(completion) {
  const R = 46; const C = 2 * Math.PI * R;
  const pct = completion.percent;
  const arc = svg('circle', { cx: 60, cy: 60, r: R, class: 'ring-fill', 'stroke-dasharray': `${C * ((pct || 0) / 100)} ${C}`, transform: 'rotate(-90 60 60)', 'stroke-linecap': 'round' });
  const root = svg('svg', { viewBox: '0 0 120 120', class: 'ring', role: 'img', 'aria-label': pct === null ? 'No finished tasks yet' : `${pct} percent of tasks completed` },
    svg('circle', { cx: 60, cy: 60, r: R, class: 'ring-track' }), arc,
    svg('text', { x: 60, y: 66, 'text-anchor': 'middle', class: 'ring-text' }, pct === null ? '-' : `${pct}%`));
  return h('div', { class: 'ringwrap' }, root,
    h('ul', { class: 'counts' },
      h('li', {}, h('b', {}, completion.done), ' done'),
      h('li', {}, h('b', {}, completion.missed), ' missed'),
      h('li', {}, h('b', {}, completion.pending), ' still to do')));
}

/** Graph 4: streak (days in a row with at least one finished task) and the last 14 days. */
export function streak(s, perDay) {
  const last = perDay.slice(-14);
  return h('div', { class: 'streak' },
    h('div', { class: 'streak-num' }, h('b', {}, s.current), h('span', {}, s.current === 1 ? ' day streak' : ' day streak')),
    h('p', { class: 'muted' }, `Longest: ${s.longest} ${s.longest === 1 ? 'day' : 'days'}`),
    h('div', { class: 'dots', role: 'img', 'aria-label': `Last ${last.length} days: ${last.filter((d) => d.done > 0).length} with a finished task` },
      last.map((d) => h('i', { class: d.done > 0 ? 'on' : '', title: `${dayLabel(d.date)}: ${d.done} done` }))));
}
