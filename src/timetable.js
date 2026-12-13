// Today's timetable: lays the day's tasks on a clock. Tasks with a start time keep it; tasks without one
// are placed in the first free gap (never earlier than "from"). Pure code, no AI, so the same tasks always
// give the same timetable.
import { toHHMM } from './validate.js';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const DAY_START = 6 * 60; // untimed tasks are placed from 06:00 at the earliest
export const DAY_END = 24 * 60;
export const DAY_BUFFER = 5; // minutes of breathing room between auto-placed tasks

export const isHHMM = (s) => typeof s === 'string' && HHMM.test(s);
export function toMinutes(s) {
  const m = HHMM.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * tasks: [{ id, title, minutes, status, category, start? }] for ONE day.
 * nowMin: minutes since midnight (only used when the day is today, otherwise pass null).
 * Returns { items, unplaced, totalMinutes, doneMinutes, freeMinutes }.
 * Each item: { id, title, category, status, start, end, minutes, timed, overlap, late }.
 */
export function buildTimetable(tasks, { nowMin = null } = {}) {
  const timed = [];
  const loose = [];
  for (const t of tasks) {
    const s = toMinutes(t.start);
    if (s !== null) timed.push({ t, s });
    else loose.push(t);
  }
  timed.sort((a, b) => a.s - b.s || String(a.t.id).localeCompare(String(b.t.id)));

  const busy = timed.map(({ t, s }) => [s, Math.min(s + t.minutes, DAY_END)]);
  const items = timed.map(({ t, s }, i) => ({ ...shape(t, s, Math.min(s + t.minutes, DAY_END)), timed: true, overlap: overlapsOther(busy, i) }));

  // Auto-place: pending tasks never start in the past; done/missed ones go to the top of the free time.
  const from = Math.max(DAY_START, nowMin === null ? DAY_START : Math.ceil(nowMin / 5) * 5);
  const unplaced = [];
  for (const t of loose) {
    const floor = t.status === 'pending' ? from : DAY_START;
    const s = firstGap(busy, floor, t.minutes);
    if (s === null) { unplaced.push({ id: t.id, title: t.title, minutes: t.minutes, status: t.status, category: t.category }); continue; }
    busy.push([s, s + t.minutes + DAY_BUFFER]);
    items.push({ ...shape(t, s, s + t.minutes), timed: false, overlap: false });
  }
  items.sort((a, b) => a.startMin - b.startMin || String(a.id).localeCompare(String(b.id)));
  for (const it of items) it.late = nowMin !== null && it.status === 'pending' && it.endMin <= nowMin;

  const all = tasks.reduce((n, t) => n + t.minutes, 0);
  const done = tasks.filter((t) => t.status === 'done').reduce((n, t) => n + t.minutes, 0);
  return { items, unplaced, totalMinutes: all, doneMinutes: done, freeMinutes: Math.max(0, DAY_END - DAY_START - all) };
}

function shape(t, s, e) {
  return { id: t.id, title: t.title, category: t.category, status: t.status, minutes: t.minutes, startMin: s, endMin: e, start: toHHMM(s), end: toHHMM(e) };
}

function overlapsOther(busy, i) {
  const [s, e] = busy[i];
  return busy.some(([s2, e2], j) => j !== i && s < e2 && s2 < e);
}

function firstGap(busy, from, len) {
  const sorted = [...busy].sort((a, b) => a[0] - b[0]);
  let at = from;
  for (const [s, e] of sorted) {
    if (e <= at) continue;
    if (s >= at + len) break;
    at = Math.max(at, e);
  }
  return at + len <= DAY_END ? at : null;
}
