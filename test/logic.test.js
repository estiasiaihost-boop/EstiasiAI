import assert from 'node:assert/strict';
import { weeklyReport } from '../src/weekly.js';
import { addReadDay, learningStreak } from '../src/streak.js';
import { describe, test } from 'node:test';
import { cleanTicks, markStructured, publicStructured, structuredAnalysis, validateStructuredImport } from '../src/structured.js';
import { prepareStructured } from '../public/Adminpage/merge.js';
import { compareAccuracy, lessonAnalysis, paperAnalysis, MIN_PEERS } from '../src/analyze.js';
import { buildWeek, realityCheck, summarizeWeek } from '../src/calendar.js';
import { SLOTS_PER_WEEK } from '../src/constants.js';
import { buildGoalProfile } from '../src/finish.js';
import { assertScreenBudget, decideClassification, screenCount, skillStatus } from '../src/flow.js';
import {
  AiError, fallbackClassification, fallbackFollowups, sanitizeClassification, sanitizeFollowups,
} from '../src/sanitize.js';
import { parseTime, validateLife } from '../src/validate.js';

const TODAY = '2026-12-02';
const baseLife = (over = {}) => ({
  sleep: { bed: '23:00', wake: '06:00' },
  fixedBlocks: [{ label: 'School', days: ['mon', 'tue', 'wed', 'thu', 'fri'], start: '08:00', end: '17:00' }],
  familyRestHours: 3,
  essentialsHours: 3,
  focusTime: 'night',
  restDay: 'sun',
  weeklyHoursWanted: 15,
  deadline: '',
  ...over,
});
const lifeOk = (over, ctx = { ageGroup: '18plus', today: TODAY }) => {
  const r = validateLife(baseLife(over), ctx);
  assert.deepEqual(r.errors, [], JSON.stringify(r.errors));
  return r;
};

// ---------- validation ----------
test('parseTime accepts HH:MM, rejects junk, allows 24:00 only for ends', () => {
  assert.equal(parseTime('08:30'), 510);
  assert.equal(parseTime('8:30'), null);
  assert.equal(parseTime('25:00'), null);
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('24:00', { allow24: true }), 1440);
});

test('sleep 23:00 to 06:00 is 7 hours (overnight)', () => {
  assert.equal(lifeOk().value.sleep.hours, 7);
});

test('under-18 sleep is raised to 8 hours and a warning is shown; adults only get a warning', () => {
  const kid = lifeOk({ sleep: { bed: '01:00', wake: '06:00' } }, { ageGroup: 'under18', today: TODAY });
  assert.equal(kid.value.sleep.hours, 8);
  assert.equal(kid.value.sleep.adjusted, true);
  assert.equal(kid.value.sleep.bed, '22:00');
  assert.ok(kid.warnings.length >= 1);
  const adult = lifeOk({ sleep: { bed: '01:00', wake: '06:00' } });
  assert.equal(adult.value.sleep.hours, 5);
  assert.equal(adult.value.sleep.adjusted, false);
  assert.ok(adult.warnings.length >= 1);
});

test('rejects overlapping fixed blocks, bad times, past deadline, >168 weekly hours, empty answers', () => {
  const ctx = { ageGroup: '18plus', today: TODAY };
  const overlap = validateLife(baseLife({
    fixedBlocks: [
      { label: 'School', days: ['mon'], start: '08:00', end: '14:00' },
      { label: 'Tuition', days: ['mon', 'tue'], start: '13:00', end: '15:00' },
    ],
  }), ctx);
  assert.ok(overlap.errors.some((e) => /overlap/.test(e.message)));
  const backwards = validateLife(baseLife({ fixedBlocks: [{ label: 'X', days: ['mon'], start: '10:00', end: '09:00' }] }), ctx);
  assert.equal(backwards.errors.length, 1);
  assert.ok(validateLife(baseLife({ deadline: '2026-12-01' }), ctx).errors.some((e) => e.field === 'deadline'));
  assert.ok(validateLife(baseLife({ deadline: '2026-02-30' }), ctx).errors.some((e) => e.field === 'deadline'));
  assert.ok(validateLife(baseLife({ weeklyHoursWanted: 169 }), ctx).errors.some((e) => e.field === 'weeklyHoursWanted'));
  assert.ok(validateLife(baseLife({ weeklyHoursWanted: '' }), ctx).errors.some((e) => e.field === 'weeklyHoursWanted'));
  assert.ok(validateLife(baseLife({ familyRestHours: '' }), ctx).errors.some((e) => e.field === 'familyRestHours'));
  assert.ok(validateLife(baseLife({ sleep: { bed: '23:00', wake: '23:00' } }), ctx).errors.some((e) => e.field === 'sleep'));
  assert.ok(validateLife({}, ctx).errors.length >= 5);
});

// ---------- calendar ----------
test('the week grid has 672 slots and every slot belongs to exactly one layer', () => {
  const { grid } = buildWeek(lifeOk().value);
  const s = summarizeWeek(grid, 'night');
  const h = s.hoursByLayer;
  assert.equal(grid.length, SLOTS_PER_WEEK);
  assert.equal(h.sleep + h.fixed + h.familyRest + h.essentials + h.restDay + h.free, 168);
});

test('example week: sleep 49h, school 45h, family/rest 21h, essentials 21h, rest day takes the leftover Sunday time', () => {
  const week = buildWeek(lifeOk().value);
  const h = summarizeWeek(week.grid, 'night').hoursByLayer;
  assert.equal(h.sleep, 49);
  assert.equal(h.fixed, 45);
  assert.equal(h.familyRest, 21);
  assert.equal(h.essentials, 21);
  assert.equal(week.shortfalls.length, 0);
  // 168 - 49 - 45 - 21 - 21 = 32 free hours, part of which sits on the rest day
  assert.equal(h.restDay + h.free, 32);
  assert.ok(h.restDay > 0 && h.free > 0);
});

test('rest day gets no goal blocks; the other days do', () => {
  const s = summarizeWeek(buildWeek(lifeOk().value).grid, 'night');
  assert.equal(s.blocks.filter((b) => b.day === 'sun').length, 0);
  assert.ok(s.blocks.some((b) => b.day === 'sat'));
});

test('usable hours = eligible free hours minus the 15% buffer; blocks under 30 minutes are dropped', () => {
  const s = summarizeWeek(buildWeek(lifeOk().value).grid, 'night');
  assert.equal(s.usableHoursPerWeek, Math.floor(s.goalEligibleHours * 0.85 * 10) / 10);
  assert.ok(s.blocks.every((b) => b.minutes >= 30));
});

test('bedtime after midnight and the last night wrapping into Monday are handled', () => {
  const week = buildWeek(lifeOk({ sleep: { bed: '01:00', wake: '08:00' }, fixedBlocks: [] }).value);
  const s = summarizeWeek(week.grid, 'night');
  assert.equal(s.hoursByLayer.sleep, 49);
  assert.equal(week.grid[0], 'life'); // Monday 00:00: still awake, family/rest time just before the 01:00 bedtime
  assert.equal(week.grid[4], 'sleep'); // Monday 01:00 is sleep (wrapped from Sunday night)
  assert.equal(week.grid[31], 'sleep'); // Monday 07:45 is still asleep
  assert.notEqual(week.grid[32], 'sleep'); // Monday 08:00 awake
});

test('a fixed commitment on top of sleep is reported as a conflict', () => {
  const v = lifeOk({ fixedBlocks: [{ label: 'Early class', days: ['mon'], start: '05:00', end: '07:00' }] }).value;
  assert.deepEqual(buildWeek(v).conflicts, [{ label: 'Early class', day: 'mon' }]);
});

