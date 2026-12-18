// The weekly timetable: wake-up and sleep times (one for all days, or different on some days) plus
// events on each day (school, classes, study sessions). "Make" = the student types everything.
// "Generate" = the student says what they want to do this week; the AI only reads that text into a list
// (activity, sessions per week, minutes) and CODE places the sessions into the free time. No AI timing.
import { DAYS } from './constants.js';
import { isHHMM, toMinutes } from './timetable.js';
import { clean, err, toHHMM } from './validate.js';

export const WEEK_LIMITS = { titleMax: 60, eventsPerDay: 12, eventsTotal: 120, wishesMax: 800, wishItemsMax: 12, minEvent: 5 };
export const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const NOON = 720;
const DAY = 1440;
const SHORT_SLEEP = 360; // under 6 hours gets a warning (never blocked)

const toMin = (s) => (s === '24:00' ? DAY : toMinutes(s));
const okTime = (s) => isHHMM(s) || s === '24:00';

function dayTimes(x, field, errors) {
  if (!x || !isHHMM(x.all)) { errors.push(err(field, field === 'wake' ? 'Please choose your wake-up time.' : 'Please choose your sleep time.')); return null; }
  const byDay = {};
  if (x.byDay && typeof x.byDay === 'object') {
    for (const [d, v] of Object.entries(x.byDay)) {
      if (!DAYS.includes(d) || v === '' || v === null || v === undefined) continue;
      if (!isHHMM(v)) errors.push(err(field, `The time for ${DAY_NAMES[d]} is not valid.`));
      else if (v !== x.all) byDay[d] = v;
    }
  }
  return { all: x.all, byDay };
}

const wakeOf = (plan, i) => toMinutes(plan.wake.byDay[DAYS[i]] || plan.wake.all);
const bedOf = (plan, i) => toMinutes(plan.sleep.byDay[DAYS[i]] || plan.sleep.all);

/** Minutes slept on the night that starts on day i (ends on the next morning). */
export function nightMinutes(plan, i) {
  const b = bedOf(plan, i);
  const w = wakeOf(plan, (i + 1) % 7);
  return b >= NOON ? DAY - b + w : w - b; // a bedtime before noon means "after midnight"
}

/** Returns { errors, value }. value = { wake, sleep, events, wishes } with every field checked. */
export function validateWeekPlan(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const wake = dayTimes(b.wake, 'wake', errors);
  const sleep = dayTimes(b.sleep, 'sleep', errors);
  const events = [];
  const rows = Array.isArray(b.events) ? b.events : [];
  if (rows.length > WEEK_LIMITS.eventsTotal) errors.push(err('events', `You can have up to ${WEEK_LIMITS.eventsTotal} events in a week.`));
  const perDay = {};
  rows.slice(0, WEEK_LIMITS.eventsTotal).forEach((e, i) => {
    const f = `events.${i}`;
    const title = clean(e?.title, WEEK_LIMITS.titleMax);
    if (!e || !DAYS.includes(e.day)) return errors.push(err(f, 'Choose a day for every event.'));
    if (!title) return errors.push(err(f, `Write a name for the ${DAY_NAMES[e.day]} event.`));
    if (!isHHMM(e.start) || !okTime(e.end)) return errors.push(err(f, `"${title}" needs a start and an end time.`));
    if (toMin(e.end) - toMin(e.start) < WEEK_LIMITS.minEvent) return errors.push(err(f, `"${title}" must end after it starts.`));
    perDay[e.day] = (perDay[e.day] || 0) + 1;
    if (perDay[e.day] > WEEK_LIMITS.eventsPerDay) return errors.push(err(f, `You can have up to ${WEEK_LIMITS.eventsPerDay} events on ${DAY_NAMES[e.day]}.`));
    events.push({ day: e.day, title, start: e.start, end: e.end, source: e.source === 'auto' ? 'auto' : 'me' });
  });
  const wishes = clean(b.wishes, WEEK_LIMITS.wishesMax) || '';
  const value = { wake, sleep, events, wishes };
  if (!errors.length) {
    for (let i = 0; i < 7; i += 1) {
      if (nightMinutes(value, i) <= 0) { errors.push(err('sleep', `On ${DAY_NAMES[DAYS[i]]} night the wake-up time is not after the sleep time. Check both.`)); break; }
    }
  }
  return { errors, value };
}

const block = (kind, s, e, extra = {}) => ({ kind, startMin: s, endMin: e, start: toHHMM(s), end: toHHMM(e), ...extra });

