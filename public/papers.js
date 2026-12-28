import { loader } from './loader.js';
// Past Papers (MCQ): choose a paper -> 5 second countdown -> exam -> results -> review.
// Answers stay on the server until the student submits or presses "See answer". All text goes in as text nodes.
import { h } from './dom.js';
import { QUOTES } from './quotes.js';
import { subjectArt } from './art.js';
import { renderStructured } from './structured.js';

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
const MOTTOS = {
  Biology: 'One Gen Z can make the future.',
  Physics: 'Understand the universe, one law at a time.',
  Chemistry: 'Everything is made of something. Learn what.',
  'Combined Maths': 'Maths is the universal language.',
  SFT: 'Build things that work.',
  ET: 'Power the future.',
  ICT: 'Think in logic. Build in code.',
  Accounting: 'Every number tells a story.',
  'Business Studies': 'Great businesses start with great students.',
  Economics: 'Understand how the world chooses.',
};
const MEDIUMS = ['English', 'Sinhala', 'Tamil'];
const COUNTDOWN = 5;

/** Returns a cleanup function (stops timers and key listeners) for when the student leaves this tab. */
export function renderPapers(root, { session, subject = 'Biology', view = 'papers' }) {
  const today = localDate();
  const timers = new Set();
  let keyHandler = null;
  const every = (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; };
  let structStop = () => {}; // stops the stopwatch of the Structured and Essay screens
  const stopTimers = () => { structStop(); structStop = () => {}; timers.forEach(clearInterval); timers.clear(); if (keyHandler) { document.removeEventListener('keydown', keyHandler); keyHandler = null; } };
  const call = async (method, path, body) => {
    const { status, data } = await session.call(method, path, body);
    if (status >= 400 || !data?.ok) throw new Error(status === 401 ? 'Please log in again.' : status === 404 ? 'That paper was not found.' : 'Something went wrong. Please try again.');
    return data;
  };

  const ui = { subject, medium: 'English', year: '', mode: 'full', lesson: '' };
  let papers = []; let structuredPapers = []; let pdfPapers = []; // pdfPapers: papers that are only a PDF link (no questions)
  let summary = null;
  let loadError = '';
  let seq = 0; // a slow old answer must not draw over the screen the student is on now

  // ---------------------------------------------------------------- home

  // After an answer is shown: say clearly whether the student's choice was wrong, and why (when notes exist).
  function feedback(picked, correct, notes, also = []) {
    const note = (i) => (notes && notes[i] ? h('span', { class: 'pp-note' }, ` ${notes[i]}`) : null);
    const rows = [];
    if (picked !== null && picked !== undefined && picked !== correct && !also.includes(picked)) rows.push(h('p', { class: 'pp-fb no' }, h('b', {}, `\u2717 ${LETTERS[picked]} is not the right answer.`), note(picked)));
    rows.push(h('p', { class: 'pp-fb ok' }, h('b', {}, also.length ? `\u2713 Accepted answers: ${[correct, ...also].sort((a, b) => a - b).map((i) => LETTERS[i]).join(', ')}.` : `\u2713 Correct answer: ${LETTERS[correct]}.`), note(correct)));
    return h('div', { class: 'pp-feedback' }, rows);
  }

  let requested = new Set(); // papers this student already asked for
  const REQUEST_FROM = 2015; // years shown as "not added yet" so a student can ask for them
  async function home() {
    stopTimers();
    if (view === 'lessons') return lessonsHome();
    const my = ++seq;
    root.replaceChildren(h('section', { class: 'pp-card' }, loader('Loading papers...')));
    try {
      const [p, s, st] = await Promise.all([call('GET', '/api/papers'), call('GET', `/api/papers-summary?today=${today}`), call('GET', `/api/structured?subject=${encodeURIComponent(ui.subject)}`).catch(() => ({ papers: [] }))]);
      if (my !== seq) return;
      papers = p.papers; summary = s; structuredPapers = st.papers || []; loadError = '';
      pdfPapers = (await call('GET', `/api/pdf-papers?subject=${encodeURIComponent(ui.subject)}`).catch(() => ({ papers: [] }))).papers || [];
      requested = new Set((await call('GET', '/api/paper-requests').catch(() => ({ mine: [] }))).mine || []);
    } catch (e) { if (my !== seq) return; loadError = e.message; }
    drawHome();
  }

  function miniRing(percent, label, empty, gold = false) {
    const R = 26; const C = 2 * Math.PI * R;
    const arc = svg('circle', { cx: 32, cy: 32, r: R, class: gold ? 'mr-fill gold' : 'mr-fill', 'stroke-dasharray': `${(C * percent) / 100} ${C}`, transform: 'rotate(-90 32 32)', 'stroke-linecap': 'round' });
    const t = svg('text', { x: 32, y: 37, 'text-anchor': 'middle', class: 'mr-num' }, empty ? '-' : `${percent}%`);
    return h('div', { class: 'pp-mr' }, svg('svg', { viewBox: '0 0 64 64', class: 'mr', role: 'img', 'aria-label': `${label} ${empty ? 'none yet' : `${percent} percent`}` }, svg('circle', { cx: 32, cy: 32, r: R, class: 'mr-track' }), arc, t), h('span', {}, label));
  }

  function drawHome() {
    const forSubject = papers.filter((p) => p.subject === ui.subject);
    const p2 = structuredPapers.filter((p) => p.subject === ui.subject);
    const mediums = [...new Set([...forSubject, ...p2, ...pdfPapers.filter((x) => x.subject === ui.subject)].map((p) => p.medium))];
    if (mediums.length && !mediums.includes(ui.medium)) ui.medium = mediums.includes('English') ? 'English' : mediums[0];
    const mcqOf = (y) => forSubject.find((p) => p.medium === ui.medium && p.year === y);
    const p2Of = (y) => p2.find((p) => p.medium === ui.medium && p.year === y);
    const pdfOnly = pdfPapers.filter((x) => x.subject === ui.subject && x.medium === ui.medium);
    const have = [...forSubject, ...p2, ...pdfOnly].filter((p) => p.medium === ui.medium).map((p) => p.year);
    const lastYear = new Date().getFullYear() - 1;
    const years = [...new Set([...have, ...Array.from({ length: Math.max(0, lastYear - REQUEST_FROM + 1) }, (_, i) => lastYear - i)])].sort((x, y) => y - x);
    const mine = summary?.bySubject?.[ui.subject];
    const byPaper = summary?.byPaper || {};

    const stat = (n, label) => h('div', { class: 'pp-stat' }, h('b', {}, n), h('span', {}, label));
    const weak = (summary?.weakLessons || []).filter((w) => w.subject === ui.subject);
    const hero = h('section', { class: `pp-hero subject hero-${ui.subject.toLowerCase().replace(/[^a-z]+/g, '')}` },
      h('div', { class: 'pp-hero-art' }, subjectArt(ui.subject)),
      h('div', { class: 'pp-hero-text' },
        h('small', {}, 'PAST PAPERS'), h('h1', {}, ui.subject), h('p', { class: 'motto' }, MOTTOS[ui.subject] || 'Small steps every day.'),
        h('div', { class: 'pp-stats' },
          stat(`${mine?.papersDone || 0} / ${forSubject.length}`, 'Papers done'),
          stat(`${mine?.averageDone || 0}%`, 'Average done'),
          stat(`${mine?.hours || 0} h`, 'Hours worked')),
        weak.length ? h('p', { class: 'pp-weak' }, h('b', {}, 'Work on: '), weak.map((w) => `${w.lesson} (${w.percent}%)`).join(' \u00b7 ')) : null));

    const medium = mediums.length > 1 ? h('div', { class: 'pp-seg', role: 'group', 'aria-label': 'Medium' },
      mediums.map((m) => h('button', { type: 'button', class: ui.medium === m ? 'on' : '', 'aria-pressed': String(ui.medium === m), onclick: () => { ui.medium = m; drawHome(); } }, m))) : null;

    // Original paper / marking scheme PDF: a short-lived link, opened in a new tab.
    const openPdf = async (paperId, kind) => {
      const w = window.open('about:blank', '_blank');
      try {
        const { status, data } = await session.call('POST', `/api/papers/${encodeURIComponent(paperId)}/pdf-link`, { kind });
        if (status === 200 && w) w.location.href = data.url; else { w?.close(); loadError = 'That PDF is not available.'; drawHome(); }
      } catch (e) { w?.close(); loadError = e.message; drawHome(); }
    };
    const pdfBtns = (x, tag) => [x?.pdfs?.paper ? h('button', { type: 'button', class: 'pp-btn ghost pdf', onclick: () => openPdf(x.id, 'paper') }, `${tag} paper PDF`) : null, x?.pdfs?.scheme ? h('button', { type: 'button', class: 'pp-btn ghost pdf', onclick: () => openPdf(x.id, 'scheme') }, `${tag} marking PDF`) : null].filter(Boolean);
    // PDF-only papers: plain links to the original paper / marking scheme PDF, opened in a new tab.
    const linkBtns = (year, kind, tag) => {
      const e = pdfOnly.find((x) => x.year === year && x.kind === kind);
      if (!e) return [];
      const a = (url, label) => (url ? h('a', { class: 'pp-btn ghost pdf', href: url, target: '_blank', rel: 'noopener noreferrer' }, `${tag} ${label}`) : null);
      return [a(e.paperUrl, 'paper PDF'), a(e.schemeUrl, 'marking PDF')].filter(Boolean);
    };
    // A year the app does not have: one tap tells the owner that you want it.
    const wantBtn = (year, kind, label) => {
      const key = `${ui.subject}|${year}|${kind}|${ui.medium}`;
      return requested.has(key) ? h('button', { type: 'button', class: 'pp-btn ghost', disabled: true }, `${label} requested \u2713`)
        : h('button', { type: 'button', class: 'pp-btn ghost want', onclick: async () => {
          const r = await session.call('POST', '/api/paper-requests', { subject: ui.subject, year, kind, medium: ui.medium });
          if (r.status === 200) requested.add(key); else loadError = r.data?.error === 'too_many' ? 'You asked for many papers already. Please wait.' : 'Could not send your request.';
          drawHome();
        } }, `I want ${label}`);
    };
    const cards = years.map((year) => {
      const p = mcqOf(year); const t = p2Of(year);
      if (!p && !t) {
        const links = [...linkBtns(year, 'mcq', 'MCQ'), ...linkBtns(year, 'structured', 'Paper II')];
        return h('li', { class: 'pp-paper soon' }, h('div', { class: 'pp-year' }, year, h('small', {}, links.length ? 'PDF only' : 'Not added yet')),
          h('div', { class: 'pp-go' }, ...links, wantBtn(year, 'mcq', 'MCQ'), wantBtn(year, 'structured', 'Paper II')));
      }
      const m = p ? byPaper[p.id] : null;
      return h('li', { class: `pp-paper${m?.done === 100 ? ' complete' : ''}` },
        h('div', { class: 'pp-year' }, year, m?.done === 100 ? h('span', { class: 'pp-tick', title: 'All correct' }, '\u2713') : null, h('small', {}, p ? `${p.questionCount} questions` : 'Paper II')),
        h('div', { class: 'pp-rings' }, miniRing(m ? m.mark : 0, 'Mark', m == null), miniRing(m?.done || 0, 'Done', false, true)),
        h('div', { class: 'pp-go' },
          p ? h('button', { type: 'button', class: 'pp-btn', onclick: () => begin({ paper: p, title: `${p.year} ${p.subject}`, url: `/api/papers/${encodeURIComponent(p.id)}/questions` }) }, 'MCQ') : wantBtn(year, 'mcq', 'MCQ'),
          t ? h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => openStructured(year) }, 'Paper II') : wantBtn(year, 'structured', 'Paper II'),
          ...pdfBtns(p, 'MCQ'), ...pdfBtns(t, 'Paper II'), ...linkBtns(year, 'mcq', 'MCQ'), ...linkBtns(year, 'structured', 'Paper II')));
    });
    const list = loadError ? h('div', { class: 'error', role: 'alert' }, loadError)
      : cards.length ? h('ul', { class: 'pp-grid' }, cards)
        : h('section', { class: 'pp-card' }, h('p', { class: 'muted' }, `No ${ui.subject} papers have been added yet.`));

    root.replaceChildren(h('div', { class: 'pp' }, hero, medium, list));
  }
  function openStructured(year) {
    stopTimers();
    structStop = renderStructured(root, { session, subject: ui.subject, medium: ui.medium, year, onBack: home });
  }

  // ---------------------------------------------------------------- lesson by lesson
  async function lessonsHome() {
    const my = ++seq;
    root.replaceChildren(h('section', { class: 'pp-card' }, loader('Loading lessons...')));
    let rows = []; let err = '';
    try { rows = (await call('GET', `/api/lessons?subject=${encodeURIComponent(ui.subject)}`)).lessons; } catch (e) { err = e.message; }
    if (my !== seq) return;
    const done = rows.reduce((n, l) => n + l.correct, 0); const total = rows.reduce((n, l) => n + l.total, 0);
    const hero = h('section', { class: `pp-hero subject hero-${ui.subject.toLowerCase().replace(/[^a-z]+/g, '')}` },
      h('div', { class: 'pp-hero-art' }, subjectArt(ui.subject)),
      h('div', { class: 'pp-hero-text' }, h('small', {}, 'LESSON BY LESSON'), h('h1', {}, ui.subject), h('p', { class: 'motto' }, MOTTOS[ui.subject] || 'Small steps every day.'),
        h('div', { class: 'pp-stats' },
          h('div', { class: 'pp-stat' }, h('b', {}, rows.length), h('span', {}, 'Lessons')),
          h('div', { class: 'pp-stat' }, h('b', {}, `${done} / ${total}`), h('span', {}, 'Questions correct')))));
    const cards = rows.map((l) => h('li', { class: 'pp-paper' },
      h('div', { class: 'pp-lname' }, l.lesson),
      h('div', { class: 'pp-rings' }, miniRing(l.percent, 'Correct'), h('div', { class: 'pp-mr' }, h('b', { class: 'pp-n' }, `${l.correct}/${l.total}`), h('span', {}, 'Questions'))),
      h('div', { class: 'pp-go' },
        h('button', { type: 'button', class: 'pp-btn', onclick: () => startLesson(l, 'full') }, 'Full quiz'),
        h('button', { type: 'button', class: 'pp-btn ghost', disabled: !l.wrong, title: l.wrong ? '' : 'No wrong answers yet', onclick: () => startLesson(l, 'wrong') }, l.wrong ? `Wrong quiz (${l.wrong})` : 'Wrong quiz'))));
    root.replaceChildren(h('div', { class: 'pp' }, hero,
      err ? h('div', { class: 'error', role: 'alert' }, err)
        : cards.length ? h('ul', { class: 'pp-grid' }, cards)
          : h('section', { class: 'pp-card' }, h('p', { class: 'muted' }, `No ${ui.subject} questions have been added yet.`))));
  }
  function startLesson(l, mode) {
    begin({
      paper: { id: null, subject: ui.subject, questionCount: 0 }, title: `${ui.subject} \u00b7 ${l.lesson}${mode === 'wrong' ? ' (wrong quiz)' : ''}`,
      url: `/api/lessons/quiz?subject=${encodeURIComponent(ui.subject)}&lesson=${encodeURIComponent(l.lesson)}&mode=${mode}`,
      lessonCtx: { subject: ui.subject, lesson: l.lesson, mode },
    });
  }

  // ---------------------------------------------------------------- 5 second countdown with a motivation line
  function begin({ paper, title, url, lessonCtx = null }) {
    stopTimers();
    let left = COUNTDOWN;
    let loaded = null; let failed = '';
    call('GET', url).then((d) => { loaded = d; }, (e) => { failed = e.message; });

    const R = 52; const C = 2 * Math.PI * R;
    const arc = svg('circle', { cx: 60, cy: 60, r: R, class: 'pp-ring-fill', 'stroke-dasharray': `${C} ${C}`, transform: 'rotate(-90 60 60)', 'stroke-linecap': 'round' });
    const num = svg('text', { x: 60, y: 74, 'text-anchor': 'middle', class: 'pp-ring-num' }, left);
    const ring = svg('svg', { viewBox: '0 0 120 120', class: 'pp-ring', role: 'img', 'aria-label': 'Starting soon' }, svg('circle', { cx: 60, cy: 60, r: R, class: 'pp-ring-track' }), arc, num);
    const note = h('p', { class: 'muted', role: 'status' }, '');
    const go = () => {
      if (failed) { note.textContent = failed; return; }
      if (!loaded) { note.textContent = 'Getting your questions...'; return; }
      const qs = loaded.questions;
      if (!qs.length) { note.textContent = 'There are no questions here.'; return; }
      stopTimers();
      exam({ paper, title, questions: qs, retry: false, limit: loaded.seconds || qs.length * 144, correctIds: loaded.correctIds || [], lessonCtx });
    };
    const draw = () => { num.textContent = String(left); arc.setAttribute('stroke-dasharray', `${C * (left / COUNTDOWN)} ${C}`); };
    draw();
    every(() => { left -= 1; if (left <= 0) { left = 0; draw(); go(); if (!failed && !loaded) return; } else draw(); }, 1000);
    root.replaceChildren(h('div', { class: 'pp' }, h('section', { class: 'pp-card pp-count-screen' },
      h('p', { class: 'muted' }, `${title} \u00b7 MCQ`), h('h2', {}, 'Get ready'), ring,
      h('blockquote', {}, QUOTES[Math.floor(Math.random() * QUOTES.length)]), note,
      h('div', { class: 'actions center' },
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { left = 0; draw(); go(); } }, 'Skip'),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: home }, 'Cancel')))));
  }

  // ---------------------------------------------------------------- the exam
  function exam({ paper, title, questions, retry, limit, correctIds = [], lessonCtx = null }) {
    stopTimers();
    const answers = {}; // questionId -> 1..5
    const shownAnswer = new Map(); // questionId -> { correctAnswer, explanation }
    let current = 0; let seconds = 0; let confirming = '';
    let busy = false;
    const total = limit || questions.length * 144; // 144 seconds per question
    const already = new Set(correctIds);

    // Counts down from the allowed time; after zero it counts the extra time in amber.
    const timerEl = h('span', { class: 'pp-timer', role: 'timer' }, clock(total));
    const tick = () => {
      const over = seconds > total;
      timerEl.textContent = over ? `+${clock(seconds - total)}` : clock(total - seconds);
      timerEl.classList.toggle('over', over);
    };
    every(() => { seconds += 1; tick(); }, 1000);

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
        if (rev && (rev.correctAnswer === i || rev.alsoCorrect?.includes(i))) cls.push('right');
        else if (rev && answers[q.id] === i + 1) cls.push('wrong');
        return h('button', { type: 'button', class: cls.join(' '), 'aria-pressed': String(answers[q.id] === i + 1), onclick: () => pick(i + 1) },
          h('span', { class: 'pp-letter' }, LETTERS[i]), h('span', {}, text));
      });
      const last = current === questions.length - 1;
      body.replaceChildren(...[
        h('section', { class: 'pp-card' },
          h('div', { class: 'pp-qhead' }, h('span', { class: 'pp-tag' }, q.lesson), h('b', {}, `Question ${current + 1} of ${questions.length}${q.year ? ` \u00b7 ${q.year}` : ''}`), already.has(q.id) ? h('span', { class: 'pp-ok' }, '\u2713 Already correct') : null),
          h('p', { class: 'pp-qtext' }, q.text),
          q.image ? h('img', { class: 'pp-qimg', src: q.image, alt: 'Question picture', loading: 'lazy' }) : null,
          h('div', { class: 'pp-opts' }, opts),
          rev ? h('div', { class: 'pp-explain' }, feedback(answers[q.id] ? answers[q.id] - 1 : null, rev.correctAnswer, rev.optionNotes, rev.alsoCorrect), rev.explanation ? h('p', {}, rev.explanation) : null) : null,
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
        type: 'button', class: `pp-dot${answers[x.id] ? ' done' : ''}${already.has(x.id) ? ' ok' : ''}${i === current ? ' now' : ''}`, 'aria-label': `Question ${i + 1}${answers[x.id] ? ', answered' : ''}`, 'aria-current': i === current ? 'true' : null, onclick: () => go(i),
      }, i + 1)));
    }
    const go = (i) => { current = Math.max(0, Math.min(questions.length - 1, i)); confirming = ''; draw(); };
    const pick = (v) => { const q = questions[current]; answers[q.id] = v; draw(); };
    async function reveal() {
      const q = questions[current];
      if (shownAnswer.has(q.id)) return;
      errorBox.hidden = true;
      try {
        const d = await call('POST', `/api/papers/${encodeURIComponent(q.paperId || paper.id)}/reveal`, { questionId: q.id });
        shownAnswer.set(q.id, { correctAnswer: d.correctAnswer, alsoCorrect: d.alsoCorrect || [], explanation: d.explanation, optionNotes: d.optionNotes });
        draw();
      } catch (e) { errorBox.textContent = e.message; errorBox.hidden = false; }
    }
    function finish() { if (answeredCount() < questions.length) { confirming = 'finish'; draw(); } else submit(); }
    async function submit() {
      if (busy) return;
      busy = true; errorBox.hidden = true;
      try {
        const d = lessonCtx
          ? await call('POST', '/api/lessons/submit', { ...lessonCtx, answers, seconds, today, questionIds: questions.map((q) => q.id) })
          : await call('POST', `/api/papers/${encodeURIComponent(paper.id)}/submit`, {
            answers, seconds, today, ...(retry || questions.length !== paper.questionCount ? { questionIds: questions.map((q) => q.id) } : {}),
          });
        stopTimers();
        results({ paper, title, result: d, questions, seconds, lessonCtx, limit: total });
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
    draw(); tick();
  }

  // ---------------------------------------------------------------- results and review
  function results({ paper, title, result, questions, seconds, lessonCtx = null, limit }) {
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
        h('div', { class: 'pp-stats center' }, stat(result.correct, 'Correct'), stat(result.wrong, 'Wrong'), stat(result.unanswered, 'Not answered'), stat(clock(seconds), limit && seconds > limit ? `Time (${clock(seconds - limit)} extra)` : 'Time')),
        weakest ? h('p', { class: 'pp-weak' }, `Start with ${weakest.lesson}: ${weakest.percent}% this time.`) : h('p', { class: 'pp-weak' }, 'Perfect score. Try another paper!')),
      h('section', { class: 'pp-card' }, h('h2', {}, 'Lesson performance'), h('ul', { class: 'pp-list' }, lessonRows)),
      h('div', { class: 'pp-stack' },
        h('button', { type: 'button', class: 'pp-btn', disabled: !retryIds.length, onclick: () => exam({ paper, title, questions: questions.filter((q) => retryIds.includes(q.id)), retry: true, lessonCtx }) },
          retryIds.length ? `Retry ${retryIds.length} incorrect question${retryIds.length === 1 ? '' : 's'}` : 'Nothing to retry'),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => review({ paper, title, result, questions, seconds, lessonCtx, limit }) }, 'Review all answers'),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: home }, lessonCtx ? 'Back to lessons' : 'Back to papers'))));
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
        r.image ? h('img', { class: 'pp-qimg', src: r.image, alt: 'Question picture', loading: 'lazy' }) : null,
        h('div', { class: 'pp-opts' }, r.options.map((text, i) => h('div', { class: `pp-opt static${i === r.correctAnswer || r.alsoCorrect?.includes(i) ? ' right' : i === r.yourAnswer ? ' wrong' : ''}` },
          h('span', { class: 'pp-letter' }, LETTERS[i]), h('span', {}, text), i === r.yourAnswer ? h('em', {}, ' your answer') : null))),
        r.yourAnswer !== null || r.optionNotes ? feedback(r.yourAnswer, r.correctAnswer, r.optionNotes, r.alsoCorrect) : null,
        r.explanation ? h('p', { class: 'pp-explain' }, r.explanation) : null))));
  }

  home();
  return stopTimers;
}
