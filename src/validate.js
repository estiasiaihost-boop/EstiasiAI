// Code-side validation. The AI is never trusted to validate anything.
import { AGE_GROUPS, DAYS, FOCUS_TIMES, LIMITS, SITUATIONS } from './constants.js';

export const err = (field, message) => ({ field, message });

export function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** "HH:MM" -> minutes since midnight, or null. "24:00" only when allow24 (end of day). */
export function parseTime(s, { allow24 = false } = {}) {
  if (typeof s !== 'string') return null;
  if (allow24 && s === '24:00') return 1440;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function toHHMM(min) {
  if (min === 1440) return '24:00';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function validTimezone(tz) {
  if (typeof tz !== 'string' || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

export function validateProfile(p) {
  const errors = [];
  const src = p && typeof p === 'object' ? p : {};
  const name = clean(src.name, LIMITS.nameMax);
  const country = clean(src.country, LIMITS.countryMax);
  if (name.length < 1) errors.push(err('profile.name', 'Please enter your name.'));
  if (country.length < 2) errors.push(err('profile.country', 'Please enter your country.'));
  if (!AGE_GROUPS.includes(src.ageGroup)) errors.push(err('profile.ageGroup', 'Please choose your age group.'));
  if (!SITUATIONS.includes(src.situation)) errors.push(err('profile.situation', 'Please choose what best describes you.'));
  return { errors, value: { name, country, ageGroup: src.ageGroup, situation: src.situation } };
}

export function validateGoalText(text) {
  const goal = clean(text, LIMITS.goalMax);
  const errors = goal.length < 3 ? [err('goal', 'Describe your goal in a few words.')] : [];
  return { errors, value: goal };
}

function validateHours(v, field, label, errors) {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !Number.isFinite(n) || n < 0 || n > LIMITS.maxHoursPerDay) {
    errors.push(err(field, `${label} must be a number between 0 and ${LIMITS.maxHoursPerDay} hours per day.`));
    return null;
  }
  return Math.round(n * 4) / 4;
}

function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

/**
 * Validates the "life" part of the quiz: sleep, fixed commitments, family/rest, essentials,
 * focus time, rest day, weekly hours, deadline. ctx = { ageGroup, today: 'YYYY-MM-DD' }.
 */
export function validateLife(life, ctx) {
  const errors = [];
  const warnings = [];
  const l = life && typeof life === 'object' ? life : {};

  // ---- sleep (overnight-safe; protects more sleep when times do not land on 15-minute marks)
  let sleep = null;
  const bedMin = parseTime(l.sleep?.bed);
  const wakeMin = parseTime(l.sleep?.wake);
  if (bedMin === null || wakeMin === null) {
    errors.push(err('sleep', 'Enter your usual bedtime and wake-up time (HH:MM).'));
  } else {
    let bedSlot = Math.floor(bedMin / 15);
    const wakeSlot = Math.ceil(wakeMin / 15) % 96;
    let slots = (((wakeSlot - bedSlot) % 96) + 96) % 96;
    if (slots === 0) {
      errors.push(err('sleep', 'Bedtime and wake-up time cannot be the same.'));
    } else {
      let adjusted = false;
      const floorSlots = LIMITS.minSleepHoursUnder18 * 4;
      if (ctx.ageGroup === 'under18' && slots < floorSlots) {
        bedSlot = (((wakeSlot - floorSlots) % 96) + 96) % 96;
        slots = floorSlots;
        adjusted = true;
        warnings.push(
          `Sleep is protected: for under-18s we plan at least ${LIMITS.minSleepHoursUnder18} hours, so bedtime was moved to ${toHHMM(bedSlot * 15)}.`,
        );
      } else if (slots < LIMITS.sleepWarnHours * 4) {
        warnings.push(
          `You sleep under ${LIMITS.sleepWarnHours} hours. We will never take time from your sleep, but this is worth a look.`,
        );
      }
      sleep = {
        bed: toHHMM(bedSlot * 15),
        wake: toHHMM(wakeSlot * 15),
        bedSlot,
        wakeSlot,
        hours: slots / 4,
        adjusted,
      };
    }
  }

  // ---- fixed commitments (work, school, classes, travel)
  const fixedIn = Array.isArray(l.fixedBlocks) ? l.fixedBlocks : [];
  const fixedBlocks = [];
  if (fixedIn.length > LIMITS.maxFixedBlocks) {
    errors.push(err('fixedBlocks', `Please keep it to ${LIMITS.maxFixedBlocks} fixed commitments or fewer.`));
  } else {
    fixedIn.forEach((b, i) => {
      const label = clean(b?.label, 40) || `Commitment ${i + 1}`;
      const days = [...new Set((Array.isArray(b?.days) ? b.days : []).filter((d) => DAYS.includes(d)))];
      const s = parseTime(b?.start);
      const e = parseTime(b?.end, { allow24: true });
      if (!days.length || s === null || e === null || e <= s) {
        errors.push(err(`fixedBlocks.${i}`, `"${label}": pick at least one day, and a start time before the end time.`));
        return;
      }
      fixedBlocks.push({
        label,
        days,
        start: toHHMM(s),
        end: toHHMM(e),
        startSlot: Math.floor(s / 15),
        endSlot: Math.ceil(e / 15),
      });
    });
    for (let i = 0; i < fixedBlocks.length; i += 1) {
      for (let j = i + 1; j < fixedBlocks.length; j += 1) {
        const a = fixedBlocks[i];
        const b = fixedBlocks[j];
        const shareDay = a.days.some((d) => b.days.includes(d));
        if (shareDay && a.startSlot < b.endSlot && b.startSlot < a.endSlot) {
          errors.push(err('fixedBlocks', `"${a.label}" and "${b.label}" overlap. Please fix one of them.`));
        }
      }
    }
  }

  // ---- hours per day
  const familyRestHours = validateHours(l.familyRestHours, 'familyRestHours', 'Family and rest time', errors);
  const essentialsHours = validateHours(
    l.essentialsHours === undefined || l.essentialsHours === '' ? LIMITS.defaultEssentialsHours : l.essentialsHours,
    'essentialsHours',
    'Meals, bathing and travel time',
    errors,
  );

  // ---- preferences
  if (!FOCUS_TIMES.includes(l.focusTime)) errors.push(err('focusTime', 'Choose when you focus best.'));
  if (!DAYS.includes(l.restDay)) errors.push(err('restDay', 'Choose your weekly rest day.'));

  const weekly = Number(l.weeklyHoursWanted);
  if (l.weeklyHoursWanted === '' || !Number.isFinite(weekly) || weekly <= 0 || weekly > 168) {
    errors.push(err('weeklyHoursWanted', 'Weekly hours must be more than 0 and no more than 168.'));
  }

  let deadline = null;
  if (l.deadline) {
    if (!validDate(l.deadline)) {
      errors.push(err('deadline', 'Enter the deadline as a valid date.'));
    } else if (daysBetween(ctx.today, l.deadline) < 0) {
      errors.push(err('deadline', 'That deadline is in the past. Pick a date from today onward.'));
    } else if (daysBetween(ctx.today, l.deadline) > 3650) {
      errors.push(err('deadline', 'Please pick a deadline within the next 10 years.'));
    } else {
      deadline = l.deadline;
    }
  }

  return {
    errors,
    warnings,
    value: {
      sleep,
      fixedBlocks,
      familyRestHours,
      essentialsHours,
      focusTime: l.focusTime,
      restDay: l.restDay,
      weeklyHoursWanted: Number.isFinite(weekly) ? Math.round(weekly * 4) / 4 : null,
      deadline,
    },
  };
}

export function validateSkillRatings(list) {
  const errors = [];
  const out = [];
  const src = Array.isArray(list) ? list.slice(0, LIMITS.maxSkills) : [];
  src.forEach((s, i) => {
    const name = clean(s?.name, 50);
    const rating = Number(s?.rating);
    if (!name) return;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      errors.push(err(`skills.${i}`, `Rate "${name}" from 1 to 5.`));
      return;
    }
    out.push({ name, rating });
  });
  return { errors, value: out };
}
