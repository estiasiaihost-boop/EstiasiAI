// Study Session: study 25 minutes, then explain it for 5 minutes. The explanation is turned into a lesson name and a short summary.
export const STUDY_MINUTES = 25;
export const EXPLAIN_MINUTES = 5;
export const MAX_SESSIONS = 400; // per student
export const LANGS = ['si', 'en', 'ta'];

const squash = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const lines = (a, n, len) => (Array.isArray(a) ? a : []).map((x) => squash(x, len)).filter(Boolean).slice(0, n);

/** Checks what the browser sends. The transcript is what the student said (or typed if the microphone was not available). */
export function validateStudy(body, subjects = []) {
  const errors = [];
  const subject = squash(body?.subject, 30);
  const hint = squash(body?.hint, 80);
  const transcript = squash(body?.transcript, 4000);
  const lang = LANGS.includes(body?.lang) ? body.lang : 'en';
  const studyMin = Math.max(0, Math.min(STUDY_MINUTES, Math.round(Number(body?.studyMin) || 0)));
  const explainSec = Math.max(0, Math.min(EXPLAIN_MINUTES * 60 + 30, Math.round(Number(body?.explainSec) || 0)));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.date || '')) ? body.date : '';
  if (!subject || (subjects.length && !subjects.includes(subject))) errors.push({ field: 'subject', message: 'Choose the subject.' });
  if (transcript.length < 15) errors.push({ field: 'transcript', message: 'Say or write a little more about what you studied (at least a sentence).' });
  if (!date) errors.push({ field: 'date', message: 'Date is missing.' });
  return { errors, value: { subject, hint, transcript, lang, studyMin, explainSec, date } };
}

/** When the AI is not available the summary is the first sentences the student said. */
export function fallbackStudy({ transcript, hint }) {
  const parts = String(transcript).split(/(?<=[.!?\u0DF4])\s+/).map((x) => squash(x, 160)).filter(Boolean);
  const words = squash(transcript, 60).split(' ').slice(0, 6).join(' ');
  return { title: squash(hint || words, 60) || 'Lesson', summary: parts.slice(0, 4), gaps: [] };
}

export function cleanStudyResult(raw, fallback) {
  const title = squash(raw?.title, 60);
  const summary = lines(raw?.summary, 6, 200);
  if (!title || !summary.length) return fallback;
  return { title, summary, gaps: lines(raw?.gaps, 4, 160) };
}

/** Day 01 is the first date the student studied, Lesson 01 is the first session of that date. Newest day first when `newestFirst`. */
export function numbered(list, { newestFirst = true } = {}) {
  const sorted = [...list].sort((a, b) => (a.date + (a.at || '')).localeCompare(b.date + (b.at || '')));
  const dates = [...new Set(sorted.map((s) => s.date))];
  const count = new Map();
  const out = sorted.map((s) => {
    const day = dates.indexOf(s.date) + 1;
    const lesson = (count.get(s.date) || 0) + 1;
    count.set(s.date, lesson);
    return { ...s, day, lesson };
  });
  return newestFirst ? out.reverse() : out;
}