/** The week as blocks per day (sleep + events), with clashes flagged. Pure: same plan, same picture. */
export function layoutWeek(plan) {
  const days = {};
  const warnings = [];
  DAYS.forEach((d, i) => {
    const blocks = [];
    const w = wakeOf(plan, i);
    const prevBed = bedOf(plan, (i + 6) % 7);
    const mStart = prevBed >= NOON ? 0 : prevBed;
    if (w > mStart) blocks.push(block('sleep', mStart, w, { title: 'Sleep' }));
    const bed = bedOf(plan, i);
    if (bed >= NOON) blocks.push(block('sleep', bed, DAY, { title: 'Sleep' }));
    plan.events.forEach((e, idx) => {
      if (e.day === d) blocks.push(block('event', toMin(e.start), toMin(e.end), { id: `e${idx}`, title: e.title, source: e.source, clash: false }));
    });
    blocks.sort((a, b2) => a.startMin - b2.startMin || a.endMin - b2.endMin);
    const ev = blocks.filter((x) => x.kind === 'event');
    for (const x of ev) {
      x.clash = blocks.some((y) => y !== x && x.startMin < y.endMin && y.startMin < x.endMin);
      if (x.clash) warnings.push({ day: d, message: `${x.title} on ${DAY_NAMES[d]} overlaps something else.` });
    }
    days[d] = blocks;
    const slept = nightMinutes(plan, i);
    if (slept > 0 && slept < SHORT_SLEEP) warnings.push({ day: d, message: `You sleep only ${Math.floor(slept / 60)}h ${slept % 60}m on ${DAY_NAMES[d]} night.` });
  });
  return { days, warnings };
}

// ---------------------------------------------------------------- reading the wishes
const SPLIT = /[\n,;&]+|\s+and\s+|\s+සහ\s+/i;

/** Fallback when the AI is off or fails: every line / comma part becomes one activity, 3 sessions of 60 minutes. */
export function fallbackWishes(text) {
  return String(text || '').split(SPLIT).map((s) => clean(s, WEEK_LIMITS.titleMax)).filter((s) => s && s.length >= 2)
    .slice(0, WEEK_LIMITS.wishItemsMax).map((title) => ({ title, sessionsPerWeek: 3, minutes: 60 }));
}

/** Keeps whatever the AI returned inside safe limits. */
export function cleanWishItems(items) {
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const title = clean(it?.title, WEEK_LIMITS.titleMax);
    if (!title) continue;
    const s = Math.round(Number(it.sessionsPerWeek));
    const m = Math.round(Number(it.minutes) / 5) * 5;
    out.push({ title, sessionsPerWeek: Number.isFinite(s) ? Math.min(7, Math.max(1, s)) : 3, minutes: Number.isFinite(m) ? Math.min(240, Math.max(15, m)) : 60 });
    if (out.length >= WEEK_LIMITS.wishItemsMax) break;
  }
  return out;
}

// ---------------------------------------------------------------- placing the sessions
export function freeWindows(busy, lo, hi) {
  const sorted = busy.map(([s, e]) => [Math.max(lo, s), Math.min(hi, e)]).filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const out = [];
  let at = lo;
  for (const [s, e] of sorted) {
    if (s > at) out.push([at, s]);
    at = Math.max(at, e);
  }
  if (at < hi) out.push([at, hi]);
  return out;
}

/**
 * items: [{ title, sessionsPerWeek, minutes }]. plan: a validated plan (its events are kept as they are).
 * Returns { events, unplaced }. New events have source "auto". Each activity is spread over different days,
 * sessions go to the day with the least generated study time, and a day never gets more than the cap.
 */
export function generateEvents(items, plan) {
  const cap = (i) => (i >= 5 ? 420 : 300);
  const days = DAYS.map((d, i) => {
    const wake = wakeOf(plan, i);
    const bed = bedOf(plan, i);
    const lo = wake + 30;
    const hi = Math.min(bed >= NOON ? bed - 30 : DAY - 30, DAY - 30);
    const busy = plan.events.filter((e) => e.day === d).map((e) => [toMin(e.start) - 10, toMin(e.end) + 10]);
    return { d, lo, hi, busy, used: 0, titles: new Set() };
  });
  const sessions = [];
  const maxN = Math.max(0, ...items.map((x) => x.sessionsPerWeek));
  for (let k = 0; k < maxN; k += 1) for (const it of items) if (k < it.sessionsPerWeek) sessions.push(it);

  const events = [];
  const unplaced = [];
  for (const it of sessions) {
    const fits = (day, i) => day.used + it.minutes <= cap(i) && freeWindows(day.busy, day.lo, day.hi).some(([s, e]) => e - s >= it.minutes);
    let pool = days.map((day, i) => ({ day, i })).filter(({ day, i }) => !day.titles.has(it.title) && fits(day, i));
    if (!pool.length) pool = days.map((day, i) => ({ day, i })).filter(({ day, i }) => fits(day, i));
    if (!pool.length) { if (!unplaced.includes(it.title)) unplaced.push(it.title); continue; }
    pool.sort((a, b) => a.day.used - b.day.used || a.i - b.i);
    const { day } = pool[0];
    const [ws] = freeWindows(day.busy, day.lo, day.hi).find(([s, e]) => e - s >= it.minutes);
    const start = Math.ceil(ws / 5) * 5;
    const end = start + it.minutes;
    day.busy.push([start - 15, end + 15]);
    day.used += it.minutes;
    day.titles.add(it.title);
    events.push({ day: day.d, title: it.title, start: toHHMM(start), end: toHHMM(end), source: 'auto' });
  }
  return { events, unplaced };
}
