// Past papers (MCQ first): import validation, hiding answers from students, marking, and progress numbers.
// The correct answers live only on the server. The browser gets them only after submitting or pressing "See answer".
import { addDays } from './tasks.js';
import { clean, err } from './validate.js';
import { cleanImage } from './images.js';

/** Question text keeps its line breaks (A - ..., B - ... lines) and loses a leading "12. " because the app shows the number itself. */
function cleanQuestion(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n')
    .replace(/^\d{1,3}[.)]\s+/, '').slice(0, max);
}

export const MEDIUMS = ['English', 'Sinhala', 'Tamil'];
export const PAPER_LIMITS = { maxQuestions: 100, textMax: 1200, optionMax: 400, explainMax: 1500, noteMax: 400, lessonMax: 60, subjectMax: 40 };

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const paperId = ({ subject, year, medium, type }) => `${slug(subject)}-${year}-${slug(medium)}-${type}`;

/**
 * Import format (answer is 1 to 5, the same way a paper's answer sheet numbers it):
 * { year, subject, medium, type: "mcq", questions: [{ text, options: [2-5 strings], answer: 1-5, lesson, explanation, image (optional https link) }] }
 */
export function validatePaperImport(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const year = Number(b.year);
  if (!Number.isInteger(year) || year < 1990 || year > 2100) errors.push(err('year', 'Year must be a number like 2024.'));
  const subject = clean(b.subject, PAPER_LIMITS.subjectMax);
  if (!subject) errors.push(err('subject', 'Subject is required.'));
  if (!MEDIUMS.includes(b.medium)) errors.push(err('medium', `Medium must be one of: ${MEDIUMS.join(', ')}.`));
  if (b.type !== 'mcq') errors.push(err('type', 'Only "mcq" papers are supported for now.'));
  const list = Array.isArray(b.questions) ? b.questions : [];
  if (!list.length || list.length > PAPER_LIMITS.maxQuestions) errors.push(err('questions', `Add 1 to ${PAPER_LIMITS.maxQuestions} questions.`));

  const questions = [];
  list.slice(0, PAPER_LIMITS.maxQuestions).forEach((q, i) => {
    const n = i + 1;
    const text = cleanQuestion(q?.text, PAPER_LIMITS.textMax);
    const options = Array.isArray(q?.options) ? q.options.map((o) => clean(o, PAPER_LIMITS.optionMax)) : [];
    const lesson = clean(q?.lesson, PAPER_LIMITS.lessonMax);
    const answer = Number(q?.answer);
    const image = cleanImage(q?.image);
    // alsoCorrect: other options the marking scheme accepts too (e.g. a question where every answer got the mark)
    const rawAlso = q?.alsoCorrect;
    const also = Array.isArray(rawAlso) ? [...new Set(rawAlso.map(Number))].filter((x) => x !== answer) : [];
    const rawNotes = q?.optionNotes;
    const optionNotes = Array.isArray(rawNotes) ? rawNotes.map((o) => clean(o, PAPER_LIMITS.noteMax)) : [];
    const problems = [];
    if (image === null) problems.push('image link must be https on an allowed host (Cloudinary or R2)');
    if (!text) problems.push('question text is missing');
    if (options.length < 2 || options.length > 5 || options.some((o) => !o)) problems.push('needs 2 to 5 non-empty options');
    else if (!Number.isInteger(answer) || answer < 1 || answer > options.length) problems.push(`answer must be 1 to ${options.length}`);
    if (also.some((x) => !Number.isInteger(x) || x < 1 || x > options.length)) problems.push(`alsoCorrect must list options from 1 to ${options.length}`);
    if (!lesson) problems.push('lesson is missing');
    if (rawNotes !== undefined && rawNotes !== null && (optionNotes.length !== options.length)) problems.push('optionNotes must have one note per option');
    if (problems.length) errors.push(err(`questions.${n}`, `Question ${n}: ${problems.join(', ')}.`));
    else questions.push({ number: n, text, options, answer: answer - 1, ...(also.length ? { alsoCorrect: also.map((x) => x - 1) } : {}), lesson, explanation: clean(q.explanation, PAPER_LIMITS.explainMax) || '', ...(image ? { image } : {}), ...(optionNotes.some(Boolean) ? { optionNotes } : {}) });
  });
  if (errors.length) return { errors, value: null };
  const base = { year, subject, medium: b.medium, type: 'mcq' };
  return { errors, value: { paper: { id: paperId(base), ...base, questionCount: questions.length, lessons: [...new Set(questions.map((q) => q.lesson))] }, questions } };
}

