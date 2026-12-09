// Analyze: pick one of your three subjects, then see that subject's dashboard.
// All numbers come from /api/analyze/subject (counted in code). Text is added only as text nodes.
import { h } from './dom.js';
import { card, renderOverall, scoreChart, stat } from './analyze.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const PERIODS = [[7, '7 days'], [30, '30 days'], [0, 'All time']];
const PRACTICE = [['all', 'All practice'], ['papers', 'Past papers'], ['lessons', 'Lessons']];
const BAND = { veryweak: 'Very weak', weak: 'Weak', average: 'Average', good: 'Good', strong: 'Strong', few: 'Not enough data' };
const LEVELS = [[1, '0-20%', 'Very weak'], [2, '21-40%', 'Weak'], [3, '41-60%', 'Average'], [4, '61-80%', 'Good'], [5, '81-100%', 'Strong']];
const MODE = { full: 'Full paper', retry: 'Retry', lesson: 'Lesson quiz', 'lesson-wrong': 'Wrong quiz' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const level = (p) => (p === null || p === undefined ? 0 : p <= 20 ? 1 : p <= 40 ? 2 : p <= 60 ? 3 : p <= 80 ? 4 : 5);

/** The five colours, red to green, with what each one means. */
function legend(extra) {
  return h('div', { class: 'an-legend', 'aria-label': 'Colour meaning' }, ...LEVELS.map(([n, range, name]) => h('span', {}, h('i', { class: `lv lv${n}` }), `${range} ${name}`)), extra ? h('span', {}, h('i', { class: 'lv lv0' }), extra) : null);
}
const chip = (text, lv) => h('span', { class: `an-chip lv${lv}` }, text);
const counts = (c) => h('div', { class: 'an-counts' }, [['Total', c.total], ['Done', c.total - c.toDo], ['Right', c.correct ?? c.right], ['Wrong', c.wrong], ['To do', c.toDo]].map(([k, v]) => h('span', {}, h('b', {}, v), ` ${k}`)));
/** A bar coloured by its percent (width set through the CSS object model; inline style attributes are blocked by our CSP). */
function cbar(percent, right) {
  const fill = h('i', { class: `lv${level(percent)}` });
  fill.style.width = `${percent === null ? 0 : Math.max(2, Math.min(100, percent))}%`;
  return h('div', { class: 'an-row' }, h('span', { class: 'an-label' }), h('span', { class: 'pp-bar slim' }, fill), h('span', { class: 'an-val' }, right));
}

/** Month calendar: each day you practised is coloured by how many answers were right that day. */
function calendar(entries) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const last = entries.length ? entries[entries.length - 1].date : localDate();
  let year = Number(last.slice(0, 4)); let month = Number(last.slice(5, 7)) - 1;
  const title = h('b', { class: 'cal-title' });
  const grid = h('div', { class: 'cal-grid' });
  const info = h('p', { class: 'muted cal-info' }, 'Tap a day to see its numbers.');
  const draw = () => {
    title.textContent = `${MONTHS[month]} ${year}`;
    const first = new Date(Date.UTC(year, month, 1)); const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7; // week starts Monday
    const cells = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => h('span', { class: 'cal-dow' }, d));
    for (let i = 0; i < lead; i += 1) cells.push(h('span', { class: 'cal-pad' }));
    for (let day = 1; day <= days; day += 1) {
      const date = `${year}-${pad(month + 1)}-${pad(day)}`; const e = byDate.get(date);
      const b = h('button', { type: 'button', class: `cal-day lv${e ? e.level : 0}${date === localDate() ? ' today' : ''}`, 'aria-label': e ? `${date}: ${e.questions} questions, ${e.correct} right` : `${date}: no practice` }, String(day));
      b.addEventListener('click', () => { info.textContent = e ? `${date}: ${e.questions} question${e.questions === 1 ? '' : 's'} answered, ${e.correct} right (${e.accuracy}% average).` : `${date}: no practice.`; });
      cells.push(b);
    }
    grid.replaceChildren(...cells);
  };
  const move = (n) => { month += n; if (month < 0) { month = 11; year -= 1; } if (month > 11) { month = 0; year += 1; } draw(); };
  draw();
  return h('div', {}, h('div', { class: 'cal-head' }, h('button', { type: 'button', class: 'pp-btn ghost', 'aria-label': 'Previous month', onclick: () => move(-1) }, '‹'), title, h('button', { type: 'button', class: 'pp-btn ghost', 'aria-label': 'Next month', onclick: () => move(1) }, '›')), grid, info, legend('No practice'));
}
const hours = (s) => (s >= 3600 ? `${Math.round(s / 360) / 10}h` : `${Math.round(s / 60)}m`);
const dash = (v, suffix = '') => (v === null || v === undefined ? '-' : `${v}${suffix}`);

