import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createDevVerifier } from '../src/auth.js';
import { createMemoryDb } from '../src/db/memory.js';
import { createApp } from '../src/server.js';
import { missingTasks, placeItems, quickPlan, validatePastWork, validateQuick, pastWorkStatus } from '../src/advanced.js';
import { blocksFor } from '../src/overrides.js';

const NOW = new Date('2026-12-16T05:00:00Z'); // Wednesday
const TODAY = '2026-12-16';
const plan = { updatedAt: '2026-12-01T00:00:00Z', wake: { all: '06:00', byDay: {} }, sleep: { all: '22:30', byDay: {} }, events: [
  { day: 'mon', title: 'School', start: '08:00', end: '13:00', source: 'me' }, { day: 'tue', title: 'School', start: '08:00', end: '13:00', source: 'me' },
  { day: 'wed', title: 'School', start: '08:00', end: '13:00', source: 'me' }, { day: 'thu', title: 'School', start: '08:00', end: '13:00', source: 'me' },
  { day: 'fri', title: 'School', start: '08:00', end: '13:00', source: 'me' }, { day: 'thu', title: 'Gym', start: '18:00', end: '19:00', source: 'me' }] };
const empty = { overrides: { days: {}, weeks: {} }, bookSessions: {}, extras: {} };

describe('placing work in free time', () => {
  test('nothing goes on today without the time of day; with it, only after now', () => {
    const a = placeItems(plan, empty, [{ title: 'X', minutes: 60 }], { from: TODAY, today: TODAY, nowMin: null });
    assert.ok(a.events.every((e) => e.date > TODAY));
    const b = placeItems(plan, empty, [{ title: 'X', minutes: 60 }], { from: TODAY, today: TODAY, nowMin: 14 * 60 });
    assert.equal(b.events[0].date, TODAY);
    assert.ok(b.events[0].start >= '14:15');
  });
  test('a long item is cut into parts, no clashes, none in school or sleep', () => {
    const r = placeItems(plan, empty, [{ title: 'Past paper', minutes: 300 }], { from: '2026-12-17', today: TODAY, dayCap: 120, chunk: 60 });
    assert.deepEqual(r.unplaced, []);
    assert.equal(r.events.reduce((n, e) => n + (Number(e.end.slice(0, 2)) * 60 + Number(e.end.slice(3)) - Number(e.start.slice(0, 2)) * 60 - Number(e.start.slice(3))), 0), 300);
    assert.match(r.events[0].title, /\(1\/\d\)$/);
    for (const e of r.events) {
      assert.ok(e.start >= '06:30' && e.end <= '22:00');
      assert.ok(!(e.date === '2026-12-17' && e.start < '13:00' && e.end > '08:00'), 'not in school');
    }
    const perDay = {}; for (const e of r.events) perDay[e.date] = (perDay[e.date] || 0) + 1;
    assert.ok(Object.values(perDay).every((n) => n <= 2), 'at most 120 minutes a day');
  });
  test('one day to complete: a whole day, and more days when there is more work', () => {
    const r = placeItems(plan, empty, [{ title: 'A', minutes: 600 }, { title: 'B', minutes: 600 }], { from: '2026-12-19', today: TODAY, dayCap: 720, chunk: 90 });
    assert.deepEqual(r.unplaced, []);
    assert.ok(new Set(r.events.map((e) => e.date)).size >= 2);
    assert.equal(r.events[0].date, '2026-12-19'); // starts on the chosen day
  });
  test('too much work for the days: it is reported, not lost silently', () => {
    const r = placeItems(plan, empty, [{ title: 'Huge', minutes: 600 }], { from: '2026-12-19', today: TODAY, days: 1, dayCap: 60, chunk: 60 });
    assert.deepEqual(r.unplaced, ['Huge']);
  });
});

describe('missing tasks and past work', () => {
  test('unticked tasks of past days are listed; ticked and handled ones are not', () => {
    const doc = { planDone: { '2026-12-15': ['tue|08:00|School'] }, planHandled: { '2026-12-14|mon|08:00|School': 'skipped' } };
    const m = missingTasks(plan, empty, doc, TODAY);
    assert.ok(!m.some((x) => x.date === '2026-12-15' && x.title === 'School'));
    assert.ok(!m.some((x) => x.date === '2026-12-14' && x.title === 'School'));
    assert.ok(m.some((x) => x.date === '2026-12-11' && x.title === 'School')); // Friday of last week
    assert.ok(!m.some((x) => x.date === TODAY)); // today is not over
  });
  test('days before the timetable was made are not listed', () => {
    assert.equal(missingTasks({ ...plan, updatedAt: '2026-12-16T01:00:00Z' }, empty, {}, TODAY).length, 0);
  });
  test('past work validation and status', () => {
    assert.ok(validatePastWork({ kind: 'video', title: 'x' }).errors.length);
    assert.ok(validatePastWork({ kind: 'tute', title: '' }).errors.length);
    const v = validatePastWork({ kind: 'recording', title: 'Organic 3' }).value;
    assert.equal(v.minutes, 60);
    assert.equal(pastWorkStatus(v, {}, {}).status, 'open');
    const extras = { '2026-12-17': [{ title: 'Recording: Organic 3', start: '14:00', end: '15:00', ref: { id: v.id } }] };
    assert.equal(pastWorkStatus(v, extras, {}).status, 'planned');
    assert.equal(pastWorkStatus(v, extras, { '2026-12-17': ['thu|14:00|Recording: Organic 3'] }).status, 'done');
  });
});

