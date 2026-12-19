// "Papers" under the Book section: for each subject, the app's past papers (done or not, with %), and the papers the
// student adds himself (a paper the app does not have). Plain reading and small saves; the server counts the %.
import { h } from './dom.js';

const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';

export function papersCard({ session, part = 'doing' }) {
  const box = h('section', { class: 'card wide pb' });
  const msg = h('p', { class: 'muted', role: 'status' });
  const body = h('div', { class: 'pb-body' });
  let data = null;
  const say = (t, bad = false) => { msg.textContent = t || ''; msg.className = bad ? 'error' : 'muted'; };

  const bar = (pct) => { const i = h('i', { class: 'plan' }); i.style.width = `${pct}%`; return h('div', { class: 'bk-bar', role: 'img', 'aria-label': `${pct}% done` }, i); }; // set through the DOM: the CSP blocks style attributes
  const line = (label, pct, extra) => h('li', { class: 'pb-row' }, h('span', { class: 'pb-label' }, label), bar(pct), h('b', {}, `${pct}%`), extra || null);

  function draw() {
    const subs = [...new Set([...data.app.map((p) => p.subject), ...data.own.map((p) => p.subject), ...data.subjects])];
    subs.sort((a, b) => (data.subjects.includes(b) ? 1 : 0) - (data.subjects.includes(a) ? 1 : 0) || a.localeCompare(b));
    body.replaceChildren(...subs.map((sub) => {
      const app = data.app.filter((p) => p.subject === sub);
      const own = data.own.filter((p) => p.subject === sub);
      const all = [...app.map((p) => p.done), ...own.map((p) => p.percent)];
      const avg = all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : 0;
      const notDone = app.filter((p) => p.done === 0).length;
      const rows = [...app.map((p) => line(`${p.year} ${p.kind}${p.medium ? ` (${p.medium})` : ''}`, p.done)),
        ...own.map((p) => {
          const pct = h('input', { type: 'number', min: 0, max: 100, value: p.percent, class: 'bk-done', 'aria-label': 'Percent done' });
          const save = h('button', { type: 'button', class: 'mini' }, 'Save');
          save.addEventListener('click', async () => { const r = await session.call('PUT', `/api/own-papers/${p.id}`, { percent: Number(pct.value) }); if (r.status !== 200) return say(firstError(r.data), true); data.own = r.data.own; say('Saved.'); draw(); });
          const del = h('button', { type: 'button', class: 'mini', onclick: async () => { if (!confirm('Remove this paper?')) return; const r = await session.call('DELETE', `/api/own-papers/${p.id}`); data.own = r.data.own || []; draw(); } }, 'Remove');
          return line(`${p.year} ${p.label || 'My paper'}`, p.percent, h('span', { class: 'bk-two' }, pct, '%', save, del));
        })];
      return h('div', { class: 'bk-subject' }, h('h3', {}, `${sub} \u00b7 ${all.length ? `${avg}% done` : 'no papers yet'}${notDone ? ` \u00b7 ${notDone} not started` : ''}`),
        rows.length ? h('ul', { class: 'pb-list' }, rows) : h('p', { class: 'muted' }, 'No papers for this subject yet. Use the Add page to add one.'));
    }));
  }

  const subject = h('select', { 'aria-label': 'Subject' });
  const year = h('input', { type: 'number', min: 1990, max: 2100, placeholder: 'Year, e.g. 2019', 'aria-label': 'Year' });
  const label = h('input', { type: 'text', maxlength: 40, placeholder: 'e.g. Colombo zone term test', 'aria-label': 'Paper name' });
  const pct = h('input', { type: 'number', min: 0, max: 100, value: 0, 'aria-label': 'Percent done' });
  const add = h('button', { type: 'button', class: 'primary' }, 'Add paper');
  add.addEventListener('click', async () => {
    const r = await session.call('POST', '/api/own-papers', { subject: subject.value, year: Number(year.value), label: label.value, percent: Number(pct.value || 0) });
    if (r.status !== 200) return say(firstError(r.data), true);
    data.own = r.data.own; year.value = ''; label.value = ''; pct.value = 0; say('Paper added.'); draw();
  });

  (async () => {
    const r = await session.call('GET', '/api/papers-board');
    if (r.status !== 200) return;
    data = r.data;
    const names = [...new Set([...data.subjects, ...data.app.map((p) => p.subject)])];
    subject.replaceChildren(...names.map((x) => h('option', { value: x }, x)));
    draw();
  })();

  if (part === 'add') {
    box.append(h('h2', {}, 'Add a past paper'),
      h('p', { class: 'muted' }, 'The app does not have every past paper. Add the papers you do from books or school, and write how much you finished. The papers you do inside Past Paper are counted by the app itself.'),
      h('div', { class: 'bk-form' },
        h('label', {}, h('span', {}, 'Subject'), subject),
        h('label', {}, h('span', {}, 'Year'), year),
        h('label', {}, h('span', {}, 'Paper name'), label),
        h('label', {}, h('span', {}, 'Done %'), pct)),
      h('div', { class: 'actions' }, add), msg);
  } else {
    box.append(h('h2', {}, 'Papers'),
      h('p', { class: 'muted' }, 'Every past paper by subject and year, with how much you did. The app counts the papers you do in Past Paper. Papers you added yourself can be changed here.'),
      body, msg);
  }
  return box;
}
