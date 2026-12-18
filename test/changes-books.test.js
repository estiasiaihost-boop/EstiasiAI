import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createDevVerifier } from '../src/auth.js';
import { createMemoryDb } from '../src/db/memory.js';
import { createApp } from '../src/server.js';
import { blocksFor, eventsFor, kindOf, mondayOf, dayCodeOf } from '../src/overrides.js';
import { bookShape, bookWeekItems, placeBookWeek, validateBook } from '../src/books.js';

const NOW = new Date('2026-12-16T05:00:00Z'); // Wednesday
const TODAY = '2026-12-16';
const plan = { wake: { all: '06:00', byDay: {} }, sleep: { all: '22:30', byDay: {} }, events: [
  { day: 'wed', title: 'School', start: '08:00', end: '13:00', source: 'me' },
  { day: 'thu', title: 'School', start: '08:00', end: '13:00', source: 'me' }] };

describe('change for one day / one week', () => {
  test('dates: Monday and weekday code', () => {
    assert.equal(mondayOf('2026-12-16'), '2026-12-14');
    assert.equal(mondayOf('2026-12-20'), '2026-12-14'); // Sunday belongs to the week that started Monday
    assert.equal(dayCodeOf('2026-12-16'), 'wed');
  });
  test('day override beats week override beats the normal plan; other days stay normal', () => {
    const ov = { days: { '2026-12-17': { events: [{ title: 'Trip', start: '09:00', end: '12:00' }] } }, weeks: { '2026-12-14': { from: '2026-12-14', events: [{ day: 'wed', title: 'Study', start: '07:00', end: '09:00' }] } } };
    const st = { overrides: ov, bookSessions: {} };
    assert.equal(kindOf(ov, '2026-12-17'), 'day');
    assert.equal(kindOf(ov, '2026-12-16'), 'week');
    assert.equal(kindOf(ov, '2026-12-21'), 'normal');
    assert.deepEqual(eventsFor(plan, st, '2026-12-17').map((e) => e.title), ['Trip']);
    assert.deepEqual(eventsFor(plan, st, '2026-12-16').map((e) => e.title), ['Study']); // School replaced for this week
    assert.deepEqual(eventsFor(plan, st, '2026-12-23').map((e) => e.title), ['School']); // next week is normal again
    assert.deepEqual(eventsFor(plan, st, '2026-12-18'), []); // Friday of the changed week has nothing in the week override
  });
  test('a week change only applies from its "from" date', () => {
    const ov = { days: {}, weeks: { '2026-12-14': { from: '2026-12-16', events: [] } } };
    assert.equal(kindOf(ov, '2026-12-15'), 'normal');
    assert.equal(kindOf(ov, '2026-12-16'), 'week');
  });
  test('blocksFor flags clashes', () => {
    const st = { overrides: { days: { '2026-12-16': { events: [{ title: 'A', start: '09:00', end: '10:00' }, { title: 'B', start: '09:30', end: '10:30' }] } } }, bookSessions: {} };
    assert.ok(blocksFor(plan, st, '2026-12-16').every((b) => b.clash));
  });
});

