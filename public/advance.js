// The "Advance" button: Book, Past work (missing tasks + missed lessons) and Quick table (an exam is close).
// The server finds the free time and places everything; this file only asks and shows.
import { h } from './dom.js';
import { booksCard } from './books.js';
import { papersCard } from './paperboard.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const plusDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const nowHHMM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';
const nice = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const sel = (opts, value) => { const s = h('select', {}, opts.map(([v, t]) => h('option', { value: String(v) }, t))); s.value = String(value); return s; };
const KIND = { recording: 'Recording', pastpaper: 'Past paper', tute: 'Tute', other: 'Other' };
const KIND_MIN = { recording: 60, pastpaper: 150, tute: 60, other: 60 };

let tab = 'book';
let bookPart = 'doing'; // the Book tab has two pages: what I am doing, and Add
let flash = ''; // the last good message, shown again after the page redraws

/** The Advance page (sidebar: Timetable > Advance). Returns a function that leaves the page. */
export function renderAdvance(root, { session }) {
  const box = h('section', { class: 'card wide adv' });
  const body = h('div', { class: 'adv-body' });
  const tabs = h('div', { class: 'adv-tabs', role: 'tablist' });
  const today = () => ymd(new Date());
  let hasPlan = null;
  // Book redraws its own list through onChanged(); the other tabs draw themselves and pass { keepAdvance: true }.
  const onChanged = (opts) => { if (!opts?.keepAdvance) draw(); };

  function draw() {
    tabs.replaceChildren(...[['book', 'Book'], ['past', 'Past work'], ['quick', 'Quick table']].map(([k, t]) => h('button', { type: 'button', role: 'tab', class: `big${tab === k ? ' on' : ''}`, 'aria-selected': String(tab === k), onclick: () => { tab = k; flash = ''; draw(); } }, t)));
    body.replaceChildren();
    if (hasPlan === null) return;
    if (!hasPlan) { body.append(h('p', { class: 'muted' }, 'Make your timetable first (Timetable > Regular). Then Advance can plan books, missed work and exams for you.')); return; }
    if (tab === 'book') {
      const goAdd = () => { bookPart = 'add'; flash = ''; draw(); };
      const onAdded = (text) => { bookPart = 'doing'; flash = text; draw(); };
      body.append(h('div', { class: 'adv-tabs sub', role: 'tablist' }, [['doing', 'What I am doing'], ['add', 'Add']].map(([k, t]) => h('button', { type: 'button', role: 'tab', class: `big${bookPart === k ? ' on' : ''}`, 'aria-selected': String(bookPart === k), onclick: () => { bookPart = k; flash = ''; draw(); } }, t))));
      if (flash) body.append(h('p', { class: 'good', role: 'status' }, flash));
      body.append(booksCard({ session, hasPlan, onChanged, part: bookPart, onAdded, goAdd }), papersCard({ session, part: bookPart }));
    }
    else if (tab === 'past') body.append(pastPanel());
    else body.append(quickPanel());
  }

  // ---------------------------------------------------------------- past work
  function pastPanel() {
    const root = h('div', { class: 'adv-panel' });
    const msg = h('p', { class: 'muted', role: 'status' }, flash);
    const say = (t, bad = false) => { flash = bad ? '' : t || ''; msg.textContent = t || ''; msg.className = bad ? 'error' : 'muted'; };
    const missingEl = h('ul', { class: 'adv-list' });
    const workEl = h('ul', { class: 'adv-list' });
    const allBtn = h('button', { type: 'button', class: 'mini' }, 'Add all to timetable');
    let data = null; let busy = false;

    const act = async (fn) => {
      if (busy) return; busy = true; say('Working...');
      try { await fn(); } finally { busy = false; }
    };
    const post = async (path, payload) => {
      const { status, data: d } = await session.call('POST', path, { today: today(), at: nowHHMM(), ...payload });
      if (status !== 200) { say(firstError(d), true); return null; }
      data = d; paint(); onChanged({ keepAdvance: true });
      return d;
    };
    const planMsg = (d, ok) => say(d.unplaced?.length ? `Placed what fits. There was no room for: ${d.unplaced.join(', ')}.` : ok);

    function paint() {
      missingEl.replaceChildren(...(data.missing.length ? data.missing.slice(0, 40).map((m) => h('li', { class: 'adv-row' },
        h('div', {}, h('b', {}, m.title), h('p', { class: 'muted' }, `${nice(m.date)}, ${m.start} - ${m.end}`)),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'mini primary', onclick: () => act(async () => { if (await post('/api/advanced/missing', { action: 'add', date: m.date, key: m.key })) say('Added back to your timetable.'); }) }, 'Add back to timetable'),
          h('button', { type: 'button', class: 'mini', onclick: () => act(() => post('/api/advanced/missing', { action: 'skip', date: m.date, key: m.key })) }, 'Skip')))) : [h('li', { class: 'muted' }, 'No missing tasks in the last 13 days.')]));
      workEl.replaceChildren(...(data.pastWork.length ? data.pastWork.map((it) => {
        const dayIn = h('input', { type: 'date', min: today(), value: plusDays(today(), 1), 'aria-label': 'Day to complete it' });
        const oneBox = h('span', { class: 'adv-one', hidden: true }, dayIn, h('button', { type: 'button', class: 'mini primary', onclick: () => act(async () => { const d = await post('/api/advanced/pastwork/plan', { ids: [it.id], mode: 'oneday', date: dayIn.value }); if (d) planMsg(d, `Planned for ${nice(dayIn.value)}. If there is more work than one day, the next days are used.`); }) }, 'Plan it'));
        return h('li', { class: 'adv-row' },
          h('div', {}, h('b', {}, `${KIND[it.kind]}: ${it.title}`),
            h('p', { class: 'muted' }, `${it.minutes} minutes. ${it.status === 'open' ? 'Not planned yet.' : it.status === 'done' ? 'Done.' : `Planned: ${it.doneSessions} of ${it.sessions} sessions done.`}`)),
          h('div', { class: 'actions' },
            it.status === 'done' ? null : h('button', { type: 'button', class: 'mini primary', onclick: () => act(async () => { const d = await post('/api/advanced/pastwork/plan', { ids: [it.id], mode: 'spread' }); if (d) planMsg(d, 'Added to your timetable, a little each day.'); }) }, it.status === 'open' ? 'Add to timetable' : 'Plan again'),
            it.status === 'done' ? null : h('button', { type: 'button', class: 'mini', onclick: () => { oneBox.hidden = !oneBox.hidden; } }, 'Complete in one day'),
            h('button', { type: 'button', class: 'mini', onclick: async () => { if (!confirm('Remove this?')) return; await session.call('DELETE', `/api/advanced/pastwork/${it.id}?today=${today()}`); load(); onChanged({ keepAdvance: true }); } }, 'Remove'),
            oneBox));
      }) : [h('li', { class: 'muted' }, 'Nothing here yet. Add the lessons, past papers or tutes you missed.')]));
      allBtn.hidden = !data.pastWork.some((x) => x.status !== 'done');
    }
    async function load() {
      const { status, data: d } = await session.call('GET', `/api/advanced?today=${today()}`);
      if (status !== 200) return say(firstError(d), true);
      data = d; paint();
    }

    const kind = sel(Object.entries(KIND), 'recording');
    const title = h('input', { type: 'text', maxlength: 60, placeholder: 'e.g. Organic chemistry lesson 3', 'aria-label': 'What you missed' });
    const mins = sel([30, 45, 60, 90, 120, 150, 180, 240, 300].map((m) => [m, `${m} minutes`]), 60);
    kind.addEventListener('change', () => { mins.value = String(KIND_MIN[kind.value]); });
    const add = h('button', { type: 'button', class: 'primary' }, 'Add');
    add.addEventListener('click', () => act(async () => { if (await post('/api/advanced/pastwork', { kind: kind.value, title: title.value, minutes: Number(mins.value) })) { title.value = ''; say('Added. Now press Add to timetable.'); } }));
    allBtn.addEventListener('click', () => act(async () => { const d = await post('/api/advanced/pastwork/plan', { ids: 'all', mode: 'spread' }); if (d) planMsg(d, 'Everything is added to your timetable.'); }));

    root.append(
      h('h3', {}, 'Missing tasks'), h('p', { class: 'muted' }, 'Tasks from your timetable that you did not finish. Add one back into your free time, or skip it.'), missingEl,
      h('h3', {}, 'Past lessons missing'), h('p', { class: 'muted' }, 'Recordings, past papers or tutes you missed. Tell us, then add them to your timetable, or finish them in one day.'),
      h('div', { class: 'bk-form' }, h('label', {}, h('span', {}, 'Type'), kind), h('label', {}, h('span', {}, 'What you missed'), title), h('label', {}, h('span', {}, 'Time needed'), mins)),
      h('div', { class: 'actions' }, add, allBtn), workEl, msg);
    load();
    return root;
  }

  // ---------------------------------------------------------------- quick table
  function quickPanel() {
    const root = h('div', { class: 'adv-panel' });
    const msg = h('p', { class: 'muted', role: 'status' }, flash);
    const say = (t, bad = false) => { flash = bad ? '' : t || ''; msg.textContent = t || ''; msg.className = bad ? 'error' : 'muted'; };
    const activeEl = h('div', {});
    const previewEl = h('div', { class: 'adv-preview' });
    const date = h('input', { type: 'date', min: plusDays(today(), 1), max: plusDays(today(), 60), 'aria-label': 'Exam date' });
    const items = h('textarea', { rows: 4, maxlength: 600, placeholder: 'One on each line, for example:\nPhysics\nChemistry paper practice\nBiology revision' });
    const hours = sel(Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1} hour${i ? 's' : ''}`]), 6);
    const hoursRow = h('label', { class: 'adv-hours', hidden: true }, h('span', {}, 'How many hours can you study each day?'), hours);
    const modeNote = h('p', { class: 'muted' }, 'Choose the exam date.');
    const make = h('button', { type: 'button', class: 'primary' }, 'Make quick table');
    let busy = false;
    const daysLeft = () => (date.value ? Math.round((new Date(`${date.value}T00:00:00`) - new Date(`${today()}T00:00:00`)) / 86400000) : 0);
    date.addEventListener('input', () => {
      const n = daysLeft();
      hoursRow.hidden = !(n >= 1 && n <= 7);
      modeNote.textContent = n < 1 ? 'Choose the exam date.' : n <= 7 ? `${n} day${n > 1 ? 's' : ''} left: a strong table. Tell us how many hours you can give each day.` : `${n} days left: a table that fits your free time. Your normal timetable stays.`;
    });
    const body = () => ({ examDate: date.value, items: items.value, hoursPerDay: Number(hours.value), today: today(), at: nowHHMM() });

    async function active() {
      const { status, data } = await session.call('GET', `/api/advanced?today=${today()}`);
      if (status !== 200 || !data.quick) return;
      const q = data.quick;
      activeEl.replaceChildren(h('p', { class: 'tt-changed' }, `Quick table is on until the exam on ${nice(q.examDate)} (${q.mode === 'intense' ? 'strong table' : 'fits your free time'}): ${q.items.join(', ')}. `,
        h('button', { type: 'button', class: 'mini', onclick: async () => { if (!confirm('Remove the quick table and go back to normal?')) return; const r = await session.call('POST', '/api/advanced/quick/clear', { today: today() }); if (r.status === 200) { activeEl.replaceChildren(); say('Quick table removed. Back to your normal timetable.'); onChanged({ keepAdvance: true }); } } }, 'Remove quick table')));
    }
    make.addEventListener('click', async () => {
      if (busy) return; busy = true; make.disabled = true; say('Working...'); previewEl.replaceChildren();
      try {
        const { status, data } = await session.call('POST', '/api/advanced/quick/preview', body());
        if (status !== 200) return say(firstError(data), true);
        say(`${data.plan.total} study session${data.plan.total === 1 ? '' : 's'} planned. Check it, then save.`);
        showPreview(data.plan);
      } finally { busy = false; make.disabled = false; }
    });
    function showPreview(plan) {
      const accepted = new Set();
      const days = plan.days.filter((d) => d.blocks.length);
      const rows = days.map((d) => h('div', { class: 'adv-day' }, h('b', {}, nice(d.date)),
        h('ul', { class: 'adv-list' }, d.blocks.map((b) => h('li', {}, `${b.start} - ${b.end}  ${b.title}`)),
          d.suggestions.map((s) => {
            const key = `${d.date}|${s.start}|${s.title}`;
            const btn = h('button', { type: 'button', class: 'mini' }, 'Skip');
            btn.addEventListener('click', () => { if (accepted.has(key)) accepted.delete(key); else accepted.add(key); btn.textContent = accepted.has(key) ? 'Added' : 'Skip'; btn.className = accepted.has(key) ? 'mini primary' : 'mini'; });
            return h('li', { class: 'adv-sugg' }, `${s.start} - ${s.end}  ${s.title}  `, h('small', { class: 'muted' }, 'You have free time. Add this regular activity?'), ' ', btn);
          }))));
      const save = h('button', { type: 'button', class: 'primary' }, 'Save quick table');
      save.addEventListener('click', async () => {
        save.disabled = true;
        const { status, data } = await session.call('POST', '/api/advanced/quick/save', { ...body(), accept: [...accepted] });
        if (status !== 200) { save.disabled = false; return say(firstError(data), true); }
        previewEl.replaceChildren(); say('Saved. Your quick table is in the timetable.'); active(); onChanged({ keepAdvance: true });
      });
      previewEl.replaceChildren(...(days.length ? rows : [h('p', { class: 'muted' }, 'No free time was found. Check your wake-up and sleep times.')]),
        days.length ? h('div', { class: 'actions' }, save, h('button', { type: 'button', onclick: () => previewEl.replaceChildren() }, 'Change')) : null);
    }

    root.append(h('h3', {}, 'Quick table'),
      h('p', { class: 'muted' }, 'An exam is coming? Tell us the date and what to study. Up to 7 days left we make a strong table. More than 7 days, we fit it into your free time.'),
      activeEl,
      h('div', { class: 'bk-form' }, h('label', {}, h('span', {}, 'Exam date'), date), h('label', {}, h('span', {}, 'What to study'), items)),
      modeNote, hoursRow, h('div', { class: 'actions' }, make), previewEl, msg);
    active();
    return root;
  }

  box.append(h('div', { class: 'adv-head' }, h('div', {}, h('h1', {}, 'Advance'), h('p', { class: 'muted' }, 'Book plans, missed work and a quick table for exams.'))), tabs, body);
  root.replaceChildren(h('div', { class: 'dash' }, box));
  draw();
  session.call('GET', '/api/weekplan').then(({ status, data }) => { hasPlan = status === 200 && !!data.plan; draw(); }).catch(() => { hasPlan = false; draw(); });
  return () => {};
}
