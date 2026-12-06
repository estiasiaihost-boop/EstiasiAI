// Analyze numbers: today / streak / score trend, lesson mastery, and a safe comparison with other students.
// Pure functions: attempts, progress and peer totals in, numbers out. Nothing here ever returns another student's data.
import { addDays } from './tasks.js';
import { lessonTable } from './papers.js';

export const MIN_PEERS = 20; // show "compared to others" only when at least this many students have enough answers
export const MIN_ANSWERS = 20; // a student counts in the comparison after this many answered questions
export const MIN_LESSON_ANSWERS = 3; // answers needed in one lesson before its accuracy means something
export const UNLOCK = { lesson: 20, timetable: 100 }; // questions answered (different questions) to open each tab

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

function streaks(dates, today) {
  const days = new Set(dates);
  let current = 0;
  let cursor = days.has(today) ? today : addDays(today, -1); // today is not a break until it is over
  while (days.has(cursor)) { current += 1; cursor = addDays(cursor, -1); }
  let longest = 0;
  let run = 0;
  const sorted = [...days].sort();
  for (let i = 0; i < sorted.length; i += 1) {
    run = i > 0 && addDays(sorted[i - 1], 1) === sorted[i] ? run + 1 : 1;
    if (run > longest) longest = run;
  }
  return { current, longest };
}

/** peers: [{ uid, total, correct }] (answers per student). Compares accuracy only; no names, no one else's numbers. */
export function compareAccuracy(me, peers) {
  const mine = { total: me.total || 0, correct: me.correct || 0 };
  if (mine.total < MIN_ANSWERS) return { ready: false, reason: 'you', need: MIN_ANSWERS - mine.total };
  const eligible = peers.filter((p) => p.total >= MIN_ANSWERS).map((p) => pct(p.correct, p.total));
  if (eligible.length < MIN_PEERS) return { ready: false, reason: 'students', have: eligible.length, need: MIN_PEERS };
  const mineP = pct(mine.correct, mine.total);
  const greater = eligible.filter((x) => x > mineP).length;
  const average = Math.round(eligible.reduce((s, x) => s + x, 0) / eligible.length);
  return { ready: true, students: eligible.length, yourPercent: mineP, averagePercent: average, topPercent: Math.min(100, Math.max(1, Math.round((100 * (greater + 1)) / (eligible.length + 1)))) };
}

export function paperAnalysis(attempts, progress, today, peers = [], uid = '') {
  const perDay = new Map();
  for (const a of attempts) {
    const d = perDay.get(a.date) || { questions: 0, correct: 0 };
    d.questions += a.total || 0; d.correct += a.correct || 0;
    perDay.set(a.date, d);
  }
  const day = (date) => ({ date, questions: 0, correct: 0, ...(perDay.get(date) || {}) });
  const days = Array.from({ length: 14 }, (_, i) => day(addDays(today, i - 13)));

  const papers = attempts.filter((a) => a.paperId && a.mode === 'full')
    .sort((a, b) => String(a.createdAt || a.date).localeCompare(String(b.createdAt || b.date)));
  const scores = papers.slice(-20).map((a) => ({ date: a.date, percent: a.percent, label: `${a.subject} ${a.year}${a.medium ? ` (${a.medium})` : ''}` }));

  const questions = attempts.reduce((s, a) => s + (a.total || 0), 0);
  const correct = attempts.reduce((s, a) => s + (a.correct || 0), 0);
  const timed = attempts.filter((a) => Number.isInteger(a.seconds) && a.seconds > 0 && a.total > 0);
  const timedQuestions = timed.reduce((s, a) => s + a.total, 0);
  const mine = peers.find((p) => p.uid === uid) || { total: questions, correct };

  return {
    today: day(today), yesterday: day(addDays(today, -1)), days,
    streak: streaks(attempts.map((a) => a.date), today),
    scores,
    latest: scores.length ? scores[scores.length - 1].percent : null,
    previous: scores.length > 1 ? scores[scores.length - 2].percent : null,
    totals: { attempts: attempts.length, papers: papers.length, questions, correct, percent: pct(correct, questions), secondsPerQuestion: timedQuestions ? Math.round(timed.reduce((s, a) => s + a.seconds, 0) / timedQuestions) : null },
    wrongLeft: progress.filter((x) => x.status === 'wrong').length,
    comparison: compareAccuracy(mine, peers),
    unlock: { answered: progress.length, lesson: UNLOCK.lesson, timetable: UNLOCK.timetable },
  };
}

/**
 * One subject's lessons: mastery (right / all questions), accuracy (right / answered), change versus the week before,
 * and the average accuracy of other students (only when enough of them have answered that lesson).
 * peerRows: [{ uid, lesson, correct, wrong }]
 */
export function lessonAnalysis({ questions, progress, attempts, subject, today, peerRows = [] }) {
  const peerBy = new Map();
  for (const r of peerRows) {
    if (r.correct + r.wrong < MIN_LESSON_ANSWERS) continue;
    const list = peerBy.get(r.lesson) || [];
    list.push(pct(r.correct, r.correct + r.wrong));
    peerBy.set(r.lesson, list);
  }
  const week = (lo, hi) => {
    const out = new Map();
    for (const a of attempts) {
      if (a.subject !== subject || a.date <= lo || a.date > hi) continue;
      for (const l of a.byLesson || []) {
        const x = out.get(l.lesson) || { total: 0, correct: 0 };
        x.total += l.total; x.correct += l.correct;
        out.set(l.lesson, x);
      }
    }
    return out;
  };
  const thisWeek = week(addDays(today, -7), today);
  const lastWeek = week(addDays(today, -14), addDays(today, -7));

  const lessons = lessonTable(questions, progress).map((l) => {
    const answered = l.correct + l.wrong;
    const a = thisWeek.get(l.lesson); const b = lastWeek.get(l.lesson);
    const peers = peerBy.get(l.lesson) || [];
    return {
      ...l, answered, accuracy: pct(l.correct, answered),
      change: a && b ? pct(a.correct, a.total) - pct(b.correct, b.total) : null,
      peerPercent: peers.length >= MIN_PEERS ? Math.round(peers.reduce((s, x) => s + x, 0) / peers.length) : null,
    };
  });
  const weakest = lessons.filter((l) => l.answered >= MIN_LESSON_ANSWERS && l.accuracy < 100)
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong).slice(0, 3);
  return {
    lessons, weakest, notStarted: lessons.filter((l) => l.answered === 0).map((l) => l.lesson),
    totals: { questions: questions.length, correct: lessons.reduce((s, l) => s + l.correct, 0), wrong: lessons.reduce((s, l) => s + l.wrong, 0) },
  };
}
