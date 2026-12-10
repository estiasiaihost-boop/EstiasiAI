import { loader } from './loader.js';
// Analyze: three tabs (Past Paper, Lesson, Timetable). Numbers come from the server; text is only added as text nodes.
// Widths are set through the CSS object model (a style="" attribute would be blocked by our strict CSP).
import { h } from './dom.js';
import { barChart, categoryBars, ring, streak as streakView } from './charts.js';

const NS = 'http://www.w3.org/2000/svg';
export const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const kid of kids) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
};
const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const LOCK = '\u{1F512}';
export const card = (title, ...kids) => h('section', { class: 'pp-card' }, title ? h('h2', {}, title) : null, ...kids);
export const stat = (num, label, dark = false) => h('div', { class: `pp-stat${dark ? ' dark' : ''}` }, h('b', {}, num), h('span', {}, label));

/** A labelled bar: fill width is a percent. */
export function bar(label, percent, cls = '', right = '') {
  const fill = h('i', { class: cls });
  fill.style.width = `${Math.max(0, Math.min(100, percent || 0))}%`;
  return h('div', { class: 'an-row' }, h('span', { class: 'an-label' }, label), h('span', { class: 'pp-bar slim' }, fill), h('span', { class: 'an-val' }, right || `${percent}%`));
}

/** Questions per day for the last 14 days: right answers (green) with the rest stacked on top. */
function dayChart(days) {
  const W = 600; const H = 170; const L = 30; const B = 22; const T = 8;
  const max = Math.max(4, ...days.map((d) => d.questions));
  const top = Math.ceil(max / 4) * 4;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const slot = (W - L) / days.length;
  const bw = Math.min(26, slot * 0.6);
  const total = days.reduce((n, d) => n + d.questions, 0);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': `Questions per day, last 14 days: ${total} in total` });
  for (const v of [0, top / 2, top]) root.append(svg('line', { x1: L, x2: W, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 6, y: y(v) + 4, class: 'axis', 'text-anchor': 'end' }, v));
  days.forEach((d, i) => {
    const x = L + slot * i + (slot - bw) / 2;
    const g = svg('g', {}, svg('title', {}, `${d.date}: ${d.correct} right of ${d.questions}`));
    if (d.correct) g.append(svg('rect', { x, y: y(d.correct), width: bw, height: y(0) - y(d.correct), rx: 3, class: 'an-ok' }));
    if (d.questions > d.correct) g.append(svg('rect', { x, y: y(d.questions), width: bw, height: y(d.correct) - y(d.questions), rx: 3, class: 'an-no' }));
    root.append(g);
    if (i % 2 === 1 || i === days.length - 1) root.append(svg('text', { x: x + bw / 2, y: H - 6, class: 'axis', 'text-anchor': 'middle' }, d.date.slice(8)));
  });
  return root;
}

/** Score of each full paper (oldest to newest) as a line. */
export function scoreChart(scores) {
  const W = 600; const H = 190; const L = 34; const B = 24; const T = 10; const R = 14;
  const y = (v) => T + (H - T - B) * (1 - v / 100);
  const x = (i) => (scores.length === 1 ? (L + W - R) / 2 : L + ((W - L - R) * i) / (scores.length - 1));
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': `Paper scores: ${scores.map((s) => `${s.percent}%`).join(', ')}` });
  for (const v of [0, 50, 100]) root.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 6, y: y(v) + 4, class: 'axis', 'text-anchor': 'end' }, `${v}`));
  root.append(svg('polyline', { points: scores.map((s, i) => `${x(i)},${y(s.percent)}`).join(' '), class: 'an-line', fill: 'none' }));
  scores.forEach((s, i) => {
    root.append(svg('circle', { cx: x(i), cy: y(s.percent), r: 4.5, class: 'an-dot' }, svg('title', {}, `${s.label}: ${s.percent}% (${s.date})`)));
    if (scores.length <= 8 || i % Math.ceil(scores.length / 8) === 0) root.append(svg('text', { x: x(i), y: H - 6, class: 'axis', 'text-anchor': 'middle' }, s.date.slice(5)));
  });
  return root;
}