describe('quick table', () => {
  test('7 days or less = intense (hours needed); more = fit', () => {
    assert.equal(validateQuick({ examDate: '2026-12-22', items: 'A\nB' }, TODAY).errors[0].field, 'hoursPerDay');
    assert.equal(validateQuick({ examDate: '2026-12-22', items: 'A\nB', hoursPerDay: 6 }, TODAY).value.mode, 'intense');
    assert.equal(validateQuick({ examDate: '2026-12-24', items: 'A' }, TODAY).value.mode, 'fit');
    assert.ok(validateQuick({ examDate: '2026-12-16', items: 'A', hoursPerDay: 5 }, TODAY).errors.length); // not in the future
    assert.ok(validateQuick({ examDate: '2027-06-01', items: 'A' }, TODAY).errors.length); // too far
    assert.ok(validateQuick({ examDate: '2026-12-20', items: ' \n ', hoursPerDay: 5 }, TODAY).errors.length);
  });
  test('intense: each day gets the hours asked, subjects take turns, leftover regular activities are suggested', () => {
    const q = validateQuick({ examDate: '2026-12-19', items: 'Physics\nChemistry', hoursPerDay: 5 }, TODAY).value; // Wed, Thu, Fri
    const r = quickPlan({ plan, state: empty, today: TODAY, nowMin: null, quick: q });
    assert.equal(r.mode, 'intense');
    const thu = r.days.find((d) => d.date === '2026-12-17');
    const mins = thu.blocks.reduce((n, b) => n + (Number(b.end.slice(0, 2)) * 60 + Number(b.end.slice(3)) - Number(b.start.slice(0, 2)) * 60 - Number(b.start.slice(3))), 0);
    assert.equal(mins, 300);
    assert.deepEqual([...new Set(thu.blocks.map((b) => b.title))].sort(), ['Chemistry', 'Physics']);
    assert.ok(thu.suggestions.some((s) => s.title === 'Gym'), 'Gym is in the free evening');
    assert.ok(!thu.suggestions.some((s) => s.title === 'School'), 'School is covered by study');
    assert.equal(r.days.find((d) => d.date === TODAY).blocks.length, 0); // no time of day given: nothing today
  });
  test('fit: the normal timetable stays, sessions go into free time with a daily limit', () => {
    const q = validateQuick({ examDate: '2027-01-05', items: 'Physics\nChemistry\nBiology' }, TODAY).value; // 20 days
    const r = quickPlan({ plan, state: empty, today: TODAY, nowMin: null, quick: q });
    assert.equal(r.mode, 'fit');
    const thu = r.days.find((d) => d.date === '2026-12-17');
    assert.ok(thu.blocks.length && thu.blocks.length <= 3);
    for (const b of thu.blocks) assert.ok(b.start >= '13:00' || b.end <= '07:50', 'not in school');
    assert.ok(new Set(r.days.flatMap((d) => d.blocks.map((b) => b.title))).size === 3);
  });
});

