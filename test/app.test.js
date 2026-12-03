import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createMock } from '../src/ai.js';
import { createDevVerifier, createFirebaseVerifier } from '../src/auth.js';
import { createMemoryDb } from '../src/db/memory.js';
import { postsForUser, validatePost } from '../src/posts.js';
import { createApp } from '../src/server.js';
import { computeStats } from '../src/stats.js';
import { keywordCategory, resolveToday, validateTaskInput } from '../src/tasks.js';

const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const close = (s) => new Promise((r) => s.close(r));
const NOW = new Date('2026-12-03T10:00:00Z');
const TODAY = '2026-12-03';

// ------------------------------------------------------------------ stats (the 4 graphs)
describe('stats', () => {
  const t = (date, status, minutes = 30, category = 'study') => ({ date, status, minutes, category });
  test('per day, time by category, completion %, streak', () => {
    const tasks = [
      t('2026-12-03', 'done', 30, 'study'), t('2026-12-03', 'pending', 20), // today: pending is not "missed" yet
      t('2026-12-02', 'done', 60, 'work'), t('2026-12-02', 'done', 15, 'study'),
      t('2026-12-01', 'pending', 40), // past + pending = missed
      t('2026-11-30', 'done', 10, 'health'),
    ];
    const s = computeStats(tasks, { today: TODAY, days: 7 });
    assert.equal(s.perDay.length, 7);
    assert.deepEqual(s.perDay.at(-1), { date: TODAY, done: 1, missed: 0, pending: 1, total: 2 });
    assert.equal(s.perDay.find((d) => d.date === '2026-12-01').missed, 1);
    assert.deepEqual(s.timeByCategory[0], { category: 'work', minutes: 60 });
    assert.equal(s.timeByCategory.find((c) => c.category === 'study').minutes, 45);
    assert.deepEqual(s.completion, { done: 4, missed: 1, pending: 1, total: 6, percent: 80 });
    assert.deepEqual(s.streak, { current: 2, longest: 2 }); // Dec 3 and Dec 2; Dec 1 broke it
  });
  test('streak is not broken by a day that is not over yet, and is 0 when yesterday was empty', () => {
    assert.equal(computeStats([t('2026-12-02', 'done')], { today: TODAY, days: 7 }).streak.current, 1);
    assert.equal(computeStats([t('2026-12-01', 'done')], { today: TODAY, days: 7 }).streak.current, 0);
    assert.equal(computeStats([], { today: TODAY, days: 7 }).completion.percent, null);
  });
  test('longest streak looks further back than the window', () => {
    const tasks = ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04'].map((d) => t(d, 'done'));
    assert.equal(computeStats(tasks, { today: TODAY, days: 7 }).streak.longest, 4);
  });
});

describe('task rules', () => {
  test('validation: needs title, date, whole minutes; category must be in the list', () => {
    assert.equal(validateTaskInput({ title: ' ', date: 'x', minutes: 1.5 }, { today: TODAY }).errors.length, 3);
    assert.equal(validateTaskInput({ title: 'Read', date: TODAY, minutes: 30, category: 'hacking' }, { today: TODAY }).errors[0].field, 'category');
    assert.equal(validateTaskInput({ title: 'Read', date: '2031-01-01', minutes: 30 }, { today: TODAY }).errors[0].field, 'date');
    assert.equal(validateTaskInput({}, { today: TODAY, partial: true }).errors.length, 1);
  });
  test('keyword categories and trusting the client date only within 2 days', () => {
    assert.equal(keywordCategory('Go to the gym'), 'health');
    assert.equal(keywordCategory('Email the client'), 'work');
    assert.equal(keywordCategory('xyzzy'), 'other');
    assert.equal(resolveToday('2026-12-04', NOW), '2026-12-04');
    assert.equal(resolveToday('2030-01-01', NOW), TODAY);
    assert.equal(resolveToday('nonsense', NOW), TODAY);
  });
});

// ------------------------------------------------------------------ Firebase token verification (fake Google certificates)
describe('Firebase token verifier', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  const sign = (payload, key = privateKey, kid = 'k1', alg = 'RS256') => {
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const data = `${enc({ alg, kid, typ: 'JWT' })}.${enc(payload)}`;
    return `${data}.${crypto.sign('RSA-SHA256', Buffer.from(data), key).toString('base64url')}`;
  };
  const good = { sub: 'user-1', aud: 'proj', iss: 'https://securetoken.google.com/proj', iat: 1780000000, exp: 1780003600, name: 'Priya Perera' };
  const clock = () => 1780000100 * 1000;
  let fetches = 0;
  const fetchImpl = async () => {
    fetches += 1;
    return { ok: true, json: async () => ({ k1: pem }), headers: { get: () => 'public, max-age=3600' } };
  };
  const v = () => createFirebaseVerifier({ projectId: 'proj', fetchImpl, now: clock });

  test('accepts a valid token, and caches the certificates', async () => {
    const verifier = v();
    assert.deepEqual(await verifier.verify(sign(good)), { uid: 'user-1', name: 'Priya Perera' });
    await verifier.verify(sign(good));
    assert.equal(fetches <= 2, true);
  });
  test('rejects: wrong signature, expired, wrong project, wrong issuer, alg none, garbage', async () => {
    const verifier = v();
    const bad = [
      sign(good, other.privateKey), sign({ ...good, exp: 1780000000 }), sign({ ...good, aud: 'other' }),
      sign({ ...good, iss: 'https://evil.example/proj' }), sign({ ...good, sub: '' }), sign(good, privateKey, 'k1', 'none'),
      sign(good, privateKey, 'unknown-kid'), 'a.b.c', 'garbage', '',
    ];
    for (const token of bad) await assert.rejects(() => verifier.verify(token), /Error|bad|expired|wrong|unknown/i);
  });
  test('dev verifier only accepts dev:<name>', async () => {
    const d = createDevVerifier();
    assert.equal((await d.verify('dev:ann')).uid, 'dev-ann');
    await assert.rejects(() => d.verify('ann'));
    await assert.rejects(() => d.verify('dev:../x'));
  });
});

