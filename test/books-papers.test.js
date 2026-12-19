import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookShape, bookWeekItems, plannedUpTo, updateDone, validateBook } from '../src/books.js';
import { createApp } from '../src/server.js';
import { createMemoryDb } from '../src/db/memory.js';

const TODAY = '2026-12-14'; // a Monday
const mk = (o = {}) => validateBook({ title: 'Revision book 1', subject: 'Chemistry', unitName: 'Unit 2', kind: 'tute', total: 90, unit: 'pages', months: 1, sessionsPerWeek: 3, minutes: 45, done: 30, ...o }, TODAY);

test('a book keeps subject, unit, type and what is already finished', () => {
  const v = mk();
  assert.deepEqual(v.errors, []);
  assert.equal(v.value.subject, 'Chemistry'); assert.equal(v.value.unitName, 'Unit 2'); assert.equal(v.value.kind, 'tute'); assert.equal(v.value.base, 30);
  assert.equal(mk({ kind: 'weird' }).value.kind, 'book'); // unknown type falls back
  assert.ok(mk({ done: 90 }).errors.length); // all finished: nothing to plan
  assert.ok(mk({ done: -1 }).errors.length);
  assert.ok(mk({ done: 1.5 }).errors.length);
  assert.equal(mk({ done: '' }).value.base, 0);
});

test('only the rest is planned: pages start after what is finished', () => {
  const b = mk().value;
  const { left } = bookShape(b);
  assert.equal(left, 60);
  assert.equal(plannedUpTo(b, '2026-12-07'), 30); // before the book starts: only the finished part
  const first = bookWeekItems(b, TODAY);
  assert.match(first[0].title, /p\.31/); // starts at page 31, not page 1
  const last = b.end;
  assert.equal(plannedUpTo(b, '2027-02-01'), 90); // at the end everything is planned
  void last;
});

test('same name is allowed in another subject or unit, not in the same place', () => {
  const have = [mk().value];
  assert.ok(validateBook({ title: 'revision book 1', subject: 'Chemistry', unitName: 'Unit 2', total: 50, months: 1 }, TODAY, have).errors.length);
  assert.deepEqual(validateBook({ title: 'Revision book 1', subject: 'Chemistry', unitName: 'Unit 3', total: 50, months: 1 }, TODAY, have).errors, []);
  assert.deepEqual(validateBook({ title: 'Revision book 1', subject: 'Physics', unitName: 'Unit 2', total: 50, months: 1 }, TODAY, have).errors, []);
});

test('the student updates how much is finished: the rest is planned again from today', () => {
  const b = mk().value;
  const r = updateDone(b, 75, '2026-12-28');
  assert.deepEqual(r.errors, []);
  assert.equal(r.value.base, 75); assert.equal(r.value.start, '2026-12-28');
  assert.ok(r.value.end >= '2027-01-10'); // at least 2 weeks to finish
  assert.ok(updateDone(b, 91, TODAY).errors.length);
  assert.ok(updateDone(b, 'x', TODAY).errors.length);
  assert.deepEqual(bookWeekItems(updateDone(b, 90, TODAY).value, TODAY), []); // all finished: no sessions
});

test('papers board: the app papers with %, own papers added, changed and removed', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: {}, db, auth: { verify: async (t) => ({ uid: `dev-${t.replace('dev:', '')}`, name: 'x' }) }, adminToken: 'tok', now: () => new Date('2026-12-19T10:00:00Z'), log: () => {} });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const U = { 'content-type': 'application/json', authorization: 'Bearer dev:kamal' };
  const j = (u, m = 'GET', b) => fetch(base + u, { method: m, headers: U, body: b ? JSON.stringify(b) : undefined }).then(async (r) => ({ s: r.status, d: await r.json() }));
  await db.upsertPaper({ id: 'chem-2019-en', subject: 'Chemistry', year: 2019, medium: 'English', type: 'mcq', questionCount: 50, lessons: [] }, Array.from({ length: 50 }, (_, i) => ({ number: i + 1, lesson: 'L', text: 'q', options: ['a', 'b', 'c', 'd', 'e'], answer: 1 })));
  let r = await j('/api/papers-board');
  assert.equal(r.d.app.length, 1); assert.equal(r.d.app[0].done, 0); assert.equal(r.d.app[0].kind, 'MCQ');
  await db.saveProgress('dev-kamal', Array.from({ length: 25 }, (_, i) => ({ questionId: `chem-2019-en-${i + 1}`, paperId: 'chem-2019-en', correct: true, lesson: 'L' })), 'Chemistry');
  r = await j('/api/papers-board'); assert.equal(r.d.app[0].done, 50);
  assert.equal((await j('/api/own-papers', 'POST', { subject: 'Chemistry', year: 1800 })).s, 400);
  assert.equal((await j('/api/own-papers', 'POST', { subject: '', year: 2018 })).s, 400);
  assert.equal((await j('/api/own-papers', 'POST', { subject: 'Chemistry', year: 2018, percent: 120 })).s, 400);
  const add = await j('/api/own-papers', 'POST', { subject: 'Chemistry', year: 2018, label: 'Zone term test', percent: 40 });
  assert.equal(add.s, 200); const id = add.d.own[0].id;
  assert.equal((await j(`/api/own-papers/${id}`, 'PUT', { percent: 80 })).d.own[0].percent, 80);
  assert.equal((await j(`/api/own-papers/${id}`, 'PUT', { percent: 200 })).s, 400);
  assert.equal((await j('/api/papers-board')).d.own.length, 1);
  assert.equal((await fetch(`${base}/api/papers-board`, { headers: { ...U, authorization: 'Bearer dev:nimal' } }).then((x) => x.json())).own.length, 0); // not shared between accounts
  assert.equal((await j(`/api/own-papers/${id}`, 'DELETE')).d.own.length, 0);
  app.close();
});