/** What a student may see before answering: no correct answer, no explanation. */
export const publicQuestion = (q) => ({ id: q.id, number: q.number, text: q.text, options: q.options, lesson: q.lesson, paperId: q.paperId, ...(q.image ? { image: q.image } : {}) });

/** 144 seconds per question (a 50 question paper = 2 hours). */
export const SECONDS_PER_QUESTION = 144;

/**
 * answers: { [questionId]: 1..5 }. subset: optional list of question ids (used by "retry incorrect").
 * Returns the score, the lesson table and a full review (the answers are shown now, after submitting).
 */
export function markMcq(questions, answers, subset = null) {
  const picked = subset ? questions.filter((q) => subset.includes(q.id)) : questions;
  const given = answers && typeof answers === 'object' ? answers : {};
  const review = picked.map((q) => {
    const a = given[q.id];
    const yourAnswer = Number.isInteger(a) && a >= 1 && a <= q.options.length ? a - 1 : null;
    return {
      id: q.id, number: q.number, text: q.text, options: q.options, lesson: q.lesson, explanation: q.explanation, ...(q.image ? { image: q.image } : {}), ...(q.optionNotes ? { optionNotes: q.optionNotes } : {}),
      yourAnswer, correctAnswer: q.answer, ...(q.alsoCorrect ? { alsoCorrect: q.alsoCorrect } : {}), isCorrect: yourAnswer === q.answer || (yourAnswer !== null && !!q.alsoCorrect?.includes(yourAnswer)),
    };
  });
  const correct = review.filter((r) => r.isCorrect).length;
  const unanswered = review.filter((r) => r.yourAnswer === null).length;
  const lessons = new Map();
  for (const r of review) {
    const l = lessons.get(r.lesson) || { lesson: r.lesson, total: 0, correct: 0 };
    l.total += 1;
    if (r.isCorrect) l.correct += 1;
    lessons.set(r.lesson, l);
  }
  const byLesson = [...lessons.values()].map((l) => ({ ...l, percent: Math.round((l.correct / l.total) * 100) })).sort((a, b) => a.percent - b.percent);
  return {
    total: review.length, correct, wrong: review.length - correct - unanswered, unanswered,
    percent: review.length ? Math.round((correct / review.length) * 100) : 0,
    byLesson, review,
  };
}

export function validateSubmission(body, questionIds) {
  const b = body && typeof body === 'object' ? body : {};
  const known = new Set(questionIds);
  const answers = {};
  if (b.answers && typeof b.answers === 'object') {
    for (const [id, v] of Object.entries(b.answers)) {
      if (!known.has(id)) return { error: 'unknown_question' };
      if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 5)) return { error: 'bad_answer' };
      if (v !== null) answers[id] = v;
    }
  }
  let subset = null;
  if (b.questionIds !== undefined) {
    if (!Array.isArray(b.questionIds) || !b.questionIds.length || b.questionIds.some((id) => !known.has(id))) return { error: 'unknown_question' };
    subset = [...new Set(b.questionIds)];
  }
  const seconds = Number.isInteger(b.seconds) && b.seconds >= 0 && b.seconds <= 24 * 3600 ? b.seconds : null;
  return { answers, subset, seconds };
}

