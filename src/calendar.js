// The week is ONE grid of 15-minute slots (672 slots). Every protected layer is written into the
// same grid, so no hour is ever subtracted twice. Free hours are whatever stays empty.
import { DAYS, LIMITS, SLOTS_PER_DAY, SLOTS_PER_WEEK } from './constants.js';
import { toHHMM } from './validate.js';

const WINDOWS = {
  morning: [[300, 720]],
  afternoon: [[720, 1020]],
  evening: [[1020, 1260]],
  night: [[1260, 1440], [0, 300]],
};

/**
 * life = the normalized value from validateLife (sleep slots, fixedBlocks, hours, restDay, focusTime).
 * Returns the grid plus conflicts (fixed commitments that sit on top of sleep) and shortfalls
 * (protected time that could not be placed because the day is too full).
 */
export function buildWeek(life) {
  const grid = new Array(SLOTS_PER_WEEK).fill(null);
  const conflicts = [];
  const shortfalls = [];
  const { bedSlot, wakeSlot } = life.sleep;
  const sleepLen = (((wakeSlot - bedSlot) % SLOTS_PER_DAY) + SLOTS_PER_DAY) % SLOTS_PER_DAY;

  const wakeStart = (d) => d * SLOTS_PER_DAY + wakeSlot;
  const bedStart = (d) => d * SLOTS_PER_DAY + bedSlot + (bedSlot > wakeSlot ? 0 : SLOTS_PER_DAY);
  const at = (i) => ((i % SLOTS_PER_WEEK) + SLOTS_PER_WEEK) % SLOTS_PER_WEEK;

  // 1. Sleep (overnight-safe: the last night wraps into Monday morning).
  for (let d = 0; d < 7; d += 1) {
    for (let i = 0; i < sleepLen; i += 1) grid[at(bedStart(d) + i)] = 'sleep';
  }

  // 2. Fixed commitments (work, school, classes, travel).
  for (const block of life.fixedBlocks) {
    for (const day of block.days) {
      const d = DAYS.indexOf(day);
      let hitSleep = false;
      for (let s = block.startSlot; s < block.endSlot; s += 1) {
        const idx = at(d * SLOTS_PER_DAY + s);
        if (grid[idx] === 'sleep') hitSleep = true;
        else if (grid[idx] === null) grid[idx] = 'fixed';
      }
      if (hitSleep) conflicts.push({ label: block.label, day });
    }
  }

  // 3. Family and rest: the latest free slots before bedtime each day.
  const familySlots = Math.round(life.familyRestHours * 4);
  for (let d = 0; d < 7; d += 1) {
    let need = familySlots;
    for (let i = bedStart(d) - 1; i >= wakeStart(d) && need > 0; i -= 1) {
      if (grid[at(i)] === null) {
        grid[at(i)] = 'life';
        need -= 1;
      }
    }
    if (need > 0) shortfalls.push({ layer: 'family_rest', day: DAYS[d], missingHours: need / 4 });
  }

  // 4. Essentials (meals, bathing, travel): three chunks, after waking, around midday, early evening.
  const essSlots = Math.round(life.essentialsHours * 4);
  const base = Math.floor(essSlots / 3);
  const rem = essSlots % 3;
  const chunkSizes = [base + (rem > 0 ? 1 : 0), base + (rem > 1 ? 1 : 0), base];
  for (let d = 0; d < 7; d += 1) {
    const anchors = [wakeStart(d), d * SLOTS_PER_DAY + 48, d * SLOTS_PER_DAY + 72];
    let missing = 0;
    chunkSizes.forEach((size, k) => {
      let need = size;
      for (let i = Math.max(anchors[k], wakeStart(d)); i < bedStart(d) && need > 0; i += 1) {
        if (grid[at(i)] === null) {
          grid[at(i)] = 'essentials';
          need -= 1;
        }
      }
      missing += need;
    });
    if (missing > 0) shortfalls.push({ layer: 'essentials', day: DAYS[d], missingHours: missing / 4 });
  }

  // 5. Weekly rest day: every remaining free slot while awake becomes "rest" (no goal tasks).
  const r = DAYS.indexOf(life.restDay);
  if (r >= 0) {
    for (let i = wakeStart(r); i < bedStart(r); i += 1) {
      if (grid[at(i)] === null) grid[at(i)] = 'rest';
    }
  }

  return { grid, conflicts, shortfalls };
}

