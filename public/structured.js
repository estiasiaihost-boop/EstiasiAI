// Structured and essay papers: list -> paper -> choose Online or PDF -> answer -> mark it yourself with the scheme.
// The marking scheme comes from the server only when the student presses "Mark it". All text goes in as text nodes.
import { h } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`);
const num = (n) => String(Math.round(n * 10) / 10);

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
    const letterOf = (label) => (/\(?([A-Za-z])\)?/.exec(label || '') || [])[1]?.toUpperCase() || '';
    const tile = (q, qs, idx) => {
      const m = marks[q.number];
      const letters = []; // [{letter, max}] from the question, [got] from the saved mark
      q.parts.forEach((pt) => { if (!pt.marks) return; const l = letterOf(pt.label); let x = letters.find((y) => y.l === l); if (!x) { x = { l, max: 0, got: 0 }; letters.push(x); } x.max += pt.marks; });
      if (m) (m.parts || []).forEach((pt) => { const x = letters.find((y) => y.l === letterOf(pt.label)); if (x) x.got += pt.got; });
      const pct = m ? Math.round(m.percent) : 0;
      const ring = h('div', { class: 'st-ring', role: 'img', 'aria-label': m ? `${pct} percent` : 'Not done yet' }, h('span', {}, m ? `${pct}%` : '-'));
      ring.style.background = `conic-gradient(var(--accent) ${pct * 3.6}deg, var(--line) 0deg)`;
      return h('li', {}, h('button', { type: 'button', class: `st-tile${m ? ' done' : ''}`, onclick: () => partFlow(paper, q, 'quiz', { qs, idx }) },
        h('span', { class: 'st-tile-top' }, h('b', { class: 'st-tile-n' }, `Quiz ${q.number}`), ring),
        h('span', { class: 'st-tile-parts' }, letters.map((x) => h('span', { class: 'st-tile-part' }, h('i', {}, `Part ${x.l}`), h('b', {}, m ? `${num(x.got)} / ${num(x.max)}` : `${num(x.max)} marks`)))),
        h('span', { class: 'st-tile-foot' }, m ? `${num(m.mark)} / ${m.outOf}` : 'Start')));
    };
    const group = (sec, title) => {
      const qs = questions.filter((q) => q.section === sec);
      if (!qs.length) return null;
      const done = qs.filter((q) => marks[q.number]).length;
      return card(h('div', { class: 'st-sechead' }, h('h2', {}, title), h('span', { class: 'st-badge' }, `${done} / ${qs.length} quizzes done`)),
        h('ul', { class: 'st-tiles' }, qs.map((q, i) => tile(q, qs, i))));
    };
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `${paper.year} ${paper.subject} Paper II`), h('p', { class: 'muted' }, `${paper.medium} medium`)),
        h('div', { class: 'actions' }, paper.pdf ? h('a', { class: 'pp-btn', href: paper.pdf, target: '_blank', rel: 'noopener noreferrer' }, 'Real paper (PDF)') : null, h('button', { type: 'button', class: 'pp-btn ghost', onclick: list }, 'All papers'))),
      group('A', 'Part A · Structured'), group('B', 'Part B · Essay')));
  }

  function pdfScreen(paper, q, flow) {
    stop();
    const link = paper.pdf ? h('a', { class: 'pp-btn', href: paper.pdf, target: '_blank', rel: 'noopener noreferrer' }, 'Download the real paper (PDF)')
      : h('p', { class: 'muted' }, 'The PDF of this paper has not been added yet. Use your own copy.');
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `${paper.year} Paper II`), h('p', { class: 'muted' }, `Question ${q.number} · ${q.outOf} marks`)),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => paperScreen(paper.id) }, 'Back')),
      card(h('h2', {}, 'Real paper'),
        h('ol', { class: 'st-steps' }, h('li', {}, 'Download the paper and print it (or use a book).'), h('li', {}, `Write your answer to Question ${q.number} on paper. The real exam gives 3 hours for the whole paper.`), h('li', {}, 'Come back and press "I finished, mark it". You will see each part and its marking scheme, one at a time.')),
        h('div', { class: 'actions' }, link, h('button', { type: 'button', class: 'pp-btn', onclick: () => partFlow(paper, q, 'pdf', flow) }, 'I finished, mark it')))));
  }

  // ---------------------------------------------------------------- one quiz = the whole question on one page
  // quiz: write on paper, press "Show marking scheme" under a part, tick. pdf: the schemes are open at once.
  function partFlow(paper, q, mode, flow) {
    stop();
    let seconds = 0;
    const watch = h('span', { class: 'pp-timer', role: 'timer' }, clock(0));
    if (mode === 'quiz') every(() => { seconds += 1; watch.textContent = clock(seconds); }, 1000);
    let scheme = null; let ticks = {}; let loadingScheme = null;
    const nextQ = flow && flow.qs[flow.idx + 1];
    const msg = h('p', { class: 'muted', role: 'status' }, '');
    const total = h('div', { class: 'st-final' }, '');
    const ensureScheme = () => {
      if (scheme) return Promise.resolve(scheme);
      if (!loadingScheme) loadingScheme = call('POST', `/api/structured/${encodeURIComponent(paper.id)}/reveal`, { number: q.number }).then((d) => { scheme = d.scheme; ticks = { ...d.ticks }; return scheme; }, (e) => { loadingScheme = null; throw e; });
      return loadingScheme;
    };
    const partScore = (i) => { const sp = scheme.parts[i]; return Math.min(sp.points.reduce((t, pt, ti) => t + (ticks[`${i}.${ti}`] ? pt.marks : 0), 0), sp.marks); };
    const points = () => (scheme ? scheme.parts.reduce((t, _p, i) => t + partScore(i), 0) : 0);
    const refresh = () => {
      const max = q.parts.reduce((t, p) => t + (p.marks || 0), 0);
      total.textContent = scheme ? `Your mark: ${num((points() / scheme.maxPoints) * scheme.outOf)} / ${scheme.outOf}  (${num(points())} of ${num(scheme.maxPoints)} points)` : `This quiz is ${q.outOf} marks (${num(max)} marks in the parts). Open the marking scheme under each part and tick what you earned.`;
    };

    const partBox = (p, i) => {
      if (!p.pointCount) return h('p', { class: 'st-context' }, h('b', {}, `${p.label} `), p.text);
      const slot = h('div', { class: 'st-slot' });
      const score = h('span', { class: 'st-badge' }, `${num(p.marks)} ${p.marks === 1 ? 'mark' : 'marks'}`);
      const drawScheme = () => {
        const sp = scheme.parts[i];
        const btns = sp.points.map((pt, ti) => {
          const key = `${i}.${ti}`;
          const b = h('button', { type: 'button', class: 'st-point', 'aria-pressed': 'false' }, h('span', { class: 'st-check', 'aria-hidden': 'true' }, ''), h('span', { class: 'st-pt' }, pt.text), pt.marks !== 1 ? h('span', { class: 'st-pm' }, num(pt.marks)) : null);
          b.addEventListener('click', () => { if (ticks[key]) delete ticks[key]; else ticks[key] = true; paint(); });
          return { b, key };
        });
        const sum = sp.points.reduce((x, pt) => x + pt.marks, 0);
        const paint = () => {
          btns.forEach(({ b, key }) => { const on = ticks[key] === true; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.firstChild.textContent = on ? '✓' : ''; });
          score.textContent = `${num(partScore(i))} / ${num(sp.marks)}`; refresh();
        };
        slot.replaceChildren(...[h('div', { class: 'st-points' }, btns.map((x) => x.b)), sp.marks < sum ? h('p', { class: 'muted' }, `Any ${num(sp.marks)} of these count.`) : null].filter(Boolean));
        paint();
      };
      const open = async (btn) => { if (btn) btn.disabled = true; msg.textContent = ''; try { await ensureScheme(); drawScheme(); } catch (e) { msg.textContent = e.message; if (btn) btn.disabled = false; } };
      const show = mode === 'quiz' ? h('button', { type: 'button', class: 'pp-btn ghost small' }, 'Show marking scheme') : null;
      if (show) show.addEventListener('click', () => open(show).then(() => { show.hidden = true; }));
      else slot.append(h('span', { class: 'muted' }, 'Loading...'));
      return { node: h('div', { class: 'st-qpart' }, h('div', { class: 'st-phead' }, h('b', {}, p.label), score), h('p', { class: 'st-ptext' }, p.text), p.image ? h('img', { class: 'pp-qimg', src: p.image, alt: '' }) : null, show, slot), open: () => open(null) };
    };

    const nodes = []; const openers = [];
    q.parts.forEach((p, i) => { const r = partBox(p, i); if (r.node) { nodes.push(r.node); if (mode === 'pdf') openers.push(r.open); } else nodes.push(r); });

    const save = h('button', { type: 'button', class: 'pp-btn' }, 'Save my mark');
    const next = h('button', { type: 'button', class: 'pp-btn', hidden: true, onclick: () => partFlow(paper, nextQ, mode, { qs: flow.qs, idx: flow.idx + 1 }) }, nextQ ? `Next quiz (Quiz ${nextQ.number})` : '');
    const toPaper = h('button', { type: 'button', class: nextQ ? 'pp-btn ghost' : 'pp-btn', hidden: true, onclick: () => paperScreen(paper.id) }, 'Back to the paper');
    save.addEventListener('click', async () => {
      save.disabled = true; msg.textContent = 'Saving...';
      try {
        await ensureScheme(); refresh();
        const r = await call('POST', `/api/structured/${encodeURIComponent(paper.id)}/mark`, { number: q.number, ticks, seconds: mode === 'quiz' ? seconds : undefined, today: localDate() });
        msg.textContent = `Saved: ${num(r.mark)} / ${r.outOf}. It is counted in your Analyze page.`; save.hidden = true; next.hidden = !nextQ; toPaper.hidden = false;
        window.scrollTo?.({ top: document.body.scrollHeight });
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    refresh();
    root.replaceChildren(h('div', { class: 'pp st-tight' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `Quiz ${q.number}`), h('p', { class: 'muted' }, `${q.lesson} · ${q.outOf} marks`)),
        h('div', { class: 'actions' }, mode === 'quiz' ? watch : null, h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => paperScreen(paper.id) }, 'Back'))),
      card(q.text ? h('p', { class: 'st-ptext' }, q.text) : null, q.image ? h('img', { class: 'pp-qimg', src: q.image, alt: '' }) : null, ...nodes),
      card(total, msg, h('div', { class: 'st-nav' }, save, next, toPaper))));
    if (mode === 'pdf') ensureScheme().then(() => openers.forEach((f) => f()), (e) => { msg.textContent = e.message; });
  }

  list();
  return stop;
}