export function renderOverall(root, { session, subjects = [], go, back }) {
  const today = localDate();
  let tab = 'paper';
  let unlock = { answered: 0, lesson: 20, timetable: 100 };
  let seq = 0; // a slow old answer must not draw over the tab the student is on now
  const lessonUi = { subject: subjects[0] || 'Biology', medium: '' };
  const tabs = h('div', { class: 'pp-pills an-tabs', role: 'tablist' });
  const body = h('div', { class: 'pp-stack' });

  const get = async (path) => {
    const { status, data } = await session.call('GET', path);
    if (status !== 200 || !data?.ok) throw new Error('Could not load your numbers. Please try again.');
    return data;
  };
  const need = (key) => (key === 'lesson' ? unlock.lesson : key === 'timetable' ? unlock.timetable : 0);

  function drawTabs() {
    tabs.replaceChildren(...[['paper', 'Past Paper'], ['lesson', 'Lesson'], ['timetable', 'Timetable']].map(([key, label]) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(tab === key), class: `pp-pill${tab === key ? ' on' : ''}`, onclick: () => show(key),
    }, unlock.answered < need(key) ? `${LOCK} ` : '', label)));
  }

  function lockedCard(key) {
    const goal = need(key);
    const fill = h('i', {});
    fill.style.width = `${Math.min(100, Math.round((unlock.answered / goal) * 100))}%`;
    return card(`${LOCK} ${key === 'lesson' ? 'Lesson' : 'Timetable'} analysis is locked`,
      h('p', {}, `Answer ${goal} different questions to open it. You have done ${unlock.answered} so far, ${goal - unlock.answered} to go.`),
      h('div', { class: 'pp-bar' }, fill),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn', onclick: () => go('pp', subjects[0]) }, 'Practise past papers')));
  }

  async function show(key) {
    tab = key;
    drawTabs();
    const mine = ++seq;
    if (unlock.answered < need(key)) { body.replaceChildren(lockedCard(key)); return; }
    body.replaceChildren(loader('Loading...'));
    try {
      const node = key === 'paper' ? await paperTab() : key === 'lesson' ? await lessonTab() : await timetableTab();
      if (mine === seq) body.replaceChildren(node);
    } catch (e) {
      if (mine === seq) body.replaceChildren(h('div', { class: 'error', role: 'alert' }, e.message));
    }
  }

  // ---------------------------------------------------------------- Past Paper tab
  async function paperTab() {
    const d = await get(`/api/analyze/papers?today=${today}`);
    unlock = d.unlock;
    drawTabs();
    const t = d.today; const y = d.yesterday;
    const acc = t.questions ? Math.round((t.correct / t.questions) * 100) : null;
    const diff = t.questions - y.questions;
    const vs = !d.totals.questions ? 'Do your first quiz to start your numbers.'
      : `Yesterday you did ${y.questions} question${y.questions === 1 ? '' : 's'}. ${diff > 0 ? `Today is ${diff} more.` : diff < 0 ? `You can still beat it: ${-diff} more to match.` : 'Same as yesterday so far.'}`;
    const hero = h('section', { class: 'pp-hero' }, h('small', {}, 'TODAY'),
      h('div', { class: 'pp-stats' }, stat(t.questions, 'questions today'), stat(acc === null ? '-' : `${acc}%`, 'right today'), stat(d.streak.current, d.streak.current === 1 ? 'day streak' : 'day streak'), stat(d.wrongLeft, 'wrong to fix')),
      h('p', { class: 'pp-weak' }, vs));

    const trend = d.latest !== null && d.previous !== null
      ? h('p', { class: `an-trend ${d.latest >= d.previous ? 'up' : 'down'}` }, `${d.latest >= d.previous ? '▲' : '▼'} ${Math.abs(d.latest - d.previous)}% ${d.latest >= d.previous ? 'better' : 'lower'} than your paper before (${d.previous}% to ${d.latest}%)`) : null;
    const scores = card('Your paper scores',
      d.scores.length ? [scoreChart(d.scores), trend] : h('p', { class: 'muted' }, 'Sit a full paper and your scores will show here.'));

    const tt = d.totals;
    const totals = card('Your totals', h('div', { class: 'pp-stats' },
      stat(tt.questions, 'questions answered', true), stat(tt.percent === null ? '-' : `${tt.percent}%`, 'right overall', true),
      stat(tt.papers, 'full papers', true), stat(tt.secondsPerQuestion === null ? '-' : `${tt.secondsPerQuestion}s`, 'per question', true)));

    const st = d.structured;
    const structured = st && st.count
      ? card('Structured and essay', h('p', { class: 'muted' }, `${st.count} question${st.count === 1 ? '' : 's'} marked, average ${st.averagePercent}%. By lesson (marks earned out of marks available):`),
        ...st.byLesson.map((l) => bar(l.lesson, l.percent, l.percent >= 70 ? '' : l.percent >= 40 ? 'mid' : 'low', `${l.percent}%`)))
      : null;
    return h('div', { class: 'pp-stack' }, hero,
      card('Last 14 days', dayChart(d.days), h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw an-ok-sw' }), 'Right'), h('span', {}, h('i', { class: 'sw an-no-sw' }), 'Not right'))),
      scores, structured, totals, compareCard(d.comparison));
  }

  function compareCard(c) {
    if (!c.ready) {
      return card('You and other students', h('p', { class: 'muted' }, c.reason === 'you'
        ? `Answer ${c.need} more questions and we will show how you compare.`
        : `This opens when ${c.need} students are practising (${c.have} so far). Only averages are shown, never other students' names.`));
    }
    return card('You and other students',
      h('p', { class: 'an-big' }, `Top ${c.topPercent}%`), h('p', { class: 'muted' }, `of ${c.students} students (by how many answers are right)`),
      bar('You', c.yourPercent, '', `${c.yourPercent}%`), bar('Average', c.averagePercent, 'gray', `${c.averagePercent}%`));
  }

  // ---------------------------------------------------------------- Lesson tab
  async function lessonTab() {
    const q = `subject=${encodeURIComponent(lessonUi.subject)}&today=${today}${lessonUi.medium ? `&medium=${encodeURIComponent(lessonUi.medium)}` : ''}`;
    const d = await get(`/api/analyze/lessons?${q}`);
    lessonUi.medium = d.medium || '';
    const pick = (list, key) => h('div', { class: 'pp-pills' }, list.map((x) => h('button', { type: 'button', class: `pp-pill${lessonUi[key] === x ? ' on' : ''}`, onclick: () => { lessonUi[key] = x; if (key === 'subject') lessonUi.medium = ''; show('lesson'); } }, x)));
    const pickers = [subjects.length > 1 ? pick(subjects, 'subject') : null, d.mediums.length > 1 ? pick(d.mediums, 'medium') : null];
    if (!d.lessons.length) return h('div', { class: 'pp-stack' }, ...pickers, card('', h('p', { class: 'muted' }, `No ${lessonUi.subject} papers are uploaded yet.`)));

    const weak = card('Fix these first',
      d.weakest.length
        ? [h('ul', { class: 'an-weak' }, d.weakest.map((l) => h('li', {}, h('div', {}, h('b', {}, l.lesson), h('span', { class: 'muted' }, ` ${l.accuracy}% right, ${l.wrong} still wrong`)),
          h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => go('lesson', lessonUi.subject) }, 'Practise')))),
          ]
        : h('p', { class: 'muted' }, 'Answer at least 3 questions in a lesson and your weakest lessons will show here.'),
      d.notStarted.length ? h('p', { class: 'muted' }, `Not started yet: ${d.notStarted.join(', ')}.`) : null);

    const rows = d.lessons.map((l) => {
      const change = l.change === null ? null : h('span', { class: `an-chg ${l.change >= 0 ? 'up' : 'down'}` }, `${l.change >= 0 ? '▲' : '▼'} ${Math.abs(l.change)}% vs last week`);
      const peer = l.peerPercent === null ? null : h('span', { class: 'an-peer' }, `Others: ${l.peerPercent}%`);
      return h('li', { class: 'an-lesson' },
        h('div', { class: 'an-lhead' }, h('b', {}, l.lesson), h('span', { class: 'muted' }, `${l.correct} of ${l.total} right`)),
        bar('', l.percent, l.percent >= 70 ? '' : l.percent >= 40 ? 'mid' : 'low', `${l.percent}%`),
        h('div', { class: 'an-lmeta' }, l.accuracy === null ? h('span', { class: 'muted' }, 'Not started') : h('span', { class: 'muted' }, `${l.accuracy}% of answered are right`), change, peer));
    });
    return h('div', { class: 'pp-stack' }, ...pickers, weak, card(`${lessonUi.subject} lessons${d.medium ? ` (${d.medium})` : ''}`, h('ul', { class: 'an-lessons' }, rows),
      h('p', { class: 'muted' }, 'The bar shows how many of ALL questions in the lesson you have got right.')));
  }

  // ---------------------------------------------------------------- Timetable tab (your daily tasks)
  async function timetableTab() {
    const d = await get(`/api/stats?today=${today}&days=14`);
    return h('div', { class: 'pp-stack' },
      card('Tasks completed per day', barChart(d.perDay), h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw done' }), 'Done'), h('span', {}, h('i', { class: 'sw missed' }), 'Missed'))),
      card('Completion', ring(d.completion)), card('Streak', streakView(d.streak, d.perDay)), card('Time by category', categoryBars(d.timeByCategory)));
  }

  root.replaceChildren(h('div', { class: 'pp' }, back ? h('button', { type: 'button', class: 'pp-btn ghost', onclick: back }, '← Subjects') : null, h('h1', {}, 'Overall and timetable'), h('p', { class: 'muted' }, 'All subjects together, and your daily tasks.'), tabs, body));
  drawTabs();
  show('paper');
}
