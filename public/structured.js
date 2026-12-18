import { loader } from './loader.js';
// Structured and essay papers: list -> paper -> choose Online or PDF -> answer -> mark it yourself with the scheme.
// The marking scheme comes from the server only when the student presses "Mark it". All text goes in as text nodes.
import { h } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`);
const num = (n) => String(Math.round(n * 10) / 10);

/** Returns a cleanup function (stops the stopwatch) for when the student leaves. */
export function renderStructured(root, { session, subject, medium = 'English', year = null, onBack }) {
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
  const loading = (t) => root.replaceChildren(card(loader(t)));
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
    if (year) { // opened from a year's card: go straight to that year's Paper II
      const hit = papers.find((p) => p.year === year && p.medium === state.medium) || papers.find((p) => p.year === year);
      if (hit) return paperScreen(hit.id);
      root.replaceChildren(h('div', { class: 'pp' }, card(h('h2', {}, `${year} Paper II`), h('p', { class: 'muted' }, err || 'Paper II for this year has not been added yet.'), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'pp-btn', onclick: () => { stop(); onBack(); } }, 'Back')))));
      return;
    }
    drawList(papers, err);
  }
  function drawList(papers, err) {
    const mediums = [...new Set(papers.map((p) => p.medium))];
    if (mediums.length && !mediums.includes(state.medium)) state.medium = mediums.includes('English') ? 'English' : mediums[0];
    const shown = papers.filter((p) => p.medium === state.medium).sort((a, b) => b.year - a.year);
    const medium = mediums.length > 1 ? h('div', { class: 'pp-seg', role: 'group', 'aria-label': 'Medium' },
      mediums.map((m) => h('button', { type: 'button', class: state.medium === m ? 'on' : '', 'aria-pressed': String(state.medium === m), onclick: () => { state.medium = m; drawList(papers, err); } }, m))) : null;
    const cards = shown.map((p) => h('li', { class: 'pp-paper' },
      h('div', { class: 'pp-year' }, p.year, h('small', {}, `Paper II · ${p.sections.A} structured, ${p.sections.B + (p.sections.C || 0)} essay`)),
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
    const tag = (q, qs, idx) => `${q.section === 'A' ? 'SE' : 'Essay'} (${idx + 1}/${qs.length})`;
    const tile = (q, qs, idx) => {
      const m = marks[q.number];
      const letters = []; // [{letter, max}] from the question, [got] from the saved mark
      q.parts.forEach((pt) => { if (!pt.marks) return; const l = letterOf(pt.label); let x = letters.find((y) => y.l === l); if (!x) { x = { l, max: 0, got: 0 }; letters.push(x); } x.max += pt.marks; });
      if (m) (m.parts || []).forEach((pt) => { const x = letters.find((y) => y.l === letterOf(pt.label)); if (x) x.got += pt.got; });
      const pct = m ? Math.round(m.percent) : 0;
      const ring = h('div', { class: 'st-ring', role: 'img', 'aria-label': m ? `${pct} percent` : 'Not done yet' }, h('span', {}, m ? `${pct}%` : '-'));
      ring.style.background = `conic-gradient(var(--accent) ${pct * 3.6}deg, var(--line) 0deg)`;
      return h('li', {}, h('button', { type: 'button', class: `st-tile${m ? ' done' : ''}`, onclick: () => partFlow(paper, q, 'quiz', { qs: questions, idx: questions.indexOf(q) }) },
        h('span', { class: 'st-tile-top' }, h('b', { class: 'st-tile-n' }, tag(q, qs, idx)), ring),
        h('span', { class: 'st-tile-parts' }, letters.map((x) => h('span', { class: 'st-tile-part' }, h('i', {}, `Part ${x.l}`), h('b', {}, m ? `${num(x.got)} / ${num(x.max)}` : `${num(x.max)} marks`)))),
        h('span', { class: 'st-tile-foot' }, m ? `${num(m.mark)} / ${m.outOf}` : 'Start')));
    };
    const group = (sec, title) => {
      const qs = questions.filter((q) => q.section === sec);
      if (!qs.length) return null;
      const done = qs.filter((q) => marks[q.number]).length;
      return card(h('div', { class: 'st-sechead' }, h('h2', {}, title), h('span', { class: 'st-badge' }, `${done} / ${qs.length} done`)),
        h('ul', { class: 'st-tiles' }, qs.map((q, i) => tile(q, qs, i))));
    };
    root.replaceChildren(h('div', { class: 'pp' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, `${paper.year} ${paper.subject} Paper II`), h('p', { class: 'muted' }, `${paper.medium} medium`)),
        h('div', { class: 'actions' }, paper.pdf ? h('a', { class: 'pp-btn', href: paper.pdf, target: '_blank', rel: 'noopener noreferrer' }, 'Real paper (PDF)') : null, h('button', { type: 'button', class: 'pp-btn ghost', onclick: year ? () => { stop(); onBack(); } : list }, year ? 'Back' : 'All papers'))),
      group('A', 'Structured Essay'), group('B', 'Essay'), group('C', 'Essay (Section C)')));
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

  // ---------------------------------------------------------------- one quiz = the whole question on one page, like the paper
  // 1) the student reads it as an outline (A, B, C ... 1, 2 ... a, b) and writes on paper, then presses Finish
  // 2) the same outline shows with the marking scheme under every part; the student ticks, sees the mark, saves, goes to the next quiz.
  function partFlow(paper, q, mode, flowIn) {
    stop();
    const flow = { from: flowIn?.idx ?? 0, phase: 'read', secs: {}, qs: [q], idx: 0, ...flowIn };
    let seconds = 0; const finished = flow.phase === 'mark';
    const watch = h('span', { class: 'pp-timer', role: 'timer' }, clock(0));
    if (!finished) every(() => { seconds += 1; watch.textContent = clock(seconds); }, 1000);
    let scheme = null; let ticks = {}; let loadingScheme = null;
    const nextQ = flow.qs[flow.idx + 1];
    const nameOf = (i) => { const x = flow.qs[i]; const same = flow.qs.filter((y) => y.section === x.section); return `${x.section === 'A' ? 'SE' : 'Essay'} (${same.indexOf(x) + 1}/${same.length})`; };
    const msg = h('p', { class: 'muted', role: 'status' }, '');
    const body = h('div', { class: 'st-outline' });
    const foot = h('div', { class: 'st-foot' });
    const ensureScheme = () => {
      if (scheme) return Promise.resolve(scheme);
      if (!loadingScheme) loadingScheme = call('POST', `/api/structured/${encodeURIComponent(paper.id)}/reveal`, { number: q.number }).then((d) => { scheme = d.scheme; ticks = { ...d.ticks }; return scheme; }, (e) => { loadingScheme = null; throw e; });
      return loadingScheme;
    };
    const partScore = (i) => { const sp = scheme.parts[i]; return Math.min(sp.points.reduce((t, pt, ti) => t + (ticks[`${i}.${ti}`] ? pt.marks : 0), 0), sp.marks); };
    const points = () => (scheme ? scheme.parts.reduce((t, _p, i) => t + partScore(i), 0) : 0);
    const tokens = (label) => [...String(label || '').matchAll(/\(([^)]+)\)/g)].map((m) => m[1]);
    const totalEl = h('div', { class: 'st-final' }, '');
    const refresh = () => { if (scheme) totalEl.textContent = `Your mark: ${num((points() / scheme.maxPoints) * scheme.outOf)} / ${scheme.outOf}  (${num(points())} of ${num(scheme.maxPoints)} points)`; };

    function schemeBox(i) {
      const sp = scheme.parts[i];
      const score = h('span', { class: 'st-badge' }, '');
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
      paint();
      return { score, node: h('div', { class: 'st-scheme' }, h('div', { class: 'st-points' }, btns.map((x) => x.b)), sp.marks < sum ? h('p', { class: 'muted' }, `Any ${num(sp.marks)} of these count.`) : null) };
    }

    function draw() {
      const rows = []; let letter = ''; let numbered = false;
      if (q.text) rows.push(h('p', { class: 'st-ptext' }, q.text));
      let sub = ''; // the (i)/(v) level that was last shown
      q.parts.forEach((p, i) => {
        const t = tokens(p.label); const l = t[0] || '';
        if (l && l !== letter && !(t.length === 1 && l === l.toLowerCase() && !String(p.label || '').replace(/\([^)]*\)/g, '').trim())) { letter = l; sub = ''; rows.push(h('h3', { class: 'st-letter' }, l)); }
        const trailing = String(p.label || '').replace(/\([^)]*\)/g, '').trim(); // e.g. "(C)(ii) place"
        if (t.length >= 3 && t[1] !== sub) { sub = t[1]; rows.push(h('div', { class: 'st-line d1' }, h('span', { class: 'st-lbl' }, `${t[1]}.`))); } // a group with no heading of its own
        if (t.length === 2) sub = t[1];
        const lone = t.length === 1 && !trailing && t[0] === t[0].toLowerCase(); // essay parts (a) (b): shown under the essay's number
        if (lone && !numbered) { numbered = true; rows.push(h('h3', { class: 'st-letter' }, String(flow.qs.filter((y) => y.section === q.section).indexOf(q) + 1))); }
        const depth = lone ? 1 : Math.min(Math.max(t.length - 1 + (trailing ? 1 : 0), 0), 3);
        const name = trailing ? '\u2022' : t.length > 1 || lone ? `${t[t.length - 1]}.` : '';
        const line = h('div', { class: `st-line d${depth}` }, h('span', { class: 'st-lbl' }, name),
          h('span', { class: 'st-txt' }, trailing ? h('b', {}, `${trailing}: `) : null, p.text, p.pointCount && p.marks ? h('small', { class: 'st-mk' }, ` (${num(p.marks)})`) : null));
        const row = h('div', { class: 'st-row' }, line);
        if (p.image) row.append(h('img', { class: 'pp-qimg', src: p.image, alt: '' }));
        if (finished && scheme && p.pointCount) { const sb = schemeBox(i); line.append(sb.score); row.append(sb.node); }
        rows.push(row);
      });
      body.replaceChildren(...rows);
      refresh();
      foot.replaceChildren(...(finished ? [totalEl, msg, h('div', { class: 'st-nav' }, pdfBtn, saveBtn, nextBtn, toPaper)]
        : [h('p', { class: 'muted' }, nextQ ? 'Write your answers on paper, then press Next.' : 'Write your answers on paper. Press Finish to see the marking schemes.'), msg, h('div', { class: 'st-nav' }, pdfBtn, flow.idx > flow.from ? prevBtn : null, finishBtn)].filter(Boolean)));
    }

    const pdfBtn = paper.pdf ? h('a', { class: 'pp-btn ghost', href: paper.pdf, target: '_blank', rel: 'noopener noreferrer' }, 'View real copy (PDF)') : h('button', { type: 'button', class: 'pp-btn ghost', disabled: true }, 'PDF not added yet');
    const keepTime = () => { flow.secs[q.number] = (flow.secs[q.number] || 0) + seconds; };
    // reading phase: Next goes to the next quiz; the last one says Finish and starts the marking of every quiz that was read
    const finishBtn = h('button', { type: 'button', class: 'pp-btn', onclick: () => { keepTime(); if (nextQ) partFlow(paper, nextQ, 'quiz', { ...flow, idx: flow.idx + 1 }); else partFlow(paper, flow.qs[flow.from], 'quiz', { ...flow, idx: flow.from, phase: 'mark' }); } }, nextQ ? `Next: ${nameOf(flow.idx + 1)}` : 'Finish');
    const prevBtn = h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => { keepTime(); partFlow(paper, flow.qs[flow.idx - 1], 'quiz', { ...flow, idx: flow.idx - 1 }); } }, 'Previous');
    const saveBtn = h('button', { type: 'button', class: 'pp-btn' }, 'Save my mark');
    const nextBtn = h('button', { type: 'button', class: 'pp-btn', hidden: true, onclick: () => partFlow(paper, nextQ, 'quiz', { ...flow, idx: flow.idx + 1 }) }, nextQ ? `Next: ${nameOf(flow.idx + 1)}` : '');
    const toPaper = h('button', { type: 'button', class: 'pp-btn', hidden: true, onclick: () => paperScreen(paper.id) }, 'Back to the paper');
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true; msg.textContent = 'Saving...';
      try {
        const r = await call('POST', `/api/structured/${encodeURIComponent(paper.id)}/mark`, { number: q.number, ticks, seconds: flow.secs[q.number] || undefined, today: localDate() });
        msg.textContent = `Saved: ${num(r.mark)} / ${r.outOf}. It is counted in your Analyze page.`; saveBtn.hidden = true; nextBtn.hidden = !nextQ; toPaper.hidden = !!nextQ;
      } catch (e) { msg.textContent = e.message; saveBtn.disabled = false; }
    });

    root.replaceChildren(h('div', { class: 'pp st-tight' },
      h('div', { class: 'pp-top' }, h('div', { class: 'pp-title' }, h('h1', {}, finished ? `${nameOf(flow.idx)} \u00b7 Marking` : nameOf(flow.idx)), h('p', { class: 'muted' }, `${q.lesson} · ${q.outOf} marks`)),
        h('div', { class: 'actions' }, finished ? null : watch, h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => paperScreen(paper.id) }, 'Back'))),
      card(body), card(foot)));
    if (finished) { body.replaceChildren(h('p', { class: 'muted' }, 'Getting the marking scheme...')); ensureScheme().then(draw, (e) => { msg.textContent = e.message; }); } else draw();
  }

  list();
  return stop;
}
