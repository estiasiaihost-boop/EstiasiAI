import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { createApp } from '../src/server.js';
import { createMemoryDb } from '../src/db/memory.js';

const sample = fs.readFileSync(new URL('./fixtures/ai-weeks-1-5.txt', import.meta.url), 'utf8');
async function boot() {
  const app = createApp({ ai: {}, db: createMemoryDb(), auth: { verify: async () => null }, adminToken: 'tok', now: () => new Date('2026-12-19T10:00:00Z'), log: () => {} });
  const server = app.listen ? app : null;
  return server;
}
test('research admin page and routes', async (t) => {
  const app = await boot();
  const srv = app.listen ? app : null;
  if (!srv) return t.skip('createApp does not return a server');
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const H = { 'content-type': 'application/json', 'x-admin-token': 'tok' };
  const post = (u, b) => fetch(base + u, { method: 'POST', headers: H, body: JSON.stringify(b) }).then(async (r) => ({ s: r.status, d: await r.json() }));
  assert.equal((await fetch(`${base}/api/admin/research`)).status, 401);
  assert.equal((await post('/api/admin/research', { topic: 99, text: sample })).s, 400);
  const dry = await post('/api/admin/research', { topic: 1, text: sample, dryRun: true });
  assert.equal(dry.d.ok, true); assert.equal(dry.d.reports.length, 5);
  assert.equal((await post('/api/admin/research', { topic: 1, text: 'junk' })).s, 400);
  const add = await post('/api/admin/research', { topic: 1, text: sample });
  assert.deepEqual(add.d.added, [1, 2, 3, 4, 5]);
  const again = await post('/api/admin/research', { topic: 1, text: sample, dryRun: true });
  assert.ok(again.d.reports.every((r) => r.replaces));
  const list = await fetch(`${base}/api/admin/research`, { headers: H }).then((r) => r.json());
  assert.equal(list.topics[0].count, 5); assert.equal(list.topics[1].count, 0); assert.equal(list.topics[0].missing[0], '6-52');
  const view = await fetch(`${base}/api/admin/research/topic/1`, { headers: H }).then((r) => r.json());
  assert.equal(view.weeks.length, 5); assert.equal(view.weeks[0].days.length, 7);
  assert.equal((await fetch(`${base}/api/admin/research/topic/1`)).status, 401);
  assert.equal((await fetch(`${base}/api/admin/research/1-3`, { method: 'DELETE', headers: H })).status, 200);
  assert.equal((await fetch(`${base}/api/admin/research/1-3`, { method: 'DELETE', headers: H })).status, 404);
  assert.equal((await fetch(`${base}/Adminpage/research.html`)).status, 200);
  srv.close();
});

test('student research: one topic per account, done days, change request', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: {}, db, auth: { verify: async (t) => ({ uid: `dev-${t.replace('dev:', '')}`, name: 'x' }) }, adminToken: 'tok', now: () => new Date('2026-12-19T10:00:00Z'), log: () => {} });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const A = { 'content-type': 'application/json', 'x-admin-token': 'tok' };
  const U = { 'content-type': 'application/json', authorization: 'Bearer dev:kamal' };
  const j = (u, m = 'GET', b, h = U) => fetch(base + u, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }).then(async (r) => ({ s: r.status, d: await r.json() }));
  await j('/api/admin/research', 'POST', { topic: 1, text: sample }, A);
  let r = await j('/api/research');
  assert.equal(r.d.topics[0].count, 5); assert.equal(r.d.topics[0].state, 'live'); assert.equal(r.d.topics[1].state, 'soon'); assert.equal(r.d.mine, null);
  assert.equal((await j('/api/research/choose', 'POST', { topic: 2 })).s, 400); // no week yet: locked
  assert.equal((await j('/api/research/choose', 'POST', { topic: 1 })).s, 200);
  assert.equal((await j('/api/research/choose', 'POST', { topic: 2 })).s, 400); // one research only
  const w = await j('/api/research/week/1');
  assert.equal(w.d.week.days.length, 7);
  assert.equal((await j('/api/research/done', 'POST', { week: 1, day: 1 })).s, 200);
  assert.equal((await j('/api/research/done', 'POST', { week: 1, day: 9 })).s, 400);
  r = await j('/api/research'); assert.deepEqual(r.d.mine.done, ['1-1']);
  assert.equal((await j('/api/research/request', 'POST', { reason: 'short' })).s, 400);
  assert.equal((await j('/api/research/request', 'POST', { reason: 'I want to study space science instead' })).s, 200);
  assert.equal((await j('/api/research')).d.mine.request.status, 'waiting');
  // another account is not affected
  const other = await fetch(`${base}/api/research`, { headers: { ...U, authorization: 'Bearer dev:nimal' } }).then((x) => x.json());
  assert.equal(other.mine, null);
  app.close();
});

