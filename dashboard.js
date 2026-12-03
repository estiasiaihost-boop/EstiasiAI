// The daily screen: add a task, tick it off, focus timer, sponsored posts and the four graphs.
import { h } from './dom.js';
import { barChart, cap, categoryBars, duration, ring, streak } from './charts.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const safeLink = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };

export function renderDashboard(root, { session, config, name }) {
  const today = localDate();
  let days = 14;
  let timerId = null;

  const q = (extra) => `today=${today}${extra ? `&${extra}` : ''}`;
  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  const guard = async (fn) => { try { showError(''); await fn(); } catch (e) { showError(e.message); } };
  const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';

  // ---------------------------------------------------------------- add task
  const title = h('input', { type: 'text', name: 'title', maxlength: 120, placeholder: 'e.g. Read 20 pages' });
  const minutes = h('input', { type: 'number', name: 'minutes', min: 1, max: 720, value: 30, inputmode: 'numeric' });
  const date = h('input', { type: 'date', name: 'date', value: today });
  const add = h('button', { class: 'primary', type: 'submit' }, 'Add task');
  const addForm = h('form', { class: 'addform' },
    h('div', {}, h('label', {}, 'Task'), title),
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Time (minutes)'), minutes), h('div', {}, h('label', {}, 'Date'), date)),
    h('div', { class: 'actions' }, add), h('p', { class: 'muted' }, 'We pick a category for you. You can change it.'));
  addForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    add.disabled = true;
    await guard(async () => {
      const { status, data } = await session.call('POST', '/api/tasks', { title: title.value, minutes: Number(minutes.value), date: date.value, today });
      if (status !== 201) throw new Error(firstError(data));
      title.value = '';
      await refresh();
    });
    add.disabled = false;
    title.focus();
  });

  // ---------------------------------------------------------------- task list
  const list = h('ul', { class: 'tasks' });
  const summary = h('p', { class: 'muted' });
  async function patch(id, body) {
    await guard(async () => {
      const { status, data } = await session.call('PATCH', `/api/tasks/${encodeURIComponent(id)}`, { ...body, today });
      if (status !== 200) throw new Error(firstError(data));
      await refresh();
    });
  }
  function taskRow(t) {
    const cat = h('select', { 'aria-label': `Category for ${t.title}`, class: `catpick cat-${t.category}` },
      config.categories.map((c) => h('option', { value: c, selected: c === t.category }, cap(c))));
    cat.addEventListener('change', () => patch(t.id, { category: cat.value }));
    const del = h('button', { type: 'button', class: 'mini', 'aria-label': `Delete ${t.title}` }, 'Delete');
    del.addEventListener('click', () => guard(async () => {
      const { status } = await session.call('DELETE', `/api/tasks/${encodeURIComponent(t.id)}`);
      if (status !== 200) throw new Error('Could not delete the task.');
      await refresh();
    }));
    const actions = t.status === 'pending'
      ? [h('button', { type: 'button', class: 'mini good', onclick: () => patch(t.id, { status: 'done' }) }, 'Done'),
         h('button', { type: 'button', class: 'mini', onclick: () => patch(t.id, { status: 'missed' }) }, 'Missed')]
      : [h('button', { type: 'button', class: 'mini', onclick: () => patch(t.id, { status: 'pending' }) }, 'Undo')];
    return h('li', { class: `task ${t.status}` },
      h('div', { class: 'tmain' }, h('span', { class: 'ttitle' }, t.title), h('span', { class: 'tmeta' }, `${duration(t.minutes)} · ${t.status}`)),
      h('div', { class: 'tactions' }, cat, actions, del));
  }
  let taskSeq = 0;
  let statSeq = 0; // a slow older answer must not overwrite a newer one
  async function loadTasks() {
    const my = ++taskSeq;
    const { status, data } = await session.call('GET', `/api/tasks?${q(`from=${today}&to=${today}`)}`);
    if (my !== taskSeq) return;
    if (status !== 200) throw new Error('Could not load your tasks.');
    list.replaceChildren(...(data.tasks.length ? data.tasks.map(taskRow) : [h('li', { class: 'muted' }, 'No tasks for today yet. Add your first one above.')]));
    const done = data.tasks.filter((t) => t.status === 'done').length;
    summary.textContent = data.tasks.length ? `${done} of ${data.tasks.length} done today` : '';
  }

  // ---------------------------------------------------------------- graphs
  const graphs = h('div', { class: 'graphs' });
  const rangeBtns = [7, 14, 30].map((n) => h('button', { type: 'button', class: `mini${n === days ? ' on' : ''}`, 'aria-pressed': String(n === days), onclick: () => { days = n; rangeBtns.forEach((b, i) => { const on = [7, 14, 30][i] === days; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); guard(loadStats); } }, `${n} days`));
  async function loadStats() {
    const my = ++statSeq;
    const { status, data } = await session.call('GET', `/api/stats?${q(`days=${days}`)}`);
    if (my !== statSeq) return;
    if (status !== 200) throw new Error('Could not load your graphs.');
    graphs.replaceChildren(
      h('section', { class: 'card wide' }, h('h2', {}, 'Tasks completed per day'), barChart(data.perDay),
        h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw done' }), 'Done'), h('span', {}, h('i', { class: 'sw missed' }), 'Missed'))),
      h('section', { class: 'card' }, h('h2', {}, 'Time by category'), categoryBars(data.timeByCategory)),
      h('section', { class: 'card' }, h('h2', {}, 'Completion'), ring(data.completion)),
      h('section', { class: 'card' }, h('h2', {}, 'Streak'), streak(data.streak, data.perDay)));
  }

  // ---------------------------------------------------------------- sponsored posts
  const posts = h('section', { class: 'card', hidden: true }, h('h2', {}, 'Sponsored for you'));
  const postList = h('ul', { class: 'posts' });
  posts.append(postList);
  async function loadPosts() {
    const { status, data } = await session.call('GET', `/api/posts/my-feed?${q()}`);
    if (status !== 200 || !data.posts?.length) { posts.hidden = true; return; }
    posts.hidden = false;
    postList.replaceChildren(...data.posts.map((p) => {
      const link = safeLink(p.contactLink);
      return h('li', { class: 'post' },
        h('div', { class: 'phead' }, h('b', {}, p.title), h('span', { class: 'sponsor' }, p.sponsorName)),
        h('p', {}, p.description),
        link ? h('a', { href: link, target: '_blank', rel: 'noopener noreferrer sponsored' }, 'Contact sponsor') : null);
    }));
  }

  // ---------------------------------------------------------------- focus timer
  const TOTAL = 25 * 60;
  let left = TOTAL;
  const clock = h('div', { class: 'clock', role: 'timer', 'aria-live': 'off' }, '25:00');
  const start = h('button', { type: 'button', class: 'primary' }, 'Start');
  const reset = h('button', { type: 'button' }, 'Reset');
  const draw = () => { clock.textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)}`; };
  const stop = () => { clearInterval(timerId); timerId = null; start.textContent = left === TOTAL || left === 0 ? 'Start' : 'Resume'; };
  start.addEventListener('click', () => {
    if (timerId) { stop(); start.textContent = 'Resume'; return; }
    if (left === 0) left = TOTAL;
    start.textContent = 'Pause';
    timerId = setInterval(() => { left -= 1; draw(); if (left <= 0) { left = 0; stop(); clock.textContent = 'Done!'; start.textContent = 'Start'; } }, 1000);
  });
  reset.addEventListener('click', () => { stop(); left = TOTAL; draw(); start.textContent = 'Start'; });
  const timer = h('section', { class: 'card' }, h('h2', {}, 'Focus timer'), clock, h('div', { class: 'actions center' }, start, reset), h('p', { class: 'muted center' }, '25 minutes of focus, then a short break.'));

  async function refresh() { await Promise.all([loadTasks(), loadStats()]); }

  root.replaceChildren(
    h('div', { class: 'dash' },
      h('section', { class: 'card wide' }, h('h1', {}, `Hi ${name.split(' ')[0]}`), h('p', { class: 'muted' }, `Today is ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}.`), errorBox),
      h('section', { class: 'card' }, h('h2', {}, 'Add a task'), addForm),
      h('section', { class: 'card' }, h('h2', {}, "Today's tasks"), summary, list),
      timer, posts,
      h('div', { class: 'wide rangebar' }, h('h2', {}, 'Your progress'), h('div', { class: 'ranges' }, rangeBtns)),
      graphs));
  guard(refresh);
  guard(loadPosts);
}