test('an overfull day reports a shortfall instead of cutting sleep', () => {
  const v = lifeOk({
    fixedBlocks: [{ label: 'Long day', days: ['mon'], start: '06:00', end: '23:00' }],
  }).value;
  const week = buildWeek(v);
  assert.ok(week.shortfalls.length >= 1);
  assert.equal(summarizeWeek(week.grid, 'night').hoursByLayer.sleep, 49);
});

test('reality check: green, yellow, red, and red never suggests cutting sleep', () => {
  assert.equal(realityCheck(10, 27).status, 'green');
  assert.equal(realityCheck(26, 27).status, 'yellow');
  const red = realityCheck(35, 27);
  assert.equal(red.status, 'red');
  assert.equal(red.suggestedHours, 27);
  assert.equal(realityCheck(5, 0).status, 'red');
});

// ---------- flow ----------
test('classification decision follows the confidence thresholds', () => {
  const c = (confidence, alts = []) => sanitizeClassification({ domain: 'career', goalType: 'outcome', confidence, alternatives: alts, clarifyingQuestion: 'What do you mean?' });
  assert.equal(decideClassification(c(0.9)).action, 'confirm');
  const alt = [{ domain: 'education_academic', goalType: 'exam' }];
  assert.equal(decideClassification(c(0.6, alt)).action, 'choose');
  assert.equal(decideClassification(c(0.6)).action, 'confirm');
  assert.equal(decideClassification(c(0.2)).action, 'clarify');
  assert.equal(decideClassification(c(0.2)).question, 'What do you mean?');
  assert.equal(decideClassification(c(0.2), { clarifyRounds: 1 }).action, 'choose');
});

test('quiz never exceeds the 14 screen budget, even with every AI follow-up and a clarify round', () => {
  assert.equal(screenCount({ followupCount: 4, clarifyRounds: 1 }), 14);
  assert.doesNotThrow(() => assertScreenBudget({ followupCount: 4, clarifyRounds: 1 }));
  assert.throws(() => assertScreenBudget({ followupCount: 5, clarifyRounds: 1 }));
});

test('a high self-rating still needs verification', () => {
  assert.equal(skillStatus(1).needsMoreQuestions, true);
  assert.equal(skillStatus(5).needsVerification, true);
  assert.equal(skillStatus(3).needsVerification, false);
});

// ---------- sanitizing AI output ----------
test('AI output outside our lists is replaced with safe values; code can only raise risk', () => {
  const c = sanitizeClassification({ domain: 'made_up', goalType: 'nonsense', clarity: 'x', confidence: 7, risk: 'normal' });
  assert.equal(c.domain, 'other');
  assert.equal(c.goalType, 'other');
  assert.equal(c.confidence, 1);
  assert.equal(sanitizeClassification({ domain: 'health_fitness', risk: 'normal' }).risk, 'sensitive');
  assert.equal(sanitizeClassification({ domain: 'career', risk: 'normal', confidence: 'abc' }).confidence, 0);
});

test('follow-ups: ids reassigned, capped at 4 questions and 5 skills, duplicate questions about sleep or hours dropped', () => {
  const raw = {
    questions: [
      { id: 'evil', text: 'What time do you go to sleep?', type: 'text', options: [] },
      { text: 'Which exam are you preparing for?', type: 'text', options: [] },
      { text: 'Which stream?', type: 'choice', options: ['Bio', 'Maths'] },
      { text: 'Pick one thing', type: 'choice', options: ['only one'] },
      { text: 'Question four here', type: 'text' },
      { text: 'Question five here', type: 'text' },
      { text: 'Question six here', type: 'text' },
    ],
    skills: ['Physics', 'Chemistry', 'Biology', 'physics', 'Maths', 'English', 'Sinhala'].map((name) => ({ name })),
  };
  const r = sanitizeFollowups(raw);
  assert.equal(r.questions.length, 4);
  assert.deepEqual(r.questions.map((q) => q.id), ['q1', 'q2', 'q3', 'q4']);
  assert.ok(!r.questions.some((q) => /sleep/i.test(q.text)));
  assert.equal(r.questions[2].type, 'text'); // choice with one option falls back to text
  assert.equal(r.skills.length, 5);
  assert.equal(r.skills.filter((s) => /^physics$/i.test(s.name)).length, 1);
  assert.throws(() => sanitizeFollowups({ questions: [], skills: [] }), AiError);
  assert.throws(() => sanitizeFollowups(null), AiError);
});

test('fallbacks keep the quiz moving without AI', () => {
  assert.equal(decideClassification(fallbackClassification()).action, 'clarify');
  assert.ok(fallbackFollowups().questions.length >= 3);
});

// ---------- final goal profile ----------
const goodBody = (over = {}) => ({
  profile: { name: 'Nimal', country: 'Sri Lanka', ageGroup: '18plus', situation: 'school' },
  goal: 'Pass A/L Bio stream',
  classification: { domain: 'education_academic', goalType: 'exam', clarity: 'clear', effortType: 'study', risk: 'normal', confidence: 0.9 },
  classificationConfirmed: true,
  details: [{ question: 'Which exam?', answer: 'A/L 2027' }],
  skills: [{ name: 'Physics', rating: 2 }, { name: 'Biology', rating: 5 }],
  life: baseLife({ deadline: '2027-08-01' }),
  timezone: 'Asia/Colombo',
  ...over,
});

test('finish builds a complete Goal Profile', () => {
  const r = buildGoalProfile(goodBody(), new Date('2026-12-02T10:00:00Z'));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const p = r.goalProfile;
  assert.equal(p.goal.classification.domain, 'education_academic');
  assert.equal(p.goal.weeksToDeadline, 35);
  assert.equal(p.basics[0].level, 'weak');
  assert.equal(p.basics[1].needsVerification, true);
  assert.equal(p.availability.hoursByLayer.sleep, 49);
  assert.ok(['green', 'yellow', 'red'].includes(p.availability.realityCheck.status));
  assert.equal(p.profile.name, 'Nimal');
});

test('finish refuses an unconfirmed classification and reports every error', () => {
  const r = buildGoalProfile(goodBody({ classificationConfirmed: false, profile: {}, goal: '' }));
  assert.equal(r.ok, false);
  const fields = r.errors.map((e) => e.field);
  assert.ok(fields.includes('classification'));
  assert.ok(fields.includes('profile.name'));
  assert.ok(fields.includes('goal'));
});

test('finish: a sensitive goal and an under-18 student both get safety notices', () => {
  const r = buildGoalProfile(goodBody({
    profile: { name: 'Kasun', country: 'Sri Lanka', ageGroup: 'under18', situation: 'school' },
    classification: { domain: 'health_fitness', goalType: 'habit', clarity: 'clear', effortType: 'physical', risk: 'normal', confidence: 0.9 },
    life: baseLife({ sleep: { bed: '00:30', wake: '06:00' } }),
  }), new Date('2026-12-02T10:00:00Z'));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.goalProfile.safety.sensitiveGoal, true);
  assert.equal(r.goalProfile.safety.notices.length, 2);
  assert.equal(r.goalProfile.life.sleep.hours, 8);
});

test('finish rejects a fixed commitment that overlaps sleep', () => {
  const r = buildGoalProfile(goodBody({
    life: baseLife({ fixedBlocks: [{ label: 'Early class', days: ['mon'], start: '05:00', end: '07:00' }] }),
  }));
  assert.equal(r.ok, false);
  assert.ok(r.errors[0].message.includes('overlaps your sleep'));
});