test('admin approves a change request: topic is free again, old progress is kept', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: {}, db, auth: { verify: async (t) => ({ uid: `dev-${t.replace('dev:', '')}`, name: 'x' }) }, adminToken: 'tok', now: () => new Date('2026-12-19T10:00:00Z'), log: () => {} });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const A = { 'content-type': 'application/json', 'x-admin-token': 'tok' };
  const j = (u, m = 'GET', b, h = { 'content-type': 'application/json', authorization: 'Bearer dev:kamal' }) => fetch(base + u, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }).then(async (r) => ({ s: r.status, d: await r.json() }));
  await db.saveUser('dev-kamal', { research: { topic: 2, done: { '1-1': true }, startedAt: 'x' } });
  assert.equal((await j('/api/research/request', 'POST', { reason: 'I want another topic please' })).s, 200);
  const list = await j('/api/admin/research/requests', 'GET', null, A);
  assert.equal(list.d.requests.length, 1); assert.equal(list.d.requests[0].days, 1);
  assert.equal((await j('/api/admin/research/decide', 'POST', { uid: 'dev-kamal', approve: false }, A)).s, 200);
  assert.equal((await j('/api/research')).d.mine.request.status, 'rejected');
  assert.equal((await j('/api/research/request', 'POST', { reason: 'Please let me change it' })).s, 200);
  assert.equal((await j('/api/admin/research/decide', 'POST', { uid: 'dev-kamal', approve: true }, A)).s, 200);
  assert.equal((await j('/api/research')).d.mine, null);
  assert.equal((await db.getUser('dev-kamal')).research.history[0].topic, 2);
  assert.equal((await j('/api/admin/research/decide', 'POST', { uid: 'dev-kamal', approve: true }, A)).s, 404);
  app.close();
});

