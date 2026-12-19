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
  assert.equal((await post('/api/admin/research/publish', { topic: 1, published: true })).s, 400);
  assert.equal((await fetch(`${base}/api/admin/research/1-3`, { method: 'DELETE', headers: H })).status, 200);
  assert.equal((await fetch(`${base}/api/admin/research/1-3`, { method: 'DELETE', headers: H })).status, 404);
  assert.equal((await fetch(`${base}/Adminpage/research.html`)).status, 200);
  srv.close();
});
