// Class homework card (Task page). Two kinds: "Every week" comes back each week on one day, "This week" is for one week only.
import { h } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DAY_NAME = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

export function homeworkCard({ session }) {
  const box = h('section', { class: 'card wide hw' });
  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  let subjects = [];
  const today = () => localDate();

  const cls = h('input', { type: 'text', maxlength: 40, placeholder: 'e.g. Chemistry class (optional)', 'aria-label': 'Class name' });
  const subjectSel = h('select', { 'aria-label': 'Subject' });
  const title = h('input', { type: 'text', maxlength: 120, placeholder: 'e.g. Past paper 2019 Part A', 'aria-label': 'Homework' });
  const kindSel = h('select', { 'aria-label': 'How often' }, h('option', { value: 'weekly' }, 'Every week'), h('option', { value: 'once' }, 'This week only'));
  const daySel = h('select', { 'aria-label': 'Day of the week' }, Object.entries(DAY_NAME).map(([k, v]) => h('option', { value: k }, v)));
  const dueInput = h('input', { type: 'date', 'aria-label': 'Due date' });
  const dayWrap = h('div', {}, h('label', {}, 'Which day each week'), daySel);
  const dueWrap = h('div', { hidden: true }, h('label', {}, 'Due date'), dueInput);
  const addBtn = h('button', { type: 'button', class: 'primary' }, 'Add homework');
  const listEl = h('div', { class: 'hw-list' });
  const summary = h('p', { class: 'muted' });

  const syncKind = () => { const w = kindSel.value === 'weekly'; dayWrap.hidden = !w; dueWrap.hidden = w; };
  kindSel.addEventListener('change', syncKind);

  box.append(
    h('h2', {}, 'Class homework'),
    h('p', { class: 'muted' }, 'Add what your tuition class gives you. "Every week" comes back each week. "This week only" disappears after the week.'),
    errorBox,
    h('div', { class: 'study-form' },
      h('div', {}, h('label', {}, 'Class'), cls),
      h('div', {}, h('label', {}, 'Subject'), subjectSel),
      h('div', {}, h('label', {}, 'Homework'), title),
      h('div', {}, h('label', {}, 'How often'), kindSel),
      dayWrap, dueWrap),
    h('div', { class: 'actions' }, addBtn),
    summary, listEl);

  function row(x, { missed = false } = {}) {
    const tick = h('input', { type: 'checkbox', checked: x.done, 'aria-label': `Done: ${x.title}` });
    tick.addEventListener('change', async () => {
      tick.disabled = true;
      const { status, data } = await session.call('POST', `/api/homework/${encodeURIComponent(x.id)}/done`, { done: tick.checked, today: today() });
      if (status !== 200) { showError('Could not save. Please try again.'); tick.checked = !tick.checked; tick.disabled = false; return; }
      showError(''); draw(data);
    });
    const del = h('button', { type: 'button', class: 'mini' }, 'Delete');
    del.addEventListener('click', async () => {
      const { status, data } = await session.call('DELETE', `/api/homework/${encodeURIComponent(x.id)}?today=${today()}`);
      if (status !== 200) { showError('Could not delete.'); return; }
      showError(''); draw(data);
    });
    const label = [x.cls, x.subject].filter(Boolean).join(' \u00b7 ');
    const when = missed ? `Was due ${x.due}` : x.kind === 'weekly' ? `Every ${DAY_NAME[x.day]}` : `Due ${DAY_NAME[x.day]} ${x.due}`;
    return h('div', { class: `hw-row${x.done ? ' hw-done' : ''}${x.late ? ' hw-late' : ''}${x.today ? ' hw-today' : ''}` },
      missed ? h('span', { class: 'hw-miss' }, 'Missed') : tick,
      h('div', { class: 'hw-main' }, h('b', {}, x.title), h('small', { class: 'muted' }, [label, when].filter(Boolean).join(' \u00b7 '))),
      del);
  }

  function draw(data) {
    subjects = data.subjects || subjects;
    const kids = [];
    if (!data.items.length) kids.push(h('p', { class: 'muted' }, 'No homework for this week. Add what your class gave you.'));
    else kids.push(...data.items.map((x) => row(x)));
    if (data.missed?.length) kids.push(h('h3', {}, 'Missed from earlier weeks'), ...data.missed.map((x) => row(x, { missed: true })));
    listEl.replaceChildren(...kids);
    summary.textContent = data.total ? `This week: ${data.done} of ${data.total} done.` : '';
  }

  addBtn.addEventListener('click', async () => {
    const body = { cls: cls.value, subject: subjectSel.value, title: title.value, kind: kindSel.value, day: daySel.value, due: dueInput.value, today: today() };
    addBtn.disabled = true;
    const { status, data } = await session.call('POST', '/api/homework', body);
    addBtn.disabled = false;
    if (status !== 201) { showError(data?.errors?.[0]?.message || 'Could not save. Please try again.'); return; }
    showError(''); title.value = ''; draw(data);
  });

  (async () => {
    const { status, data } = await session.call('GET', `/api/homework?today=${today()}`);
    if (status !== 200) { showError('Could not load your homework.'); return; }
    subjectSel.replaceChildren(h('option', { value: '' }, 'Any subject'), ...(data.subjects || []).map((s) => h('option', { value: s }, s)));
    draw(data);
  })();
  return box;
}