export function renderAnalyze(root, ctx) {
  const { session, subjects = [], go } = ctx;
  const today = localDate();
  const state = { subject: null, days: 30, practice: 'all', paperId: null };
  let seq = 0;

  function picker() {
    seq += 1;
    const cards = subjects.map((s) => h('button', { type: 'button', class: 'an-subject', onclick: () => { state.subject = s; subjectView(); } },
      h('b', {}, s), h('span', {}, 'Score, weak lessons and progress'), h('i', { 'aria-hidden': 'true' }, '→')));
    root.replaceChildren(h('div', { class: 'pp' }, h('h1', {}, 'Analyze'),
      h('p', { class: 'muted' }, 'SELECT A SUBJECT TO VIEW YOUR PERFORMANCE'),
      h('div', { class: 'an-subjects' }, ...cards),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => renderOverall(root, { session, subjects, go, back: picker }) }, 'Overall numbers and daily tasks'))));
  }

  function filters(redraw) {
    const seg = (list, key) => h('div', { class: 'pp-seg', role: 'group' }, list.map(([v, label]) => h('button', { type: 'button', class: state[key] === v ? 'on' : '', 'aria-pressed': String(state[key] === v), onclick: () => { state[key] = v; redraw(); } }, label)));
    return h('div', { class: 'an-filters' },
      h('div', {}, h('small', { class: 'muted' }, 'ANALYSIS PERIOD'), seg(PERIODS, 'days')),
      h('div', {}, h('small', { class: 'muted' }, 'PRACTICE TYPE'), seg(PRACTICE, 'practice')));
  }

  async function subjectView() {
    const mine = ++seq;
    const head = h('div', { class: 'an-head' },
      h('button', { type: 'button', class: 'pp-btn ghost', onclick: picker }, '← Subjects'),
      subjects.length > 1 ? h('div', { class: 'pp-pills' }, subjects.map((s) => h('button', { type: 'button', class: `pp-pill${state.subject === s ? ' on' : ''}`, onclick: () => { state.subject = s; subjectView(); } }, s))) : null);
    const body = h('div', { class: 'pp-stack' }, h('p', { class: 'muted' }, 'Loading...'));
    root.replaceChildren(h('div', { class: 'pp' }, head, h('h1', {}, state.subject), h('p', { class: 'muted' }, 'Your academic performance'), filters(subjectView), body));
    try {
      const q = `subject=${encodeURIComponent(state.subject)}&days=${state.days}&practice=${state.practice}&today=${today}`;
      const { status, data } = await session.call('GET', `/api/analyze/subject?${q}`);
      if (mine !== seq) return;
      if (status !== 200 || !data?.ok) throw new Error('Could not load your numbers. Please try again.');
      body.replaceChildren(...sections(data).filter(Boolean));
    } catch (e) {
      if (mine === seq) body.replaceChildren(h('div', { class: 'error', role: 'alert' }, e.message));
    }
  }

  const practise = (view) => go(view, state.subject);

  function sections(d) {
    if (!d.hasData) {
      return [card('', h('p', { class: 'an-big' }, 'No numbers yet'), h('p', { class: 'muted' }, `Do your first ${d.subject} quiz and this page will show your score, weak lessons and mistakes.`),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn', onclick: () => practise('pp') }, 'Start a past paper'), h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => practise('lesson') }, 'Practise a lesson')))];
    }
    return [overview(d), papersCard(d), advisor(d), scoreCard(d), weakCard(d), mistakeCard(d), lessonsCard(d), activityCard(d)];
  }

  function overview(d) {
    const o = d.overview; const qn = d.questions;
    const change = o.change === null ? null : h('small', { class: `an-chg ${o.change >= 0 ? 'up' : 'down'}` }, `${o.change >= 0 ? '▲' : '▼'} ${Math.abs(o.change)}% vs the period before`);
    return h('section', { class: 'pp-hero' }, h('small', {}, 'OVERVIEW'),
      h('div', { class: 'pp-stats' },
        h('div', { class: 'pp-stat' }, h('b', {}, dash(o.averageScore, '%')), h('span', {}, 'average paper score'), change),
        stat(o.papersCompleted, `papers completed (${o.paperAttempts} attempt${o.paperAttempts === 1 ? '' : 's'})`),
        stat(qn.mastered, `questions mastered (${dash(qn.masteredPercentOfAttempted, '%')} of attempted)`),
        stat(hours(o.studySeconds), 'study time')),
      h('p', { class: 'pp-weak' }, `All ${d.subject} questions: ${qn.total} in total, ${qn.uniqueAttempted} done, ${qn.mastered} right, ${qn.stillWrong} wrong, ${qn.notAttempted} still to do. Answers in this period: ${o.answersGiven} given, ${o.answersRight} right (${dash(o.accuracy, '%')} average).`));
  }

  function advisor(d) {
    if (!d.advice.length) return card('Study advisor', h('p', { class: 'muted' }, 'Nothing urgent. Keep practising to keep your lessons strong.'));
    return card('Study advisor', h('ul', { class: 'an-weak' }, d.advice.map((a) => h('li', {}, h('div', {}, a.text),
      h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => practise(a.view) }, a.view === 'pp' ? 'Open papers' : 'Practise')))));
  }

  function scoreCard(d) {
    if (!d.scores.length) return card('Score progress', h('p', { class: 'muted' }, 'Sit a full past paper in this period and your scores will show here.'));
    const g = d.growth === null ? null : h('p', { class: `an-trend ${d.growth >= 0 ? 'up' : 'down'}` }, `${d.growth >= 0 ? '▲' : '▼'} ${Math.abs(d.growth)}% from your first to your latest paper in this period`);
    return card('Score progress', scoreChart(d.scores), g);
  }

  function weakCard(d) {
    const w = d.weakest;
    if (!w) return card('Weakest lesson', h('p', { class: 'muted' }, 'Answer at least 3 questions in a lesson and your weakest lesson will show here.'));
    return card('Weakest lesson', h('p', { class: 'an-big' }, w.lesson), h('p', { class: 'muted' }, `Accuracy ${w.accuracy}% (${w.correct} right out of ${w.answered} answered)`),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn', onclick: () => practise('lesson') }, 'Practise this lesson →')));
  }

  function mistakeCard(d) {
    const m = d.mistakes;
    return card('Your mistake report', h('div', { class: 'pp-stats' },
      stat(m.repeatedly, 'wrong more than once', true), stat(m.fixed, 'wrong before, now right', true), stat(m.stillWrong, 'wrong, still to fix', true), stat(m.notMastered, 'not yet mastered', true)),
      m.byLesson.length ? h('div', {}, h('p', { class: 'muted' }, 'Most wrong answers by lesson:'), ...m.byLesson.map((l) => h('p', { class: 'an-mrow' }, `${l.lesson}: ${l.wrong}`))) : null,
      h('p', { class: 'muted' }, 'Mistake numbers cover all your practice in this subject, not only the period you picked.'));
  }

  function lessonsCard(d) {
    const rows = d.lessons.map((l) => h('li', { class: 'an-lesson' },
      h('div', { class: 'an-lhead' }, h('b', {}, l.lesson), chip(l.answered === 0 ? 'Not started' : LEVELS[l.level - 1][2], l.level || 0)),
      cbar(l.accuracy, l.accuracy === null ? '-' : `${l.accuracy}%`),
      counts(l),
      l.answered ? h('p', { class: 'muted an-note' }, `Average ${l.accuracy}%: ${l.correct} right out of ${l.answered} answered. ${l.toDo} of ${l.total} questions still to do.`) : null));
    return card('Lesson performance', h('p', { class: 'muted' }, 'Bar and colour show your average (right out of answered). Weakest first.'), legend(), h('ul', { class: 'an-lessons' }, rows));
  }

  function papersCard(d) {
    if (!d.papers.length) return null;
    const rows = d.papers.map((p) => h('li', { class: 'an-paper' },
      h('div', { class: 'an-phead' }, h('b', {}, `${p.year}${p.medium ? ` (${p.medium})` : ''}`), p.lastScore === null ? h('span', { class: 'muted' }, 'Not attempted as a full paper') : chip(`Last ${p.lastScore}%`, p.lastLevel)),
      counts(p),
      h('p', { class: 'muted an-note' }, `${p.attempts} attempt${p.attempts === 1 ? '' : 's'}${p.bestScore === null ? '' : `, best ${p.bestScore}%, average ${p.averageScore}%`}`),
      h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { state.paperId = p.id; paperView(); } }, 'View analysis →')));
    return card('Past papers', h('p', { class: 'muted' }, 'Tap a paper to see everything about it.'), h('ul', { class: 'an-papers' }, rows));
  }

  async function paperView() {
    const mine = ++seq;
    const back = h('button', { type: 'button', class: 'pp-btn ghost', onclick: subjectView }, `← ${state.subject}`);
    const body = h('div', { class: 'pp-stack' }, h('p', { class: 'muted' }, 'Loading...'));
    root.replaceChildren(h('div', { class: 'pp' }, back, h('h1', {}, 'Paper analysis'), body));
    try {
      const { status, data } = await session.call('GET', `/api/analyze/paper?paperId=${encodeURIComponent(state.paperId)}&today=${today}`);
      if (mine !== seq) return;
      if (status !== 200 || !data?.ok) throw new Error('Could not load this paper. Please try again.');
      root.replaceChildren(h('div', { class: 'pp' }, back, h('h1', {}, `${data.paper.subject} ${data.paper.year}${data.paper.medium ? ` (${data.paper.medium})` : ''}`), h('div', { class: 'pp-stack' }, ...paperSections(data))));
    } catch (e) {
      if (mine === seq) body.replaceChildren(h('div', { class: 'error', role: 'alert' }, e.message));
    }
  }

  function paperSections(d) {
    const m = d.summary;
    const hero = h('section', { class: 'pp-hero' }, h('small', {}, 'SUMMARY'),
      h('div', { class: 'pp-stats' }, stat(m.total, 'questions in paper'), stat(m.total - m.toDo, 'done'), stat(m.right, 'right'), stat(m.wrong, 'wrong'), stat(m.toDo, 'still to do')),
      h('p', { class: 'pp-weak' }, `Done ${m.donePercent ?? 0}% of the paper correctly (${m.right} of ${m.total}). ${m.attempts} attempt${m.attempts === 1 ? '' : 's'}.${m.secondsPerQuestion ? ` About ${m.secondsPerQuestion}s per question.` : ''}`));
    const marks = card('Marks', m.fullAttempts
      ? h('div', { class: 'an-markrow' }, h('div', {}, h('small', { class: 'muted' }, 'LAST FULL PAPER'), chip(`${m.lastScore}%`, m.lastLevel)), h('div', {}, h('small', { class: 'muted' }, 'BEST'), chip(`${m.bestScore}%`, level(m.bestScore))), h('div', {}, h('small', { class: 'muted' }, 'AVERAGE'), chip(`${m.averageScore}%`, level(m.averageScore))))
      : h('p', { class: 'muted' }, 'Sit this paper as a full paper and your marks will show here.'), legend());
    const attempts = card('Every attempt', d.attempts.length ? h('ul', { class: 'an-attempts' }, [...d.attempts].reverse().map((a) => h('li', {}, h('span', {}, a.date), h('span', { class: 'muted' }, MODE[a.mode] || a.mode), chip(`${a.percent}%`, a.level), h('span', { class: 'muted' }, `${a.correct}/${a.total} right${a.seconds ? `, ${hours(a.seconds)}` : ''}`)))) : h('p', { class: 'muted' }, 'No attempts yet.'));
    const lessons = card('Lessons in this paper', legend(), h('ul', { class: 'an-lessons' }, d.lessons.map((l) => h('li', { class: 'an-lesson' }, h('div', { class: 'an-lhead' }, h('b', {}, l.lesson), chip(l.answered === 0 ? 'Not started' : LEVELS[l.level - 1][2], l.level || 0)), cbar(l.accuracy, l.accuracy === null ? '-' : `${l.accuracy}%`), counts(l)))));
    const wrong = card('Questions still wrong', d.wrongQuestions.length ? h('ul', { class: 'an-attempts' }, d.wrongQuestions.map((q) => h('li', {}, h('b', {}, `Q${q.number}`), h('span', { class: 'muted' }, q.lesson), h('span', { class: 'muted' }, `missed ${q.timesMissed} time${q.timesMissed === 1 ? '' : 's'}`)))) : h('p', { class: 'muted' }, 'Nothing wrong right now.'));
    return [hero, marks, attempts, lessons, wrong, card('Calendar', calendar(d.calendar))];
  }

  function activityCard(d) {
    const a = d.activity;
    return card('Study calendar',
      h('div', { class: 'pp-stats' }, stat(a.streak.current, 'day streak', true), stat(a.streak.longest, 'longest streak', true), stat(a.activeDays, 'days practised', true)),
      h('p', { class: 'muted' }, 'Each day is coloured by your average that day (right out of answered).'),
      calendar(a.calendar),
      h('p', { class: 'muted' }, `Questions per week (last 4 weeks, oldest first): ${a.weekTotals.join(', ')}`));
  }

  if (subjects.length === 1) { state.subject = subjects[0]; subjectView(); } else picker();
}
