// Teacher post packs: a teacher buys a pack once (PayHere), then writes posts. Each post is shown for 3 days to the students who study that subject.
import { STREAMS } from './streams.js';
import { clean, err } from './validate.js';

export const POST_DAYS = 3;   // how long one post is shown
export const CREDIT_DAYS = 30; // how long the posts of a pack can be used
export const PACKS = {
  p1: { posts: 1, priceLkr: 500 },
  p3: { posts: 3, priceLkr: 2000 },
  p10: { posts: 10, priceLkr: 5000 },
};
export const TEACHER_SUBJECTS = [...new Set(Object.values(STREAMS).flat())];
const DAY = 86400000;

const httpUrl = (s) => {
  if (typeof s !== 'string' || !s.trim()) return '';
  try { const u = new URL(s.trim()); return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().slice(0, 300) : null; } catch { return null; }
};

/** Posts a teacher can still write. `doc` is the stored user document. */
export function teacherStatus(doc, now) {
  const until = doc?.teacher?.until ? Date.parse(doc.teacher.until) : 0;
  const credits = Number(doc?.teacher?.credits) || 0;
  const valid = until > now.getTime() && credits > 0;
  return { credits: valid ? credits : 0, until: valid ? doc.teacher.until : null };
}

/** After a successful payment: add the posts of the pack and keep them usable for CREDIT_DAYS from today. */
export function addCredits(doc, packId, now) {
  const pack = PACKS[packId];
  if (!pack) return null;
  const cur = teacherStatus(doc, now);
  return { ...(doc?.teacher || {}), credits: cur.credits + pack.posts, until: new Date(now.getTime() + CREDIT_DAYS * DAY).toISOString() };
}

export function spendCredit(doc, now) {
  const cur = teacherStatus(doc, now);
  return cur.credits > 0 ? { ...(doc?.teacher || {}), credits: cur.credits - 1, until: cur.until } : null;
}

const slDay = (now, plus = 0) => new Date(now.getTime() + 5.5 * 3600000 + plus * DAY).toISOString().slice(0, 10);

export function validateTeacherPost(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const subject = clean(b.subject, 40);
  const title = clean(b.title, 100);
  const description = clean(b.description, 400);
  const teacherName = clean(b.teacherName, 60);
  if (!TEACHER_SUBJECTS.includes(subject)) errors.push(err('subject', 'choose a subject'));
  if (!title) errors.push(err('title', 'title is required'));
  if (!description) errors.push(err('description', 'description is required'));
  if (!teacherName) errors.push(err('teacherName', 'your name is required'));
  const contactLink = httpUrl(b.contactLink);
  if (contactLink === null) errors.push(err('contactLink', 'contact link must be an http(s) address'));
  return { errors, value: { subject, title, description, teacherName, contactLink: contactLink || '' } };
}

/** The row stored in the posts list. It is shown for POST_DAYS days from today (Sri Lanka time). */
export function teacherPostRow(value, uid, now) {
  return {
    title: value.title, description: value.description, sponsorName: value.teacherName, contactLink: value.contactLink,
    subject: value.subject, source: 'teacher', teacherUid: uid, createdAt: now.toISOString(),
    target: { countries: [], situations: [], domains: [] }, startsAt: slDay(now), endsAt: slDay(now, POST_DAYS - 1), active: true,
  };
}