test('finish ignores tampered extra fields and never trusts the name for anything but display', () => {
  const r = buildGoalProfile(goodBody({ isAdmin: true, profile: { name: '  <b>Nimal</b>\n', country: 'Sri Lanka', ageGroup: '18plus', situation: 'school' } }));
  assert.equal(r.ok, true);
  assert.equal('isAdmin' in r.goalProfile, false);
  assert.equal(r.goalProfile.profile.name, '<b>Nimal</b>'); // stored as text; the UI must use textContent
});

// ---------- the quiz works for everyone, not only students ----------
import { CLASSIFY_SYSTEM, FOLLOWUPS_SYSTEM, classifyUser, followupsUser } from '../src/prompts.js';
import { SITUATIONS } from '../src/constants.js';
import { validateProfile } from '../src/validate.js';

test('profile accepts every situation, and rejects unknown values and the old "level" field', () => {
  for (const situation of SITUATIONS) {
    const r = validateProfile({ name: 'Sam', country: 'Canada', ageGroup: '18plus', situation });
    assert.deepEqual(r.errors, [], situation);
  }
  assert.deepEqual(SITUATIONS, ['school', 'university', 'working', 'self_employed', 'other']);
  assert.ok(validateProfile({ name: 'Sam', country: 'Canada', ageGroup: '18plus', situation: 'astronaut' }).errors.some((e) => e.field === 'profile.situation'));
  assert.ok(validateProfile({ name: 'Sam', country: 'Canada', ageGroup: '18plus', level: 'school' }).errors.some((e) => e.field === 'profile.situation'));
});

test('AI prompts and payloads are not student-only and never contain the name', () => {
  const profile = { country: 'Canada', ageGroup: '18plus', situation: 'working' };
  const all = [CLASSIFY_SYSTEM, FOLLOWUPS_SYSTEM].join('\n');
  assert.doesNotMatch(all, /\bstudents?\b|\bstudy app\b|\bschool subjects\b/i);
  const payload = classifyUser({ goal: 'x', profile }) + followupsUser({ goal: 'x', classification: { domain: 'career', goalType: 'outcome', risk: 'normal' }, profile });
  assert.match(payload, /"situation":"working"/);
  assert.doesNotMatch(payload, /level/);
});

test('a working adult with a career goal gets a full Goal Profile and no under-18 notice', () => {
  const r = buildGoalProfile({
    profile: { name: 'Priya', country: 'India', ageGroup: '18plus', situation: 'working' },
    goal: 'Become a data analyst',
    classification: { domain: 'career', goalType: 'outcome', clarity: 'clear', effortType: 'mixed', risk: 'normal', confidence: 0.9 },
    classificationConfirmed: true,
    details: [],
    skills: [{ name: 'SQL', rating: 2 }],
    life: baseLife({
      sleep: { bed: '23:30', wake: '06:30' },
      fixedBlocks: [{ label: 'Office job', days: ['mon', 'tue', 'wed', 'thu', 'fri'], start: '09:00', end: '18:00' }],
      restDay: 'sat', weeklyHoursWanted: 8,
    }),
    timezone: 'Asia/Kolkata',
  }, new Date('2026-12-02T10:00:00Z'));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.goalProfile.profile.situation, 'working');
  assert.deepEqual(r.goalProfile.safety.notices, []);
  assert.equal('level' in r.goalProfile.profile, false);
});

import { overlapsGoal, categorizeTask } from '../src/tasks.js';
import { computeStats } from '../src/stats.js';

test('goal alignment: share of finished minutes tagged on-goal; untagged old tasks are ignored', () => {
  const t = (id, onGoal, minutes, status = 'done') => ({ id, date: '2026-12-03', minutes, category: 'study', status, onGoal });
  const s = computeStats([t(1, true, 60), t(2, false, 60), t(3, true, 30, 'pending'), t(4, undefined, 500)], { today: '2026-12-03', days: 7 });
  assert.equal(s.goalAlignment.percent, 50);
  assert.equal(computeStats([t(1, undefined, 30)], { today: '2026-12-03', days: 7 }).goalAlignment.percent, null);
});

test('categorizeTask: onGoal is null without a goal, keyword-overlap fallback with one, AI answer when available', async () => {
  assert.equal((await categorizeTask(null, 'Practice SQL queries', '')).onGoal, null);
  assert.equal((await categorizeTask(null, 'Practice python daily', 'Become a python developer')).onGoal, true);
  assert.equal((await categorizeTask(null, 'Buy milk', 'Become a python developer')).onGoal, false);
  assert.equal(overlapsGoal('read', 'become the best'), false);
  const ai = { categorize: async () => ({ category: 'work', onGoal: true }) };
  assert.deepEqual(await categorizeTask(ai, 'x', 'any goal'), { category: 'work', onGoal: true });
});

import { markMcq, publicQuestion, summarizeAttempts, validatePaperImport, validateSubmission } from '../src/papers.js';

const PAPER = (over = {}) => ({
  year: 2025, subject: 'Biology', medium: 'English', type: 'mcq',
  questions: [
    { text: 'Q1?', options: ['a', 'b', 'c', 'd', 'e'], answer: 2, lesson: 'Cells', explanation: 'because' },
    { text: 'Q2?', options: ['a', 'b', 'c', 'd', 'e'], answer: 5, lesson: 'Genetics' },
    { text: 'Q3?', options: ['a', 'b', 'c', 'd', 'e'], answer: 1, lesson: 'Cells' },
  ],
  ...over,
});

test('paper import: answers are 1-5 and stored 0-based; id is readable; bad rows are explained', () => {
  const ok = validatePaperImport(PAPER());
  assert.equal(ok.errors.length, 0);
  assert.equal(ok.value.paper.id, 'biology-2025-english-mcq');
  assert.deepEqual(ok.value.paper.lessons, ['Cells', 'Genetics']);
  assert.equal(ok.value.questions[0].answer, 1);
  const bad = validatePaperImport(PAPER({ medium: 'French', questions: [{ text: '', options: ['a'], answer: 9, lesson: '' }] }));
  assert.ok(bad.errors.some((e) => e.field === 'medium') && bad.errors.some((e) => e.field === 'questions.1'));
  assert.ok(validatePaperImport(PAPER({ type: 'essay' })).errors.some((e) => e.field === 'type'));
});

test('students never see the answer or explanation before submitting', () => {
  const q = { id: 'x-1', number: 1, text: 'Q?', options: ['a', 'b'], answer: 1, lesson: 'L', explanation: 'secret' };
  assert.deepEqual(Object.keys(publicQuestion(q)).sort(), ['id', 'lesson', 'number', 'options', 'paperId', 'text']);
});

test('marking: score, lesson table (weakest first), unanswered, and retry subset', () => {
  const { questions } = validatePaperImport(PAPER()).value;
  const qs = questions.map((q) => ({ ...q, id: `p-${q.number}` }));
  const r = markMcq(qs, { 'p-1': 2, 'p-2': 1 }); // p1 correct, p2 wrong (answer is 5), p3 unanswered
  assert.deepEqual([r.total, r.correct, r.wrong, r.unanswered, r.percent], [3, 1, 1, 1, 33]);
  assert.equal(r.byLesson[0].lesson, 'Genetics'); // 0% comes before 50%
  assert.equal(r.byLesson[0].percent, 0);
  assert.equal(markMcq(qs, { 'p-2': 5 }, ['p-2']).percent, 100);
  assert.equal(validateSubmission({ answers: { zzz: 1 } }, ['p-1']).error, 'unknown_question');
  assert.equal(validateSubmission({ answers: { 'p-1': 9 } }, ['p-1']).error, 'bad_answer');
});