describe('books', () => {
  const book = (o = {}) => validateBook({ title: 'Organic book 1', total: 120, unit: 'pages', months: 1, sessionsPerWeek: 3, minutes: 45, ...o }, TODAY).value;
  test('validation', () => {
    assert.ok(validateBook({ title: '', total: 10, months: 1 }, TODAY).errors.length);
    assert.ok(validateBook({ title: 'X', total: 0, months: 1 }, TODAY).errors.length);
    assert.ok(validateBook({ title: 'X', total: 10, months: 13 }, TODAY).errors.length);
    assert.ok(validateBook({ title: 'x', total: 10, months: 1 }, TODAY, [{ title: 'X' }]).errors.length); // same name
    assert.equal(validateBook({ title: 'A|B', total: 10, months: 1 }, TODAY).value.title, 'A-B');
  });
  test('pages are shared out over the weeks and sessions, none lost, none repeated', () => {
    const b = book();
    const { weeks, perWeek } = bookShape(b);
    assert.ok(weeks >= 4 && perWeek * weeks >= 120);
    const seen = [];
    let monday = mondayOf(b.start);
    for (let k = 0; k < weeks; k += 1) {
      for (const it of bookWeekItems(b, monday)) { const m = /p\.(\d+)(?:-(\d+))?$/.exec(it.title); seen.push([Number(m[1]), Number(m[2] || m[1])]); }
      const d = new Date(`${monday}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); monday = d.toISOString().slice(0, 10);
    }
    seen.sort((x, y) => x[0] - y[0]);
    assert.equal(seen[0][0], 1);
    assert.equal(seen.at(-1)[1], 120);
    for (let i = 1; i < seen.length; i += 1) assert.equal(seen[i][0], seen[i - 1][1] + 1);
  });
  test('sessions are placed in free time, not on school, not before today, not in sleep', () => {
    const b = book();
    const r = placeBookWeek(plan, { days: {}, weeks: {} }, [b], '2026-12-14', TODAY);
    assert.ok(r.events.length >= 1);
    for (const e of r.events) {
      assert.ok(['thu', 'fri', 'sat', 'sun'].includes(e.day), `no session on today or a past day (${e.day})`);
      assert.ok(e.start >= '06:30' && e.end <= '22:00');
      if (e.day === 'wed' || e.day === 'thu') assert.ok(e.end <= '07:50' || e.start >= '13:10', 'not during school');
      assert.equal(e.source, 'book');
      assert.equal(e.bookId, b.id);
    }
  });
});

describe('API: change a day, change a week, books', () => {
  let server; let port;
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const call = (method, path, body, token = 'dev:amy') => fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, data: await r.json() }));
  before(async () => { server = createApp({ ai: null, db: createMemoryDb(), auth: createDevVerifier(), adminToken: '', now: () => NOW, log: () => {} }); port = await listen(server); });
  after(() => new Promise((r) => server.close(r)));

  test('everything in order', async () => {
    assert.equal((await call('POST', '/api/books', { title: 'Org', total: 50, months: 1, today: TODAY })).status, 400); // no timetable yet
    assert.equal((await call('PUT', '/api/weekplan', { wake: plan.wake, sleep: plan.sleep, events: plan.events })).status, 200);

    // a change for ONE day
    let r = await call('PUT', '/api/weekplan/override', { scope: 'day', date: '2026-12-17', today: TODAY, events: [{ title: 'Trip', start: '09:00', end: '12:00', source: 'me' }] });
    assert.equal(r.status, 200); assert.equal(r.data.kind, 'day');
    let w = await call('GET', `/api/weekplan/week?date=2026-12-17&today=${TODAY}`);
    assert.equal(w.data.kinds.thu, 'day'); assert.equal(w.data.kinds.wed, 'normal');
    assert.deepEqual(w.data.days.thu.filter((b) => b.kind === 'event').map((b) => b.title), ['Trip']);
    assert.deepEqual(w.data.days.wed.filter((b) => b.kind === 'event').map((b) => b.title), ['School']);
    assert.equal((await call('GET', `/api/weekplan/week?date=2026-12-24&today=${TODAY}`)).data.days.thu.filter((b) => b.kind === 'event')[0].title, 'School'); // the next Thursday is normal again

    // cannot change the past
    assert.equal((await call('PUT', '/api/weekplan/override', { scope: 'day', date: '2026-12-15', today: TODAY, events: [] })).status, 400);
    // bad times are refused
    assert.equal((await call('PUT', '/api/weekplan/override', { scope: 'day', date: '2026-12-18', today: TODAY, events: [{ title: 'x', start: '10:00', end: '09:00' }] })).status, 400);

    // a change for the WEEK, then back to normal
    r = await call('PUT', '/api/weekplan/override', { scope: 'week', date: '2026-12-16', today: TODAY, events: [{ day: 'fri', title: 'Revision', start: '10:00', end: '12:00', source: 'me' }] });
    assert.equal(r.status, 200);
    w = await call('GET', `/api/weekplan/week?date=2026-12-18&today=${TODAY}`);
    assert.equal(w.data.kinds.fri, 'week'); assert.equal(w.data.kinds.thu, 'day'); // the day change still wins
    assert.equal((await call('PUT', '/api/weekplan/override', { scope: 'week', date: '2026-12-16', today: TODAY, clear: true })).status, 200);
    assert.equal((await call('GET', `/api/weekplan/week?date=2026-12-18&today=${TODAY}`)).data.kinds.fri, 'normal');

    // the changed day can be started (the run route knows the changed event)
    const run = await call('POST', '/api/weekplan/run', { date: TODAY, today: TODAY, key: 'wed|08:00|School', action: 'start', at: '08:00', mode: 'normal' });
    assert.equal(run.status, 200);

    // books
    r = await call('POST', '/api/books', { title: 'Organic book 1', total: 90, unit: 'pages', months: 1, sessionsPerWeek: 3, minutes: 45, today: TODAY });
    assert.equal(r.status, 200); assert.equal(r.data.books.length, 1);
    const tt = await call('GET', `/api/weekplan?today=${TODAY}`);
    const mine = tt.data.bookSessions['2026-12-14'] || [];
    assert.ok(mine.length >= 1 && mine.every((e) => e.title.startsWith('Organic book 1: p.')));
    const wk = await call('GET', `/api/weekplan/week?date=${TODAY}&today=${TODAY}`);
    assert.ok(Object.values(wk.data.days).flat().some((b) => /Organic book 1/.test(b.title || '')));
    // changing the day moves the book sessions away from it (they are placed again around the change)
    const dayOfFirst = mine[0].day;
    const date = { mon: '2026-12-14', tue: '2026-12-15', wed: '2026-12-16', thu: '2026-12-17', fri: '2026-12-18', sat: '2026-12-19', sun: '2026-12-20' }[dayOfFirst];
    await call('PUT', '/api/weekplan/override', { scope: 'day', date, today: TODAY, events: [{ title: 'Exam', start: '06:30', end: '22:00', source: 'me' }] });
    const after2 = (await call('GET', `/api/weekplan?today=${TODAY}`)).data.bookSessions['2026-12-14'] || [];
    assert.ok(!after2.some((e) => e.day === dayOfFirst), 'no book session on a full day');
    // optimise + delete
    assert.equal((await call('POST', '/api/books/optimise', { today: TODAY })).status, 200);
    const id = r.data.books[0].id;
    assert.equal((await call('DELETE', `/api/books/${id}`)).data.removed, 1);
    const last = await call('GET', `/api/weekplan?today=${TODAY}`);
    assert.equal(Object.values(last.data.bookSessions).flat().length, 0);
  });
});
