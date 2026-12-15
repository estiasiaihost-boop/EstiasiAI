// The student's train follows the daily tasks.
//  - Doing tasks keeps it fast. A day with tasks and none done breaks it a little more each day:
//    scratched -> tyres breaking -> front tyre gone + sparks -> no tyres, someone pushing -> scrap iron and crying.
//  - Working again builds it back: walk -> cycle -> trolley -> trolley with an engine -> the full train.
//  - A day with no tasks at all changes nothing. Today only counts once something is done.
// Pure functions (no DOM) so they can be tested.

export const STAGES = ['train', 'scratch', 'tyres', 'fire', 'pushed', 'scrap', 'walk', 'cycle', 'cart', 'engine'];
const BREAK = { train: 'scratch', scratch: 'tyres', tyres: 'fire', fire: 'pushed', pushed: 'scrap', scrap: 'scrap', walk: 'scrap', cycle: 'walk', cart: 'cycle', engine: 'cart' };
const MEND = { train: 'train', scratch: 'train', tyres: 'train', fire: 'walk', pushed: 'walk', scrap: 'walk', walk: 'cycle', cycle: 'cart', cart: 'engine', engine: 'train' };

/** How fast the wheels turn / how long a smoke puff lives, by how much of today's list is done. */
export const SPEEDS = {
  fast: { turn: 1.8, smoke: 3 },
  normal: { turn: 4, smoke: 5 },
  slow: { turn: 7, smoke: 10 },
};

/** tasks: [{ date: 'YYYY-MM-DD', status }] (status 'done' counts). today: 'YYYY-MM-DD'. */
export function trainState(tasks, today) {
  const days = new Map();
  for (const t of Array.isArray(tasks) ? tasks : []) {
    if (!t || typeof t.date !== 'string' || t.date > today) continue;
    const d = days.get(t.date) || { total: 0, done: 0 };
    d.total += 1;
    if (t.status === 'done') d.done += 1;
    days.set(t.date, d);
  }
  let stage = 'train';
  for (const date of [...days.keys()].sort()) {
    const d = days.get(date);
    if (d.done > 0) stage = MEND[stage];
    else if (date < today) stage = BREAK[stage];
  }
  const now = days.get(today);
  const ratio = now && now.total ? now.done / now.total : null;
  const speed = ratio === null ? 'slow' : ratio >= 0.8 ? 'fast' : ratio >= 0.5 ? 'normal' : 'slow';
  return { stage, ratio, speedName: speed, speed: SPEEDS[speed] };
}

export const NOTES = {
  train: 'Your train is running well.',
  fast: 'Full speed! You are doing great.',
  scratch: 'Your train got scratched. Do a task today to fix it.',
  tyres: 'The tyres are breaking. Do a task today to repair them.',
  fire: 'The front tyre fell off and sparks are flying! Do a task today.',
  pushed: 'No tyres left. Someone is pushing your train. Do a task today.',
  scrap: 'Your train is scrap iron now. Do a task today to start again.',
  walk: 'You are walking again. Keep going.',
  cycle: 'You are riding a cycle now. Keep going.',
  cart: 'You have a trolley now. Keep going.',
  engine: 'An engine is added! One more day for the full train.',
};