test('progress summary: average, day streak, three weakest lessons (needs 3+ questions)', () => {
  const at = (date, percent, byLesson) => ({ date, percent, subject: 'Biology', byLesson });
  const s = summarizeAttempts([
    at('2026-12-02', 40, [{ lesson: 'Genetics', total: 5, correct: 1 }, { lesson: 'Cells', total: 2, correct: 0 }]),
    at('2026-12-03', 80, [{ lesson: 'Genetics', total: 5, correct: 4 }]),
  ], '2026-12-03');
  assert.equal(s.averagePercent, 60);
  assert.equal(s.streakDays, 2);
  assert.deepEqual(s.weakLessons.map((l) => [l.lesson, l.percent]), [['Genetics', 50]]); // Cells has only 2 questions: not enough to judge
});

test('paper import keeps line breaks and drops the leading question number', () => {
  const v = validatePaperImport({ year: 2025, subject: 'Biology', medium: 'Sinhala', type: 'mcq', questions: [{ text: '7. Pick one\nA - x\nB - y', options: ['a', 'b'], answer: 1, lesson: 'L' }] });
  assert.deepEqual(v.errors, []);
  assert.equal(v.value.questions[0].text, 'Pick one\nA - x\nB - y');
});

import { cleanImage } from '../src/images.js';
import { validatePaperImport as vpi } from '../src/papers.js';
test('question pictures: only https links on allowed hosts', () => {
  assert.equal(cleanImage(''), '');
  assert.equal(cleanImage('https://res.cloudinary.com/x/image/upload/a.webp'), 'https://res.cloudinary.com/x/image/upload/a.webp');
  assert.ok(cleanImage('https://pub-abc123.r2.dev/q1.webp'));
  assert.equal(cleanImage('http://res.cloudinary.com/a.png'), null);
  assert.equal(cleanImage('https://evil.com/a.png'), null);
  assert.equal(cleanImage('https://res.cloudinary.com.evil.com/a.png'), null);
  assert.equal(cleanImage('javascript:alert(1)'), null);
  const base = { year: 2024, subject: 'Biology', medium: 'Sinhala', type: 'mcq' };
  const q = (image) => ({ text: 'Q', options: ['a', 'b'], answer: 1, lesson: 'L', image });
  const good = vpi({ ...base, questions: [q('https://res.cloudinary.com/x/a.png')] });
  assert.equal(good.errors.length, 0);
  assert.equal(good.value.questions[0].image, 'https://res.cloudinary.com/x/a.png');
  assert.equal(vpi({ ...base, questions: [q('https://evil.com/a.png')] }).errors.length, 1);
  assert.equal('image' in vpi({ ...base, questions: [q(undefined)] }).value.questions[0], false);
});

import { extractObjects, parseKey, prepare } from '../public/Adminpage/merge.js';
test('admin merge: parts, report text, duplicates, answer key', () => {
  const q = (n, text, ans, lesson = 'Respiration') => ({ number: n, text, options: ['a', 'b', 'c'], answer: ans, lesson, explanation: '' });
  const head = { year: 2023, subject: 'Biology', medium: 'Sinhala', type: 'mcq' };
  const p1 = '```json\n' + JSON.stringify({ ...head, questions: [q(1, 'first question here', 1), q(2, 'second question {with braces}', 2), q(4, 'fourth question', 3)] }) + '\n```\nREPORT\nA) none';
  const p2 = JSON.stringify({ ...head, questions: [q(4, 'fourth question', 3), q(5, 'fifth question', 1, 'Photosynthesis'), q(6, 'sixth', 1)] });
  assert.equal(extractObjects(p1 + '\n' + p2).filter((o) => o.value).length, 2);
  assert.deepEqual([...parseKey('1:3, 2-1\nQ4 = 2  5) 3 6: Any')], [[1, 3], [2, 1], [4, 2], [5, 3], [6, 'skip']]);
  const r = prepare(p1 + '\n' + p2, '1:3, 2:1, 4:2, 5:3, 6: Any');
  assert.equal(r.errors.length, 0);
  assert.deepEqual(r.paper.questions.map((x) => x.answer), [3, 1, 2, 3]);
  assert.equal(r.paper.questions[3].lesson, 'Plant Form and Function');
  assert.ok(r.notes.some((n) => /Missing question numbers: 3/.test(n)));
  assert.ok(r.notes.some((n) => /Q6 left out/.test(n)));
  assert.ok(r.notes.some((n) => /appeared twice/.test(n)));
  assert.ok(prepare('nothing here', '').errors.length);
  assert.ok(prepare('{"year": 2020, "questions": [', '').errors.length);
});

test('option notes: one per option, shown only after answering', () => {
  const base = { year: 2024, subject: 'Biology', medium: 'Sinhala', type: 'mcq' };
  const q = (optionNotes) => ({ text: 'Q', options: ['a', 'b', 'c'], answer: 2, lesson: 'L', optionNotes });
  const ok = vpi({ ...base, questions: [q(['wrong because x', 'right because y', ''])] });
  assert.equal(ok.errors.length, 0);
  assert.deepEqual(ok.value.questions[0].optionNotes, ['wrong because x', 'right because y', '']);
  assert.equal(vpi({ ...base, questions: [q(['only one'])] }).errors.length, 1);
  assert.equal('optionNotes' in vpi({ ...base, questions: [q(undefined)] }).value.questions[0], false);
  assert.equal('optionNotes' in publicQuestion({ id: 'x', number: 1, text: 't', options: ['a', 'b'], optionNotes: ['n', 'm'] }), false);
});


