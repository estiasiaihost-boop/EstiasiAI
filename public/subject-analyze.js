// Analyze: pick one of your three subjects, then see that subject's dashboard.
// All numbers come from /api/analyze/subject (counted in code). Text is added only as text nodes.
import { h } from './dom.js';
import { bar, card, renderOverall, scoreChart, stat } from './analyze.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const PERIODS = [[7, '7 days'], [30, '30 days'], [0, 'All time']];
const PRACTICE = [['all', 'All practice'], ['papers', 'Past papers'], ['lessons', 'Lessons']];
const BAND = { weak: 'Weak', average: 'Average', good: 'Good', strong: 'Strong', few: 'Not enough data' };
const hours = (s) => (s >= 3600 ? `${Math.round(s / 360) / 10}h` : `${Math.round(s / 60)}m`);
const tone = (p) => (p >= 70 ? '' : p >= 40 ? 'mid' : 'low');
const dash = (v, suffix = '') => (v === null || v === undefined ? '-' : `${v}${suffix}`);

export function renderAnalyze(root, ctx) {
  const { session, subjects = [], go } = ctx;
  const today = localDate();
  const state = { subject: null, days: 30, practice: 'all' };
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
      body.replaceChildren(...sections(data));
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
    return [overview(d), advisor(d), scoreCard(d), weakCard(d), mistakeCard(d), lessonsCard(d), activityCard(d)];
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
      h('p', { class: 'pp-weak' }, `Answers in this period: ${o.answersGiven} given, ${o.answersRight} right (${dash(o.accuracy, '%')}). Different questions tried so far: ${qn.uniqueAttempted} of ${qn.total}.`));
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
      h('div', { class: 'an-lhead' }, h('b', {}, l.lesson), h('span', { class: `an-band ${l.band}` }, l.answered === 0 ? 'Not started' : BAND[l.band])),
      bar('', l.accuracy === null ? 0 : l.accuracy, tone(l.accuracy ?? 0), l.accuracy === null ? '-' : `${l.accuracy}%`),
      h('div', { class: 'an-lmeta' }, h('span', { class: 'muted' }, l.answered ? `${l.correct} right, ${l.wrong} wrong of ${l.total} questions` : `Not started (${l.total} question${l.total === 1 ? '' : 's'})`))));
    return card('Lesson performance', h('p', { class: 'muted' }, 'All lessons, weakest first. A lesson gets a label after 3 answered questions.'), h('ul', { class: 'an-lessons' }, rows));
  }

  function activityCard(d) {
    const a = d.activity;
    const max = Math.max(1, ...a.heat.map((x) => x.questions));
    const cell = (x) => {
      const lvl = x.questions === 0 ? 0 : Math.min(4, Math.ceil((x.questions / max) * 4));
      return h('i', { class: `an-cell l${lvl}`, title: `${x.date}: ${x.questions} question${x.questions === 1 ? '' : 's'}` });
    };
    return card('Study activity',
      h('div', { class: 'pp-stats' }, stat(a.streak.current, 'day streak', true), stat(a.streak.longest, 'longest streak', true), stat(a.activeDays, 'days practised', true)),
      h('div', { class: 'an-heat', role: 'img', 'aria-label': 'Questions practised per day, last 12 weeks' }, ...a.heat.map(cell)),
      h('p', { class: 'muted' }, `Questions per week (last 4 weeks, oldest first): ${a.weekTotals.join(', ')}`));
  }

  if (subjects.length === 1) { state.subject = subjects[0]; subjectView(); } else picker();
}