// ------------------------------------------------------------------ the API with a memory database and dev login
describe('tasks, stats, posts API', () => {
  let server; let port; let db;
  const call = (method, path, body, token = 'dev:ann', extra = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
  before(async () => {
    db = createMemoryDb();
    server = createApp({ ai: createMock(), db, auth: createDevVerifier(), adminToken: 'secret-admin', now: () => NOW, log: () => {} });
    port = await listen(server);
  });
  after(() => close(server));

  test('everything private needs a valid login', async () => {
    for (const [m, p] of [['GET', '/api/tasks'], ['POST', '/api/tasks'], ['GET', '/api/stats'], ['GET', '/api/posts/my-feed'], ['GET', '/api/me']]) {
      assert.equal((await call(m, p, m === 'POST' ? { title: 'x' } : undefined, null)).status, 401, `${m} ${p}`);
    }
    assert.equal((await call('GET', '/api/tasks', undefined, 'garbage')).status, 401);
  });

  test('add a task: category is guessed, bad input explained', async () => {
    const r = await call('POST', '/api/tasks', { title: 'Go to the gym', minutes: 45, today: TODAY });
    const b = await r.json();
    assert.equal(r.status, 201);
    assert.equal(b.task.category, 'health');
    assert.equal(b.task.status, 'pending');
    assert.equal(b.task.date, TODAY);
    const bad = await call('POST', '/api/tasks', { title: '', minutes: 0 });
    assert.equal(bad.status, 400);
    assert.ok((await bad.json()).errors.length >= 2);
  });

  test('list, mark done, change category, delete; past pending shows as missed', async () => {
    const mk = async (body) => (await (await call('POST', '/api/tasks', body)).json()).task;
    const past = await mk({ title: 'Read a book', minutes: 20, date: '2026-12-01', today: TODAY });
    const t = await mk({ title: 'Write the report', minutes: 60, today: TODAY });
    let list = await (await call('GET', `/api/tasks?from=2026-12-01&to=${TODAY}&today=${TODAY}`)).json();
    assert.equal(list.tasks.find((x) => x.id === past.id).status, 'missed');
    const done = await (await call('PATCH', `/api/tasks/${t.id}`, { status: 'done' })).json();
    assert.equal(done.task.status, 'done');
    const recat = await (await call('PATCH', `/api/tasks/${t.id}`, { category: 'creative' })).json();
    assert.equal(recat.task.category, 'creative');
    assert.equal((await call('PATCH', `/api/tasks/${t.id}`, { status: 'flying' })).status, 400);
    assert.equal((await call('DELETE', `/api/tasks/${past.id}`)).status, 200);
    assert.equal((await call('DELETE', `/api/tasks/${past.id}`)).status, 404);
    list = await (await call('GET', `/api/tasks?today=${TODAY}`)).json();
    assert.ok(list.tasks.every((x) => x.date === TODAY));
  });

  test('one user can never see, change or delete another user’s tasks', async () => {
    const mine = (await (await call('POST', '/api/tasks', { title: 'Private thing', minutes: 10, today: TODAY }, 'dev:bob')).task) || null;
    const created = await (await call('POST', '/api/tasks', { title: 'Bob secret', minutes: 10, today: TODAY }, 'dev:bob')).json();
    const id = created.task.id;
    assert.equal((await call('PATCH', `/api/tasks/${id}`, { status: 'done' }, 'dev:ann')).status, 404);
    assert.equal((await call('DELETE', `/api/tasks/${id}`, undefined, 'dev:ann')).status, 404);
    const annList = await (await call('GET', `/api/tasks?today=${TODAY}`, undefined, 'dev:ann')).json();
    assert.ok(!annList.tasks.some((x) => x.title.includes('Bob')));
    assert.equal(mine, null);
  });

  test('stats endpoint returns the four graphs', async () => {
    const s = await (await call('GET', `/api/stats?days=7&today=${TODAY}`)).json();
    assert.equal(s.perDay.length, 7);
    assert.ok(Array.isArray(s.timeByCategory));
    assert.ok('percent' in s.completion);
    assert.ok(s.streak.current >= 1); // Ann finished a task today above
  });

  test('50 tasks a day is the cap', async () => {
    for (let i = 0; i < 50; i += 1) await call('POST', '/api/tasks', { title: `t${i}`, minutes: 5, date: '2026-11-20', today: TODAY }, 'dev:cap');
    const r = await call('POST', '/api/tasks', { title: 'one too many', minutes: 5, date: '2026-11-20', today: TODAY }, 'dev:cap');
    assert.equal(r.status, 400);
  });

  test('finish saves the quiz result for a logged-in user; /api/me then knows it', async () => {
    const quiz = {
      profile: { name: 'Ann', country: 'Sri Lanka', ageGroup: '18plus', situation: 'working' }, goal: 'Become a software engineer',
      classification: { domain: 'career', goalType: 'outcome', clarity: 'clear', effortType: 'mixed', risk: 'normal', confidence: 0.9 }, classificationConfirmed: true,
      details: [], skills: [{ name: 'Core knowledge', rating: 3 }],
      life: { sleep: { bed: '23:00', wake: '06:30' }, fixedBlocks: [], familyRestHours: 2, essentialsHours: 3, focusTime: 'evening', restDay: 'sun', weeklyHoursWanted: 8 },
      timezone: 'Asia/Colombo',
    };
    const anon = await (await call('POST', '/api/finish', quiz, null)).json();
    assert.equal(anon.saved, false);
    const r = await (await call('POST', '/api/finish', quiz)).json();
    assert.equal(r.saved, true);
    const me = await (await call('GET', '/api/me')).json();
    assert.equal(me.hasProfile, true);
    assert.equal(me.profile.situation, 'working');
    assert.equal((await (await call('GET', '/api/me', undefined, 'dev:nobody')).json()).hasProfile, false);
    assert.equal((await call('POST', '/api/finish', quiz, 'bad-token')).status, 401);
  });

  test('posts: only the owner can add; users see only posts that target them', async () => {
    const post = { title: 'IELTS classes', description: 'Evening batch', sponsorName: 'Bright Academy', contactLink: 'https://example.com/join', target: { countries: ['sri lanka'], situations: ['working'], domains: ['career'] } };
    assert.equal((await call('POST', '/api/admin/posts', post)).status, 401);
    assert.equal((await call('POST', '/api/admin/posts', post, null, { 'x-admin-token': 'wrong' })).status, 401);
    assert.equal((await call('POST', '/api/admin/posts', { ...post, contactLink: 'javascript:alert(1)' }, null, { 'x-admin-token': 'secret-admin' })).status, 400);
    assert.equal((await call('POST', '/api/admin/posts', post, null, { 'x-admin-token': 'secret-admin' })).status, 201);
    await call('POST', '/api/admin/posts', { title: 'A/L tuition', description: 'Bio stream', sponsorName: 'Mr. Silva', target: { situations: ['school'] } }, null, { 'x-admin-token': 'secret-admin' });
    const ann = await (await call('GET', '/api/posts/my-feed')).json();
    assert.deepEqual(ann.posts.map((p) => p.title), ['IELTS classes']);
    const stranger = await (await call('GET', '/api/posts/my-feed', undefined, 'dev:nobody')).json();
    assert.deepEqual(stranger.posts, []);
  });

  test('admin posts are refused when no ADMIN_TOKEN is configured', async () => {
    const s = createApp({ ai: null, db: createMemoryDb(), auth: createDevVerifier(), adminToken: '', log: () => {} });
    const p = await listen(s);
    const r = await fetch(`http://127.0.0.1:${p}/api/admin/posts`, { method: 'POST', headers: { 'x-admin-token': '' }, body: '{}' });
    await close(s);
    assert.equal(r.status, 401);
  });

  test('without a database or login configured the private endpoints say so (503)', async () => {
    const s = createApp({ ai: null, log: () => {} });
    const p = await listen(s);
    const r = await fetch(`http://127.0.0.1:${p}/api/tasks`, { headers: { Authorization: 'Bearer x' } });
    const r2 = await fetch(`http://127.0.0.1:${p}/api/tasks`);
    await close(s);
    assert.equal(r.status, 503);
    assert.equal(r2.status, 401);
  });
});

test('post targeting rules', () => {
  const posts = [
    { id: '1', title: 'all', description: 'd', sponsorName: 's', target: {} },
    { id: '2', title: 'lk only', description: 'd', sponsorName: 's', target: { countries: ['sri lanka'] } },
    { id: '3', title: 'expired', description: 'd', sponsorName: 's', target: {}, endsAt: '2026-01-01' },
    { id: '4', title: 'off', description: 'd', sponsorName: 's', target: {}, active: false },
  ];
  assert.deepEqual(postsForUser(posts, { profile: { country: 'Sri Lanka' } }, TODAY).map((p) => p.id), ['1', '2']);
  assert.deepEqual(postsForUser(posts, null, TODAY).map((p) => p.id), ['1']);
  assert.equal(validatePost({ title: 'a', description: 'b', sponsorName: 'c', target: { domains: ['nonsense'] } }).value.target.domains.length, 0);
});
