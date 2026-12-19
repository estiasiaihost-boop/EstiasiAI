// Books to finish (for example "Chemistry revision, Organic book 1"). The student says how many pages (or chapters) the
// book has, in how many months to finish it, and how many sessions a week. CODE works out the pages for each week and
// places the sessions in the free time of that week. No AI.
import crypto from 'node:crypto';
import { clean, err } from './validate.js';
import { addDaysIso, dayCodeOf, mondayOf, weekDates, plainEvents } from './overrides.js';
import { generateEvents } from './weekplan.js';

export const KINDS = ['book', 'tute', 'paperbook', 'extra'];
export const BOOK_LIMITS = { books: 40, titleMax: 40, subjectMax: 30, unitMax: 24, totalMax: 5000, minutes: [15, 180], sessions: [1, 7], months: [1, 12] };
const addMonths = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);

/** Returns { errors, value }. today = the student's date (YYYY-MM-DD). */
export function validateBook(body, today, existing = []) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const title = clean(b.title, BOOK_LIMITS.titleMax).replace(/\|/g, '-');
  if (!title) errors.push(err('title', 'Write the name of the book.'));
  const total = Number(b.total);
  if (!Number.isInteger(total) || total < 1 || total > BOOK_LIMITS.totalMax) errors.push(err('total', `Pages must be a whole number from 1 to ${BOOK_LIMITS.totalMax}.`));
  const unit = b.unit === 'chapters' ? 'chapters' : 'pages';
  const months = Number(b.months);
  if (!Number.isInteger(months) || months < BOOK_LIMITS.months[0] || months > BOOK_LIMITS.months[1]) errors.push(err('months', 'Choose 1 to 12 months to finish.'));
  const sessionsPerWeek = Number(b.sessionsPerWeek ?? 3);
  if (!Number.isInteger(sessionsPerWeek) || sessionsPerWeek < BOOK_LIMITS.sessions[0] || sessionsPerWeek > BOOK_LIMITS.sessions[1]) errors.push(err('sessionsPerWeek', 'Sessions per week: 1 to 7.'));
  const minutes = Math.round(Number(b.minutes ?? 45) / 5) * 5;
  if (!(minutes >= BOOK_LIMITS.minutes[0] && minutes <= BOOK_LIMITS.minutes[1])) errors.push(err('minutes', 'Each session: 15 to 180 minutes.'));
  const subject = clean(b.subject, BOOK_LIMITS.subjectMax).replace(/\|/g, '-');
  const unitName = clean(b.unitName, BOOK_LIMITS.unitMax).replace(/\|/g, '-');
  const kind = KINDS.includes(b.kind) ? b.kind : 'book';
  const done = b.done === undefined || b.done === '' ? 0 : Number(b.done);
  if (!Number.isInteger(done) || done < 0) errors.push(err('done', 'How much you finished: a whole number, 0 or more.'));
  else if (Number.isInteger(total) && done >= total) errors.push(err('done', 'You already finished all of it. Nothing is left to plan.'));
  if (existing.length >= BOOK_LIMITS.books) errors.push(err('title', `You can add up to ${BOOK_LIMITS.books} items.`));
  if (existing.some((x) => x.title.toLowerCase() === title.toLowerCase() && (x.subject || '') === subject && (x.unitName || '') === unitName)) errors.push(err('title', 'You already added this one.'));
  if (errors.length) return { errors, value: null };
  return { errors, value: { id: crypto.randomBytes(5).toString('hex'), title, subject, unitName, kind, base: done, total, unit, start: today, end: addMonths(today, months), months, sessionsPerWeek, minutes } };
}

/** The student says how much is finished now. The rest is planned again from today (never past the finish date: at least 2 weeks). */
export function updateDone(book, done, today) {
  const d = Number(done);
  if (!Number.isInteger(d) || d < 0) return { errors: [err('done', 'How much you finished: a whole number, 0 or more.')], value: null };
  if (d > book.total) return { errors: [err('done', `That is more than the size (${book.total}).`)], value: null };
  const end = book.end > addDaysIso(today, 13) ? book.end : addDaysIso(today, 13);
  return { errors: [], value: { ...book, base: d, start: today, end } };
}

/** How many weeks the book has (from the week it starts to the week it ends) and pages per week. */
export function bookShape(book) {
  const weeks = Math.floor(diffDays(mondayOf(book.start), mondayOf(book.end)) / 7) + 1;
  const left = book.total - (book.base || 0); // what is still to do (the part already finished is not planned again)
  return { weeks, left, perWeek: Math.max(1, Math.ceil(left / weeks)) };
}

