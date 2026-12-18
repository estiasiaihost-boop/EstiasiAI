// Structured and essay papers (Paper II). A question has parts; each part has the marking scheme's points.
// The points stay on the server until the student asks to mark. Marking here is the student ticking the points
// they earned (self-marking); the server adds them up, applies "any N" caps and scales to the question's total (100 or 150).
import { clean, err } from './validate.js';
import { cleanImage } from './images.js';
import { paperId } from './papers.js';

export const STRUCTURED_LIMITS = { maxQuestions: 20, maxParts: 40, maxPoints: 30, textMax: 1500, labelMax: 24, pointMax: 600, lessonMax: 60 };
const SECTIONS = ['A', 'B', 'C'];

const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);
const halfStep = (n) => Number.isFinite(n) && n > 0 && n <= 150 && Math.round(n * 4) === n * 4;

/** Multi-line text (keeps line breaks, unlike clean). */
function lines(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, max);
}

/**
 * Import format:
 * { year, subject, medium, type: "structured", pdf?: "https link of the paper PDF",
 *   questions: [{ number, section: "A"|"B"|"C", text?, image?, lesson, outOf: 100,
 *     parts: [{ label: "(A)(i)", text, image?, lesson?, marks?, points: [{ text, marks }] }] }] }
 * A part with no points is only shown (a heading or a picture). marks = the most the part can give; when it is smaller than
 * the points added up, it is an "any N" rule (for example 4 points listed, marks 3 = any 3).
 */
export function validateStructuredImport(body) {
  const b = body && typeof body === 'object' ? body : {};
  const L = STRUCTURED_LIMITS;
  const errors = [];
  const year = Number(b.year);
  if (!Number.isInteger(year) || year < 1990 || year > 2100) errors.push(err('year', 'Year must be a number like 2023.'));
  const subject = clean(b.subject, 40);
  if (!subject) errors.push(err('subject', 'Subject is required.'));
  if (!['English', 'Sinhala', 'Tamil'].includes(b.medium)) errors.push(err('medium', 'Medium must be one of: English, Sinhala, Tamil.'));
  if (b.type !== 'structured') errors.push(err('type', 'type must be "structured".'));
  const pdf = cleanImage(b.pdf);
  if (pdf === null) errors.push(err('pdf', 'pdf link must be https on an allowed host (Cloudinary or R2).'));
  const list = Array.isArray(b.questions) ? b.questions : [];
  if (!list.length || list.length > L.maxQuestions) errors.push(err('questions', `Add 1 to ${L.maxQuestions} questions.`));

  const questions = [];
  const used = new Set();
  list.slice(0, L.maxQuestions).forEach((q, qi) => {
    const number = Number.isInteger(q?.number) ? q.number : qi + 1;
    const where = `Question ${number}`;
    const problems = [];
    if (number < 1 || number > 99 || used.has(number)) problems.push('number must be 1 to 99 and not repeated');
    used.add(number);
    const section = SECTIONS.includes(q?.section) ? q.section : 'A';
    const lesson = clean(q?.lesson, L.lessonMax);
    const outOf = q?.outOf === undefined ? (section === 'A' ? 100 : 150) : num(q.outOf);
    const image = cleanImage(q?.image);
    if (image === null) problems.push('image link must be https on an allowed host (Cloudinary or R2)');
    if (!lesson) problems.push('lesson is missing');
    if (!Number.isInteger(outOf) || outOf < 1 || outOf > 1000) problems.push('outOf must be a whole number like 100');
    const rawParts = Array.isArray(q?.parts) ? q.parts : [];
    if (!rawParts.length || rawParts.length > L.maxParts) problems.push(`needs 1 to ${L.maxParts} parts`);
    const parts = [];
    rawParts.slice(0, L.maxParts).forEach((p, pi) => {
      const label = clean(p?.label, L.labelMax);
      const text = lines(p?.text, L.textMax);
      const pImage = cleanImage(p?.image);
      const pLesson = clean(p?.lesson, L.lessonMax);
      const rawPoints = Array.isArray(p?.points) ? p.points : [];
      const pb = [];
      if (!text) pb.push('text is missing');
      if (pImage === null) pb.push('image link not allowed');
      if (rawPoints.length > L.maxPoints) pb.push(`at most ${L.maxPoints} points`);
      const points = rawPoints.slice(0, L.maxPoints).map((pt) => {
        const t = clean(typeof pt === 'string' ? pt : pt?.text, L.pointMax);
        const m = typeof pt === 'object' && pt !== null && pt.marks !== undefined ? num(pt.marks) : 1;
        return { text: t, marks: m };
      });
      if (points.some((x) => !x.text || !halfStep(x.marks))) pb.push('every point needs text and marks like 1, 0.5 or 0.25');
      const sum = points.reduce((s, x) => s + x.marks, 0);
      const cap = p?.marks === undefined ? sum : num(p.marks);
      if (points.length && (!halfStep(cap) || cap > sum)) pb.push(`marks must be a number up to ${sum} (the points added up)`);
      if (!points.length && p?.marks !== undefined && num(p.marks) !== 0) pb.push('a part with no points cannot have marks');
      if (pb.length) problems.push(`part ${pi + 1}${label ? ` ${label}` : ''}: ${pb.join(', ')}`);
      else parts.push({ label, text, ...(pImage ? { image: pImage } : {}), ...(pLesson ? { lesson: pLesson } : {}), marks: points.length ? cap : 0, points });
    });
    const maxPoints = parts.reduce((s, p) => s + p.marks, 0);
    if (!problems.length && maxPoints <= 0) problems.push('no part has any marks');
    if (problems.length) errors.push(err(`questions.${number}`, `${where}: ${problems.join('; ')}.`));
    else questions.push({ number, section, text: lines(q?.text, L.textMax), ...(image ? { image } : {}), lesson, outOf, maxPoints, parts });
  });
  if (errors.length) return { errors, value: null };
  questions.sort((x, y) => x.number - y.number);
  const base = { year, subject, medium: b.medium, type: 'structured' };
  return {
    errors,
    value: {
      paper: { id: paperId(base), ...base, ...(pdf ? { pdf } : {}), questionCount: questions.length, sections: { A: questions.filter((q) => q.section === 'A').length, B: questions.filter((q) => q.section === 'B').length, C: questions.filter((q) => q.section === 'C').length }, lessons: [...new Set(questions.flatMap((q) => [q.lesson, ...q.parts.map((p) => p.lesson).filter(Boolean)]))] },
      questions,
    },
  };
}

