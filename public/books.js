// The "Books" card: add a book (name, pages, months to finish, sessions a week), see the plan, remove a book,
// and "Optimise my timetable" (the study sessions are placed again around everything else in the week).
import { h } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';
const sel = (opts, value) => { const s = h('select', {}, opts.map(([v, t]) => h('option', { value: String(v) }, t))); s.value = String(value); return s; };

export function booksCard({ session, hasPlan, onChanged }) {
  const box = h('section', { class: 'card wide bk' });
  const msg = h('p', { class: 'muted', role: 'status' });
  const list = h('ul', { class: 'bk-list' });
  let busy = false;

  const say = (t, bad = false) => { msg.textContent = t || ''; msg.className = bad ? 'error' : 'muted'; };
  const today = () => ymd(new Date());

  async function draw() {
    const { status, data } = await session.call('GET', `/api/books?today=${today()}`);
    if (status !== 200) return;
    list.replaceChildren(...(data.books.length ? data.books.map((b) => h('li', { class: 'bk-row' },
      h('div', {}, h('b', {}, b.title),
        h('p', { class: 'muted' }, `${b.total} ${b.unit}, finish by ${b.end}. About ${b.perWeek} ${b.unit} a week, ${b.sessionsPerWeek} sessions of ${b.minutes} minutes. Planned so far: ${b.plannedByNow} of ${b.total}.`)),
      h('button', { type: 'button', class: 'mini', onclick: async () => {
        if (!confirm(`Remove "${b.title}" and its sessions?`)) return;
        await session.call('DELETE', `/api/books/${b.id}`);
        onChanged();
      } }, 'Remove'))) : [h('li', { class: 'muted' }, 'No books yet.')]));
  }

  const title = h('input', { type: 'text', maxlength: 40, placeholder: 'e.g. Chemistry revision, Organic book 1', 'aria-label': 'Book name' });
  const total = h('input', { type: 'number', min: 1, max: 5000, value: 100, 'aria-label': 'How many pages or chapters' });
  const unit = sel([['pages', 'pages'], ['chapters', 'chapters']], 'pages');
  const months = sel([1, 2, 3, 4, 6, 9, 12].map((m) => [m, m === 12 ? '1 year' : `${m} month${m > 1 ? 's' : ''}`]), 1);
  const per = sel([1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n} a week`]), 3);
  const mins = sel([30, 45, 60, 90, 120].map((m) => [m, `${m} minutes`]), 45);
  const add = h('button', { type: 'button', class: 'primary' }, 'Add book');
  const opt = h('button', { type: 'button' }, 'Optimise my timetable');

  const run = async (btn, fn) => {
    if (busy) return; busy = true; btn.disabled = true; say('Working...');
    try { await fn(); } finally { busy = false; btn.disabled = false; }
  };
  add.addEventListener('click', () => run(add, async () => {
    const { status, data } = await session.call('POST', '/api/books', { title: title.value, total: Number(total.value), unit: unit.value, months: Number(months.value), sessionsPerWeek: Number(per.value), minutes: Number(mins.value), today: today() });
    if (status !== 200) return say(firstError(data), true);
    title.value = '';
    say(data.unplaced?.length ? `Book added. There was no room in some weeks for: ${data.unplaced.join(', ')}.` : 'Book added. The study sessions are in your timetable.');
    onChanged();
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
  box.append(h('h2', {}, 'Books'),
    h('p', { class: 'muted' }, 'Add a book you want to finish. We share its pages over the weeks and put the study sessions in your free time. Your normal timetable does not change.'),
    list,
    h('div', { class: 'bk-form' },
      h('label', {}, h('span', {}, 'Book name'), title),
      h('label', {}, h('span', {}, 'Size'), h('span', { class: 'bk-two' }, total, unit)),
      h('label', {}, h('span', {}, 'Finish in'), months),
      h('label', {}, h('span', {}, 'Sessions'), per),
      h('label', {}, h('span', {}, 'Each session'), mins)),
    h('div', { class: 'actions' }, add, opt), msg);
  draw();
  return box;
}
