// Class homework: what the student's tuition class gives. Two kinds:
//   weekly: comes back every week on one day (e.g. a past paper every Saturday); done is remembered per week.
//   once:   belongs to one week only (due date inside it); if it is not done by the end of that week it shows as missed.
// Pure code; the server stores the list in the user document (field `homework`).
import { DAYS, addDaysIso, dayCodeOf, mondayOf } from './overrides.js';

export const MAX_HOMEWORK = 200; // per student
export const KINDS = ['weekly', 'once'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const squash = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const isDate = (s) => ISO.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export function validateHomework(body, subjects = []) {
  const errors = [];
  const title = squash(body?.title, 120);
  const cls = squash(body?.cls, 40);
  const subject = squash(body?.subject, 30);
  const kind = KINDS.includes(body?.kind) ? body.kind : '';
  const day = DAYS.includes(body?.day) ? body.day : '';
  const due = isDate(body?.due) ? body.due : '';
  if (!title) errors.push({ field: 'title', message: 'Write the homework.' });
  if (!kind) errors.push({ field: 'kind', message: 'Choose Every week or This week.' });
  if (subject && subjects.length && !subjects.includes(subject)) errors.push({ field: 'subject', message: 'Choose one of your subjects.' });
  if (kind === 'weekly' && !day) errors.push({ field: 'day', message: 'Choose the day of the week.' });
  if (kind === 'once' && !due) errors.push({ field: 'due', message: 'Choose the due date.' });
  return { errors, value: { title, cls, subject, kind, day: kind === 'weekly' ? day : '', due: kind === 'once' ? due : '' } };
}

/** The week (Monday) a homework item belongs to when it is not weekly. */
const weekOfOnce = (item) => mondayOf(item.due);

/** What the Task page shows for `today`: this week's list, and one-time homework from earlier weeks that was never done. */
export function homeworkView(list, today) {
  const monday = mondayOf(today);
  const todayCode = dayCodeOf(today);
  const rows = [];
  const missed = [];
  for (const x of list || []) {
    const doneWeeks = x.doneWeeks || [];
    if (x.kind === 'weekly') {
      // a weekly item only counts from the week it was added
      if (x.from && mondayOf(x.from) > monday) continue;
      const due = addDaysIso(monday, DAYS.indexOf(x.day));
      rows.push({ id: x.id, kind: 'weekly', title: x.title, cls: x.cls, subject: x.subject, day: x.day, due, done: doneWeeks.includes(monday), late: due < today && !doneWeeks.includes(monday), today: x.day === todayCode });
    } else {
      const wk = weekOfOnce(x);
      if (wk === monday) rows.push({ id: x.id, kind: 'once', title: x.title, cls: x.cls, subject: x.subject, day: dayCodeOf(x.due), due: x.due, done: doneWeeks.includes(wk), late: x.due < today && !doneWeeks.includes(wk), today: x.due === today });
      else if (wk < monday && !doneWeeks.includes(wk)) missed.push({ id: x.id, kind: 'once', title: x.title, cls: x.cls, subject: x.subject, due: x.due });
    }
  }
  rows.sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  missed.sort((a, b) => b.due.localeCompare(a.due));
  return { week: monday, items: rows, missed: missed.slice(0, 20), done: rows.filter((r) => r.done).length, total: rows.length };
}

/** Marks one item done / not done for the week of `today` (weekly) or its own week (once). Returns the new list, or null when the id is unknown. */
export function setDone(list, id, done, today) {
  const x = (list || []).find((i) => i.id === id);
  if (!x) return null;
  const wk = x.kind === 'weekly' ? mondayOf(today) : weekOfOnce(x);
  const set = new Set(x.doneWeeks || []);
  if (done) set.add(wk); else set.delete(wk);
  const doneWeeks = [...set].sort().slice(-60);
  return list.map((i) => (i.id === id ? { ...i, doneWeeks } : i));
}
