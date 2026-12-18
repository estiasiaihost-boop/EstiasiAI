// "Advance": missing tasks, past work (lessons the student missed) and the quick table (an exam is close).
// Everything here is CODE: it finds free time and places sessions. No AI.
import crypto from 'node:crypto';
import { addDaysIso, blocksFor, dayCodeOf } from './overrides.js';
import { freeWindows } from './weekplan.js';
import { clean, err, toHHMM } from './validate.js';

export const KINDS = { recording: 60, pastpaper: 150, tute: 60, other: 60 };
export const ADV_LIMITS = { pastWork: 30, titleMax: 60, minutes: [15, 600], quickItems: 8, maxDaysIntense: 7, maxDaysFit: 60 };
const tm = (s) => (s === '24:00' ? 1440 : Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)));
const ceil5 = (n) => Math.ceil(n / 5) * 5;
const diffDays = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
const isoOk = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** The usable part of a day: from 30 minutes after waking to 30 minutes before sleeping. */
export function dayRange(plan, iso, today, nowMin) {
  const code = dayCodeOf(iso);
  const wake = tm(plan.wake.byDay[code] || plan.wake.all);
  const bed = tm(plan.sleep.byDay[code] || plan.sleep.all);
  let lo = wake + 30;
  const hi = Math.min(bed >= 720 ? bed - 30 : 1410, 1410);
  if (iso === today) { if (nowMin === null || nowMin === undefined) return null; lo = Math.max(lo, ceil5(nowMin + 15)); }
  return hi - lo >= 15 ? { lo, hi } : null;
}

const withExtras = (state, extras, iso) => ({ ...state, extras: { ...(state.extras || {}), [iso]: [...(state.extras?.[iso] || []), ...(extras[iso] || [])] } });

/**
 * Places study pieces in free time. items: [{ title, minutes, ref }]. Starting at `from`, day by day, at most `dayCap` new
 * minutes a day, pieces of at most `chunk` minutes. A long item is cut into parts, "(1/3)". If it does not fit in a day
 * it continues on the next days. Returns { events: [{ date, title, start, end, source, ref }], unplaced: [titles] }.
 */
export function placeItems(plan, state, items, { from, today, nowMin = null, days = 14, dayCap = 120, chunk = 90, source = 'extra' }) {
  const placed = {}; const used = {}; const out = []; const unplaced = [];
  for (const it of items) {
    let left = it.minutes; const mine = [];
    for (let k = 0; k < days && left > 0; k += 1) {
      const iso = addDaysIso(from, k);
      const range = dayRange(plan, iso, today, nowMin);
      if (!range) continue;
      while (left > 0 && (used[iso] || 0) < dayCap) {
        const busy = blocksFor(plan, withExtras(state, placed, iso), iso).map((b) => [b.startMin - 10, b.endMin + 10]);
        const piece = Math.min(left, chunk, dayCap - (used[iso] || 0));
        const win = freeWindows(busy, range.lo, range.hi).find(([s, e]) => e - ceil5(s) >= Math.min(piece, 30));
        if (!win) break;
        const start = ceil5(win[0]);
        const size = Math.floor(Math.min(piece, win[1] - start) / 5) * 5;
        if (size < 15) break;
        const ev = { date: iso, title: it.title, start: toHHMM(start), end: toHHMM(start + size), source, ref: it.ref };
        (placed[iso] ||= []).push({ title: ev.title, start: ev.start, end: ev.end });
        used[iso] = (used[iso] || 0) + size; left -= size; mine.push(ev);
      }
    }
    if (left > 0) unplaced.push(it.title);
    mine.forEach((ev, i) => { if (mine.length > 1) ev.title = `${it.title} (${i + 1}/${mine.length})`.slice(0, 60); });
    out.push(...mine);
  }
  return { events: out, unplaced: [...new Set(unplaced)] };
}

/** Tasks of the last 13 days that were not ticked and were not handled yet. */
export function missingTasks(plan, state, doc, today) {
  const since = plan.updatedAt ? String(plan.updatedAt).slice(0, 10) : today;
  const out = [];
  for (let i = 1; i <= 13; i += 1) {
    const iso = addDaysIso(today, -i);
    if (iso < since) continue;
    const done = new Set(doc.planDone?.[iso] || []);
    for (const b of blocksFor(plan, state, iso)) {
      const key = `${dayCodeOf(iso)}|${b.start}|${b.title}`;
      if (done.has(key) || doc.planHandled?.[`${iso}|${key}`]) continue;
      out.push({ date: iso, key, title: b.title, start: b.start, end: b.end, minutes: b.endMin - b.startMin, source: b.source });
    }
  }
  return out;
}

export function validatePastWork(body, existing = []) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const kind = Object.hasOwn(KINDS, b.kind) ? b.kind : null;
  if (!kind) errors.push(err('kind', 'Choose recording, past paper, tute or other.'));
  const title = clean(b.title, ADV_LIMITS.titleMax).replace(/\|/g, '-');
  if (!title) errors.push(err('title', 'Write what you missed, for example "Organic chemistry lesson 3".'));
  const minutes = Math.round(Number(b.minutes ?? KINDS[kind] ?? 60) / 5) * 5;
  if (!(minutes >= ADV_LIMITS.minutes[0] && minutes <= ADV_LIMITS.minutes[1])) errors.push(err('minutes', 'Time needed: 15 to 600 minutes.'));
  if (existing.length >= ADV_LIMITS.pastWork) errors.push(err('title', `You can keep up to ${ADV_LIMITS.pastWork} items. Finish or remove some first.`));
  if (errors.length) return { errors, value: null };
  return { errors, value: { id: crypto.randomBytes(5).toString('hex'), kind, title, minutes, added: null } };
}

