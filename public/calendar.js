// Month calendar for the Timetable page. Every day is coloured by how the work went:
// green = everything done, amber = some done, red = nothing done (a day that has passed),
// outlined = planned, plain = nothing planned. Work = the weekly timetable events + the day's tasks.
// Beside it: "Extra work" for the chosen day (the tasks of that date) with tick boxes and a quick add.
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

export function calendarSection({ session, getPlan, getLayout, getDone, getSel, onSelect }) {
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
    const evs = counted ? (layout?.days?.[key] || []).filter((b) => b.kind === 'event') : [];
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
    drawExtra();
  }
  const move = (n) => { month = new Date(month.getFullYear(), month.getMonth() + n, 1); drawGrid(); drawExtra(); load().catch(() => {}); };
  const nav = h('div', { class: 'cal-nav' },
    h('button', { type: 'button', class: 'mini', 'aria-label': 'Previous month', onclick: () => move(-1) }, '‹'),
    h('button', { type: 'button', class: 'mini', onclick: () => { month = isoDate(today); month.setDate(1); onSelect(today); } }, 'Today'),
    h('button', { type: 'button', class: 'mini', 'aria-label': 'Next month', onclick: () => move(1) }, '›'));
  const legend = h('div', { class: 'legend cal-legend' },
    ...[['full', 'All done'], ['partial', 'Some done'], ['missed', 'Not done'], ['planned', 'Planned']].map(([c, l]) => h('span', {}, h('i', { class: `cal-sw ${c}` }), l)));
  const calCard = h('section', { class: 'card' }, h('small', { class: 'muted' }, 'Calendar'), h('div', { class: 'cal-top' }, title, nav), grid, legend);

  // ---------------------------------------------------------------- extra work for the chosen day
  const extraList = h('ul', { class: 'tasks' });
  const extraTitle = h('h2', {});
  const taskIn = h('input', { type: 'text', maxlength: 120, placeholder: 'e.g. 5 push-ups', 'aria-label': 'Extra work' });
  const minIn = h('input', { type: 'number', min: 1, max: 720, value: 30, inputmode: 'numeric', 'aria-label': 'Minutes' });
  const addBtn = h('button', { class: 'primary', type: 'submit' }, 'Add');
  const form = h('form', { class: 'cal-add' }, taskIn, minIn, addBtn);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!taskIn.value.trim()) return;
    addBtn.disabled = true;
    try {
      showError('');
      const { status, data } = await session.call('POST', '/api/tasks', { title: taskIn.value, minutes: Number(minIn.value), date: getSel(), today });
      if (status !== 201) throw new Error(firstError(data));
      cache.set(gridStart(), [...tasks(), data.task]);
      taskIn.value = '';
      drawGrid(); drawExtra();
    } catch (e) { showError(e.message); }
    addBtn.disabled = false;
  });
  function drawExtra() {
    const sel = getSel();
    extraTitle.textContent = isoDate(sel).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    const list = byDate(sel);
    extraList.replaceChildren(...(list.length ? list.map((t) => {
      const box = h('input', { type: 'checkbox', class: 'tt-check', 'aria-label': `Done: ${t.title}` });
      box.checked = t.status === 'done';
      const li = h('li', { class: `task ${t.status}` });
      box.addEventListener('change', async () => {
        const want = box.checked;
        try {
          showError('');
          const { status, data } = await session.call('PATCH', `/api/tasks/${encodeURIComponent(t.id)}`, { status: want ? 'done' : 'pending', today });
          if (status !== 200) throw new Error(firstError(data));
          t.status = want ? 'done' : (t.date < today ? 'missed' : 'pending');
          window.dispatchEvent(new Event('estiasi-streak'));
          drawGrid(); drawExtra();
        } catch (e) { box.checked = !want; showError(e.message); }
      });
      const del = h('button', { type: 'button', class: 'mini', 'aria-label': `Delete ${t.title}` }, 'Delete');
      del.addEventListener('click', async () => {
        const { status } = await session.call('DELETE', `/api/tasks/${encodeURIComponent(t.id)}`);
        if (status !== 200) { showError('Could not delete the task.'); return; }
        cache.set(gridStart(), tasks().filter((x) => x.id !== t.id));
        drawGrid(); drawExtra();
      });
      li.append(h('div', { class: 'cal-trow' }, box, h('span', { class: 'ttitle' }, t.title), h('span', { class: 'tmeta' }, `${t.minutes}m`), del));
      return li;
    }) : [h('li', { class: 'muted' }, 'No extra work for this day yet.')]));
  }
  // ---------------------------------------------------------------- this week's summary (numbers from the server, text by AI or plain)
  const sumText = h('p', { class: 'cal-sumtext' });
  const sumNums = h('div', { class: 'cal-sumnums' });
  const sumBox = h('div', { class: 'cal-sum' }, h('h3', {}, 'This week'), sumNums, sumText);
  const num = (n, label) => h('span', { class: 'cal-stat' }, h('b', {}, String(n)), h('small', { class: 'muted' }, label));
  async function drawSummary() {
    try {
      const { status, data } = await session.call('GET', `/api/weekplan/summary?today=${today}`);
      if (status !== 200) return;
      const f = data.facts;
      sumNums.replaceChildren(...(f ? [num(`${f.done}/${f.planned}`, 'Tasks done'), num(f.lateStart + f.lateEnd, 'Late'), num(f.left, 'Left page'), num(`${f.extraDone}/${f.extraTotal}`, 'Extra work')] : []));
      sumText.textContent = data.text || '';
    } catch { /* the summary is optional */ }
  }
  window.addEventListener('estiasi-week', drawSummary);
  const extraCard = h('aside', { class: 'card cal-extra' }, h('small', { class: 'muted' }, 'Extra work for'), extraTitle, errorBox, extraList, form, sumBox);

  drawGrid();
  drawExtra();
  drawSummary();
  load().catch(() => {});
  return h('div', { class: 'tt-split wide' }, calCard, extraCard);
}
