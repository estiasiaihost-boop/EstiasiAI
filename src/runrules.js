// Start / finish rules for the timetable rows (pure code, no I/O).
//  Normal:   press Start from 10 min before to 10 min after the start time; press Done within 30 min after the end time.
//  Advanced: the same, plus reminders and a black focus screen; leaving the page for 5 min cancels the task.
// Pressing outside the window is allowed but counted as "late". Too early (before the window) is not allowed.
export const WINDOWS = { startBefore: 10, startAfter: 10, endAfter: 30, leaveMax: 5 };
export const MODES = ['normal', 'advanced'];

export const toMin = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));
export const isClock = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t));
const pad = (n) => String(n).padStart(2, '0');
export const clock = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

/** 'early' (not yet allowed) | 'ontime' | 'late' | 'missed' (the task is over and was never started). */
export function startState(nowMin, startMin, endMin) {
  if (nowMin < startMin - WINDOWS.startBefore) return 'early';
  if (nowMin <= startMin + WINDOWS.startAfter) return 'ontime';
  if (nowMin <= endMin + WINDOWS.endAfter) return 'late';
  return 'missed';
}

/** 'ontime' when Done is pressed within 30 min after the end time, else 'late'. */
export function endState(nowMin, endMin) {
  return nowMin <= endMin + WINDOWS.endAfter ? 'ontime' : 'late';
}

/** Away from the page for 5 minutes or more. */
export const leftTooLong = (awayMs) => awayMs >= WINDOWS.leaveMax * 60000;

/**
 * What a timetable row shows for a student: 'future' | 'wait' | 'start' | 'running' | 'done' | 'missed' | 'left'.
 * run = { s, e, x } from the server (s start time, e finish time, x left the page).
 */
export function rowState({ isToday, isPast, nowMin, startMin, endMin, run, done }) {
  if (done) return 'done';
  if (run?.x) return 'left';
  if (run?.s) return isToday || !isPast ? 'running' : 'missed';
  if (isPast) return 'missed';
  if (!isToday) return 'future';
  const s = startState(nowMin, startMin, endMin);
  return s === 'early' ? 'wait' : s === 'missed' ? 'missed' : 'start';
}

/** Numbers for the week summary, worked out here (never by the AI). */
export function weekFacts({ dates, eventsOf, done, run, extra }) {
  const f = { days: dates.length, planned: 0, done: 0, onTimeStart: 0, lateStart: 0, onTimeEnd: 0, lateEnd: 0, left: 0, notStarted: 0, extraDone: 0, extraTotal: 0, extraMinutes: 0, perDay: [], missedTitles: [] };
  for (const d of dates) {
    const evs = eventsOf(d);
    const ticked = new Set(done?.[d] || []);
    const runs = run?.[d] || {};
    let dayDone = 0;
    for (const e of evs) {
      f.planned += 1;
      const r = runs[e.key];
      if (ticked.has(e.key)) {
        f.done += 1; dayDone += 1;
        if (r?.s) { if (r.ls) f.lateStart += 1; else f.onTimeStart += 1; }
        if (r?.e) { if (r.le) f.lateEnd += 1; else f.onTimeEnd += 1; }
      } else if (r?.x) f.left += 1;
      else { f.notStarted += 1; if (f.missedTitles.length < 5 && !f.missedTitles.includes(e.title)) f.missedTitles.push(e.title); }
    }
    f.perDay.push({ date: d, planned: evs.length, done: dayDone });
    for (const t of extra?.[d] || []) { f.extraTotal += 1; if (t.status === 'done') { f.extraDone += 1; f.extraMinutes += t.minutes || 0; } }
  }
  return f;
}

/** The plain summary points used when the AI is off or fails. */
export function fallbackPoints(f) {
  if (!f.planned && !f.extraTotal) return ['No timetable tasks were planned in the last 7 days yet.'];
  const pct = f.planned ? Math.round((f.done / f.planned) * 100) : 0;
  const out = [];
  if (f.planned) out.push(`Finished ${f.done} of ${f.planned} timetable tasks (${pct}%).`);
  if (f.done) {
    out.push(`Started on time: ${f.onTimeStart}. Started late: ${f.lateStart}.`);
    out.push(`Finished on time: ${f.onTimeEnd}. Finished late: ${f.lateEnd}.`);
  }
  if (f.left) out.push(`Left the page during ${f.left} focus ${f.left === 1 ? 'task' : 'tasks'}.`);
  if (f.extraTotal) out.push(`Extra work: ${f.extraDone} of ${f.extraTotal} done (${f.extraMinutes} minutes).`);
  if (f.missedTitles.length) out.push(`Most missed: ${f.missedTitles.join(', ')}.`);
  out.push(pct >= 80 ? 'Great week. Keep the same rhythm.' : pct >= 50 ? 'Good start. Press Start on time next week.' : 'Pick one task each day and do only that. Small steps count.');
  return out;
}
