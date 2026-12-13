// Timetable: today's (or tomorrow's) tasks laid out on a clock, with free gaps, a "now" marker and quick add.
import { h } from './dom.js';
import { cap, duration } from './charts.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

export function renderTimetable(root, { session, config }) {
  const today = ymd(new Date());
  const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return ymd(d); })();
  let date = today;
  let seq = 0;
  let tick = null;
  let last = null;

  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  const guard = async (fn) => { try { showError(''); await fn(); } catch (e) { showError(e.message); } };
  const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';

  // ---------------------------------------------------------------- quick add
  const title = h('input', { type: 'text', name: 'title', maxlength: 120, placeholder: 'e.g. Physics past paper' });
  const minutes = h('input', { type: 'number', name: 'minutes', min: 1, max: 720, value: 45, inputmode: 'numeric' });
  const start = h('input', { type: 'time', name: 'start' });
  const add = h('button', { class: 'primary', type: 'submit' }, 'Add to timetable');
  const form = h('form', { class: 'addform' },
    h('div', {}, h('label', {}, 'Task'), title),
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Time (minutes)'), minutes), h('div', {}, h('label', {}, 'Start time (optional)'), start)),
    h('div', { class: 'actions' }, add),
    h('p', { class: 'muted' }, 'No start time? We put it in the first free gap.'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    add.disabled = true;
    await guard(async () => {
      const body = { title: title.value, minutes: Number(minutes.value), date, today };
      if (start.value) body.start = start.value;
      const { status, data } = await session.call('POST', '/api/tasks', body);
      if (status !== 201) throw new Error(firstError(data));
      title.value = '';
      start.value = '';
      await load();
    });
    add.disabled = false;
    title.focus();
  });

  // ---------------------------------------------------------------- day switch
  const dayBtn = (label, value) => h('button', { type: 'button', class: `mini${value === date ? ' on' : ''}`, 'aria-pressed': String(value === date),
    onclick: () => { date = value; draw(); guard(load); } }, label);
  const dayBar = h('div', { class: 'tt-days' });
  const drawDays = () => dayBar.replaceChildren(dayBtn('Today', today), dayBtn('Tomorrow', tomorrow));

  // ---------------------------------------------------------------- timeline
  const summary = h('div', { class: 'tt-summary' });
  const line = h('ol', { class: 'tt-line' });
  const loose = h('div', { class: 'tt-loose', hidden: true });

  async function patch(id, body) {
    await guard(async () => {
      const { status, data } = await session.call('PATCH', `/api/tasks/${encodeURIComponent(id)}`, { ...body, today });
      if (status !== 200) throw new Error(firstError(data));
      window.dispatchEvent(new Event('estiasi-streak'));
      await load();
    });
  }
  const remove = (id) => guard(async () => {
    const { status } = await session.call('DELETE', `/api/tasks/${encodeURIComponent(id)}`);
    if (status !== 200) throw new Error('Could not delete the task.');
    await load();
  });

  function row(it, isNow) {
    const actions = it.status === 'pending'
      ? [h('button', { type: 'button', class: 'mini good', onclick: () => patch(it.id, { status: 'done' }) }, 'Done'),
         h('button', { type: 'button', class: 'mini', onclick: () => patch(it.id, { status: 'missed' }) }, 'Missed')]
      : [h('button', { type: 'button', class: 'mini', onclick: () => patch(it.id, { status: 'pending' }) }, 'Undo')];
    const flags = [
      it.overlap ? h('span', { class: 'tt-flag bad' }, 'Overlaps another task') : null,
      it.late ? h('span', { class: 'tt-flag' }, 'Time has passed') : null,
      !it.timed ? h('span', { class: 'tt-flag soft' }, 'Auto time') : null,
    ];
    return h('li', { class: `tt-item ${it.status}${isNow ? ' now' : ''}${it.overlap ? ' clash' : ''}` },
      h('div', { class: 'tt-time' }, h('b', {}, it.start), h('small', {}, it.end)),
      h('div', { class: 'tt-card' },
        h('div', { class: 'tt-top' }, h('span', { class: 'ttitle' }, it.title), h('span', { class: `tt-cat cat-${it.category}` }, cap(it.category))),
        h('div', { class: 'tmeta' }, `${duration(it.minutes)} · ${it.status}`, ...flags),
        h('div', { class: 'tactions' }, ...actions, h('button', { type: 'button', class: 'mini', 'aria-label': `Delete ${it.title}`, onclick: () => remove(it.id) }, 'Delete'))));
  }

  function draw() {
    drawDays();
    const data = last;
    if (!data) return;
    const live = date === today ? nowMinutes() : null;
    const nowIdx = live === null ? -1 : data.items.findIndex((it) => it.status === 'pending' && it.endMin > live);
    const rows = [];
    let cursor = null;
    data.items.forEach((it, i) => {
      if (cursor !== null && it.startMin - cursor >= 20 && it.status === 'pending') rows.push(h('li', { class: 'tt-gap' }, `Free: ${duration(it.startMin - cursor)} (${hhmm(cursor)} to ${it.start})`));
      rows.push(row(it, i === nowIdx));
      cursor = Math.max(cursor ?? 0, it.endMin);
    });
    line.replaceChildren(...(rows.length ? rows : [h('li', { class: 'muted' }, date === today ? 'Nothing planned for today yet. Add your first task above.' : 'Nothing planned for tomorrow yet.')]));

    const done = data.items.filter((it) => it.status === 'done').length;
    const total = data.items.length + data.unplaced.length;
    const next = nowIdx >= 0 ? data.items[nowIdx] : null;
    summary.replaceChildren(
      h('div', {}, h('b', {}, `${done}/${total}`), h('small', {}, 'tasks done')),
      h('div', {}, h('b', {}, duration(data.doneMinutes)), h('small', {}, `of ${duration(data.totalMinutes)} planned`)),
      h('div', {}, h('b', {}, next ? next.start : '-'), h('small', {}, next ? `next: ${next.title}` : 'nothing left')));

    loose.hidden = !data.unplaced.length;
    loose.replaceChildren(...(data.unplaced.length
      ? [h('h3', {}, 'No room left in the day'), h('p', { class: 'muted' }, 'These tasks do not fit before midnight. Make them shorter or move them to tomorrow.'),
         h('ul', { class: 'tasks' }, data.unplaced.map((u) => h('li', { class: 'task' }, h('span', { class: 'ttitle' }, u.title), h('span', { class: 'tmeta' }, ` ${duration(u.minutes)}`))))]
      : []));
  }

  async function load() {
    const my = ++seq;
    const { status, data } = await session.call('GET', `/api/timetable?today=${today}&date=${date}&now=${hhmm(nowMinutes())}`);
    if (my !== seq) return;
    if (status !== 200) throw new Error('Could not load your timetable.');
    last = data;
    draw();
  }

  const head = h('section', { class: 'card wide' }, h('h1', {}, 'Timetable'),
    h('p', { class: 'muted' }, `${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}. Your tasks, in order, on the clock.`), dayBar, errorBox);
  root.replaceChildren(h('div', { class: 'dash' }, head,
    h('section', { class: 'card' }, h('h2', {}, 'Add a task'), form),
    h('section', { class: 'card' }, h('h2', {}, 'Summary'), summary),
    h('section', { class: 'card wide' }, h('h2', {}, 'Your day'), line, loose)));
  drawDays();
  guard(load);
  tick = setInterval(() => { if (last) draw(); }, 60000); // keeps "next" and "time has passed" fresh
  return () => { clearInterval(tick); tick = null; };
}
