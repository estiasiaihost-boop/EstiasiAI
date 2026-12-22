import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fallbackStudy, numbered, validateStudy } from '../src/study.js';
import { createApp } from '../src/server.js';
import { createMemoryDb } from '../src/db/memory.js';
import { createMock } from '../src/ai.js';

test('a study session needs a subject, a date and a real sentence', () => {
  const ok = validateStudy({ subject: 'Chemistry', transcript: 'The s block has groups one and two.', date: '2026-12-22', lang: 'si', studyMin: 25, explainSec: 200 }, ['Biology', 'Chemistry']);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.lang, 'si');
  assert.ok(validateStudy({ subject: 'Maths', transcript: 'The s block has groups one and two.', date: '2026-12-22' }, ['Chemistry']).errors.length);
  assert.ok(validateStudy({ subject: 'Chemistry', transcript: 'short', date: '2026-12-22' }, ['Chemistry']).errors.length);
  assert.ok(validateStudy({ subject: 'Chemistry', transcript: 'The s block has groups one and two.' }, ['Chemistry']).errors.length);
  assert.equal(validateStudy({ subject: 'Chemistry', transcript: 'The s block has groups one and two.', date: '2026-12-22', lang: 'xx', studyMin: 99 }, []).value.studyMin, 25);
});

test('days and lessons are numbered from the first day studied', () => {
  const list = [{ id: 'a', date: '2026-12-22', at: '2026-12-22T05:00:00Z' }, { id: 'b', date: '2026-12-20', at: '2026-12-20T05:00:00Z' }, { id: 'c', date: '2026-12-22', at: '2026-12-22T08:00:00Z' }];
  const n = numbered(list, { newestFirst: false });
  assert.deepEqual(n.map((x) => [x.id, x.day, x.lesson]), [['b', 1, 1], ['a', 2, 1], ['c', 2, 2]]);
});

test('without AI the summary is the first sentences', () => {
  const f = fallbackStudy({ transcript: 'The s block has two groups. Group one is alkali metals. They are very reactive.', hint: 's block' });
  assert.equal(f.title, 's block'); assert.equal(f.summary.length, 3);
});

test('the student saves a lesson, lists it, and deletes it', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: createMock(), db, auth: { mode: 'dev', async verify(t) { return { uid: `dev-${t.replace('dev:', '')}`, name: 'Ann' }; } }, adminToken: 'x' });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer dev:ann' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, data: await r.json() }; };
  await db.saveUser('dev-ann', { stream: 'Bio' });
  const subjects = (await call('GET', '/api/study')).data.subjects;
  assert.ok(subjects.length);
  const body = { subject: subjects[0], transcript: 'The s block has two groups. Group one is alkali metals.', date: '2026-12-22', lang: 'en', studyMin: 25, explainSec: 150 };
  const a = await call('POST', '/api/study', body);
  assert.equal(a.status, 201); assert.equal(a.data.session.day, 1); assert.equal(a.data.session.lesson, 1); assert.equal(a.data.session.transcript, undefined);
  const b = await call('POST', '/api/study', body);
  assert.equal(b.data.session.lesson, 2);
  assert.equal((await call('POST', '/api/study', { ...body, transcript: 'no' })).status, 400);
  const list = (await call('GET', '/api/study')).data.sessions;
  assert.equal(list.length, 2); assert.equal(list[0].lesson, 2);
  assert.equal((await call('DELETE', `/api/study/${a.data.session.id}`)).data.removed, 1);
  assert.equal((await call('GET', '/api/study')).data.sessions.length, 1);
  server.close();
});