describe('analyze numbers', () => {
  const att = (date, total, correct, extra = {}) => ({ date, total, correct, percent: Math.round((correct / total) * 100), createdAt: `${date}T10:00:00Z`, ...extra });
  test('today, yesterday, streak, score trend and wrong-left', () => {
    const attempts = [
      att('2026-12-01', 10, 5, { paperId: 'p1', mode: 'full', subject: 'Biology', year: 2024, medium: 'English', seconds: 600 }),
      att('2026-12-02', 10, 7, { paperId: 'p2', mode: 'full', subject: 'Biology', year: 2025, medium: 'English', seconds: 600 }),
      att('2026-12-03', 4, 3, { paperId: null, mode: 'lesson', subject: 'Biology' }),
    ];
    const progress = [{ status: 'correct' }, { status: 'wrong' }, { status: 'wrong' }];
    const a = paperAnalysis(attempts, progress, '2026-12-03', []);
    assert.deepEqual([a.today.questions, a.today.correct, a.yesterday.questions], [4, 3, 10]);
    assert.deepEqual([a.streak.current, a.streak.longest], [3, 3]);
    assert.deepEqual([a.latest, a.previous, a.scores.length], [70, 50, 2]); // lesson quizzes are not paper scores
    assert.equal(a.totals.questions, 24);
    assert.equal(a.totals.secondsPerQuestion, 60);
    assert.equal(a.wrongLeft, 2);
    assert.equal(a.days.length, 14);
    assert.equal(a.days[13].date, '2026-12-03');
    assert.equal(a.unlock.answered, 3);
  });

  test('comparison needs enough students and enough answers from you', () => {
    const peers = (n, pctRight) => Array.from({ length: n }, (_, i) => ({ uid: `u${i}`, total: 100, correct: pctRight }));
    assert.deepEqual(compareAccuracy({ total: 5, correct: 5 }, peers(30, 50)), { ready: false, reason: 'you', need: 15 });
    const few = compareAccuracy({ total: 50, correct: 40 }, peers(MIN_PEERS - 1, 50));
    assert.deepEqual([few.ready, few.reason, few.have], [false, 'students', MIN_PEERS - 1]);
    const ok = compareAccuracy({ total: 50, correct: 40 }, peers(MIN_PEERS, 50)); // you 80%, everyone else 50%
    assert.deepEqual([ok.ready, ok.yourPercent, ok.averagePercent], [true, 80, 50]);
    assert.ok(ok.topPercent <= 5);
    assert.ok(!JSON.stringify(ok).includes('u0'));
  });

  test('lesson analysis: weakest lessons, change since last week, peer average only with enough students', () => {
    const questions = ['A', 'A', 'A', 'A', 'B', 'B', 'C'].map((lesson, i) => ({ id: `q${i}`, lesson }));
    const st = (id, status) => ({ questionId: id, status });
    const progress = [st('q0', 'correct'), st('q1', 'wrong'), st('q2', 'wrong'), st('q3', 'wrong'), st('q4', 'correct')];
    const attempts = [
      att('2026-12-03', 4, 1, { subject: 'Biology', byLesson: [{ lesson: 'A', total: 4, correct: 1 }] }),
      att('2026-11-24', 4, 3, { subject: 'Biology', byLesson: [{ lesson: 'A', total: 4, correct: 3 }] }),
    ];
    const peerRows = Array.from({ length: MIN_PEERS }, (_, i) => ({ uid: `u${i}`, lesson: 'A', correct: 6, wrong: 4 }));
    const r = lessonAnalysis({ questions, progress, attempts, subject: 'Biology', today: '2026-12-03', peerRows });
    const A = r.lessons.find((l) => l.lesson === 'A');
    assert.deepEqual([A.total, A.correct, A.wrong, A.accuracy, A.percent], [4, 1, 3, 25, 25]);
    assert.equal(A.change, -50); // 25% this week, 75% the week before
    assert.equal(A.peerPercent, 60);
    assert.equal(r.lessons.find((l) => l.lesson === 'B').peerPercent, null);
    assert.deepEqual(r.weakest.map((l) => l.lesson), ['A']); // B has only 1 answer: too early to call it weak
    assert.deepEqual(r.notStarted, ['C']);
  });
});

describe('structured and essay papers', () => {
  const paper = () => ({
    year: 2023, subject: 'Biology', medium: 'Sinhala', type: 'structured',
    questions: [{
      number: 1, section: 'A', outOf: 100, lesson: 'Genetics', parts: [
        { label: '(a)', text: 'Heading only', points: [] },
        { label: '(b)', text: 'Name two', points: [{ text: 'one', marks: 1 }, { text: 'two', marks: 1 }] },
        { label: '(c)', text: 'Any 2 of 4', lesson: 'Microbiology', marks: 2, points: [{ text: 'p', marks: 1 }, { text: 'q', marks: 1 }, { text: 'r', marks: 1 }, { text: 's', marks: 1 }] },
      ],
    }],
  });
  test('a good paper is accepted; ids, totals and lessons are worked out', () => {
    const v = validateStructuredImport(paper());
    assert.deepEqual(v.errors, []);
    assert.equal(v.value.paper.id, 'biology-2023-sinhala-structured');
    assert.equal(v.value.questions[0].maxPoints, 4);
    assert.deepEqual(v.value.paper.lessons, ['Genetics', 'Microbiology']);
    assert.deepEqual(v.value.paper.sections, { A: 1, B: 0, C: 0 });
  });
  test('bad papers are explained', () => {
    const bad = paper(); bad.type = 'mcq'; bad.questions[0].parts[1].points[0].marks = 0;
    bad.questions[0].parts[2].marks = 9; bad.questions[0].lesson = '';
    const msg = validateStructuredImport(bad).errors.map((e) => e.message).join(' ');
    assert.match(msg, /type must be/);
    assert.match(msg, /lesson is missing/);
    assert.match(msg, /marks like 1, 0.5 or 0.25/);
    assert.match(msg, /up to 4/);
    const none = paper(); none.questions[0].parts = [{ label: 'x', text: 'only a heading', points: [] }];
    assert.match(validateStructuredImport(none).errors[0].message, /no part has any marks/);
  });
  test('students never see the points before marking', () => {
    const q = { ...validateStructuredImport(paper()).value.questions[0], id: 'x-1' };
    const raw = JSON.stringify(publicStructured(q));
    assert.ok(!raw.includes('"one"') && !raw.includes('"points"'), raw);
    assert.equal(publicStructured(q).parts[1].pointCount, 2);
  });
  test('marking: ticks add up, "any N" is capped, the mark is scaled to the question total', () => {
    const q = validateStructuredImport(paper()).value.questions[0];
    const r = markStructured(q, { '1.0': true, '2.0': true, '2.1': true, '2.2': true }); // b: 1 of 2; c: 3 ticked but capped at 2
    assert.deepEqual([r.points, r.maxPoints, r.mark, r.percent], [3, 4, 75, 75]);
    assert.deepEqual(r.byLesson, [{ lesson: 'Genetics', got: 1, max: 2 }, { lesson: 'Microbiology', got: 2, max: 2 }]);
    assert.equal(markStructured(q, {}).mark, 0);
    assert.deepEqual(cleanTicks(q, { '1.0': true, '1.1': false, '9.9': true, '2.3': 'yes' }), { '1.0': true });
  });
  test('analysis: average and per-lesson share', () => {
    const rows = [{ percent: 75, byLesson: [{ lesson: 'A', got: 1, max: 2 }, { lesson: 'B', got: 2, max: 2 }], date: '2026-12-01', mark: 75, outOf: 100, paperId: 'p', number: 1 }];
    const a = structuredAnalysis(rows);
    assert.deepEqual([a.count, a.averagePercent], [1, 75]);
    assert.deepEqual(a.byLesson.map((l) => [l.lesson, l.percent]), [['A', 50], ['B', 100]]);
  });
  test('admin: Gemini parts are merged by question number; MCQ text is left alone', () => {
    const p = paper();
    const two = { ...paper(), questions: [{ ...paper().questions[0], number: 2, lesson: 'chemical basis of life' }] };
    const r = prepareStructured(`Part 1 ${JSON.stringify(p)}\nREPORT: ok\nPart 2 ${JSON.stringify(two)}`);
    assert.deepEqual(r.paper.questions.map((q) => q.number), [1, 2]);
    assert.equal(r.paper.questions[1].lesson, 'Chemical and Cellular Basis of Life');
    assert.equal(r.paper.type, 'structured');
    assert.equal(prepareStructured('{"year":2023,"type":"mcq","questions":[{"text":"x"}]}'), null);
  });
});

test('alsoCorrect: a question can accept more than one option', () => {
  const body = PAPER({ questions: [{ text: 'q', options: ['a', 'b', 'c'], answer: 1, alsoCorrect: [3], lesson: 'L' }] });
  const { value, errors } = validatePaperImport(body);
  assert.deepEqual(errors, []);
  const qs = value.questions.map((q, i) => ({ ...q, id: `q${i}` }));
  assert.equal(markMcq(qs, { q0: 3 }).correct, 1);
  assert.equal(markMcq(qs, { q0: 1 }).correct, 1);
  assert.equal(markMcq(qs, { q0: 2 }).correct, 0);
  assert.ok(validatePaperImport(PAPER({ questions: [{ text: 'q', options: ['a', 'b'], answer: 1, alsoCorrect: [5], lesson: 'L' }] })).errors.length > 0);
});

