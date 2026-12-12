// Learning streak: days in a row with any activity (a finished task, a paper or lesson attempt, a story read).
import { addDays } from './tasks.js';

/** `days` is any iterable of YYYY-MM-DD dates with activity. Today is not a break until it is over. */
export function learningStreak(days, today) {
  const set = new Set(days);
  let current = 0;
  let cursor = set.has(today) ? today : addDays(today, -1);
  while (set.has(cursor)) { current += 1; cursor = addDays(cursor, -1); }
  let longest = 0; let run = 0;
  const sorted = [...set].sort();
  for (let i = 0; i < sorted.length; i += 1) {
    run = i > 0 && addDays(sorted[i - 1], 1) === sorted[i] ? run + 1 : 1;
    if (run > longest) longest = run;
  }
  const week = Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, done: set.has(date) }; });
  return { current, longest, todayDone: set.has(today), week };
}

/** Keep the list of story-reading days short: unique, newest 400. */
export function addReadDay(list, today) {
  const out = Array.isArray(list) ? list.filter((d) => typeof d === 'string') : [];
  if (!out.includes(today)) out.push(today);
  return out.sort().slice(-400);
}
