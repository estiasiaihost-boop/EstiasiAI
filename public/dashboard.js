// The daily screen: add a task, tick it off, focus timer, sponsored posts and the four graphs.
import { h } from './dom.js';
import { barChart, cap, categoryBars, duration, ring, streak } from './charts.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const safeLink = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };

// Width is set through the CSS object model: a style="" attribute would be blocked by our strict CSP.
function alignBar(percent) {
  const fill = h('i', {});
  fill.style.width = `${percent}%`;
  return h('div', { class: 'alignbar', role: 'img', 'aria-label': `${percent} percent of finished time was on your goal` }, fill);
}

export function renderDashboard(root, { session, config, name, goalText = '', view = 'task' }) {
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
      window.dispatchEvent(new Event('estiasi-streak'));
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
    const goalBtn = t.onGoal === null || t.onGoal === undefined ? null
      : h('button', { type: 'button', class: `mini goalchip${t.onGoal ? ' on' : ''}`, 'aria-pressed': String(t.onGoal), title: 'Does this task help your goal?',
        onclick: () => patch(t.id, { onGoal: !t.onGoal }) }, t.onGoal ? 'On my goal' : 'Not my goal');
    const actions = t.status === 'pending'
      ? [h('button', { type: 'button', class: 'mini good', onclick: () => patch(t.id, { status: 'done' }) }, 'Done'),
         h('button', { type: 'button', class: 'mini', onclick: () => patch(t.id, { status: 'missed' }) }, 'Missed')]
      : [h('button', { type: 'button', class: 'mini', onclick: () => patch(t.id, { status: 'pending' }) }, 'Undo')];
    return h('li', { class: `task ${t.status}` },
      h('div', { class: 'tmain' }, h('span', { class: 'ttitle' }, t.title), h('span', { class: 'tmeta' }, `${duration(t.minutes)} · ${t.status}`)),
      h('div', { class: 'tactions' }, goalBtn, cat, actions, del));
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
    const ga = data.goalAlignment || { goalMinutes: 0, otherMinutes: 0, percent: null };
    graphs.replaceChildren(
      h('section', { class: 'card wide align' },
        h('h2', {}, 'Are your days moving you toward your goal?'),
        ga.percent === null
          ? h('p', { class: 'muted' }, goalText ? 'Finish a task to see how much of your time goes toward your goal.' : 'Add a goal to see how your time lines up with it.')
          : h('div', { class: 'alignrow' },
            h('div', { class: 'alignnum' }, h('b', {}, `${ga.percent}%`), h('span', {}, ' of your finished time')),
            alignBar(ga.percent),
            h('p', { class: 'muted' }, `${duration(ga.goalMinutes)} on your goal, ${duration(ga.otherMinutes)} on other things in the last ${days} days.`)),
        goalText ? h('p', { class: 'muted' }, `Your goal: ${goalText}`) : null),
      h('section', { class: 'card wide' }, h('h2', {}, 'Tasks completed per day'), barChart(data.perDay || []),
        h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw done' }), 'Done'), h('span', {}, h('i', { class: 'sw missed' }), 'Missed'))),
      h('section', { class: 'card' }, h('h2', {}, 'Time by category'), categoryBars(data.timeByCategory || [])),
      h('section', { class: 'card' }, h('h2', {}, 'Completion'), ring(data.completion || { done: 0, missed: 0, pending: 0, total: 0, percent: null })),
      h('section', { class: 'card' }, h('h2', {}, 'Streak'), streak(data.streak, data.perDay)));
  }

  // ---------------------------------------------------------------- sponsored posts
  const posts = h('section', { class: 'card', hidden: true }, h('h2', {}, 'Sponsored for you'));
  const postList = h('ul', { class: 'posts' });
  posts.append(postList);
  async function loadPosts() {
    const { status, data } = await session.call('GET', `/api/posts/my-feed?${q()}`);
    posts.hidden = false;
    if (status !== 200 || !data.posts?.length) { postList.replaceChildren(h('li', { class: 'muted' }, 'No posts right now.')); return; }
    postList.replaceChildren(...data.posts.map((p) => {
      const link = safeLink(p.contactLink);
      return h('li', { class: 'post' },
        h('div', { class: 'phead' }, h('b', {}, p.title), h('span', { class: 'sponsor' }, p.subject ? `${p.sponsorName} · ${p.subject}` : p.sponsorName)),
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

  // ---------------------------------------------------------------- weekly report
  const weekCard = h('section', { class: 'card wide', hidden: true }, h('h2', {}, 'Your week'));
  const weekBody = h('div', {});
  weekCard.append(weekBody);
  async function loadWeek() {
    const { status, data } = await session.call('GET', `/api/weekly?${q()}`);
    if (status !== 200) return;
    const a = data.thisWeek; const b = data.lastWeek;
    const delta = (x, y) => { if (!y && !x) return null; const d = x - y; return h('small', { class: d >= 0 ? 'week-up' : 'week-down' }, `${d >= 0 ? '\u25b2' : '\u25bc'} ${Math.abs(d)} vs last week`); };
    const cell = (value, label, d) => h('div', {}, h('b', {}, value), h('small', {}, label), d || null);
    weekBody.replaceChildren(
      h('div', { class: 'week-grid' },
        cell(a.tasksDone, 'tasks done', delta(a.tasksDone, b.tasksDone)),
        cell(duration(a.focusMinutes), 'focus time', null),
        cell(a.papers, 'papers / quizzes', delta(a.papers, b.papers)),
        cell(a.percent === null ? '-' : `${a.percent}%`, 'answers correct', a.percent !== null && b.percent !== null ? delta(a.percent, b.percent) : null),
        cell(`${a.storyDays}/7`, 'days with stories', null)),
      data.weakest ? h('p', { class: 'muted' }, `Focus next on ${data.weakest.subject}: ${data.weakest.percent}% correct this week.`) : h('p', { class: 'muted' }, 'Do a paper or quiz this week to see which subject needs more time.'),
      data.strongest ? h('p', { class: 'muted' }, `Strongest: ${data.strongest.subject} (${data.strongest.percent}%).`) : null);
    weekCard.hidden = false;
  }

  async function refresh() { await Promise.all([loadTasks(), loadStats(), view === 'task' ? loadWeek() : null]); }

  const greeting = h('section', { class: 'card wide' }, h('h1', {}, view === 'analyze' ? 'Analyze' : view === 'post' ? 'Posts' : `Hi ${name.split(' ')[0]}`),
    h('p', { class: 'muted' }, `Today is ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}.`), errorBox);
  const parts = {
    task: [greeting, h('section', { class: 'card' }, h('h2', {}, 'Add a task'), addForm), h('section', { class: 'card' }, h('h2', {}, "Today's tasks"), summary, list), timer, weekCard],
    post: [greeting, posts],
    analyze: [greeting, h('div', { class: 'wide rangebar' }, h('h2', {}, 'Your progress'), h('div', { class: 'ranges' }, rangeBtns)), graphs],
  }[view];
  root.replaceChildren(h('div', { class: 'dash' }, ...parts));
  if (view !== 'post') guard(refresh);
  if (view === 'post') guard(loadPosts);
}