test('subjectAnalysis: counts in code, filters by period and practice, no weak label before 3 answers', async () => {
  const { subjectAnalysis } = await import('../src/analyze.js');
  const questions = [1, 2, 3, 4, 5].map((n) => ({ id: `q${n}`, paperId: 'p1', lesson: n <= 4 ? 'Equilibrium' : 'Atoms' }));
  const progress = [
    { questionId: 'q1', status: 'correct' }, { questionId: 'q2', status: 'wrong' }, { questionId: 'q3', status: 'wrong' }, { questionId: 'q5', status: 'correct' },
  ];
  const attempts = [
    { subject: 'Chemistry', mode: 'full', paperId: 'p1', date: '2026-12-01', percent: 40, total: 5, correct: 2, seconds: 600, wrongIds: ['q2', 'q3', 'q1'] },
    { subject: 'Chemistry', mode: 'full', paperId: 'p1', date: '2026-12-08', percent: 60, total: 5, correct: 3, seconds: 600, wrongIds: ['q2', 'q3'] },
    { subject: 'Chemistry', mode: 'lesson', paperId: null, date: '2026-12-09', percent: 100, total: 2, correct: 2, seconds: 120, wrongIds: [] },
    { subject: 'Physics', mode: 'full', paperId: 'x', date: '2026-12-09', percent: 99, total: 50, correct: 49, wrongIds: [] },
  ];
  const all = subjectAnalysis({ subject: 'Chemistry', questions, progress, attempts, today: '2026-12-10', days: 30, practice: 'all' });
  assert.equal(all.overview.averageScore, 50); // Physics is not mixed in
  assert.equal(all.overview.answersGiven, 12);
  assert.deepEqual([all.questions.mastered, all.questions.stillWrong, all.questions.notAttempted], [2, 2, 1]);
  assert.equal(all.mistakes.repeatedly, 2); // q2, q3 missed twice and still wrong
  assert.equal(all.mistakes.fixed, 1); // q1 missed once, now right
  assert.equal(all.lessons[0].lesson, 'Equilibrium'); // 1 right, 2 wrong of 3 answered = 33% = weak, listed first
  assert.equal(all.lessons[0].band, 'weak');
  assert.equal(all.lessons.find((l) => l.lesson === 'Atoms').band, 'few'); // only 1 answer
  const papers = subjectAnalysis({ subject: 'Chemistry', questions, progress, attempts, today: '2026-12-10', days: 30, practice: 'papers' });
  assert.equal(papers.overview.answersGiven, 10);
  const week = subjectAnalysis({ subject: 'Chemistry', questions, progress, attempts, today: '2026-12-10', days: 7, practice: 'all' });
  assert.equal(week.overview.averageScore, 60); // the 1 Dec paper is outside 7 days
  assert.equal(week.overview.change, 20); // 1 Dec paper (40) falls in the 7 days before that
  const none = subjectAnalysis({ subject: 'Chemistry', questions, progress: [], attempts: [], today: '2026-12-10' });
  assert.equal(none.hasData, false);
});

test('paperDetail: counts done / right / wrong / left for one paper, with colour levels', async () => {
  const { paperDetail, level } = await import('../src/analyze.js');
  assert.deepEqual([0, 20, 21, 40, 60, 61, 80, 81, 100].map(level), [1, 1, 2, 2, 3, 4, 4, 5, 5]);
  const questions = [1, 2, 3, 4].map((n) => ({ id: `q${n}`, number: n, paperId: 'p1', lesson: n < 3 ? 'A' : 'B' }));
  const progress = [{ questionId: 'q1', status: 'correct' }, { questionId: 'q2', status: 'wrong' }];
  const attempts = [{ paperId: 'p1', mode: 'full', date: '2026-12-09', percent: 25, total: 4, correct: 1, seconds: 400, wrongIds: ['q2', 'q3', 'q4'] }, { paperId: 'other', mode: 'full', date: '2026-12-09', percent: 90, total: 4, correct: 4 }];
  const d = paperDetail({ paper: { id: 'p1', subject: 'X', year: 2020, medium: 'English' }, questions, progress, attempts, today: '2026-12-10' });
  assert.deepEqual([d.summary.total, d.summary.right, d.summary.wrong, d.summary.toDo], [4, 1, 1, 2]);
  assert.equal(d.summary.lastLevel, 2);
  assert.equal(d.summary.secondsPerQuestion, 100);
  assert.deepEqual(d.wrongQuestions.map((q) => q.number), [2]);
  assert.equal(d.calendar[0].level, 2);
  assert.equal(d.attempts.length, 1); // the other paper is not mixed in
});

import { grantDays, subscriptionStatus } from '../src/subscription.js';
test('subscription: 7 free days, then locked, admin grant adds 30 days', () => {
  const t0 = new Date('2026-12-01T00:00:00Z');
  const user = { sub: { trialStart: t0.toISOString() } };
  assert.equal(subscriptionStatus({}, t0).access, false);
  assert.equal(subscriptionStatus(user, new Date('2026-12-07T00:00:00Z')).state, 'trial');
  assert.equal(subscriptionStatus(user, new Date('2026-12-08T00:00:01Z')).access, false);
  const paid = { sub: grantDays(user, 30, new Date('2026-12-08T00:00:00Z')) };
  const st = subscriptionStatus(paid, new Date('2026-12-09T00:00:00Z'));
  assert.equal(st.state, 'active'); assert.equal(st.daysLeft, 29);
});

import crypto from 'node:crypto';
import { checkoutFields, uidFromOrder, verifyNotify } from '../src/payhere.js';
test('payhere: signed checkout fields, notify must carry a valid md5sig, success and Rs 300', () => {
  const cfg = { merchantId: '1230000', secret: 'sec' };
  const md5 = (s) => crypto.createHash('md5').update(s).digest('hex').toUpperCase();
  const f = checkoutFields({ ...cfg, uid: 'abc123', name: 'Ann Lee', email: 'a@b.lk', publicUrl: 'https://x.lk', now: new Date('2026-12-10T00:00:00Z') });
  assert.equal(f.amount, '300.00'); assert.equal(f.recurrence, '1 Month');
  assert.equal(f.hash, md5(`1230000${f.order_id}300.00LKR${md5('sec')}`));
  assert.equal(uidFromOrder(f.order_id), 'abc123');
  const p = { merchant_id: '1230000', order_id: f.order_id, payhere_amount: '300.00', payhere_currency: 'LKR', status_code: '2', payment_id: 'p1' };
  p.md5sig = md5(`${p.merchant_id}${p.order_id}${p.payhere_amount}${p.payhere_currency}${p.status_code}${md5('sec')}`);
  assert.deepEqual(verifyNotify(p, cfg), { ok: true, uid: 'abc123', paymentId: 'p1' });
  assert.equal(verifyNotify({ ...p, md5sig: 'X'.repeat(32) }, cfg).reason, 'signature');
  assert.equal(verifyNotify({ ...p, payhere_amount: '1.00' }, cfg).ok, false);
});

