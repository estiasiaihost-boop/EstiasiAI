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
    const row = (q, qs, idx) => {
      const m = marks[q.number];
      const first = q.text || q.parts.find((p) => p.marks)?.text || '';
      return h('li', { class: 'st-q' },
        h('div', { class: 'st-qn' }, `Q${q.number}`),
        h('div', { class: 'st-qi' }, h('b', {}, first.length > 90 ? `${first.slice(0, 90)}...` : first || `Question ${q.number}`), h('span', { class: 'muted' }, `${q.lesson} \u00b7 ${q.outOf} marks`)),
        m ? h('span', { class: 'st-badge' }, `${num(m.mark)} / ${m.outOf}`) : null,
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => partFlow(paper, q, 'quiz', { qs, idx }) }, m ? 'Do again' : 'Start'));
    };
    const group = (sec, title) => {
      const qs = questions.filter((q) => q.section === sec);
      if (!qs.length) return null;
      const done = qs.filter((q) => marks[q.number]);
      const pct = done.length ? Math.round(done.reduce((t, q) => t + (marks[q.number].mark / marks[q.number].outOf) * 100, 0) / done.length) : 0;
      const nextIdx = Math.max(0, qs.findIndex((q) => !marks[q.number]));
      const ring = h('div', { class: 'st-ring', role: 'img', 'aria-label': `Average ${pct} percent` }, h('span', {}, `${pct}%`));
      ring.style.background = `conic-gradient(var(--accent) ${pct * 3.6}deg, var(--line) 0deg)`;
      const label = done.length === qs.length ? 'Do quiz 1 again' : done.length ? `Continue: quiz ${nextIdx + 1}` : 'Start quiz 1';
      return card(h('h2', {}, title),
        h('div', { class: 'st-sec' }, ring,
          h('div', { class: 'st-secinfo' }, h('b', {}, `${done.length} / ${qs.length}`), h('span', { class: 'muted' }, 'quizzes done')),
          h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'pp-btn', onclick: () => partFlow(paper, qs[done.length === qs.length ? 0 : nextIdx], 'quiz', { qs, idx: done.length === qs.length ? 0 : nextIdx }) }, label),
            h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => pdfScreen(paper, qs[nextIdx], { qs, idx: nextIdx }) }, 'Real paper (PDF)'))),
        h('ul', { class: 'st-qlist' }, qs.map((q, i) => row(q, qs, i))));
    };
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `${paper.year} ${paper.subject} Paper II`), h('p', { class: 'muted' }, `${paper.medium} medium`)),
        h('div', { class: 'actions' }, paper.pdf ? h('a', { class: 'pp-btn', href: paper.pdf, target: '_blank', rel: 'noopener noreferrer' }, 'Real paper (PDF)') : null, h('button', { type: 'button', class: 'pp-btn ghost', onclick: list }, 'All papers'))),
      group('A', 'Part A · Structured'), group('B', 'Part B · Essay')));
  }

  // ---------------------------------------------------------------- Quiz (one part at a time) or the real PDF
  function chooseScreen(paper, q) {
    stop();
    const back = () => paperScreen(paper.id);
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `Question ${q.number}`), h('p', { class: 'muted' }, `${q.lesson} · ${q.outOf} marks`)),
        h('button', { type: 'button', class: 'pp-btn ghost', onclick: back }, 'Back')),
      h('h2', {}, 'How do you want to do it?'),
      h('div', { class: 'st-two' },
        card(h('h3', {}, 'Quiz'), h('p', {}, 'One part at a time. Read it, write your answer on paper, then press "Show marking scheme" and tick the points you earned.'),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn', onclick: () => partFlow(paper, q, 'quiz') }, 'Start the quiz'))),
        card(h('h3', {}, 'Real paper (PDF)'), h('p', {}, 'Download the real paper, write it in 3 hours like the exam, then come back and mark it part by part.'),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => pdfScreen(paper, q) }, 'Open the PDF section'))))));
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

  // ---------------------------------------------------------------- one part at a time
  // quiz: read the part, press "Show marking scheme", tick. pdf: the scheme is shown at once (the answer is already written).
  // A part that is only a heading is shown above the part that follows it.
  function partFlow(paper, q, mode, flow) {
    stop();
    let seconds = 0;
    const watch = h('span', { class: 'pp-timer', role: 'timer' }, clock(0));
    if (mode === 'quiz') every(() => { seconds += 1; watch.textContent = clock(seconds); }, 1000);
    const steps = []; let ctx = [];
    q.parts.forEach((p, i) => { if (p.pointCount > 0) { steps.push({ i, part: p, context: ctx }); ctx = []; } else ctx.push(p); });
    let at = 0;
    let scheme = null; let ticks = {}; let loadingScheme = null;
    const shown = new Set(); // steps whose scheme was opened (quiz)
    const body = h('div', { class: 'pp-stack' });
    const msg = h('p', { class: 'muted', role: 'status' }, '');

    const ensureScheme = () => {
      if (scheme) return Promise.resolve(scheme);
      if (!loadingScheme) loadingScheme = call('POST', `/api/structured/${encodeURIComponent(paper.id)}/reveal`, { number: q.number }).then((d) => { scheme = d.scheme; ticks = { ...d.ticks }; return scheme; }, (e) => { loadingScheme = null; throw e; });
      return loadingScheme;
    };
    const partScore = (i) => { const sp = scheme.parts[i]; return Math.min(sp.points.reduce((s, pt, ti) => s + (ticks[`${i}.${ti}`] ? pt.marks : 0), 0), sp.marks); };
    const totalPoints = () => (scheme ? scheme.parts.reduce((s, _p, i) => s + partScore(i), 0) : 0);
    const markNow = () => (scheme ? (totalPoints() / scheme.maxPoints) * scheme.outOf : 0);

    const header = () => h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `Question ${q.number}`), h('p', { class: 'muted' }, `${q.lesson} · ${q.outOf} marks`)),
      mode === 'quiz' ? watch : null);
    const progress = (n, total) => {
      const fill = h('i', {}); fill.style.width = `${Math.round((n / total) * 100)}%`;
      return h('div', { class: 'st-prog' }, h('span', { class: 'st-step' }, `Part ${n} of ${total}`), h('span', { class: 'pp-bar slim' }, fill));
    };

    function draw() {
      if (at >= steps.length) return summary();
      const s = steps[at]; const p = s.part;
      const open = mode === 'pdf' || shown.has(at);
      const partCard = card(
        s.context.length ? h('div', { class: 'st-context' }, s.context.map((c) => h('p', {}, h('b', {}, `${c.label} `), c.text))) : null,
        at === 0 && q.text ? h('p', { class: 'st-ptext' }, q.text) : null,
        h('div', { class: 'st-phead' }, h('b', {}, p.label), h('span', { class: 'st-badge' }, `${num(p.marks)} ${p.marks === 1 ? 'mark' : 'marks'}`)),
        h('p', { class: 'st-ptext' }, p.text), p.image ? h('img', { class: 'pp-qimg', src: p.image, alt: '' }) : null,
        q.image && at === 0 ? h('img', { class: 'pp-qimg', src: q.image, alt: '' }) : null);
      const parts = [header(), progress(at + 1, steps.length), partCard];
      if (!open) {
        const show = h('button', { type: 'button', class: 'pp-btn' }, 'Show marking scheme');
        show.addEventListener('click', async () => { show.disabled = true; msg.textContent = 'Getting the marking scheme...'; try { await ensureScheme(); shown.add(at); msg.textContent = ''; draw(); } catch (e) { msg.textContent = e.message; show.disabled = false; } });
        parts.push(h('p', { class: 'muted' }, 'Write your answer on paper first. Then open the marking scheme and tick what you earned.'), h('div', { class: 'actions' }, show));
      } else {
        parts.push(schemeCard(s));
      }
      parts.push(msg, h('div', { class: 'st-nav' },
        h('button', { type: 'button', class: 'pp-btn ghost', disabled: at === 0, onclick: () => { at -= 1; draw(); } }, 'Back'),
        h('button', { type: 'button', class: 'pp-btn', onclick: () => { at += 1; draw(); } }, at === steps.length - 1 ? 'See my mark' : 'Next part')));
      body.replaceChildren(...parts);
      window.scrollTo?.({ top: 0 });
    }

    function schemeCard(s) {
      const sp = scheme.parts[s.i];
      const score = h('span', { class: 'st-badge' }, '');
      const btns = sp.points.map((pt, ti) => {
        const key = `${s.i}.${ti}`;
        const b = h('button', { type: 'button', class: 'st-point', 'aria-pressed': 'false' }, h('span', { class: 'st-check', 'aria-hidden': 'true' }, ''), h('span', { class: 'st-pt' }, pt.text), pt.marks !== 1 ? h('span', { class: 'st-pm' }, `${num(pt.marks)}`) : null);
        b.addEventListener('click', () => { if (ticks[key]) delete ticks[key]; else ticks[key] = true; paint(); });
        return { b, key };
      });
      const paint = () => {
        btns.forEach(({ b, key }) => { const on = ticks[key] === true; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.firstChild.textContent = on ? '✓' : ''; });
        score.textContent = `${num(partScore(s.i))} / ${num(sp.marks)}`;
      };
      paint();
      const sum = sp.points.reduce((x, pt) => x + pt.marks, 0);
      return card(h('div', { class: 'st-phead' }, h('b', {}, 'Marking scheme'), score),
        h('p', { class: 'muted' }, 'Tick every point your answer has.'),
        h('div', { class: 'st-points' }, btns.map((x) => x.b)),
        sp.marks < sum ? h('p', { class: 'muted' }, `Any ${num(sp.marks)} of these count (up to ${num(sp.marks)} ${sp.marks === 1 ? 'mark' : 'marks'}).`) : null);
    }

    async function summary() {
      try { await ensureScheme(); } catch (e) { msg.textContent = e.message; at = steps.length - 1; return; }
      const save = h('button', { type: 'button', class: 'pp-btn' }, 'Save my mark');
      const nextQ = flow && flow.qs[flow.idx + 1];
      const done = h('button', { type: 'button', class: nextQ ? 'pp-btn' : 'pp-btn ghost', hidden: true, onclick: () => (nextQ ? partFlow(paper, nextQ, mode, { qs: flow.qs, idx: flow.idx + 1 }) : paperScreen(paper.id)) }, nextQ ? `Next quiz (Q${nextQ.number})` : 'Back to the paper');
      const toPaper = h('button', { type: 'button', class: 'pp-btn ghost', hidden: true, onclick: () => paperScreen(paper.id) }, 'Back to the paper');
      const out = h('p', { class: 'muted', role: 'status' }, '');
      const rows = steps.map((s, idx) => {
        const got = partScore(s.i); const max = scheme.parts[s.i].marks;
        return h('li', {}, h('button', { type: 'button', class: `st-sumrow${got >= max ? ' full' : got > 0 ? ' some' : ' none'}`, onclick: () => { at = idx; draw(); } },
          h('span', {}, s.part.label), h('span', { class: 'st-badge' }, `${num(got)} / ${num(max)}`)));
      });
      save.addEventListener('click', async () => {
        save.disabled = true; out.textContent = 'Saving...';
        try {
          const r = await call('POST', `/api/structured/${encodeURIComponent(paper.id)}/mark`, { number: q.number, ticks, seconds: mode === 'quiz' ? seconds : undefined, today: localDate() });
          out.textContent = `Saved: ${num(r.mark)} / ${r.outOf}. It is counted in your Analyze page.`; save.textContent = 'Saved'; done.hidden = false; toPaper.hidden = !nextQ; save.hidden = true;
        } catch (e) { out.textContent = e.message; save.disabled = false; }
      });
      stop();
      body.replaceChildren(
        h('section', { class: 'pp-hero' }, h('small', {}, `QUESTION ${q.number} · YOUR MARK`), h('div', { class: 'st-total' }, num(markNow()), h('span', { class: 'st-total-of' }, ` / ${scheme.outOf}`)),
          h('p', { class: 'pp-weak' }, `${num(totalPoints())} of ${num(scheme.maxPoints)} points`)),
        card(h('h2', {}, 'Every part'), h('p', { class: 'muted' }, 'Press a part to change its ticks.'), h('ul', { class: 'st-sumlist' }, rows)),
        card(h('h3', {}, 'More ways to mark are coming'), h('p', { class: 'muted' }, 'Marking by a teacher (Rs 200) will be added here later.')),
        out, h('div', { class: 'st-nav' }, h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { at = steps.length - 1; draw(); } }, 'Back'), save, done, toPaper));
    }

    root.replaceChildren(h('div', { class: 'pp' }, body));
    if (mode === 'pdf') { // the scheme is needed on every screen, so load it first
      body.replaceChildren(card(h('p', { class: 'muted' }, 'Getting the marking scheme...')));
      ensureScheme().then(draw, (e) => { body.replaceChildren(h('div', { class: 'error', role: 'alert' }, e.message), h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => paperScreen(paper.id) }, 'Back')); });
    } else draw();
  }

  list();
  return stop;
}