function inFocusWindow(focusTime, startMin, endMin) {
  const mid = (startMin + endMin) / 2;
  return (WINDOWS[focusTime] || []).some(([a, b]) => mid >= a && mid < b);
}

/** Turns the grid into the numbers and free blocks the rest of the app uses. */
export function summarizeWeek(grid, focusTime) {
  const counts = { sleep: 0, fixed: 0, life: 0, essentials: 0, rest: 0, free: 0 };
  for (const cell of grid) counts[cell === null ? 'free' : cell] += 1;

  const blocks = [];
  let droppedShortMinutes = 0;
  for (let d = 0; d < 7; d += 1) {
    let runStart = null;
    const close = (endSlot) => {
      if (runStart === null) return;
      const minutes = (endSlot - runStart) * 15;
      if (minutes >= LIMITS.minBlockMinutes) {
        const startMin = runStart * 15;
        const endMin = endSlot * 15;
        blocks.push({
          day: DAYS[d],
          start: toHHMM(startMin),
          end: toHHMM(endMin),
          minutes,
          inFocusWindow: inFocusWindow(focusTime, startMin, endMin),
        });
      } else {
        droppedShortMinutes += minutes;
      }
      runStart = null;
    };
    for (let s = 0; s < SLOTS_PER_DAY; s += 1) {
      const free = grid[d * SLOTS_PER_DAY + s] === null;
      if (free && runStart === null) runStart = s;
      if (!free) close(s);
    }
    close(SLOTS_PER_DAY);
  }

  const eligibleMinutes = blocks.reduce((sum, b) => sum + b.minutes, 0);
  const eligibleHours = eligibleMinutes / 60;
  const usableHoursPerWeek = Math.floor(eligibleHours * (1 - LIMITS.bufferRatio) * 10) / 10;
  const hours = (n) => n / 4;

  return {
    hoursByLayer: {
      sleep: hours(counts.sleep),
      fixed: hours(counts.fixed),
      familyRest: hours(counts.life),
      essentials: hours(counts.essentials),
      restDay: hours(counts.rest),
      free: hours(counts.free),
    },
    blocks,
    droppedShortMinutes,
    goalEligibleHours: Math.round(eligibleHours * 100) / 100,
    usableHoursPerWeek,
    bufferPercent: LIMITS.bufferRatio * 100,
  };
}

/** Green / yellow / red. Never suggests cutting sleep: red offers the usable maximum instead. */
export function realityCheck(requestedHours, usableHours) {
  const suggestedHours = Math.floor(usableHours);
  if (usableHours <= 0) {
    return {
      status: 'red',
      requestedHours,
      usableHours,
      suggestedHours: 0,
      message: 'There is no free time left after your protected time. Try fewer fixed commitments or less rest-day time.',
    };
  }
  if (requestedHours <= usableHours * 0.9) {
    return { status: 'green', requestedHours, usableHours, suggestedHours, message: 'This fits comfortably around your life.' };
  }
  if (requestedHours <= usableHours) {
    return {
      status: 'yellow',
      requestedHours,
      usableHours,
      suggestedHours,
      message: 'This fits, but it is tight. Any busy week could push you over.',
    };
  }
  return {
    status: 'red',
    requestedHours,
    usableHours,
    suggestedHours,
    message: `You asked for ${requestedHours} hours a week, but only about ${usableHours} fit without touching sleep, family or rest. We suggest ${suggestedHours} hours.`,
  };
}