import fs from 'node:fs';
import { dailyStories, parseStories, parseMultiLanguage, storyToIdea } from '../src/stories.js';
test('stories: parses the numbered format, a single story, and rejects junk', () => {
  const txt = '### 05\\. First title\n\nආභාසය: Small Habits\n\nකතාව: ප්‍රබන්ධයකි.\n\nline one\n\nline two\n\nline three\n\nline four\n\nඅවසාන සිතුවිල්ල: be kind\n\n### 06\\. Second\n\na\nb\nc\nd\n\nකොටස 2 අවසන් — කතා 8 / 20.\n\nBRO more chatter';
  const r = parseStories(txt, 'si', 'Atomic Habits');
  assert.equal(r.stories.length, 2); assert.deepEqual(r.errors, []);
  assert.equal(r.stories[0].n, 5); assert.equal(r.stories[0].inspired, 'Small Habits'); assert.equal(r.stories[0].final, 'be kind');
  assert.equal(r.stories[0].story.length, 4);
  assert.equal(r.stories[1].story.join(','), 'a,b,c,d');
  assert.equal(parseStories('x', 'si', 'B').stories.length, 0);
  assert.equal(parseStories(txt, 'si', '').stories.length, 0); // the book name is required
  assert.equal(parseStories(txt, 'xx', 'B').stories.length, 0);
  assert.equal(parseStories('My title\nl1\nl2\nl3\nl4', 'en', 'B').stories[0].title, 'My title');
  const idea = storyToIdea(r.stories[0], '2026-12-11');
  assert.match(idea[1], /💭 අවසාන සිතුවිල්ල: be kind/); assert.equal(idea[2], '2026-12-11');
  assert.equal(r.stories[0].id, parseStories(txt, 'si', 'B').stories[0].id); // same title, same id: re-pasting replaces
});

test('dailyStories: up to 10, different books first, at most 2 per book, same all day, changes tomorrow', () => {
  const items = [];
  for (let b = 0; b < 12; b += 1) for (let n = 0; n < 5; n += 1) items.push({ title: `b${b}s${n}`, body: 'x', book: `Book ${b}` });
  const d1 = dailyStories(items, 20000);
  assert.equal(d1.length, 10);
  assert.equal(new Set(d1.map((x) => x.book)).size, 10); // 12 books: every story from a different book
  assert.deepEqual(d1.map((x) => x.title), dailyStories(items, 20000).map((x) => x.title));
  assert.notDeepEqual(d1.map((x) => x.title), dailyStories(items, 20001).map((x) => x.title));
  const few = [];
  for (let b = 0; b < 6; b += 1) for (let n = 0; n < 5; n += 1) few.push({ title: `b${b}s${n}`, body: 'x', book: `B${b}` });
  const d2 = dailyStories(few, 5);
  assert.equal(d2.length, 10); // 6 books: 6 first stories, then 4 second ones
  const per = {}; d2.forEach((x) => { per[x.book] = (per[x.book] || 0) + 1; });
  assert.ok(Object.values(per).every((c) => c <= 2));
  assert.equal(dailyStories(items.slice(0, 3), 1).length, 3); // fewer than 10 exist: show what there is
});

test('parseMultiLanguage reads English, Sinhala and Tamil from one paste', () => {
  const body = (t, n) => [`### ${t}`, ...Array.from({ length: 10 }, (_, i) => `Line ${n} ${i}.`), ''].join('\n');
  const text = ['### STORY 15 — The Real Title', '### 🇬🇧 ENGLISH VERSION', '### The Story', body('x', 1).split('\n').slice(1).join('\n'), '### 💡 Real-Life Example', 'Example.', '### 🔥 THE POWERFUL LESSON BEHIND THIS STORY', 'Not part of the story.', '### 🇱🇰 සිංහල අනුවාදය', body('සිංහල මාතෘකාව', 2), '### 🇮🇳 தமிழ் பதிப்பு', body('தமிழ் தலைப்பு', 3)].join('\n');
  const r = parseMultiLanguage(text, 'Deep Work');
  assert.deepEqual(r.errors, []);
  assert.equal(r.stories.en[0].title, 'The Real Title');
  assert.equal(r.stories.en[0].n, 15);
  assert.equal(r.stories.si[0].title, 'සිංහල මාතෘකාව');
  assert.equal(r.stories.ta[0].book, 'Deep Work');
  assert.ok(!r.stories.en[0].story.join('\n').includes('Not part of the story'));
  assert.ok(parseMultiLanguage(text, '').errors.length);
});