/** Numbers for the student home: papers done, average, day streak and the three weakest lessons. */
export function summarizeAttempts(attempts, today) {
  const full = attempts;
  const avg = full.length ? Math.round(full.reduce((s, a) => s + a.percent, 0) / full.length) : null;
  const days = new Set(attempts.map((a) => a.date));
  let streak = 0;
  let cursor = days.has(today) ? today : addDays(today, -1);
  while (days.has(cursor)) { streak += 1; cursor = addDays(cursor, -1); }
  const lessons = new Map();
  for (const a of attempts) {
    for (const l of a.byLesson || []) {
      const key = `${a.subject}|${l.lesson}`;
      const x = lessons.get(key) || { subject: a.subject, lesson: l.lesson, total: 0, correct: 0 };
      x.total += l.total; x.correct += l.correct;
      lessons.set(key, x);
    }
  }
  const weakLessons = [...lessons.values()].filter((l) => l.total >= 3)
    .map((l) => ({ ...l, percent: Math.round((l.correct / l.total) * 100) }))
    .sort((a, b) => a.percent - b.percent).slice(0, 3);
  // Per paper and per subject, for the subject page (mark = last score, done = best score so far).
  const byPaper = {};
  const bySubject = {};
  for (const a of [...attempts].filter((x) => x.paperId).sort((x, y) => String(x.createdAt || x.date).localeCompare(String(y.createdAt || y.date)))) {
    const p = byPaper[a.paperId] || { attempts: 0, mark: 0, done: 0 };
    p.attempts += 1; p.mark = a.percent; p.done = Math.max(p.done, a.percent);
    byPaper[a.paperId] = p;
    const s = bySubject[a.subject] || { attempts: 0, seconds: 0, papers: new Set(), sum: 0 };
    s.attempts += 1; s.seconds += a.seconds || 0; s.papers.add(a.paperId); s.sum += a.percent;
    bySubject[a.subject] = s;
  }
  for (const a of attempts.filter((x) => !x.paperId)) { // lesson quizzes: only the time counts here
    const s = bySubject[a.subject] || { attempts: 0, seconds: 0, papers: new Set(), sum: 0 };
    s.seconds += a.seconds || 0;
    bySubject[a.subject] = s;
  }
  const subjects = {};
  for (const [name, s] of Object.entries(bySubject)) {
    const best = [...s.papers].map((id) => byPaper[id].done);
    subjects[name] = { attempts: s.attempts, papersDone: s.papers.size, averageDone: best.length ? Math.round(best.reduce((x, y) => x + y, 0) / best.length) : 0, hours: Math.round((s.seconds / 3600) * 10) / 10 };
  }
  return { attempts: attempts.length, averagePercent: avg, streakDays: streak, weakLessons, byPaper, bySubject: subjects };
}

/**
 * Done % of a paper = questions answered correctly (in ANY mode, year or lesson) / questions in the paper.
 * Replaces the "best score" numbers of the summary and the subject averages with these.
 */
export function applyProgress(summary, papers, progress) {
  const correctBy = new Map();
  for (const x of progress) if (x.status === 'correct') correctBy.set(x.paperId, (correctBy.get(x.paperId) || 0) + 1);
  const byPaper = { ...summary.byPaper };
  const perSubject = new Map();
  for (const p of papers) {
    const done = p.questionCount ? Math.round(((correctBy.get(p.id) || 0) / p.questionCount) * 100) : 0;
    const old = byPaper[p.id];
    if (old || done) byPaper[p.id] = { attempts: old?.attempts || 0, mark: old ? old.mark : null, done };
    const list = perSubject.get(p.subject) || [];
    list.push(done); perSubject.set(p.subject, list);
  }
  const bySubject = { ...summary.bySubject };
  for (const [name, list] of perSubject) {
    const cur = bySubject[name] || { attempts: 0, papersDone: 0, hours: 0 };
    bySubject[name] = { ...cur, averageDone: Math.round(list.reduce((x, y) => x + y, 0) / list.length) };
  }
  return { ...summary, byPaper, bySubject };
}

/** Lessons of one subject across all its papers, with this student's correct / wrong counts. */
export function lessonTable(questions, progress) {
  const status = new Map(progress.map((x) => [x.questionId, x.status]));
  const lessons = new Map();
  for (const q of questions) {
    const l = lessons.get(q.lesson) || { lesson: q.lesson, total: 0, correct: 0, wrong: 0 };
    l.total += 1;
    if (status.get(q.id) === 'correct') l.correct += 1;
    else if (status.get(q.id) === 'wrong') l.wrong += 1;
    lessons.set(q.lesson, l);
  }
  return [...lessons.values()].map((l) => ({ ...l, percent: l.total ? Math.round((l.correct / l.total) * 100) : 0 })).sort((a, b) => a.lesson.localeCompare(b.lesson));
}

/** Progress rows to save after marking: a correct answer sticks; a wrong one is only noted if the question was never right. */
export const progressEntries = (review, questions) => {
  const byId = new Map(questions.map((q) => [q.id, q]));
  return review.filter((r) => r.yourAnswer !== null).map((r) => ({ questionId: r.id, paperId: byId.get(r.id).paperId, lesson: r.lesson, correct: r.isCorrect }));
};
