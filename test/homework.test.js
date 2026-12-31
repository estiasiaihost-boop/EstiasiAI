import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homeworkView, setDone, validateHomework } from '../src/homework.js';
import { createApp } from '../src/server.js';
import { createMemoryDb } from '../src/db/memory.js';
import { createMock } from '../src/ai.js';

test('homework needs a title and the right day or date for its kind', () => {
  assert.deepEqual(validateHomework({ title: 'Paper 2019', kind: 'weekly', day: 'sat' }).errors, []);
  assert.deepEqual(validateHomework({ title: 'Notes', kind: 'once', due: '2026-12-31' }).errors, []);
  assert.ok(validateHomework({ title: '', kind: 'weekly', day: 'sat' }).errors.length);
  assert.ok(validateHomework({ title: 'x', kind: 'weekly' }).errors.length);
  assert.ok(validateHomework({ title: 'x', kind: 'once', due: 'soon' }).errors.length);
  assert.ok(validateHomework({ title: 'x', kind: 'daily', day: 'sat' }).errors.length);
  assert.ok(validateHomework({ title: 'x', kind: 'once', due: '2026-12-31', subject: 'Art' }, ['Biology']).errors.length);
});

test('weekly homework comes back every week, one-time homework stays in its week', () => {
  const list = [
    { id: 'a', kind: 'weekly', title: 'Paper', day: 'sat', from: '2026-12-28', doneWeeks: [] },
    { id: 'b', kind: 'once', title: 'Notes', due: '2026-12-30', from: '2026-12-28', doneWeeks: [] },
  ];
  const w1 = homeworkView(list, '2026-12-30'); // Wednesday, week of 2026-12-28
  assert.equal(w1.total, 2); assert.equal(w1.done, 0); assert.equal(w1.missed.length, 0);
  const done = setDone(list, 'a', true, '2026-12-30');
  assert.equal(homeworkView(done, '2026-12-31').done, 1);
  const w2 = homeworkView(done, '2027-01-05'); // next week
  assert.equal(w2.items.length, 1); assert.equal(w2.items[0].id, 'a'); assert.equal(w2.items[0].done, false); // weekly is back
  assert.deepEqual(w2.missed.map((x) => x.id), ['b']); // the not-done one-time item is missed
  assert.equal(homeworkView(list, '2026-12-20').items.length, 0); // before it was added nothing shows
  assert.equal(setDone(list, 'zzz', true, '2026-12-30'), null);
});

test('the student adds, ticks and deletes class homework', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: createMock(), db, auth: { mode: 'dev', async verify(t) { return { uid: `dev-${t.replace('dev:', '')}`, name: 'Ann' }; } }, adminToken: 'x' });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer dev:ann' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, data: await r.json() }; };
  await db.saveUser('dev-ann', { stream: 'Bio' });
  const today = '2026-12-30';
  assert.equal((await call('POST', '/api/homework', { title: '', kind: 'weekly', day: 'sat', today })).status, 400);
  const a = await call('POST', '/api/homework', { title: 'Past paper', cls: 'Chem class', kind: 'weekly', day: 'sat', today });
  assert.equal(a.status, 201); assert.equal(a.data.total, 1);
  await call('POST', '/api/homework', { title: 'Notes', kind: 'once', due: '2026-12-31', today });
  const id = a.data.items.find((x) => x.title === 'Past paper').id;
  const t = await call('POST', `/api/homework/${id}/done`, { done: true, today });
  assert.equal(t.data.done, 1);
  assert.equal((await call('GET', `/api/homework?today=${today}`)).data.done, 1);
  assert.equal((await call('POST', '/api/homework/aaaaaaaa/done', { done: true, today })).status, 404);
  const d = await call('DELETE', `/api/homework/${id}?today=${today}`);
  assert.equal(d.data.removed, 1); assert.equal(d.data.total, 1);
  server.close();
});
