// Structured and essay papers: list -> paper -> choose Online or PDF -> answer -> mark it yourself with the scheme.
// The marking scheme comes from the server only when the student presses "Mark it". All text goes in as text nodes.
import { h } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`);
const num = (n) => String(Math.round(n * 10) / 10);

// Drafts of typed answers live only in this browser (and may be unavailable), so every access is guarded.
const draftKey = (paperId, n) => `estiasi_draft_${paperId}_${n}`;
const readDraft = (paperId, n) => { try { const v = JSON.parse(localStorage.getItem(draftKey(paperId, n)) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveDraft = (paperId, n, list) => { try { localStorage.setItem(draftKey(paperId, n), JSON.stringify(list)); } catch { /* storage blocked */ } };

/** Returns a cleanup function (stops the stopwatch) for when the student leaves. */
export function renderStructured(root, { session, subject, medium = 'English', onBack }) {
  const timers = new Set();
  const every = (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; };
  const stop = () => { timers.forEach(clearInterval); timers.clear(); };
  let seq = 0; // a slow old answer must not draw over the screen the student is on now
  const state = { medium };
  const call = async (method, path, body) => {
    const { status, data } = await session.call(method, path, body);
    if (status >= 400 || !data?.ok) throw new Error(status === 404 ? 'That paper was not found.' : 'Something went wrong. Please try again.');
    return data;
  };
  const card = (...kids) => h('section', { class: 'pp-card' }, ...kids);
  const loading = (t) => root.replaceChildren(card(h('p', { class: 'muted' }, t)));
  const kindPills = () => h('div', { class: 'pp-pills', role: 'group', 'aria-label': 'Paper type' },
    h('button', { type: 'button', class: 'pp-pill', onclick: () => { stop(); onBack(); } }, 'MCQ'),
    h('button', { type: 'button', class: 'pp-pill on', 'aria-pressed': 'true' }, 'Structured and Essay'));

  // ---------------------------------------------------------------- list of papers
  async function list() {
    stop();
    const my = ++seq;
    loading('Loading papers...');
    let papers = []; let err = '';
    try { papers = (await call('GET', `/api/structured?subject=${encodeURIComponent(subject)}`)).papers; } catch (e) { err = e.message; }
    if (my !== seq) return;
    drawList(papers, err);
  }
  function drawList(papers, err) {
    const mediums = [...new Set(papers.map((p) => p.medium))];
    if (mediums.length && !mediums.includes(state.medium)) state.medium = mediums.includes('English') ? 'English' : mediums[0];
    const shown = papers.filter((p) => p.medium === state.medium).sort((a, b) => b.year - a.year);
    const medium = mediums.length > 1 ? h('div', { class: 'pp-seg', role: 'group', 'aria-label': 'Medium' },
      mediums.map((m) => h('button', { type: 'button', class: state.medium === m ? 'on' : '', 'aria-pressed': String(state.medium === m), onclick: () => { state.medium = m; drawList(papers, err); } }, m))) : null;
    const cards = shown.map((p) => h('li', { class: 'pp-paper' },
      h('div', { class: 'pp-year' }, p.year, h('small', {}, `Paper II · ${p.sections.A} structured, ${p.sections.B} essay`)),
      h('div', { class: 'pp-info' }, h('span', {}, p.marked ? `${p.marked} of ${p.questionCount} questions marked, average ${p.averagePercent}%` : 'Not started yet')),
      h('div', { class: 'pp-go' }, h('button', { type: 'button', class: 'pp-btn', onclick: () => paperScreen(p.id) }, 'Open'))));
    root.replaceChildren(h('div', { class: 'pp' },
      h('section', { class: 'pp-hero subject' }, h('div', { class: 'pp-hero-text' }, h('small', {}, 'PAPER II'), h('h1', {}, subject),
        h('p', { class: 'motto' }, 'Write it like the real exam, then mark it with the official scheme.'))),
      kindPills(), medium,
      err ? h('div', { class: 'error', role: 'alert' }, err)
        : cards.length ? h('ul', { class: 'pp-grid' }, cards)
          : card(h('p', { class: 'muted' }, `No ${subject} structured or essay papers have been added yet.`))));
  }

  // ---------------------------------------------------------------- one paper: its questions
  async function paperScreen(id) {
    stop();
    const my = ++seq;
    loading('Loading the paper...');
    let d;
    try { d = await call('GET', `/api/structured/${encodeURIComponent(id)}`); } catch (e) { if (my === seq) root.replaceChildren(h('div', { class: 'pp' }, h('div', { class: 'error', role: 'alert' }, e.message), h('button', { type: 'button', class: 'pp-btn ghost', onclick: list }, 'Back'))); return; }
    if (my !== seq) return;
    const { paper, questions, marks } = d;
    const row = (q) => {
      const m = marks[q.number];
      const first = q.text || q.parts.find((p) => p.marks)?.text || '';
      return h('li', { class: 'st-q' },
        h('div', { class: 'st-qn' }, `Q${q.number}`),
        h('div', { class: 'st-qi' }, h('b', {}, first.length > 90 ? `${first.slice(0, 90)}...` : first || `Question ${q.number}`), h('span', { class: 'muted' }, `${q.lesson} · ${q.outOf} marks`)),
        m ? h('span', { class: 'st-badge' }, `${num(m.mark)} / ${m.outOf}`) : null,
        h('button', { type: 'button', class: 'pp-btn', onclick: () => chooseScreen(paper, q, marks) }, m ? 'Do again' : 'Start'));
    };
    const group = (sec, title) => {
      const qs = questions.filter((q) => q.section === sec);
      return qs.length ? card(h('h2', {}, title), h('ul', { class: 'st-qlist' }, qs.map(row))) : null;
    };
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `${paper.year} ${paper.subject} Paper II`), h('p', { class: 'muted' }, `${paper.medium} medium`)),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: list }, 'All papers')),
      group('A', 'Part A · Structured'), group('B', 'Part B · Essay')));
  }

  // ---------------------------------------------------------------- online or PDF
  function chooseScreen(paper, q, marks) {
    stop();
    const back = () => paperScreen(paper.id);
    const pdf = paper.pdf ? h('a', { class: 'pp-btn ghost', href: paper.pdf, target: '_blank', rel: 'noopener noreferrer' }, 'Download the paper (PDF)') : null;
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `Question ${q.number}`), h('p', { class: 'muted' }, `${q.lesson} · ${q.outOf} marks`)),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: back }, 'Back')),
      h('h2', {}, 'How do you want to answer?'),
      h('div', { class: 'st-two' },
        card(h('h3', {}, 'Online'), h('p', {}, 'Read the question here and type your answers. They are kept on this device while you work.'),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn', onclick: () => answerScreen(paper, q, 'online') }, 'Start online'))),
        card(h('h3', {}, 'On paper'), h('p', {}, 'Write your answers on paper like the real exam, then come back and mark them with the scheme.'),
          h('div', { class: 'actions' }, pdf, h('button', { type: 'button', class: 'pp-btn', onclick: () => answerScreen(paper, q, 'paper') }, 'I will write on paper'))))));
  }

  // ---------------------------------------------------------------- answering
  function answerScreen(paper, q, mode) {
    stop();
    let seconds = 0;
    const answers = mode === 'online' ? readDraft(paper.id, q.number) : [];
    const watch = h('span', { class: 'pp-timer', role: 'timer' }, clock(0));
    every(() => { seconds += 1; watch.textContent = clock(seconds); }, 1000);
    const partCard = (p, i) => {
      const body = [h('div', { class: 'st-phead' }, h('b', {}, p.label), p.marks ? h('span', { class: 'st-badge' }, `${num(p.marks)} ${p.marks === 1 ? 'mark' : 'marks'}`) : null),
        h('p', { class: 'st-ptext' }, p.text), p.image ? h('img', { class: 'pp-qimg', src: p.image, alt: '' }) : null];
      if (mode === 'online' && p.marks) {
        const id = `st-ans-${i}`;
        const box = h('textarea', { id, rows: p.marks > 2 ? 4 : 2, placeholder: 'Type your answer', 'aria-label': `Answer for ${p.label}` });
        box.value = answers[i] || '';
        box.addEventListener('input', () => { answers[i] = box.value; saveDraft(paper.id, q.number, answers); });
        body.push(box);
      }
      return card(...body);
    };
    const finish = () => markScreen(paper, q, mode === 'online' ? answers : [], seconds);
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `Question ${q.number}`), h('p', { class: 'muted' }, `${q.lesson} · ${q.outOf} marks`)), watch),
      q.text ? card(h('p', { class: 'st-ptext' }, q.text)) : null, q.image ? h('img', { class: 'pp-qimg', src: q.image, alt: '' }) : null,
      mode === 'paper' ? card(h('p', {}, 'Write your answers on paper. When you are done, press "Finish and mark it". The parts are listed below as a reminder.')) : null,
      ...q.parts.map(partCard),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => paperScreen(paper.id) }, 'Leave'),
        h('button', { type: 'button', class: 'pp-btn', onclick: finish }, 'Finish and mark it'))));
  }

  // ---------------------------------------------------------------- marking with the scheme
  async function markScreen(paper, q, answers, seconds) {
    stop();
    const my = ++seq;
    loading('Getting the marking scheme...');
    let d;
    try { d = await call('POST', `/api/structured/${encodeURIComponent(paper.id)}/reveal`, { number: q.number }); } catch (e) { if (my === seq) root.replaceChildren(h('div', { class: 'pp' }, h('div', { class: 'error', role: 'alert' }, e.message), h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => paperScreen(paper.id) }, 'Back'))); return; }
    if (my !== seq) return;
    const { scheme } = d;
    const ticks = { ...d.ticks };
    const redraws = [];
    const totalNum = h('span', { class: 'st-total-n' }, '0');
    const pointsNote = h('span', {}, '');
    const msg = h('p', { class: 'muted', role: 'status' }, '');
    const save = h('button', { type: 'button', class: 'pp-btn' }, 'Save my mark');

    const partScore = (p, pi) => Math.min(p.points.reduce((s, pt, ti) => s + (ticks[`${pi}.${ti}`] ? pt.marks : 0), 0), p.marks);
    const update = () => {
      const points = scheme.parts.reduce((s, p, pi) => s + partScore(p, pi), 0);
      totalNum.textContent = num((points / scheme.maxPoints) * scheme.outOf);
      pointsNote.textContent = `${num(points)} of ${num(scheme.maxPoints)} points`;
      redraws.forEach((fn) => fn());
    };

    const partCard = (p, pi) => {
      const qp = q.parts[pi];
      if (!p.points.length) return h('p', { class: 'st-context' }, h('b', {}, `${p.label} `), qp.text);
      const mine = (answers[pi] || '').trim();
      const sum = p.points.reduce((s, pt) => s + pt.marks, 0);
      const score = h('span', { class: 'st-badge' }, '');
      const btns = p.points.map((pt, ti) => {
        const key = `${pi}.${ti}`;
        const b = h('button', { type: 'button', class: 'st-point', 'aria-pressed': 'false' }, h('span', { class: 'st-check', 'aria-hidden': 'true' }, ''), h('span', { class: 'st-pt' }, pt.text), pt.marks !== 1 ? h('span', { class: 'st-pm' }, `${num(pt.marks)}`) : null);
        const paint = () => { const on = ticks[key] === true; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.firstChild.textContent = on ? '✓' : ''; };
        b.addEventListener('click', () => { if (ticks[key]) delete ticks[key]; else ticks[key] = true; update(); });
        redraws.push(paint);
        return b;
      });
      redraws.push(() => { score.textContent = `${num(partScore(p, pi))} / ${num(p.marks)}`; });
      return card(
        h('div', { class: 'st-phead' }, h('div', {}, h('b', {}, `${p.label} `), qp.text), score),
        mine ? h('div', { class: 'st-yours' }, h('b', {}, 'Your answer: '), mine) : null,
        h('div', { class: 'st-points' }, btns),
        p.marks < sum ? h('p', { class: 'muted' }, `Any ${num(p.marks)} of these count (up to ${num(p.marks)} ${p.marks === 1 ? 'mark' : 'marks'}).`) : null);
    };

    save.addEventListener('click', async () => {
      save.disabled = true; msg.textContent = 'Saving...';
      try {
        const r = await call('POST', `/api/structured/${encodeURIComponent(paper.id)}/mark`, { number: q.number, ticks, seconds, today: localDate() });
        msg.textContent = `Saved: ${num(r.mark)} / ${r.outOf}. It is counted in your Analyze page.`;
        save.textContent = 'Saved';
        done.hidden = false;
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    const done = h('button', { type: 'button', class: 'pp-btn ghost', hidden: true, onclick: () => paperScreen(paper.id) }, 'Back to the paper');

    root.replaceChildren(h('div', { class: 'pp' },
      h('section', { class: 'pp-hero' }, h('small', {}, `QUESTION ${q.number} · YOUR MARK`),
        h('div', { class: 'st-total' }, totalNum, h('span', { class: 'st-total-of' }, ` / ${scheme.outOf}`)),
        h('p', { class: 'pp-weak' }, pointsNote, ' \u00b7 ', h('span', {}, 'Tick every point your answer earned, as the official scheme says.'))),
      ...scheme.parts.map(partCard),
      card(h('h3', {}, 'More ways to mark are coming'), h('p', { class: 'muted' }, 'AI checking of your typed answers and marking by a teacher (Rs 200) will be added here later.')),
      msg, h('div', { class: 'actions' }, save, done)));
    update();
  }

  list();
  return stop;
}
