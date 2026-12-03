import assert from 'node:assert/strict';
import { test } from 'node:test';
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
