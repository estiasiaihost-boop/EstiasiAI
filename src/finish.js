// Turns the finished quiz into the Goal Profile (the quiz's final output). Pure code, no AI.
import { buildWeek, realityCheck, summarizeWeek } from './calendar.js';
import { CLARITY, DOMAINS, EFFORT_TYPES, GOAL_TYPES, LIMITS } from './constants.js';
import { safetyNotices, skillStatus } from './flow.js';
import { sanitizeClassification } from './sanitize.js';
import {
  clean,
  daysBetween,
  err,
  validTimezone,
  validateGoalText,
  validateLife,
  validateProfile,
  validateSkillRatings,
} from './validate.js';

export function buildGoalProfile(body, now = new Date()) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const warnings = [];

  const timezone = validTimezone(b.timezone) || 'UTC';
  const today = now.toLocaleDateString('en-CA', { timeZone: timezone });

  const profile = validateProfile(b.profile);
  errors.push(...profile.errors);

  const goal = validateGoalText(b.goal);
  errors.push(...goal.errors);

  // The user must have confirmed what kind of goal this is.
  const c = b.classification && typeof b.classification === 'object' ? b.classification : {};
  const valid =
    DOMAINS.includes(c.domain) && GOAL_TYPES.includes(c.goalType) &&
    CLARITY.includes(c.clarity) && EFFORT_TYPES.includes(c.effortType);
  if (!valid) errors.push(err('classification', 'The goal type is missing. Please go back and confirm it.'));
  if (b.classificationConfirmed !== true) {
    errors.push(err('classification', 'Please confirm what kind of goal this is.'));
  }
  const classification = sanitizeClassification({ ...c, alternatives: [], clarifyingQuestion: '', summary: '' });

  const details = (Array.isArray(b.details) ? b.details : [])
    .slice(0, LIMITS.maxAiFollowups)
    .map((d) => ({ question: clean(d?.question, 200), answer: clean(d?.answer, LIMITS.answerMax) }))
    .filter((d) => d.question);

  const skills = validateSkillRatings(b.skills);
  errors.push(...skills.errors);

  const life = validateLife(b.life, { ageGroup: profile.value.ageGroup, today });
  errors.push(...life.errors);
  warnings.push(...life.warnings);

  if (errors.length) return { ok: false, errors };

  const week = buildWeek(life.value);
  if (week.conflicts.length) {
    for (const c2 of week.conflicts) {
      errors.push(err('fixedBlocks', `"${c2.label}" on ${c2.day} overlaps your sleep. Change the commitment or your sleep times.`));
    }
    return { ok: false, errors };
  }
  for (const s of week.shortfalls) {
    warnings.push(
      `${s.layer === 'family_rest' ? 'Family and rest' : 'Meals, bathing and travel'} time is short by ${s.missingHours} h on ${s.day}: that day is too full.`,
    );
  }

  const availability = summarizeWeek(week.grid, life.value.focusTime);
  const check = realityCheck(life.value.weeklyHoursWanted, availability.usableHoursPerWeek);
  const daysToDeadline = life.value.deadline ? daysBetween(today, life.value.deadline) : null;

  const goalProfile = {
    version: 1,
    createdAt: now.toISOString(),
    timezone,
    profile: profile.value,
    goal: {
      text: goal.value,
      confirmedByUser: true,
      classification: {
        domain: classification.domain,
        goalType: classification.goalType,
        clarity: classification.clarity,
        effortType: classification.effortType,
        risk: classification.risk,
        confidence: classification.confidence,
      },
      deadline: life.value.deadline,
      daysToDeadline,
      weeksToDeadline: daysToDeadline === null ? null : Math.ceil(daysToDeadline / 7),
    },
    details,
    basics: skills.value.map((s) => ({ skill: s.name, rating: s.rating, ...skillStatus(s.rating) })),
    life: {
      sleep: {
        bed: life.value.sleep.bed,
        wake: life.value.sleep.wake,
        hours: life.value.sleep.hours,
        adjustedForUnder18: life.value.sleep.adjusted,
      },
      fixedBlocks: life.value.fixedBlocks.map(({ label, days, start, end }) => ({ label, days, start, end })),
      familyRestHoursPerDay: life.value.familyRestHours,
      essentialsHoursPerDay: life.value.essentialsHours,
      focusTime: life.value.focusTime,
      restDay: life.value.restDay,
    },
    availability: {
      weeklyHoursWanted: life.value.weeklyHoursWanted,
      ...availability,
      realityCheck: check,
    },
    safety: {
      notices: safetyNotices({ ageGroup: profile.value.ageGroup, classification }),
      sensitiveGoal: classification.risk === 'sensitive',
    },
    warnings,
  };

  return { ok: true, goalProfile };
}
