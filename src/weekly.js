// The weekly report: last 7 days against the 7 days before. Pure: rows in, numbers out.
import { addDays, effectiveStatus } from './tasks.js';

const inRange = (d, from, to) => typeof d === 'string' && d >= from && d <= to;

export function weeklyReport({ tasks, attempts, readDays }, today) {
  const week = (from, to) => {
    const done = tasks.filter((t) => inRange(t.date, from, to) && effectiveStatus(t, today) === 'done');
    const at = attempts.filter((a) => inRange(a.date, from, to));
    const answered = at.reduce((s, a) => s + (a.total || 0), 0);
    const correct = at.reduce((s, a) => s + (a.correct || 0), 0);
    const bySubject = new Map();
    for (const a of at) { const e = bySubject.get(a.subject) || { total: 0, correct: 0 }; e.total += a.total || 0; e.correct += a.correct || 0; bySubject.set(a.subject, e); }
    const subjects = [...bySubject.entries()].filter(([s, e]) => s && e.total > 0).map(([subject, e]) => ({ subject, percent: Math.round((e.correct / e.total) * 100), questions: e.total })).sort((a, b) => a.percent - b.percent);
    return {
      tasksDone: done.length, focusMinutes: done.reduce((s, t) => s + (t.minutes || 0), 0),
      papers: at.length, questions: answered, percent: answered ? Math.round((correct / answered) * 100) : null,
      storyDays: (readDays || []).filter((d) => inRange(d, from, to)).length, subjects,
    };
  };
  const thisWeek = week(addDays(today, -6), today);
  const lastWeek = week(addDays(today, -13), addDays(today, -7));
  return { from: addDays(today, -6), to: today, thisWeek, lastWeek, weakest: thisWeek.subjects[0] || null, strongest: thisWeek.subjects.length > 1 ? thisWeek.subjects[thisWeek.subjects.length - 1] : null };
}