describe('API: advance', () => {
  let server; let port; let db;
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const call = (method, path, body, token = 'dev:kim') => fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, data: await r.json() }));
  before(async () => { db = createMemoryDb(); server = createApp({ ai: null, db, auth: createDevVerifier(), adminToken: '', now: () => NOW, log: () => {} }); port = await listen(server); });
  after(() => new Promise((r) => server.close(r)));

  test('missing task back into the timetable, past work, quick table, and clearing it', async () => {
    assert.equal((await call('GET', `/api/advanced?today=${TODAY}`)).status, 400); // no timetable yet
    await call('PUT', '/api/weekplan', { wake: plan.wake, sleep: plan.sleep, events: plan.events });
    const doc = await db.getUser('dev-kim');
    await db.saveUser('dev-kim', { weekPlan: { ...doc.weekPlan, updatedAt: '2026-12-01T00:00:00Z' } });

    // missing tasks
    let r = await call('GET', `/api/advanced?today=${TODAY}`);
    assert.equal(r.status, 200);
    const miss = r.data.missing.find((x) => x.title === 'School' && x.date === '2026-12-15');
    assert.ok(miss);
    r = await call('POST', '/api/advanced/missing', { action: 'add', date: miss.date, key: miss.key, today: TODAY });
    assert.equal(r.status, 200);
    assert.ok(!r.data.missing.some((x) => x.date === miss.date && x.key === miss.key), 'handled items leave the list');
    const added = Object.entries(r.data.extras).flatMap(([d, l]) => l.map((e) => ({ d, ...e })));
    assert.ok(added.length >= 1 && added.every((e) => e.title.startsWith('School (make-up)') && e.d > TODAY)); // a 5-hour task is cut into parts
    const skip = r.data.missing[0];
    r = await call('POST', '/api/advanced/missing', { action: 'skip', date: skip.date, key: skip.key, today: TODAY });
    assert.ok(!r.data.missing.some((x) => x.date === skip.date && x.key === skip.key));

    // past work
    assert.equal((await call('POST', '/api/advanced/pastwork', { kind: 'video', title: 'x', today: TODAY })).status, 400);
    r = await call('POST', '/api/advanced/pastwork', { kind: 'recording', title: 'Organic lesson 3', minutes: 90, today: TODAY });
    assert.equal(r.data.pastWork[0].status, 'open');
    const id = r.data.pastWork[0].id;
    r = await call('POST', '/api/advanced/pastwork/plan', { ids: [id], mode: 'spread', today: TODAY, at: '10:00' });
    assert.equal(r.status, 200); assert.equal(r.data.pastWork[0].status, 'planned'); assert.ok(r.data.placed >= 2);
    r = await call('POST', '/api/advanced/pastwork/plan', { ids: 'all', mode: 'oneday', date: '2026-12-19', today: TODAY, at: '10:00' });
    assert.equal(r.status, 200);
    const sessions = Object.entries(r.data.extras).flatMap(([d, l]) => l.filter((e) => e.ref?.id === id).map((e) => ({ d, ...e })));
    assert.ok(sessions.length >= 1 && sessions.every((s) => s.d === '2026-12-19'), 'replanned onto the chosen day');
    assert.equal((await call('POST', '/api/advanced/pastwork/plan', { ids: [id], mode: 'oneday', date: '2026-12-10', today: TODAY })).status, 400); // past day

    // quick table (intense): needs the hours, suggestions are chosen, the days change
    assert.equal((await call('POST', '/api/advanced/quick/preview', { examDate: '2026-12-20', items: 'Physics\nChemistry', today: TODAY })).status, 400); // hours missing
    const pv = await call('POST', '/api/advanced/quick/preview', { examDate: '2026-12-20', items: 'Physics\nChemistry', hoursPerDay: 5, today: TODAY, at: '10:00' });
    assert.equal(pv.status, 200); assert.equal(pv.data.plan.mode, 'intense');
    const thu = pv.data.plan.days.find((d) => d.date === '2026-12-17');
    const gym = thu.suggestions.find((s) => s.title === 'Gym');
    assert.ok(gym);
    r = await call('POST', '/api/advanced/quick/save', { examDate: '2026-12-20', items: 'Physics\nChemistry', hoursPerDay: 5, today: TODAY, at: '10:00', accept: [`2026-12-17|${gym.start}|Gym`] });
    assert.equal(r.status, 200); assert.equal(r.data.quick.mode, 'intense');
    const w = await call('GET', `/api/weekplan/week?date=2026-12-17&today=${TODAY}`);
    const thuEvents = w.data.days.thu.filter((b) => b.kind === 'event').map((b) => b.title);
    assert.ok(thuEvents.includes('Gym') && thuEvents.includes('Physics') && !thuEvents.includes('School'));
    assert.equal(w.data.kinds.thu, 'day');
    // clear
    r = await call('POST', '/api/advanced/quick/clear', { today: TODAY });
    assert.equal(r.data.quick, null);
    const w2 = await call('GET', `/api/weekplan/week?date=2026-12-17&today=${TODAY}`);
    assert.equal(w2.data.kinds.thu, 'normal');
    assert.ok(w2.data.days.thu.filter((b) => b.kind === 'event').some((b) => b.title === 'School'));

    // quick table (fit, more than 7 days): extras only, normal days stay
    r = await call('POST', '/api/advanced/quick/save', { examDate: '2027-01-05', items: 'Physics\nChemistry', today: TODAY, at: '10:00' });
    assert.equal(r.status, 200); assert.equal(r.data.quick.mode, 'fit');
    assert.ok(Object.values(r.data.extras).flat().some((e) => e.source === 'quick'));
    assert.equal((await call('GET', `/api/weekplan/week?date=2026-12-17&today=${TODAY}`)).data.kinds.thu, 'normal');
    // the run route knows an extra session
    const first = Object.entries(r.data.extras).filter(([d]) => d === TODAY).flatMap(([, l]) => l).find((e) => e.source === 'quick');
    if (first) assert.equal((await call('POST', '/api/weekplan/run', { date: TODAY, today: TODAY, key: `wed|${first.start}|${first.title}`, action: 'start', at: first.start, mode: 'normal' })).status, 200);
    // delete past work
    assert.equal((await call('DELETE', `/api/advanced/pastwork/${id}?today=${TODAY}`)).status, 200);
  });
});
