// Past Papers (MCQ): choose a paper -> 5 second countdown -> exam -> results -> review.
// Answers stay on the server until the student submits or presses "See answer". All text goes in as text nodes.
import { h } from './dom.js';
import { QUOTES } from './quotes.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const kid of kids) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
};
const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clock = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const SUBJECTS = [['Biology', '🧬'], ['Physics', '⚛️'], ['Chemistry', '🧪'], ['Combined Maths', '📐'], ['SFT', '🔧'], ['ET', '⚙️'], ['ICT', '💻'], ['Commerce', '📊']];
const MEDIUMS = ['English', 'Sinhala', 'Tamil'];
const COUNTDOWN = 5;

/** Returns a cleanup function (stops timers and key listeners) for when the student leaves this tab. */
export function renderPapers(root, { session }) {
  const today = localDate();
  const timers = new Set();
  let keyHandler = null;
  const every = (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; };
  const stopTimers = () => { timers.forEach(clearInterval); timers.clear(); if (keyHandler) { document.removeEventListener('keydown', keyHandler); keyHandler = null; } };
  const call = async (method, path, body) => {
    const { status, data } = await session.call(method, path, body);
    if (status >= 400 || !data?.ok) throw new Error(status === 401 ? 'Please log in again.' : status === 404 ? 'That paper was not found.' : 'Something went wrong. Please try again.');
    return data;
  };

  const ui = { subject: 'Biology', medium: 'English', year: '', mode: 'full', lesson: '' };
  let papers = [];
  let summary = null;
  let loadError = '';
  let seq = 0; // a slow old answer must not draw over the screen the student is on now

  // ---------------------------------------------------------------- home
  async function home() {
    stopTimers();
    const my = ++seq;
    root.replaceChildren(h('section', { class: 'pp-card' }, h('p', { class: 'muted' }, 'Loading papers...')));
    try {
      const [p, s] = await Promise.all([call('GET', '/api/papers'), call('GET', `/api/papers-summary?today=${today}`)]);
      if (my !== seq) return;
      papers = p.papers; summary = s; loadError = '';
    } catch (e) { if (my !== seq) return; loadError = e.message; }
    drawHome();
  }

  function drawHome() {
    const forSubject = papers.filter((p) => p.subject === ui.subject);
    const years = [...new Set(forSubject.map((p) => p.year))].sort((a, b) => b - a);
    const lessons = [...new Set(forSubject.flatMap((p) => p.lessons))].sort();
    if (ui.mode === 'lesson' && !lessons.includes(ui.lesson)) ui.lesson = lessons[0] || '';
    const shown = forSubject.filter((p) => p.medium === ui.medium && (!ui.year || String(p.year) === ui.year));

    const stat = (n, label) => h('div', { class: 'pp-stat' }, h('b', {}, n), h('span', {}, label));
    const weak = summary?.weakLessons || [];
    const head = h('section', { class: 'pp-hero' },
      h('div', {}, h('small', {}, 'PAST PAPERS'), h('h1', {}, 'Practice. Find your weak lessons. Improve.')),
      h('div', { class: 'pp-stats' },
        stat(summary ? summary.attempts : '-', 'Attempts'),
        stat(summary?.averagePercent != null ? `${summary.averagePercent}%` : '-', 'Average score'),
        stat(summary ? summary.streakDays : '-', summary?.streakDays === 1 ? 'Day streak' : 'Day streak')),
      weak.length ? h('p', { class: 'pp-weak' }, h('b', {}, 'Work on: '), weak.map((w) => `${w.lesson} (${w.percent}%)`).join(' · ')) : null);

    const pill = (active, text, onclick, extra = '') => h('button', { type: 'button', class: `pp-pill${active ? ' on' : ''} ${extra}`, 'aria-pressed': String(active), onclick }, text);
    const subjects = h('div', { class: 'pp-pills', role: 'group', 'aria-label': 'Subject' },
      SUBJECTS.map(([name, icon]) => {
        const count = papers.filter((p) => p.subject === name).length;
        return pill(ui.subject === name, [icon, ` ${name}`, count ? h('i', { class: 'pp-count' }, count) : null], () => { ui.subject = name; ui.year = ''; drawHome(); });
      }));
    const seg = (items, current, set, label) => h('div', { class: 'pp-seg', role: 'group', 'aria-label': label },
      items.map(([v, t]) => h('button', { type: 'button', class: current === v ? 'on' : '', 'aria-pressed': String(current === v), onclick: () => { set(v); drawHome(); } }, t)));
    const yearSel = h('select', { 'aria-label': 'Year', onchange: (e) => { ui.year = e.target.value; drawHome(); } },
      h('option', { value: '' }, 'All years'), years.map((y) => h('option', { value: String(y), selected: String(y) === ui.year }, y)));
    const lessonSel = h('select', { 'aria-label': 'Lesson', onchange: (e) => { ui.lesson = e.target.value; drawHome(); } },
      lessons.map((l) => h('option', { value: l, selected: l === ui.lesson }, l)));

    const controls = h('section', { class: 'pp-card' },
      h('h2', {}, '1. Subject'), subjects,
      h('div', { class: 'pp-controls' },
        h('div', {}, h('label', {}, 'Medium'), seg(MEDIUMS.map((m) => [m, m]), ui.medium, (v) => { ui.medium = v; }, 'Medium')),
        h('div', {}, h('label', {}, 'Practice'), seg([['full', 'Full paper'], ['lesson', 'By lesson']], ui.mode, (v) => { ui.mode = v; }, 'Practice mode')),
        h('div', {}, h('label', {}, 'Year'), yearSel),
        ui.mode === 'lesson' ? h('div', {}, h('label', {}, 'Lesson'), lessonSel) : null));

    const rows = shown.map((p) => h('li', { class: 'pp-row' },
      h('div', { class: 'pp-year' }, p.year),
      h('div', { class: 'pp-info' },
        h('b', {}, `${p.year} A/L ${p.subject}`),
        h('span', {}, `${p.medium} · ${p.questionCount} questions · ${p.lessons.length} lessons`)),
      h('div', { class: 'pp-go' },
        h('button', { type: 'button', class: 'pp-btn', onclick: () => begin(p) }, ui.mode === 'lesson' ? `Practice ${ui.lesson || 'lesson'}` : 'Start MCQ'),
        h('button', { type: 'button', class: 'pp-btn ghost', disabled: true, title: 'Coming soon' }, 'Essay · soon'))));
    const list = h('section', { class: 'pp-card' }, h('h2', {}, '2. Choose a paper'),
      loadError ? h('div', { class: 'error', role: 'alert' }, loadError)
        : rows.length ? h('ul', { class: 'pp-list' }, rows)
          : h('p', { class: 'muted' }, forSubject.length ? 'No paper matches these filters.' : `No ${ui.subject} papers have been added yet.`));

    root.replaceChildren(h('div', { class: 'pp' }, head, controls, list));
  }

  // ---------------------------------------------------------------- 5 second countdown with a motivation line
  function begin(paper) {
    stopTimers();
    const lessonFilter = ui.mode === 'lesson' ? ui.lesson : '';
    let left = COUNTDOWN;
    let loaded = null; let failed = '';
    call('GET', `/api/papers/${encodeURIComponent(paper.id)}/questions`).then((d) => { loaded = d; }, (e) => { failed = e.message; });

    const R = 52; const C = 2 * Math.PI * R;
    const arc = svg('circle', { cx: 60, cy: 60, r: R, class: 'pp-ring-fill', 'stroke-dasharray': `${C} ${C}`, transform: 'rotate(-90 60 60)', 'stroke-linecap': 'round' });
    const num = svg('text', { x: 60, y: 74, 'text-anchor': 'middle', class: 'pp-ring-num' }, left);
    const ring = svg('svg', { viewBox: '0 0 120 120', class: 'pp-ring', role: 'img', 'aria-label': 'Starting soon' }, svg('circle', { cx: 60, cy: 60, r: R, class: 'pp-ring-track' }), arc, num);
    const note = h('p', { class: 'muted', role: 'status' }, '');
    const go = () => {
      if (failed) { note.textContent = failed; return; }
      if (!loaded) { note.textContent = 'Getting your questions...'; return; }
      let qs = loaded.questions;
      if (lessonFilter) qs = qs.filter((q) => q.lesson === lessonFilter);
      if (!qs.length) { note.textContent = 'There are no questions for that lesson in this paper.'; return; }
      stopTimers();
      exam({ paper, title: lessonFilter ? `${paper.year} ${paper.subject} · ${lessonFilter}` : `${paper.year} ${paper.subject}`, questions: qs, retry: false });
    };
    const draw = () => { num.textContent = String(left); arc.setAttribute('stroke-dasharray', `${C * (left / COUNTDOWN)} ${C}`); };
    draw();
    every(() => { left -= 1; if (left <= 0) { left = 0; draw(); go(); if (!failed && !loaded) return; } else draw(); }, 1000);
    root.replaceChildren(h('div', { class: 'pp' }, h('section', { class: 'pp-card pp-count-screen' },
      h('p', { class: 'muted' }, `${paper.year} ${paper.subject} · MCQ`), h('h2', {}, 'Get ready'), ring,
      h('blockquote', {}, QUOTES[Math.floor(Math.random() * QUOTES.length)]), note,
      h('div', { class: 'actions center' },
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { left = 0; draw(); go(); } }, 'Skip'),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: home }, 'Cancel')))));
  }

  // ---------------------------------------------------------------- the exam
  function exam({ paper, title, questions, retry }) {
    stopTimers();
    const answers = {}; // questionId -> 1..5
    const shownAnswer = new Map(); // questionId -> { correctAnswer, explanation }
    let current = 0; let seconds = 0; let confirming = '';
    let busy = false;

    const timerEl = h('span', { class: 'pp-timer', role: 'timer' }, '00:00');
    every(() => { seconds += 1; timerEl.textContent = clock(seconds); }, 1000);

    const bar = h('i', {});
    const barWrap = h('div', { class: 'pp-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': questions.length }, bar);
    const meta = h('p', { class: 'muted' });
    const body = h('div', {});
    const nav = h('div', { class: 'pp-nav', role: 'group', 'aria-label': 'Question navigator' });
    const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });

    const answeredCount = () => Object.keys(answers).length;

    function draw() {
      const q = questions[current];
      const n = answeredCount();
      bar.style.width = `${Math.round((n / questions.length) * 100)}%`;
      barWrap.setAttribute('aria-valuenow', String(n));
      meta.textContent = `Answered ${n} of ${questions.length}`;
      const rev = shownAnswer.get(q.id);
      const opts = q.options.map((text, i) => {
        const cls = ['pp-opt'];
        if (answers[q.id] === i + 1) cls.push('picked');
        if (rev && rev.correctAnswer === i) cls.push('right');
        else if (rev && answers[q.id] === i + 1) cls.push('wrong');
        return h('button', { type: 'button', class: cls.join(' '), 'aria-pressed': String(answers[q.id] === i + 1), onclick: () => pick(i + 1) },
          h('span', { class: 'pp-letter' }, LETTERS[i]), h('span', {}, text));
      });
      const last = current === questions.length - 1;
      body.replaceChildren(...[
        h('section', { class: 'pp-card' },
          h('div', { class: 'pp-qhead' }, h('span', { class: 'pp-tag' }, q.lesson), h('b', {}, `Question ${current + 1} of ${questions.length}`)),
          h('p', { class: 'pp-qtext' }, q.text),
          h('div', { class: 'pp-opts' }, opts),
          rev ? h('div', { class: 'pp-explain' }, h('b', {}, `Correct answer: ${LETTERS[rev.correctAnswer]}`), rev.explanation ? h('p', {}, rev.explanation) : null) : null,
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn ghost', onclick: reveal }, rev ? 'Answer shown' : 'See answer'))),
        h('div', { class: 'pp-step' },
          h('button', { type: 'button', class: 'pp-btn ghost', disabled: current === 0, onclick: () => go(current - 1) }, '← Previous'),
          h('button', { type: 'button', class: 'pp-btn', onclick: () => (last ? finish() : go(current + 1)) }, last ? 'Finish paper' : 'Next →')),
        confirming === 'finish' ? h('div', { class: 'pp-confirm', role: 'alert' },
          h('p', {}, `${questions.length - n} question${questions.length - n === 1 ? '' : 's'} not answered yet. Finish anyway?`),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn', onclick: submit }, 'Yes, finish'), h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { confirming = ''; draw(); } }, 'Keep going'))) : null,
        confirming === 'leave' ? h('div', { class: 'pp-confirm', role: 'alert' },
          h('p', {}, 'Leave this paper? Your answers will be lost.'),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn danger', onclick: home }, 'Leave'), h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { confirming = ''; draw(); } }, 'Stay'))) : null].filter(Boolean));
      nav.replaceChildren(...questions.map((x, i) => h('button', {
        type: 'button', class: `pp-dot${answers[x.id] ? ' done' : ''}${i === current ? ' now' : ''}`, 'aria-label': `Question ${i + 1}${answers[x.id] ? ', answered' : ''}`, 'aria-current': i === current ? 'true' : null, onclick: () => go(i),
      }, i + 1)));
    }
    const go = (i) => { current = Math.max(0, Math.min(questions.length - 1, i)); confirming = ''; draw(); };
    const pick = (v) => { const q = questions[current]; answers[q.id] = v; draw(); };
    async function reveal() {
      const q = questions[current];
      if (shownAnswer.has(q.id)) return;
      errorBox.hidden = true;
      try {
        const d = await call('POST', `/api/papers/${encodeURIComponent(paper.id)}/reveal`, { questionId: q.id });
        shownAnswer.set(q.id, { correctAnswer: d.correctAnswer, explanation: d.explanation });
        draw();
      } catch (e) { errorBox.textContent = e.message; errorBox.hidden = false; }
    }
    function finish() { if (answeredCount() < questions.length) { confirming = 'finish'; draw(); } else submit(); }
    async function submit() {
      if (busy) return;
      busy = true; errorBox.hidden = true;
      try {
        const d = await call('POST', `/api/papers/${encodeURIComponent(paper.id)}/submit`, {
          answers, seconds, today, ...(retry || questions.length !== paper.questionCount ? { questionIds: questions.map((q) => q.id) } : {}),
        });
        stopTimers();
        results({ paper, title, result: d, questions, seconds });
      } catch (e) { errorBox.textContent = e.message; errorBox.hidden = false; confirming = ''; draw(); } finally { busy = false; }
    }

    keyHandler = (ev) => {
      if (ev.target.closest?.('input, textarea, select')) return;
      if (/^[1-5]$/.test(ev.key) && Number(ev.key) <= questions[current].options.length) pick(Number(ev.key));
      else if (ev.key === 'ArrowRight') go(current + 1);
      else if (ev.key === 'ArrowLeft') go(current - 1);
    };
    document.addEventListener('keydown', keyHandler);

    root.replaceChildren(h('div', { class: 'pp pp-exam' },
      h('div', { class: 'pp-top' },
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { confirming = 'leave'; draw(); } }, '← Leave'),
        h('b', { class: 'pp-title' }, `${title}${retry ? ' · retry' : ''}`), timerEl),
      barWrap, meta, errorBox, nav, body));
    draw();
  }

  // ---------------------------------------------------------------- results and review
  function results({ paper, title, result, questions, seconds }) {
    stopTimers();
    const retryIds = result.review.filter((r) => !r.isCorrect).map((r) => r.id);
    const weakest = result.byLesson.find((l) => l.percent < 100);
    const lessonRows = result.byLesson.map((l) => {
      const fill = h('i', {}); fill.style.width = `${l.percent}%`;
      return h('li', { class: 'pp-lrow' }, h('div', { class: 'pp-lhead' }, h('b', {}, l.lesson), h('span', {}, `${l.correct}/${l.total} · ${l.percent}%`)), h('div', { class: 'pp-bar slim' }, fill));
    });
    const stat = (n, label) => h('div', { class: 'pp-stat dark' }, h('b', {}, n), h('span', {}, label));
    root.replaceChildren(h('div', { class: 'pp' },
      h('section', { class: 'pp-card pp-score' },
        h('p', { class: 'muted' }, `${title} · MCQ`), h('h2', {}, 'Paper completed'),
        h('div', { class: 'pp-big' }, `${result.percent}%`),
        h('div', { class: 'pp-stats center' }, stat(result.correct, 'Correct'), stat(result.wrong, 'Wrong'), stat(result.unanswered, 'Not answered'), stat(clock(seconds), 'Time')),
        weakest ? h('p', { class: 'pp-weak' }, `Start with ${weakest.lesson}: ${weakest.percent}% this time.`) : h('p', { class: 'pp-weak' }, 'Perfect score. Try another paper!')),
      h('section', { class: 'pp-card' }, h('h2', {}, 'Lesson performance'), h('ul', { class: 'pp-list' }, lessonRows)),
      h('div', { class: 'pp-stack' },
        h('button', { type: 'button', class: 'pp-btn', disabled: !retryIds.length, onclick: () => exam({ paper, title, questions: questions.filter((q) => retryIds.includes(q.id)), retry: true }) },
          retryIds.length ? `Retry ${retryIds.length} incorrect question${retryIds.length === 1 ? '' : 's'}` : 'Nothing to retry'),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => review({ paper, title, result, questions, seconds }) }, 'Review all answers'),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: home }, 'Back to papers'))));
  }

  function review(ctx, only = 'all') {
    const { result } = ctx;
    const items = result.review.filter((r) => only === 'all' || !r.isCorrect);
    const chip = (v, t) => h('button', { type: 'button', class: `pp-pill${only === v ? ' on' : ''}`, onclick: () => review(ctx, v) }, t);
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => results(ctx) }, '← Results'), h('b', { class: 'pp-title' }, 'Answer review')),
      h('div', { class: 'pp-pills' }, chip('all', `All (${result.review.length})`), chip('wrong', `Wrong or blank (${result.review.filter((r) => !r.isCorrect).length})`)),
      items.map((r) => h('section', { class: 'pp-card' },
        h('div', { class: 'pp-qhead' }, h('span', { class: 'pp-tag' }, r.lesson), h('b', {}, `Question ${r.number}`), h('span', { class: r.isCorrect ? 'pp-ok' : 'pp-no' }, r.isCorrect ? 'Correct' : r.yourAnswer === null ? 'Not answered' : 'Wrong')),
        h('p', { class: 'pp-qtext' }, r.text),
        h('div', { class: 'pp-opts' }, r.options.map((text, i) => h('div', { class: `pp-opt static${i === r.correctAnswer ? ' right' : i === r.yourAnswer ? ' wrong' : ''}` },
          h('span', { class: 'pp-letter' }, LETTERS[i]), h('span', {}, text), i === r.yourAnswer ? h('em', {}, ' your answer') : null))),
        r.explanation ? h('p', { class: 'pp-explain' }, r.explanation) : null))));
  }

  home();
  return stopTimers;
}
