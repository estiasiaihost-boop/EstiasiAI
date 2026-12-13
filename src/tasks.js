// Daily tasks: validation, category guess (keyword fallback) and the "effective status" rule.
import { TASK_CATEGORIES, TASK_LIMITS, TASK_STATUSES } from './constants.js';
import { clean, daysBetween, err } from './validate.js';
import { isHHMM } from './timetable.js';

const KEYWORDS = [
  ['study', /\b(study|read|reading|revis\w*|homework|exam|lesson|learn\w*|course|past ?papers?|assignment|class|lecture|tuition|practice)\b/i],
  ['work', /\b(work|meeting|e-?mail|client|project|report|code|coding|deploy\w*|invoice|office|presentation|proposal|customer)\b/i],
  ['health', /\b(gym|run|running|walk|exercise|workout|yoga|doctor|meditat\w*|stretch\w*|diet|water|swim\w*|sleep)\b/i],
  ['family', /\b(family|mom|mum|dad|mother|father|kids?|children|parents?|wife|husband|brother|sister|grand\w+)\b/i],
  ['home', /\b(clean\w*|laundry|cook\w*|groceries|shopping|dishes|repair\w*|garden\w*|tidy)\b/i],
  ['money', /\b(budget|pay|bills?|bank|tax\w*|save|saving|invest\w*|rent|loan)\b/i],
  ['social', /\b(friends?|party|visit|birthday|hang ?out|call)\b/i],
  ['creative', /\b(write|writing|draw\w*|paint\w*|design\w*|music|guitar|piano|video|edit\w*|photo\w*|blog)\b/i],
];

export function keywordCategory(title) {
  const hit = KEYWORDS.find(([, re]) => re.test(title));
  return hit ? hit[0] : 'other';
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'about', 'want', 'become', 'have', 'get', 'my', 'to', 'a', 'in', 'of']);
const words = (s) => String(s || '').toLowerCase().match(/[a-z0-9]{4,}/g)?.filter((w) => !STOP.has(w)) || [];

/** Fallback guess when the AI is unavailable: the task and the goal share a meaningful word. */
export function overlapsGoal(title, goal) {
  const g = new Set(words(goal));
  return words(title).some((w) => g.has(w));
}

/**
 * AI first, then the keyword rules. Returns { category, onGoal }.
 * category can never leave TASK_CATEGORIES. onGoal is null when the person has no goal saved.
 */
export async function categorizeTask(ai, title, goal, log = () => {}) {
  const goalText = typeof goal === 'string' ? goal.trim().slice(0, 300) : '';
  if (ai?.categorize) {
    try {
      const c = await ai.categorize({ title, goal: goalText });
      if (TASK_CATEGORIES.includes(c?.category)) return { category: c.category, onGoal: goalText ? c.onGoal === true : null };
    } catch (e) {
      log(`categorize fell back: ${e?.code || e?.name}`);
    }
  }
  return { category: keywordCategory(title), onGoal: goalText ? overlapsGoal(title, goalText) : null };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isIsoDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** The client says what "today" is (its own timezone). Trust it only within 2 days of the server's UTC date. */
export function resolveToday(clientToday, now) {
  const utc = now.toISOString().slice(0, 10);
  if (isIsoDate(clientToday) && Math.abs(daysBetween(utc, clientToday)) <= 2) return clientToday;
  return utc;
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** partial = true for PATCH (only the given fields are checked). */
export function validateTaskInput(body, { today, partial = false }) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const value = {};

  if (!partial || 'title' in b) {
    const title = clean(b.title, TASK_LIMITS.titleMax);
    if (!title) errors.push(err('title', 'Please write the task.'));
    else value.title = title;
  }
  if (!partial || 'date' in b) {
    if (!isIsoDate(b.date)) errors.push(err('date', 'Please choose a valid date.'));
    else if (Math.abs(daysBetween(today, b.date)) > 365) errors.push(err('date', 'That date is too far away.'));
    else value.date = b.date;
  }
  if (!partial || 'minutes' in b) {
    const m = b.minutes;
    if (!Number.isInteger(m) || m < TASK_LIMITS.minMinutes || m > TASK_LIMITS.maxMinutes) {
      errors.push(err('minutes', `Time must be a whole number of minutes, ${TASK_LIMITS.minMinutes} to ${TASK_LIMITS.maxMinutes}.`));
    } else value.minutes = m;
  }
  if ('start' in b && b.start !== undefined) {
    if (b.start === '' || b.start === null) value.start = null; // clears the time
    else if (!isHHMM(b.start)) errors.push(err('start', 'Start time must look like 18:30.'));
    else value.start = b.start;
  }
  if ('category' in b && b.category !== undefined && b.category !== '') {
    if (!TASK_CATEGORIES.includes(b.category)) errors.push(err('category', 'Unknown category.'));
    else value.category = b.category;
  }
  if ('onGoal' in b && b.onGoal !== undefined) {
    if (typeof b.onGoal !== 'boolean') errors.push(err('onGoal', 'onGoal must be true or false.'));
    else value.onGoal = b.onGoal;
  }
  if ('status' in b) {
    if (!TASK_STATUSES.includes(b.status)) errors.push(err('status', 'Unknown status.'));
    else value.status = b.status;
  }
  if (partial && !errors.length && !Object.keys(value).length) errors.push(err('body', 'Nothing to change.'));
  return { errors, value };
}

/** A task still "pending" after its day has passed counts as missed. Stored data is never changed. */
export function effectiveStatus(task, today) {
  if (task.status === 'pending' && task.date < today) return 'missed';
  return task.status;
}