/** An item is done when every session placed for it is ticked. */
export function pastWorkStatus(item, extras, planDone) {
  const mine = [];
  for (const [iso, list] of Object.entries(extras || {})) for (const e of list) if (e.ref?.id === item.id) mine.push({ iso, e });
  if (!mine.length) return { status: 'open', sessions: 0, doneSessions: 0 };
  const doneSessions = mine.filter(({ iso, e }) => (planDone?.[iso] || []).includes(`${dayCodeOf(iso)}|${e.start}|${e.title}`)).length;
  return { status: doneSessions === mine.length ? 'done' : 'planned', sessions: mine.length, doneSessions };
}

/** Removes the sessions of one ref (an item or a quick table) from today on. */
export function dropExtras(extras, refId, fromIso) {
  const out = {};
  for (const [iso, list] of Object.entries(extras || {})) {
    const keep = iso < fromIso ? list : list.filter((e) => e.ref?.id !== refId);
    if (keep.length) out[iso] = keep;
  }
  return out;
}

// ------------------------------------------------------------------ the quick table
export function validateQuick(body, today) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  if (!isoOk(b.examDate)) errors.push(err('examDate', 'Choose the exam date.'));
  const daysLeft = isoOk(b.examDate) ? diffDays(today, b.examDate) : 0;
  if (isoOk(b.examDate) && daysLeft < 1) errors.push(err('examDate', 'The exam must be tomorrow or later.'));
  if (daysLeft > ADV_LIMITS.maxDaysFit) errors.push(err('examDate', `The quick table is for the next ${ADV_LIMITS.maxDaysFit} days. Use Book for longer plans.`));
  const raw = Array.isArray(b.items) ? b.items : String(b.items || '').split('\n');
  const items = [...new Set(raw.map((x) => clean(typeof x === 'string' ? x : x?.title, ADV_LIMITS.titleMax).replace(/\|/g, '-')).filter(Boolean))].slice(0, ADV_LIMITS.quickItems);
  if (!items.length) errors.push(err('items', 'Write what you want to study (one thing on each line).'));
  const mode = daysLeft > ADV_LIMITS.maxDaysIntense ? 'fit' : 'intense';
  let hoursPerDay = null;
  if (mode === 'intense') {
    hoursPerDay = Number(b.hoursPerDay);
    if (!(hoursPerDay >= 1 && hoursPerDay <= 12)) errors.push(err('hoursPerDay', 'How many hours can you study each day? 1 to 12.'));
  }
  return { errors, value: errors.length ? null : { examDate: b.examDate, daysLeft, mode, items, hoursPerDay } };
}

/**
 * Up to 7 days left ("intense"): each day is filled with study blocks (75 minutes, 15 minutes rest) up to the hours the
 * student gave, subjects taking turns. What is left of the day may take regular activities: they come back as `suggestions`
 * and the student adds or skips each one. More than 7 days left ("fit"): the normal timetable stays, study sessions go into
 * the free time (at most 3 hours on a school day, 5 on the weekend), subjects taking turns.
 */
export function quickPlan({ plan, state, today, nowMin, quick }) {
  const days = []; let turn = 0;
  for (let k = 0; k < quick.daysLeft; k += 1) {
    const iso = addDaysIso(today, k);
    const range = dayRange(plan, iso, today, nowMin);
    if (!range) { days.push({ date: iso, blocks: [], suggestions: [] }); continue; }
    const blocks = [];
    if (quick.mode === 'intense') {
      const budget = quick.hoursPerDay * 60; let at = ceil5(range.lo); let used = 0;
      while (used + 30 <= budget && at + 30 <= range.hi) {
        const size = Math.min(75, budget - used, range.hi - at);
        if (size < 30) break;
        blocks.push({ title: quick.items[turn % quick.items.length], start: toHHMM(at), end: toHHMM(at + size) });
        turn += 1; used += size; at += size + 15;
      }
      const taken = blocks.map((b) => [tm(b.start), tm(b.end)]);
      const code = dayCodeOf(iso);
      const suggestions = (plan.events || []).filter((e) => e.day === code && e.source !== 'auto' && tm(e.start) >= range.lo && tm(e.end) <= range.hi && !taken.some(([s, e2]) => tm(e.start) < e2 && s < tm(e.end)))
        .map((e) => ({ title: e.title, start: e.start, end: e.end }));
      days.push({ date: iso, blocks, suggestions });
    } else {
      const cap = ['sat', 'sun'].includes(dayCodeOf(iso)) ? 300 : 180; let used = 0;
      const placed = {};
      while (used + 30 <= cap) {
        const busy = blocksFor(plan, withExtras(state, placed, iso), iso).map((b) => [b.startMin - 10, b.endMin + 10]);
        const win = freeWindows(busy, range.lo, range.hi).find(([s, e]) => e - ceil5(s) >= 30);
        if (!win) break;
        const start = ceil5(win[0]); const size = Math.floor(Math.min(60, cap - used, win[1] - start) / 5) * 5;
        if (size < 30) break;
        const blk = { title: quick.items[turn % quick.items.length], start: toHHMM(start), end: toHHMM(start + size) };
        blocks.push(blk); (placed[iso] ||= []).push(blk); turn += 1; used += size;
      }
      days.push({ date: iso, blocks, suggestions: [] });
    }
  }
  return { mode: quick.mode, daysLeft: quick.daysLeft, days, total: days.reduce((n, d) => n + d.blocks.length, 0) };
}
