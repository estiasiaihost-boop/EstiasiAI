import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanPdfLink } from '../src/images.js';
import { createApp } from '../src/server.js';
import { createMemoryDb } from '../src/db/memory.js';
import { createMock } from '../src/ai.js';

test('a PDF link must be https, on R2 (or an allowed host) and end with .pdf', () => {
  assert.equal(cleanPdfLink(''), '');
  assert.ok(cleanPdfLink('https://pub-abc123.r2.dev/papers/2019-bio.pdf'));
  assert.equal(cleanPdfLink('http://pub-abc123.r2.dev/a.pdf'), null);
  assert.equal(cleanPdfLink('https://evil.example.com/a.pdf'), null);
  assert.equal(cleanPdfLink('https://pub-abc123.r2.dev/a.html'), null);
  assert.equal(cleanPdfLink('https://user:pw@pub-abc123.r2.dev/a.pdf'), null);
  assert.equal(cleanPdfLink('https://files.mysite.lk/a.pdf'), null);
  assert.ok(cleanPdfLink('https://files.mysite.lk/a.pdf', ['files.mysite.lk']));
});

test('the owner adds PDF-only papers and students see the links', async () => {
  const db = createMemoryDb();
  const app = createApp({ ai: createMock(), db, auth: { mode: 'dev', async verify(t) { return { uid: `dev-${t.replace('dev:', '')}`, name: 'Ann' }; } }, adminToken: 'secret', log: () => {} });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (m, p, b, admin) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer dev:ann', ...(admin ? { 'x-admin-token': 'secret' } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, data: await r.json() }; };
  const good = { subject: 'Biology', year: 2019, medium: 'Sinhala', kind: 'mcq', paperUrl: 'https://pub-abc123.r2.dev/2019-bio.pdf', schemeUrl: 'https://pub-abc123.r2.dev/2019-bio-marking.pdf' };
  assert.equal((await call('POST', '/api/admin/pdf-papers', good, false)).status, 401); // no token
  assert.equal((await call('POST', '/api/admin/pdf-papers', { ...good, paperUrl: 'https://evil.example.com/a.pdf' }, true)).status, 400);
  assert.equal((await call('POST', '/api/admin/pdf-papers', { ...good, paperUrl: '', schemeUrl: '' }, true)).status, 400);
  assert.equal((await call('POST', '/api/admin/pdf-papers', { ...good, subject: 'Cooking' }, true)).status, 400);
  const saved = await call('POST', '/api/admin/pdf-papers', good, true);
  assert.equal(saved.status, 200);
  await call('POST', '/api/admin/pdf-papers', { ...good, schemeUrl: '' }, true); // same paper again replaces the links
  const mine = (await call('GET', '/api/pdf-papers?subject=Biology')).data.papers;
  assert.equal(mine.length, 1); assert.equal(mine[0].schemeUrl, '');
  assert.equal((await call('GET', '/api/pdf-papers?subject=Physics')).data.papers.length, 0);
  assert.equal((await call('GET', '/api/admin/pdf-papers', undefined, true)).data.papers.length, 1);
  assert.equal((await call('DELETE', `/api/admin/pdf-papers/${saved.data.id}`, undefined, true)).data.ok, true);
  assert.equal((await call('GET', '/api/pdf-papers?subject=Biology')).data.papers.length, 0);
  server.close();
});