test('original PDFs: admin attaches, students get a short link, bad files are refused', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: {}, db, auth: { verify: async (t) => ({ uid: `dev-${t.replace('dev:', '')}`, name: 'x' }) }, adminToken: 'tok', now: () => new Date('2026-12-19T10:00:00Z'), log: () => {} });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const A = { 'content-type': 'application/json', 'x-admin-token': 'tok' };
  const U = { 'content-type': 'application/json', authorization: 'Bearer dev:kamal' };
  await db.upsertPaper({ id: 'bio-2020-en', subject: 'Biology', year: 2020, medium: 'English', type: 'mcq', questionCount: 0, lessons: [] }, []);
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF');
  const up = (b, id = 'bio-2020-en') => fetch(`${base}/api/admin/papers/${id}/pdf`, { method: 'POST', headers: A, body: JSON.stringify(b) });
  assert.equal((await up({ kind: 'paper', data: pdf.toString('base64') }, 'nope')).status, 404);
  assert.equal((await up({ kind: 'other', data: pdf.toString('base64') })).status, 400);
  assert.equal((await up({ kind: 'paper', data: Buffer.from('hello world').toString('base64') })).status, 400); // not a PDF
  assert.equal((await fetch(`${base}/api/admin/papers/bio-2020-en/pdf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await up({ kind: 'paper', name: 'p.pdf', data: pdf.toString('base64') })).status, 200);
  assert.equal((await up({ kind: 'scheme', name: 's.pdf', data: pdf.toString('base64') })).status, 200);
  const list = await fetch(`${base}/api/papers?subject=Biology`, { headers: U }).then((r) => r.json());
  assert.equal(list.papers[0].pdfs.paper.name, 'p.pdf'); assert.ok(list.papers[0].pdfs.scheme);
  assert.equal(JSON.stringify(list).includes('JVBER'), false); // the file itself is never in a list
  const link = await fetch(`${base}/api/papers/bio-2020-en/pdf-link`, { method: 'POST', headers: U, body: JSON.stringify({ kind: 'scheme' }) }).then((r) => r.json());
  const file = await fetch(base + link.url);
  assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await fetch(`${base}/api/pdf/${'0'.repeat(36)}`)).status, 404);
  assert.equal((await fetch(`${base}/api/papers/bio-2020-en/pdf-link`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/admin/papers/bio-2020-en/scheme/pdf`, { method: 'DELETE', headers: A })).status, 200);
  assert.equal((await fetch(`${base}/api/papers/bio-2020-en/pdf-link`, { method: 'POST', headers: U, body: JSON.stringify({ kind: 'scheme' }) })).status, 404);
  await fetch(`${base}/api/admin/papers/bio-2020-en`, { method: 'DELETE', headers: A }); // deleting the paper removes its PDFs
  assert.equal(await db.getPaperPdf('bio-2020-en', 'paper'), null);
  app.close();
});

test('"I want this paper": counted once per student, ranked for the admin', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: {}, db, auth: { verify: async (t) => ({ uid: `dev-${t.replace('dev:', '')}`, name: 'x' }) }, adminToken: 'tok', now: () => new Date('2026-12-19T10:00:00Z'), log: () => {} });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (n) => ({ 'content-type': 'application/json', authorization: `Bearer dev:${n}` });
  const ask = (n, b) => fetch(`${base}/api/paper-requests`, { method: 'POST', headers: as(n), body: JSON.stringify(b) }).then((r) => r.status);
  await db.upsertPaper({ id: 'bio-2020-en', subject: 'Biology', year: 2020, medium: 'English', type: 'mcq', questionCount: 0, lessons: [] }, []);
  const want = { subject: 'Biology', year: 2019, kind: 'mcq', medium: 'English' };
  assert.equal(await ask('kamal', want), 200);
  assert.equal(await ask('kamal', want), 200); // again by the same student: still one
  assert.equal(await ask('nimal', want), 200);
  assert.equal(await ask('nimal', { ...want, year: 2018, kind: 'structured' }), 200);
  assert.equal(await ask('nimal', { ...want, year: 2020 }), 400); // the app already has it
  assert.equal(await ask('nimal', { ...want, subject: 'Cooking' }), 400);
  assert.equal(await ask('nimal', { ...want, year: 1800 }), 400);
  assert.equal(await ask('nimal', { ...want, medium: 'French' }), 400);
  assert.equal((await fetch(`${base}/api/paper-requests`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(want) })).status, 401);
  const mine = await fetch(`${base}/api/paper-requests`, { headers: as('kamal') }).then((r) => r.json());
  assert.deepEqual(mine.mine, ['Biology|2019|mcq|English']);
  const list = await fetch(`${base}/api/admin/paper-requests`, { headers: { 'x-admin-token': 'tok' } }).then((r) => r.json());
  assert.deepEqual(list.requests.map((r) => [r.year, r.kind, r.count]), [[2019, 'mcq', 2], [2018, 'structured', 1]]);
  assert.equal((await fetch(`${base}/api/admin/paper-requests`)).status, 401);
  app.close();
});