/** Pages planned up to the end of the week that starts on `monday` (0 before the book starts). */
export function plannedUpTo(book, monday) {
  const { weeks, left, perWeek } = bookShape(book);
  const k = Math.floor(diffDays(mondayOf(book.start), monday) / 7);
  if (k < 0) return book.base || 0;
  return (book.base || 0) + Math.min(left, Math.min(weeks, k + 1) * perWeek);
}

/** The sessions of one week: [{ title, minutes, bookId }]. Pages are cut evenly between the sessions. */
export function bookWeekItems(book, monday) {
  const { weeks, left, perWeek } = bookShape(book);
  const k = Math.floor(diffDays(mondayOf(book.start), monday) / 7);
  if (k < 0 || k >= weeks) return [];
  const base = book.base || 0;
  const from = base + k * perWeek + 1;
  const to = base + Math.min(left, (k + 1) * perWeek);
  const n = to - from + 1;
  if (n < 1) return [];
  const sessions = Math.min(book.sessionsPerWeek, n);
  const mark = book.unit === 'chapters' ? 'ch.' : 'p.';
  const out = [];
  let at = from;
  for (let i = 0; i < sessions; i += 1) {
    const size = Math.floor(n / sessions) + (i < n % sessions ? 1 : 0);
    const a = at; const z = at + size - 1; at = z + 1;
    out.push({ title: `${book.title}: ${mark}${a === z ? a : `${a}-${z}`}`, minutes: book.minutes, bookId: book.id });
  }
  return out;
}

/**
 * Places every book's sessions for one week. The week's own events (normal plan or a change) stay where they are;
 * days before `today` are blocked. Returns { events, unplaced }; events are { day, title, start, end, source: "book", bookId }.
 */
export function placeBookWeek(plan, overrides, books, monday, today, kept = [], extras = {}) {
  // Today and the days before it are never filled with new sessions (the time may be over). Sessions already placed
  // on those days stay (`kept`), so what a student did or missed is not erased by "Optimise".
  const dates = weekDates(monday);
  const base = dates.flatMap((iso) => (iso <= today
    ? [{ day: dayCodeOf(iso), title: 'past', start: '00:00', end: '24:00', source: 'me' }]
    : [...plainEvents(plan, overrides, iso), ...(extras[iso] || [])].map((e) => ({ day: dayCodeOf(iso), title: e.title, start: e.start, end: e.end, source: 'me' }))));
  const have = new Set(kept.map((e) => e.title));
  const items = []; const owner = new Map();
  for (const book of books) {
    for (const it of bookWeekItems(book, monday)) { if (have.has(it.title)) continue; items.push({ title: it.title, sessionsPerWeek: 1, minutes: it.minutes }); owner.set(it.title, it.bookId); }
  }
  const made = items.length ? generateEvents(items, { ...plan, events: base }) : { events: [], unplaced: [] };
  return { events: [...kept, ...made.events.map((e) => ({ day: e.day, title: e.title, start: e.start, end: e.end, source: 'book', bookId: owner.get(e.title) }))], unplaced: made.unplaced };
}

const keptOf = (list, monday, today) => (list || []).filter((e) => addDaysIso(monday, ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(e.day)) <= today);

/** Fills bookSessions for the weeks from this week on that have none yet (or only `force` ones). Returns the new map. */
export function topUpBooks({ plan, overrides, books, bookSessions, extras = {} }, today, { weeks = 8, force = [] } = {}) {
  const out = { ...(bookSessions || {}) };
  const unplaced = [];
  if (!plan || !books?.length) return { bookSessions: out, unplaced };
  const m0 = mondayOf(today);
  for (let i = 0; i < weeks; i += 1) {
    const monday = addDaysIso(m0, 7 * i);
    if (out[monday] && !force.includes(monday)) continue;
    const r = placeBookWeek(plan, overrides, books, monday, today, keptOf(out[monday], monday, today), extras);
    out[monday] = r.events;
    unplaced.push(...r.unplaced);
  }
  for (const m of force) if (!out[m] || m < m0) { if (m >= m0) out[m] = placeBookWeek(plan, overrides, books, m, today, keptOf(out[m], m, today), extras).events; }
  for (const k of Object.keys(out)) if (k < addDaysIso(m0, -14)) delete out[k]; // old weeks are dropped
  return { bookSessions: out, unplaced: [...new Set(unplaced)] };
}