/** What a student sees before marking: the question and its parts, but no points. */
export const publicStructured = (q) => ({
  id: q.id, number: q.number, section: q.section, text: q.text, lesson: q.lesson, outOf: q.outOf, maxPoints: q.maxPoints, ...(q.image ? { image: q.image } : {}),
  parts: q.parts.map((p) => ({ label: p.label, text: p.text, marks: p.marks, ...(p.image ? { image: p.image } : {}), pointCount: p.points.length })),
});

/** The marking scheme of one question (sent only when the student asks to mark). */
export const schemeOf = (q) => ({ number: q.number, outOf: q.outOf, maxPoints: q.maxPoints, parts: q.parts.map((p) => ({ label: p.label, marks: p.marks, points: p.points })) });

/**
 * ticks: { "<partIndex>.<pointIndex>": true }. Each part gives at most its `marks`.
 * Returns the points earned, the mark out of `outOf`, and the marks per part and per lesson.
 */
export function markStructured(question, ticks) {
  const given = ticks && typeof ticks === 'object' ? ticks : {};
  const partsOut = question.parts.map((p, pi) => {
    const raw = p.points.reduce((s, pt, ti) => s + (given[`${pi}.${ti}`] === true ? pt.marks : 0), 0);
    return { label: p.label, marks: p.marks, got: Math.min(raw, p.marks), lesson: p.lesson || question.lesson };
  });
  const points = partsOut.reduce((s, p) => s + p.got, 0);
  const lessons = new Map();
  for (const p of partsOut) {
    if (!p.marks) continue;
    const x = lessons.get(p.lesson) || { lesson: p.lesson, got: 0, max: 0 };
    x.got += p.got; x.max += p.marks;
    lessons.set(p.lesson, x);
  }
  const mark = Math.round((points / question.maxPoints) * question.outOf * 10) / 10;
  return { points, maxPoints: question.maxPoints, outOf: question.outOf, mark, percent: Math.round((points / question.maxPoints) * 100), parts: partsOut, byLesson: [...lessons.values()] };
}

/** Validates the ticks a student sends: only keys that exist, only true. */
export function cleanTicks(question, body) {
  const out = {};
  const given = body && typeof body === 'object' ? body : {};
  question.parts.forEach((p, pi) => p.points.forEach((_, ti) => { if (given[`${pi}.${ti}`] === true) out[`${pi}.${ti}`] = true; }));
  return out;
}

/** Numbers for Analyze: average, and the right-share per lesson over every marked question. */
export function structuredAnalysis(rows) {
  const lessons = new Map();
  for (const r of rows) for (const l of r.byLesson || []) {
    const x = lessons.get(l.lesson) || { lesson: l.lesson, got: 0, max: 0, questions: 0 };
    x.got += l.got; x.max += l.max; x.questions += 1;
    lessons.set(l.lesson, x);
  }
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.percent, 0) / rows.length) : null;
  return {
    count: rows.length, averagePercent: avg,
    byLesson: [...lessons.values()].map((l) => ({ lesson: l.lesson, questions: l.questions, percent: l.max ? Math.round((l.got / l.max) * 100) : 0 })).sort((a, b) => a.percent - b.percent),
    recent: [...rows].sort((a, b) => String(b.updatedAt || b.date).localeCompare(String(a.updatedAt || a.date))).slice(0, 8)
      .map((r) => ({ paperId: r.paperId, number: r.number, mark: r.mark, outOf: r.outOf, percent: r.percent, date: r.date })),
  };
}
