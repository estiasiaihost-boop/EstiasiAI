// The "Books" card: add a book (name, pages, months to finish, sessions a week), see the plan, remove a book,
// and "Optimise my timetable" (the study sessions are placed again around everything else in the week).
import { h } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';
const sel = (opts, value) => { const s = h('select', {}, opts.map(([v, t]) => h('option', { value: String(v) }, t))); s.value = String(value); return s; };

const KIND = { book: 'Book', tute: 'Tute', paperbook: 'Past paper book', extra: 'Extra' };

export function booksCard({ session, hasPlan, onChanged, part = 'doing', onAdded = () => {}, goAdd = () => {} }) {
  const box = h('section', { class: 'card wide bk' });
  const msg = h('p', { class: 'muted', role: 'status' });
  const list = h('div', { class: 'bk-groups' });
  let busy = false; let subjects = [];

  const say = (t, bad = false) => { msg.textContent = t || ''; msg.className = bad ? 'error' : 'muted'; };
  const today = () => ymd(new Date());
  // widths are set through the DOM (the page's CSP does not allow style attributes)
  const fill = (cls, pct) => { const i = h('i', { class: cls }); i.style.width = `${pct}%`; return i; };
  const bar = (pct, start) => h('div', { class: 'bk-bar', role: 'img', 'aria-label': `${pct}% planned` }, fill('start', start), fill('plan', Math.max(0, pct - start)));

  function row(b, redraw) {
    const done = h('input', { type: 'number', min: 0, max: b.total, value: b.base, class: 'bk-done', 'aria-label': `How much of ${b.title} you finished` });
    const save = h('button', { type: 'button', class: 'mini' }, 'Save');
    save.addEventListener('click', async () => {
      const { status, data } = await session.call('PUT', `/api/books/${b.id}`, { done: Number(done.value), today: today() });
      if (status !== 200) return say(firstError(data), true);
      say('Saved. The rest is planned again from today.'); onChanged();
    });
    return h('li', { class: 'bk-row' },
      h('div', { class: 'bk-main' },
        h('div', {}, h('span', { class: `chip kind-${b.kind}` }, KIND[b.kind] || 'Book'), ' ', h('b', {}, b.title)),
        bar(b.percentOnPlan, b.percentStart),
        h('p', { class: 'muted' }, `Finished ${b.base} of ${b.total} ${b.unit} (${b.percentStart}%). On plan by now: ${b.percentOnPlan}%. Finish by ${b.end}, ${b.perWeek} ${b.unit} a week, ${b.sessionsPerWeek} sessions of ${b.minutes} min.`),
        h('div', { class: 'bk-two' }, h('span', { class: 'muted' }, `I finished ${b.unit}:`), done, save)),
      h('button', { type: 'button', class: 'mini', onclick: async () => {
        if (!confirm(`Remove "${b.title}" and its sessions?`)) return;
        await session.call('DELETE', `/api/books/${b.id}`);
        onChanged();
      } }, 'Remove'));
  }

  async function draw() {
    const { status, data } = await session.call('GET', `/api/books?today=${today()}`);
    if (status !== 200) return;
    subjects = data.subjects || [];
    fillSubjects();
    if (!data.books.length) { list.replaceChildren(h('p', { class: 'muted' }, 'Nothing here yet.'), h('button', { type: 'button', class: 'big primary', onclick: goAdd }, 'Add a book or paper')); return; }
    // Subject > Unit > items, like a notebook list.
    const bySubject = new Map();
    for (const b of data.books) { const k = b.subject || 'Other'; if (!bySubject.has(k)) bySubject.set(k, new Map()); const u = bySubject.get(k); const uk = b.unitName || ''; if (!u.has(uk)) u.set(uk, []); u.get(uk).push(b); }
    list.replaceChildren(...[...bySubject].map(([sub, units]) => {
      const all = [...units.values()].flat();
      const avg = Math.round(all.reduce((n, b) => n + b.percentOnPlan, 0) / all.length);
      return h('div', { class: 'bk-subject' }, h('h3', {}, `${sub} \u00b7 ${all.length} item${all.length > 1 ? 's' : ''} \u00b7 ${avg}%`),
        ...[...units].map(([u, items]) => h('div', { class: 'bk-unit' }, u ? h('h4', {}, u) : null, h('ul', { class: 'bk-list' }, items.map((b) => row(b))))));
    }));
  }

  const subject = h('select', { 'aria-label': 'Subject' });
  const subjectOther = h('input', { type: 'text', maxlength: 30, placeholder: 'Subject name', 'aria-label': 'Other subject', hidden: true });
  function fillSubjects() {
    const keep = subject.dataset.touched ? subject.value : '';
    subject.replaceChildren(...[...subjects, 'Other'].map((x) => h('option', { value: x }, x)));
    subject.value = [...subjects, 'Other'].includes(keep) ? keep : (subjects[0] || 'Other');
    subjectOther.hidden = subject.value !== 'Other';
  }
  subject.addEventListener('change', () => { subject.dataset.touched = '1'; subjectOther.hidden = subject.value !== 'Other'; });
  const unitName = h('input', { type: 'text', maxlength: 24, placeholder: 'e.g. Unit 1', 'aria-label': 'Unit' });
  const kind = sel(Object.entries(KIND), 'book');
  const title = h('input', { type: 'text', maxlength: 40, placeholder: 'e.g. Revision book 1', 'aria-label': 'Name' });
  const total = h('input', { type: 'number', min: 1, max: 5000, value: 100, 'aria-label': 'How many pages or chapters' });
  const unit = sel([['pages', 'pages'], ['chapters', 'chapters']], 'pages');
  const doneNow = h('input', { type: 'number', min: 0, value: 0, 'aria-label': 'How much you already finished' });
  const months = sel([1, 2, 3, 4, 6, 9, 12].map((m) => [m, m === 12 ? '1 year' : `${m} month${m > 1 ? 's' : ''}`]), 1);
  const per = sel([1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n} a week`]), 3);
  const mins = sel([30, 45, 60, 90, 120].map((m) => [m, `${m} minutes`]), 45);
  const plan = h('p', { class: 'bk-plan', role: 'status' });
  // a plain sentence that shows what the choices mean, before anything is saved
  const showPlan = () => {
    const left = Number(total.value) - Number(doneNow.value || 0);
    if (!(left > 0)) { plan.textContent = ''; return; }
    const weeks = Math.max(1, Math.round(Number(months.value) * 4.3));
    const perWeek = Math.ceil(left / weeks); const n = Number(per.value); const m = Number(mins.value);
    const t = n * m;
    plan.textContent = `Plan: about ${perWeek} ${unit.value} a week. You sit ${n} time${n > 1 ? 's' : ''} a week for ${m} minutes (${t >= 60 ? `${Math.floor(t / 60)} h ${t % 60 ? `${t % 60} min ` : ''}` : `${t} min `}a week).`;
  };
  for (const el of [total, unit, doneNow, months, per, mins]) el.addEventListener('input', showPlan);
  const add = h('button', { type: 'button', class: 'primary' }, 'Add');
  const opt = h('button', { type: 'button' }, 'Optimise my timetable');

  const run = async (btn, fn) => {
    if (busy) return; busy = true; btn.disabled = true; say('Working...');
    try { await fn(); } finally { busy = false; btn.disabled = false; }
  };
  add.addEventListener('click', () => run(add, async () => {
    const { status, data } = await session.call('POST', '/api/books', { subject: subject.value === 'Other' ? subjectOther.value : subject.value, unitName: unitName.value, kind: kind.value, title: title.value, total: Number(total.value), unit: unit.value, done: Number(doneNow.value || 0), months: Number(months.value), sessionsPerWeek: Number(per.value), minutes: Number(mins.value), today: today() });
    if (status !== 200) return say(firstError(data), true);
    title.value = ''; doneNow.value = 0;
    onAdded(data.unplaced?.length ? `Added. There was no room in some weeks for: ${data.unplaced.join(', ')}.` : 'Added. The study sessions are in your timetable.');
  }));
  opt.addEventListener('click', () => run(opt, async () => {
    const { status, data } = await session.call('POST', '/api/books/optimise', { today: today() });
    if (status !== 200) return say(firstError(data), true);
    say(data.unplaced?.length ? `Done. There was no room for: ${data.unplaced.join(', ')}.` : 'Done. Your book sessions are placed again around your timetable.');
    onChanged();
  }));

  if (!hasPlan) {
    box.append(h('h2', {}, 'Books'), h('p', { class: 'muted' }, 'Make your timetable first. Then you can add a book and we plan it for you.'));
    return box;
  }
  if (part === 'add') {
    box.append(h('h2', {}, 'Add a book, tute or papers book'),
      h('p', { class: 'muted' }, 'Choose the subject and unit, write the name and size, and say how much you already finished. We plan only the rest over the weeks and put the study sessions in your free time. Your normal timetable does not change.'),
      h('div', { class: 'bk-form' },
        h('label', {}, h('span', {}, 'Subject'), subject, subjectOther),
        h('label', {}, h('span', {}, 'Unit (optional)'), unitName),
        h('label', {}, h('span', {}, 'Type'), kind),
        h('label', {}, h('span', {}, 'Name'), title),
        h('label', {}, h('span', {}, 'Size'), h('span', { class: 'bk-two' }, total, unit)),
        h('label', {}, h('span', {}, 'Already finished'), doneNow),
        h('label', {}, h('span', {}, 'Finish in'), months)),
      h('details', { class: 'bk-more' }, h('summary', {}, 'More options (you can skip this)'),
        h('p', { class: 'muted' }, 'A session is one sitting with this book. Sessions: how many times a week you sit with it. Each session: how long you sit each time. If you do not know, leave it: 3 times a week, 45 minutes each.'),
        h('div', { class: 'bk-form' },
          h('label', {}, h('span', {}, 'Sessions'), per),
          h('label', {}, h('span', {}, 'Each session'), mins))),
      plan,
      h('div', { class: 'actions' }, add), msg);
  } else {
    box.append(h('h2', {}, 'What I am doing'),
      h('p', { class: 'muted' }, 'Your books and tutes by subject and unit. Blue is what you finished. Green is where the plan says you should be by now. After you read more, change the number and press Save: the rest is planned again from today.'),
      list,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'big', onclick: goAdd }, 'Add a book or paper'), opt), msg);
  }
  fillSubjects(); showPlan();
  draw();
  return box;
}
