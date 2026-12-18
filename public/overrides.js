// "Change for one day / one week", and the study sessions of books. Pure code, shared by the server and the browser
// (public/overrides.js is an identical copy). The normal weekly plan never changes here:
//   day override  : { days:  { "2026-12-21": { events: [{ title, start, end, source }] } } }       (that date only)
//   week override : { weeks: { "2026-12-21" (a Monday): { from: "2026-12-23", events: [{ day, title, start, end, source }] } } }
//   book sessions : { "2026-12-21" (a Monday): [{ day, title, start, end, source: "book", bookId }] }
//   extras        : { "2026-12-21": [{ title, start, end, source: "makeup"|"pastwork"|"quick", ref: { id } }] }   (added on that date only)
// For one date the order is: day override, then week override, then the normal plan. Book sessions are added on top.
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const tm = (s) => (s === '24:00' ? 1440 : Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)));

export const addDaysIso = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dayCodeOf = (iso) => DAYS[(new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7];
export const mondayOf = (iso) => addDaysIso(iso, -DAYS.indexOf(dayCodeOf(iso)));
export const weekDates = (monday) => DAYS.map((_, i) => addDaysIso(monday, i));

/** 'day' | 'week' | 'normal': which timetable is used for this date. */
export function kindOf(overrides, iso) {
  if (overrides?.days?.[iso]) return 'day';
  const w = overrides?.weeks?.[mondayOf(iso)];
  if (w && iso >= (w.from || '')) return 'week';
  return 'normal';
}

/** Events of one date without books: [{ title, start, end, source }]. */
export function plainEvents(plan, overrides, iso) {
  const d = dayCodeOf(iso);
  const kind = kindOf(overrides, iso);
  const list = kind === 'day' ? overrides.days[iso].events
    : kind === 'week' ? overrides.weeks[mondayOf(iso)].events.filter((e) => e.day === d)
      : (plan?.events || []).filter((e) => e.day === d);
  return list.map((e) => ({ title: e.title, start: e.start, end: e.end, source: e.source || 'me' }));
}

/** Everything on one date, sorted by start time. */
export function eventsFor(plan, state, iso) {
  const d = dayCodeOf(iso);
  const books = (state?.bookSessions?.[mondayOf(iso)] || []).filter((e) => e.day === d).map((e) => ({ title: e.title, start: e.start, end: e.end, source: 'book', bookId: e.bookId }));
  const extra = (state?.extras?.[iso] || []).map((e) => ({ title: e.title, start: e.start, end: e.end, source: e.source || 'extra', ref: e.ref }));
  return [...plainEvents(plan, state?.overrides, iso), ...books, ...extra].sort((a, b) => tm(a.start) - tm(b.start) || tm(a.end) - tm(b.end));
}

/** Blocks like the weekly picture's events, with clashes flagged (event against event). */
export function blocksFor(plan, state, iso) {
  const blocks = eventsFor(plan, state, iso).map((e) => ({ kind: 'event', title: e.title, start: e.start, end: e.end, startMin: tm(e.start), endMin: tm(e.end), source: e.source, bookId: e.bookId, ref: e.ref, clash: false }));
  for (const x of blocks) x.clash = blocks.some((y) => y !== x && x.startMin < y.endMin && y.startMin < x.endMin);
  return blocks;
}

/** The whole week (Monday = `monday`) as day-tagged events, for the weekly picture. */
export function weekEventsFor(plan, state, monday) {
  return weekDates(monday).flatMap((iso) => eventsFor(plan, state, iso).map((e) => ({ day: dayCodeOf(iso), ...e })));
}