test('learning streak: counts days in a row, today is not a break until over', () => {
  const r = learningStreak(['2026-12-08', '2026-12-09', '2026-12-10'], '2026-12-11');
  assert.equal(r.current, 3); assert.equal(r.todayDone, false); assert.equal(r.week.length, 7);
  assert.equal(learningStreak(['2026-12-08', '2026-12-10', '2026-12-11'], '2026-12-11').current, 2);
  assert.equal(learningStreak(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-10'], '2026-12-11').longest, 3);
  assert.equal(learningStreak([], '2026-12-11').current, 0);
  assert.deepEqual(addReadDay(['2026-12-10'], '2026-12-10'), ['2026-12-10']);
  assert.deepEqual(addReadDay(undefined, '2026-12-11'), ['2026-12-11']);
});

test('weekly report compares this week with last week and finds the weakest subject', () => {
  const tasks = [{ date: '2026-12-10', minutes: 30, status: 'done' }, { date: '2026-12-02', minutes: 20, status: 'done' }, { date: '2026-12-09', minutes: 10, status: 'missed' }];
  const attempts = [{ date: '2026-12-10', subject: 'Physics', total: 10, correct: 3 }, { date: '2026-12-09', subject: 'Chemistry', total: 10, correct: 8 }];
  const r = weeklyReport({ tasks, attempts, readDays: ['2026-12-11', '2026-12-05'] }, '2026-12-11');
  assert.equal(r.thisWeek.tasksDone, 1); assert.equal(r.lastWeek.tasksDone, 1);
  assert.equal(r.thisWeek.focusMinutes, 30); assert.equal(r.thisWeek.percent, 55);
  assert.equal(r.weakest.subject, 'Physics'); assert.equal(r.strongest.subject, 'Chemistry');
  assert.equal(r.thisWeek.storyDays, 2);
});


import { PACKS, teacherStatus, addCredits, spendCredit, validateTeacherPost, teacherPostRow } from '../src/teacher.js';
test('teacher packs: credits last 30 days, are spent one by one, and the pack payment is checked', () => {
  const now = new Date('2026-12-13T10:00:00Z');
  assert.deepEqual(teacherStatus(null, now), { credits: 0, until: null });
  let t = addCredits({}, 'p3', now);
  assert.equal(t.credits, 3);
  assert.equal(teacherStatus({ teacher: t }, now).credits, 3);
  t = addCredits({ teacher: t }, 'p1', now); // a second pack adds to what is left
  assert.equal(t.credits, 4);
  t = spendCredit({ teacher: t }, now);
  assert.equal(t.credits, 3);
  assert.equal(teacherStatus({ teacher: t }, new Date('2027-02-01T00:00:00Z')).credits, 0); // expired
  assert.equal(addCredits({}, 'nope', now), null);
  assert.equal(spendCredit({}, now), null);
  const v = validateTeacherPost({ subject: 'Chemistry', title: 'T', description: 'D', teacherName: 'N', contactLink: 'ftp://x' });
  assert.equal(v.errors.length, 1);
  const row = teacherPostRow(validateTeacherPost({ subject: 'Physics', title: 'T', description: 'D', teacherName: 'N' }).value, 'u1', now);
  assert.equal(row.startsAt, '2026-12-13');
  assert.equal(row.endsAt, '2026-12-15'); // shown for 3 days
  const cfg = { merchantId: '1230000', secret: 'sec' };
  const f = checkoutFields({ ...cfg, uid: 'abc', name: 'Ann', email: 'a@b.lk', publicUrl: 'https://x.lk', now, pack: 'p3' });
  assert.equal(f.amount, '2000.00');
  assert.equal(f.recurrence, undefined);
  const md = (s) => crypto.createHash('md5').update(s).digest('hex').toUpperCase();
  const p = { merchant_id: cfg.merchantId, order_id: f.order_id, payment_id: 'pp1', payhere_amount: '2000.00', payhere_currency: 'LKR', status_code: '2' };
  p.md5sig = md(`${p.merchant_id}${p.order_id}${p.payhere_amount}${p.payhere_currency}${p.status_code}${md(cfg.secret)}`);
  assert.deepEqual(verifyNotify(p, cfg), { ok: true, uid: 'abc', paymentId: 'pp1', packId: 'p3' });
  const cheap = { ...p, payhere_amount: '500.00' };
  cheap.md5sig = md(`${cheap.merchant_id}${cheap.order_id}${cheap.payhere_amount}${cheap.payhere_currency}${cheap.status_code}${md(cfg.secret)}`);
  assert.equal(verifyNotify(cheap, cfg).reason, 'amount'); // paying the small price for a big pack is refused
});

import { buildTimetable, toMinutes } from '../src/timetable.js';
test('timetable: timed tasks keep their start, loose ones fill the first free gap, overlaps are flagged', () => {
  const tasks = [
    { id: 'a', title: 'Physics paper', minutes: 60, status: 'pending', category: 'study', start: '08:00' },
    { id: 'b', title: 'Read', minutes: 30, status: 'pending', category: 'study' },
    { id: 'c', title: 'Gym', minutes: 45, status: 'pending', category: 'health', start: '08:30' },
  ];
  const t = buildTimetable(tasks, { nowMin: null });
  const by = Object.fromEntries(t.items.map((i) => [i.id, i]));
  assert.equal(by.a.start, '08:00');
  assert.equal(by.a.end, '09:00');
  assert.equal(by.a.overlap, true);
  assert.equal(by.c.overlap, true);
  assert.equal(by.b.start, '06:00'); // first free gap of the day
  assert.equal(by.b.timed, false);
  assert.equal(t.totalMinutes, 135);
  assert.equal(toMinutes('25:00'), null);
});
test('timetable: pending loose tasks never start in the past; a full day leaves them unplaced', () => {
  const now = 14 * 60 + 2; // 14:02 -> 14:05
  const t = buildTimetable([{ id: 'x', title: 'Study', minutes: 30, status: 'pending', category: 'study' }], { nowMin: now });
  assert.equal(t.items[0].start, '14:05');
  const full = buildTimetable([
    { id: 'big', title: 'All day', minutes: 700, status: 'pending', category: 'study', start: '06:00' },
    { id: 'no', title: 'No room', minutes: 600, status: 'pending', category: 'study' },
  ], { nowMin: null });
  assert.equal(full.unplaced.length, 1);
  assert.equal(full.unplaced[0].id, 'no');
});

import { fallbackWishes, generateEvents, layoutWeek, validateWeekPlan, cleanWishItems } from '../src/weekplan.js';
const basePlan = () => validateWeekPlan({
  wake: { all: '06:00', byDay: {} }, sleep: { all: '22:30', byDay: { sun: '22:00', mon: '00:00' } },
  events: [{ day: 'mon', title: 'Chemistry', start: '10:00', end: '11:30' }],
}).value;
test('week plan: validation keeps times, rejects bad ones and impossible sleep', () => {
  const ok = validateWeekPlan({ wake: { all: '06:00' }, sleep: { all: '22:30' }, events: [{ day: 'mon', title: ' Chemistry ', start: '10:00', end: '11:30' }] });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.events[0].title, 'Chemistry');
  assert.ok(validateWeekPlan({ wake: { all: '25:00' }, sleep: { all: '22:30' } }).errors.length);
  assert.ok(validateWeekPlan({ wake: { all: '06:00' }, sleep: { all: '22:30' }, events: [{ day: 'xyz', title: 'a', start: '10:00', end: '11:00' }] }).errors.length);
  assert.ok(validateWeekPlan({ wake: { all: '06:00' }, sleep: { all: '22:30' }, events: [{ day: 'mon', title: 'Backwards', start: '11:00', end: '10:00' }] }).errors.length);
  assert.ok(validateWeekPlan({ wake: { all: '06:00' }, sleep: { all: '08:00' } }).errors.length); // a bedtime of 08:00 counts as after midnight, so waking at 06:00 is impossible
  assert.deepEqual(validateWeekPlan({ wake: { all: '06:00' }, sleep: { all: '03:00' } }).errors, []); // 3 hours is allowed (only a warning)
});
test('week plan: sleep wraps over midnight and clashes are flagged', () => {
  const plan = basePlan();
  const lay = layoutWeek(plan);
  // Monday bedtime is 00:00 (after midnight) so Monday evening is free and Tuesday morning has the sleep.
  assert.equal(lay.days.mon.filter((b) => b.kind === 'sleep').length, 1); // Sunday 22:00 -> Monday 06:00
  assert.equal(lay.days.mon.find((b) => b.kind === 'sleep').end, '06:00');
  assert.equal(lay.days.tue.find((b) => b.kind === 'sleep').start, '00:00');
  const clash = validateWeekPlan({ wake: { all: '06:00' }, sleep: { all: '22:30' }, events: [{ day: 'tue', title: 'A', start: '09:00', end: '10:00' }, { day: 'tue', title: 'B', start: '09:30', end: '10:30' }, { day: 'wed', title: 'Night class', start: '22:00', end: '23:00' }] }).value;
  const l2 = layoutWeek(clash);
  assert.equal(l2.days.tue.filter((b) => b.clash).length, 2);
  assert.equal(l2.days.wed.find((b) => b.title === 'Night class').clash, true); // overlaps sleep from 22:30
});
test('week plan: generated sessions avoid events, sleep and each other, and spread over days', () => {
  const plan = basePlan();
  const { events, unplaced } = generateEvents([{ title: 'Physics', sessionsPerWeek: 3, minutes: 90 }, { title: 'Maths', sessionsPerWeek: 2, minutes: 60 }], plan);
  assert.equal(events.length, 5);
  assert.deepEqual(unplaced, []);
  assert.equal(new Set(events.filter((e) => e.title === 'Physics').map((e) => e.day)).size, 3);
  const all = validateWeekPlan({ ...plan, events: [...plan.events, ...events] });
  assert.deepEqual(all.errors, []);
  assert.equal(layoutWeek(all.value).warnings.filter((w) => /overlaps/.test(w.message)).length, 0);
});
test('week plan: too much for the week is reported, not squeezed in; wishes fall back to a plain split', () => {
  const plan = basePlan();
  const { events, unplaced } = generateEvents([{ title: 'Everything', sessionsPerWeek: 7, minutes: 240 }, { title: 'More', sessionsPerWeek: 7, minutes: 240 }], plan);
  assert.ok(unplaced.length > 0);
  assert.ok(events.every((e) => e.start >= '06:30' && e.end <= '23:30'));
  assert.deepEqual(fallbackWishes('Physics, Chemistry and gym\nread').map((x) => x.title), ['Physics', 'Chemistry', 'gym', 'read']);
  assert.deepEqual(cleanWishItems([{ title: 'A', sessionsPerWeek: 99, minutes: 1 }, { title: '' }])[0], { title: 'A', sessionsPerWeek: 7, minutes: 15 });
});
