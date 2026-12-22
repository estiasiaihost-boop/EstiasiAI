// The four graphs. Pure functions: tasks in, numbers out.
import { TASK_CATEGORIES } from './constants.js';
import { addDays, effectiveStatus } from './tasks.js';

/** tasks must cover at least the last 365 days for the streak; `days` is the chart window. */
export function computeStats(tasks, { today, days }) {
  const from = addDays(today, -(days - 1));
  const withStatus = tasks.map((t) => ({ ...t, eff: effectiveStatus(t, today) }));

  // 1. tasks completed per day (plus missed, so the bar chart can show both)
  const perDay = [];
  for (let i = 0; i < days; i += 1) perDay.push({ date: addDays(from, i), done: 0, missed: 0, pending: 0, total: 0 });
  const index = new Map(perDay.map((d, i) => [d.date, i]));

  // 2. time by category: estimated minutes of tasks that were completed
  const minutes = new Map();
  let goalMin = 0; // finished minutes tagged "on my goal"
  let otherMin = 0; // finished minutes tagged "not on my goal" (untagged old tasks are left out)
  // 3. completion %: done / (done + missed). Tasks still pending today or later are not counted against you.
  let done = 0;
  let missed = 0;
  let pending = 0;

  for (const t of withStatus) {
    const i = index.get(t.date);
    if (i === undefined) continue;
    const row = perDay[i];
    row.total += 1;
    row[t.eff] += 1;
    if (t.eff === 'done') {
      done += 1;
      minutes.set(t.category, (minutes.get(t.category) || 0) + t.minutes);
      if (t.onGoal === true) goalMin += t.minutes;
      else if (t.onGoal === false) otherMin += t.minutes;
    } else if (t.eff === 'missed') missed += 1;
    else pending += 1;
  }
  const resolved = done + missed;
  const timeByCategory = [...minutes.entries()]
    .map(([category, mins]) => ({ category: TASK_CATEGORIES.includes(category) ? category : 'other', minutes: mins }))
    .sort((a, b) => b.minutes - a.minutes);

  // 4. streak: days in a row with at least one completed task
  const doneDays = new Set(withStatus.filter((t) => t.eff === 'done').map((t) => t.date));
  let current = 0;
  let cursor = doneDays.has(today) ? today : addDays(today, -1); // today is not a break until it is over
  while (doneDays.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  let longest = 0;
  let run = 0;
  const sorted = [...doneDays].sort();
  for (let i = 0; i < sorted.length; i += 1) {
    run = i > 0 && addDays(sorted[i - 1], 1) === sorted[i] ? run + 1 : 1;
    if (run > longest) longest = run;
  }

  return {
    range: { from, to: today, days },
    perDay,
    timeByCategory,
    completion: { done, missed, pending, total: done + missed + pending, percent: resolved ? Math.round((done / resolved) * 100) : null },
    streak: { current, longest },
    goalAlignment: { goalMinutes: goalMin, otherMinutes: otherMin, percent: goalMin + otherMin ? Math.round((goalMin / (goalMin + otherMin)) * 100) : null },
  };
}
