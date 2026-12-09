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

// ---------------------------------------------------------------------------------------------------------------------
// One subject's dashboard (Analyze > Chemistry, etc). Everything is counted here in code, never by the AI.
export const PERIODS = [7, 30, 0]; // days; 0 = all time
export const PRACTICE = ['all', 'papers', 'lessons'];
export const MIN_BAND = MIN_LESSON_ANSWERS; // answers before a lesson gets a Weak / Strong label
const PAPER_MODES = ['full', 'retry'];
const LESSON_MODES = ['lesson', 'lesson-wrong'];

export const band = (accuracy, answered) => (answered < MIN_BAND || accuracy === null ? 'few' : accuracy < 50 ? 'weak' : accuracy < 70 ? 'average' : accuracy < 85 ? 'good' : 'strong');

export function subjectAnalysis({ subject, questions, progress, attempts, today, days = 30, practice = 'all' }) {
  const period = PERIODS.includes(days) ? days : 30;
  const type = PRACTICE.includes(practice) ? practice : 'all';
  const ofType = (a) => type === 'all' || (type === 'papers' ? PAPER_MODES : LESSON_MODES).includes(a.mode);
  const mine = attempts.filter((a) => a.subject === subject && ofType(a));
  const inRange = (a, from, to) => a.date > from && a.date <= to;
  const now = period ? mine.filter((a) => inRange(a, addDays(today, -period), today)) : mine;
  const before = period ? mine.filter((a) => inRange(a, addDays(today, -2 * period), addDays(today, -period))) : [];

  const fullPapers = (list) => list.filter((a) => a.mode === 'full' && a.paperId)
    .sort((a, b) => String(a.createdAt || a.date).localeCompare(String(b.createdAt || b.date)));
  const avg = (list) => (list.length ? Math.round(list.reduce((s, a) => s + (a.percent || 0), 0) / list.length) : null);
  const papersNow = fullPapers(now);
  const averageScore = avg(papersNow);
  const prevScore = avg(fullPapers(before));
  const sum = (list, k) => list.reduce((s, a) => s + (a[k] || 0), 0);
  const attemptedAnswers = sum(now, 'total');
  const correctAnswers = sum(now, 'correct');

  // unique questions: from progress (all time; progress rows carry no date)
  const ids = new Set(questions.map((q) => q.id));
  const status = new Map(progress.filter((p) => ids.has(p.questionId)).map((p) => [p.questionId, p.status]));
  let mastered = 0; let stillWrong = 0;
  for (const s of status.values()) { if (s === 'correct') mastered += 1; else if (s === 'wrong') stillWrong += 1; }
  const uniqueAttempted = mastered + stillWrong;

  // mistakes: how often each question was missed, over every attempt of this subject
  const missed = new Map();
  for (const a of attempts) if (a.subject === subject) for (const id of a.wrongIds || []) missed.set(id, (missed.get(id) || 0) + 1);
  let repeatedly = 0; let fixed = 0;
  for (const [id, n] of missed) {
    const s = status.get(id);
    if (s === 'wrong' && n >= 2) repeatedly += 1;
    if (s === 'correct') fixed += 1;
  }

  const lessons = lessonTable(questions, progress).map((l) => {
    const answered = l.correct + l.wrong;
    const accuracy = pct(l.correct, answered);
    return { ...l, answered, accuracy, band: band(accuracy, answered) };
  });
  const rank = { weak: 0, average: 1, few: 2, good: 3, strong: 4 };
  const sorted = [...lessons].sort((a, b) => rank[a.band] - rank[b.band] || (a.accuracy ?? 101) - (b.accuracy ?? 101) || b.wrong - a.wrong);
  const weakest = sorted.find((l) => l.band === 'weak' || (l.band === 'average')) || null;

  // activity: questions per day, last 12 weeks (84 days), and the last four weeks as totals
  const perDay = new Map();
  for (const a of mine) perDay.set(a.date, (perDay.get(a.date) || 0) + (a.total || 0));
  const heat = Array.from({ length: 84 }, (_, i) => { const date = addDays(today, i - 83); return { date, questions: perDay.get(date) || 0 }; });
  const weekTotals = [0, 1, 2, 3].map((i) => heat.slice(56 + i * 7, 63 + i * 7).reduce((s, d) => s + d.questions, 0));
  const dates = mine.map((a) => a.date);
  const seconds = sum(now, 'seconds');

  // advice, chosen by fixed rules
  const advice = [];
  if (!mine.length && !uniqueAttempted) advice.push({ kind: 'start', text: `Do your first ${subject} quiz to start your numbers.`, view: 'pp' });
  else {
    if (weakest) {
      const n = Math.min(15, Math.max(5, weakest.wrong + 5));
      advice.push({ kind: 'weak', lesson: weakest.lesson, text: `${weakest.lesson} is your weakest lesson (${weakest.accuracy}% right). Practise ${n} questions and review your ${weakest.wrong} wrong answer${weakest.wrong === 1 ? '' : 's'}.`, view: 'lesson' });
    }
    if (repeatedly) advice.push({ kind: 'repeat', text: `${repeatedly} question${repeatedly === 1 ? '' : 's'} you got wrong more than once. Try them again today.`, view: 'lesson' });
    else if (stillWrong) advice.push({ kind: 'wrong', text: `You have ${stillWrong} wrong question${stillWrong === 1 ? '' : 's'} to fix. Use the Wrong quiz in a lesson.`, view: 'lesson' });
    const fresh = lessons.filter((l) => l.answered === 0);
    if (fresh.length) advice.push({ kind: 'fresh', text: `You have not started ${fresh.length} lesson${fresh.length === 1 ? '' : 's'} yet, for example ${fresh[0].lesson}.`, view: 'lesson' });
    if (averageScore !== null && prevScore !== null && averageScore < prevScore) advice.push({ kind: 'drop', text: `Your paper average went down ${prevScore - averageScore}% compared with the period before. Revisit the lessons marked Weak.`, view: 'lesson' });
  }

  return {
    subject, period, practice: type, hasData: mine.length > 0 || uniqueAttempted > 0,
    overview: {
      averageScore, change: averageScore !== null && prevScore !== null ? averageScore - prevScore : null,
      papersCompleted: new Set(papersNow.map((a) => a.paperId)).size, paperAttempts: papersNow.length,
      attempts: now.length, answersGiven: attemptedAnswers, answersRight: correctAnswers, accuracy: pct(correctAnswers, attemptedAnswers),
      studySeconds: seconds,
    },
    questions: { total: questions.length, uniqueAttempted, mastered, stillWrong, notAttempted: Math.max(0, questions.length - uniqueAttempted), masteredPercentOfAttempted: pct(mastered, uniqueAttempted) },
    scores: papersNow.slice(-20).map((a) => ({ date: a.date, percent: a.percent, label: `${a.subject} ${a.year}${a.medium ? ` (${a.medium})` : ''}` })),
    growth: papersNow.length > 1 ? papersNow[papersNow.length - 1].percent - papersNow[0].percent : null,
    weakest, lessons: sorted,
    mistakes: { repeatedly, fixed, stillWrong, notMastered: Math.max(0, questions.length - mastered), byLesson: lessons.filter((l) => l.wrong > 0).sort((a, b) => b.wrong - a.wrong).slice(0, 5).map((l) => ({ lesson: l.lesson, wrong: l.wrong })) },
    activity: { heat, weekTotals, streak: streaks(dates, today), activeDays: new Set(dates).size },
    advice,
  };
}
