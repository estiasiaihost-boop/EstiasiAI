// Month calendar for the Timetable page. Every day is coloured by how the work went:
// green = everything done, amber = some done, red = nothing done (a day that has passed),
// outlined = planned, plain = nothing planned. Work = the weekly timetable events + the day's tasks.
// Beside it: the week summary, point by point.
import { h } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isoDate = (iso) => new Date(`${iso}T00:00:00`);
const plusDays = (iso, n) => { const d = isoDate(iso); d.setDate(d.getDate() + n); return ymd(d); };
const KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HEAD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const KEPT_DAYS = 14; // the server keeps ticks of the last 14 days
const cache = new Map(); // first grid day -> tasks of that 6-week grid (shown at once when you come back, then refreshed)
const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';

export function calendarSection({ session, getPlan, getLayout, getBlocks, getDone, getSel, onSelect }) {
  const today = ymd(new Date());
  let month = isoDate(getSel());
  month.setDate(1);

  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  const gridStart = () => plusDays(ymd(month), -month.getDay());
  const tasks = () => cache.get(gridStart()) || [];
  const byDate = (iso) => tasks().filter((t) => t.date === iso);

  /** { total, done, status } for one date. */
  function info(iso) {
    const plan = getPlan();
    const layout = getLayout();
    const key = KEYS[isoDate(iso).getDay()];
    const since = plan?.updatedAt ? ymd(new Date(plan.updatedAt)) : today;
    const counted = iso >= since && (iso > today || iso >= plusDays(today, -KEPT_DAYS));
    const evs = counted ? (getBlocks ? getBlocks(iso) : (layout?.days?.[key] || []).filter((b) => b.kind === 'event')) : [];
    const ticks = new Set(getDone()[iso] || []);
    const evDone = evs.filter((b) => ticks.has(`${key}|${b.start}|${b.title}`)).length;
    const ts = byDate(iso);
    const total = evs.length + ts.length;
    const done = evDone + ts.filter((t) => t.status === 'done').length;
    let status = 'none';
    if (total) status = done === total ? 'full' : done > 0 ? 'partial' : iso < today ? 'missed' : 'planned';
    return { total, done, status };
  }

  // ---------------------------------------------------------------- the month grid
  const title = h('h2', { class: 'cal-title' });
  const grid = h('div', { class: 'cal-grid', role: 'grid' });
  function drawGrid() {
    const sel = getSel();
    title.textContent = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const start = gridStart();
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const iso = plusDays(start, i);
      const inMonth = isoDate(iso).getMonth() === month.getMonth();
      const { total, done, status } = info(iso);
      cells.push(h('button', {
        type: 'button', role: 'gridcell', class: `cal-d ${status}${iso === sel ? ' sel' : ''}${iso === today ? ' today' : ''}${inMonth ? '' : ' off'}`,
        'aria-label': `${isoDate(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${total ? `, ${done} of ${total} done` : ''}`,
        'aria-pressed': String(iso === sel), onclick: () => onSelect(iso),
      }, h('b', {}, String(isoDate(iso).getDate())), total ? h('small', {}, `${done}/${total}`) : null));
    }
    grid.replaceChildren(...HEAD.map((x) => h('div', { class: 'cal-h' }, x)), ...cells);
  }
  async function load() {
    const start = gridStart();
    const { status, data } = await session.call('GET', `/api/tasks?today=${today}&from=${start}&to=${plusDays(start, 41)}`);
    if (status !== 200) return;
    cache.set(start, data.tasks);
    drawGrid();
  }
  const move = (n) => { month = new Date(month.getFullYear(), month.getMonth() + n, 1); drawGrid(); load().catch(() => {}); };
  const nav = h('div', { class: 'cal-nav' },
    h('button', { type: 'button', class: 'mini', 'aria-label': 'Previous month', onclick: () => move(-1) }, '‹'),
    h('button', { type: 'button', class: 'mini', onclick: () => { month = isoDate(today); month.setDate(1); onSelect(today); } }, 'Today'),
    h('button', { type: 'button', class: 'mini', 'aria-label': 'Next month', onclick: () => move(1) }, '›'));
  const legend = h('div', { class: 'legend cal-legend' },
    ...[['full', 'All done'], ['partial', 'Some done'], ['missed', 'Not done'], ['planned', 'Planned']].map(([c, l]) => h('span', {}, h('i', { class: `cal-sw ${c}` }), l)));
  const calCard = h('section', { class: 'card' }, h('small', { class: 'muted' }, 'Calendar'), h('div', { class: 'cal-top' }, title, nav), grid, legend);

  // ---------------------------------------------------------------- the week summary, point by point
  const sumList = h('ul', { class: 'cal-points' });
  const sumNums = h('div', { class: 'cal-sumnums' });
  const num = (n, label) => h('span', { class: 'cal-stat' }, h('b', {}, String(n)), h('small', { class: 'muted' }, label));
  async function drawSummary() {
    try {
      const { status, data } = await session.call('GET', `/api/weekplan/summary?today=${today}`);
      if (status !== 200) return;
      const f = data.facts;
      sumNums.replaceChildren(...(f ? [num(`${f.done}/${f.planned}`, 'Tasks done'), num(f.onTimeStart + f.onTimeEnd, 'On time'), num(f.lateStart + f.lateEnd, 'Late'), num(f.left, 'Left page')] : []));
      sumList.replaceChildren(...(data.points || []).map((t) => h('li', {}, t)));
    } catch { /* the summary is optional */ }
  }
  window.addEventListener('estiasi-week', drawSummary);
  const sumCard = h('aside', { class: 'card cal-extra' }, h('small', { class: 'muted' }, 'Last 7 days'), h('h2', {}, 'Week summary'), sumNums, sumList);

  drawGrid();
  drawSummary();
  load().catch(() => {});
  return h('div', { class: 'tt-split wide' }, calCard, sumCard);
}
