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
    assert.deepEqual(await verifier.verify(sign(good)), { uid: 'user-1', name: 'Priya Perera', email: '' });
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

  test('subscription page: peeking does not start the free days, paidUntil is shown', async () => {
    const peek = await call('GET', '/api/subscription?peek=1', undefined, 'dev:peeker');
    assert.equal(peek.status, 200);
    const d = await peek.json();
    assert.equal(d.state, 'none');
    assert.equal(d.paidUntil, null);
    assert.equal(d.payments, false);
    assert.equal((await (await call('GET', '/api/subscription?peek=1', undefined, 'dev:peeker')).json()).state, 'none'); // still not started
    assert.equal((await (await call('GET', '/api/subscription', undefined, 'dev:peeker')).json()).state, 'trial'); // opening Stories starts it
  });

  test('timetable: start time is validated, kept, and the day is laid out in order', async () => {
    const tok = 'dev:tt';
    const day = NOW.toISOString().slice(0, 10);
    const add = (body) => call('POST', '/api/tasks', { today: day, date: day, ...body }, tok);
    assert.equal((await add({ title: 'Bad time', minutes: 30, start: '25:99' })).status, 400);
    assert.equal((await add({ title: 'Physics paper', minutes: 60, start: '08:00' })).status, 201);
    const loose = await (await add({ title: 'Read notes', minutes: 30 })).json();
    assert.equal(loose.task.start ?? null, null);
    const tt = await (await call('GET', `/api/timetable?today=${day}&date=${day}&now=07:10`, undefined, tok)).json();
    assert.equal(tt.ok, true);
    assert.deepEqual(tt.items.map((i) => i.title), ['Read notes', 'Physics paper']); // loose task fits before 08:00? 07:10 -> 07:10..07:40
    assert.equal(tt.items[0].start, '07:10');
    assert.equal(tt.items[1].start, '08:00');
    // give the loose task its own time, then clear it again
    assert.equal((await call('PATCH', `/api/tasks/${loose.task.id}`, { start: '10:00', today: day }, tok)).status, 200);
    assert.equal((await call('PATCH', `/api/tasks/${loose.task.id}`, { start: '', today: day }, tok)).status, 200);
    assert.equal((await call('PATCH', `/api/tasks/${loose.task.id}`, { start: 'soon', today: day }, tok)).status, 400);
    assert.equal((await call('GET', `/api/timetable?today=${day}`, undefined, null)).status, 401);
  });

  test('week plan: make saves, generate places the wishes around fixed events', async () => {
    const tok = 'dev:wk';
    const plan = { wake: { all: '06:00', byDay: {} }, sleep: { all: '22:30', byDay: { sun: '22:00' } }, events: [{ day: 'mon', title: 'School', start: '07:30', end: '13:30' }] };
    assert.equal((await call('GET', '/api/weekplan', undefined, tok).then((r) => r.json())).plan, null);
    assert.equal((await call('PUT', '/api/weekplan', { ...plan, wake: { all: 'soon' } }, tok)).status, 400);
    const saved = await call('PUT', '/api/weekplan', plan, tok);
    assert.equal(saved.status, 200);
    const got = await (await call('GET', '/api/weekplan', undefined, tok)).json();
    assert.equal(got.plan.events[0].title, 'School');
    assert.ok(got.days.mon.some((b) => b.kind === 'event' && b.title === 'School'));
    assert.equal((await call('POST', '/api/weekplan/generate', { ...plan, wishes: '' }, tok)).status, 400);
    const gen = await (await call('POST', '/api/weekplan/generate', { ...plan, wishes: 'Physics, Chemistry' }, tok)).json();
    assert.equal(gen.ok, true);
    assert.equal(gen.placed, 6); // 2 activities x 3 sessions (mock reads each part as one activity)
    assert.equal(gen.plan.events.filter((e) => e.source === 'me').length, 1);
    assert.equal(gen.plan.events.filter((e) => e.source === 'auto').length, 6);
    assert.equal(gen.warnings.filter((w) => /overlaps/.test(w.message)).length, 0);
    // generating again replaces the earlier generated sessions, it does not pile them up
    const again = await (await call('POST', '/api/weekplan/generate', { ...gen.plan, wishes: 'Physics' }, tok)).json();
    assert.equal(again.plan.events.filter((e) => e.source === 'auto').length, 3);
    // ticking today's items
    const day = NOW.toISOString().slice(0, 10);
    const tick = (body) => call('POST', '/api/weekplan/done', { today: day, ...body }, tok);
    assert.equal((await tick({ date: '2020-01-01', key: 'mon|07:30|School', done: true })).status, 400); // not today
    assert.equal((await tick({ date: day, key: '', done: true })).status, 400);
    const t1 = await (await tick({ date: day, key: 'mon|07:30|School', done: true })).json();
    assert.deepEqual(t1.done[day], ['mon|07:30|School']);
    assert.deepEqual((await (await call('GET', '/api/weekplan', undefined, tok)).json()).done[day], ['mon|07:30|School']);
    assert.deepEqual((await (await tick({ date: day, key: 'mon|07:30|School', done: false })).json()).done[day], []);
    assert.equal((await call('POST', '/api/weekplan/done', { today: day, date: day, key: 'x', done: true }, 'dev:noplan')).status, 400); // no timetable yet
    assert.equal((await call('GET', '/api/weekplan', undefined, null)).status, 401);
  });

  test('teacher posts: need a pack, go only to students of that subject, owner can remove', async () => {
    const adm = { 'x-admin-token': 'secret-admin' };
    const post = (token, extra = {}) => call('POST', '/api/teacher/post', { subject: 'Chemistry', title: 'Chemistry class', description: 'Revision every Sunday', teacherName: 'Mr. Silva', contactLink: 'https://wa.me/94770000000', ...extra }, token);
    assert.equal((await post('dev:teach')).status, 402); // no pack yet
    assert.equal((await (await call('GET', '/api/teacher', undefined, 'dev:teach')).json()).credits, 0);
    assert.equal((await call('POST', '/api/admin/teacher-credits', { uid: 'nobody-here', pack: 'p1' }, null, adm)).status, 404);
    const tuid = (await (await call('GET', '/api/subscription?peek=1', undefined, 'dev:teach')).json()).uid;
    await call('POST', '/api/stream', { stream: 'Bio' }, 'dev:teach'); // makes sure the user has a stored profile
    const granted = await (await call('POST', '/api/admin/teacher-credits', { uid: tuid, pack: 'p1' }, null, adm)).json();
    assert.equal(granted.credits, 1);
    assert.equal((await post('dev:teach', { subject: 'Cooking' })).status, 400);
    assert.equal((await post('dev:teach', { contactLink: 'javascript:alert(1)' })).status, 400);
    const ok = await post('dev:teach');
    assert.equal(ok.status, 201);
    const created = await ok.json();
    assert.equal((await post('dev:teach')).status, 402); // the one post is used
    const mine = await (await call('GET', '/api/teacher', undefined, 'dev:teach')).json();
    assert.equal(mine.posts.length, 1);
    assert.equal(mine.posts[0].live, true);
    // who sees it
    await call('GET', '/api/me', undefined, 'dev:bioKid'); await call('POST', '/api/stream', { stream: 'Bio' }, 'dev:bioKid');
    await call('GET', '/api/me', undefined, 'dev:comKid'); await call('POST', '/api/stream', { stream: 'Commerce' }, 'dev:comKid');
    const feed = async (t) => (await (await call('GET', '/api/posts/my-feed', undefined, t)).json()).posts;
    assert.ok((await feed('dev:bioKid')).some((p) => p.subject === 'Chemistry' && p.sponsorName === 'Mr. Silva'));
    assert.ok(!(await feed('dev:comKid')).some((p) => p.subject === 'Chemistry'));
    // pay endpoint needs payments to be set up, and a known pack
    assert.equal((await call('POST', '/api/pay/pack', { pack: 'p1' }, 'dev:teach')).status, 503);
    // the owner can take it down
    assert.equal((await (await call('POST', '/api/admin/teacher-posts/remove', { id: created.id }, null, adm)).json()).ok, true);
    assert.ok(!(await feed('dev:bioKid')).some((p) => p.subject === 'Chemistry'));
  });

  test('ideas: free trial, locked after 7 days with a preview, admin grant opens them', async () => {
    assert.equal((await call('GET', '/api/ideas?lang=si', undefined, null)).status, 401);
    assert.equal((await call('GET', '/api/ideas?lang=en', undefined, 'dev:fresh')).status, 200); // first visit starts the free days
    const first = await (await call('GET', '/api/subscription', undefined, 'dev:trialguy')).json();
    assert.equal(first.state, 'trial');
    assert.equal((await call('GET', '/api/ideas?lang=en', undefined, 'dev:trialguy')).status, 200);
    await db.saveUser(first.uid, { sub: { trialStart: new Date(NOW.getTime() - 8 * 86400000).toISOString() } });
    const locked = await call('GET', '/api/ideas?lang=en', undefined, 'dev:trialguy');
    const lb = await locked.json();
    assert.equal(locked.status, 402);
    assert.equal(lb.preview.length, 3);
    assert.equal(lb.stories, undefined);
    assert.equal((await call('POST', '/api/admin/subscription', { uid: first.uid }, null)).status, 401);
    const g = await call('POST', '/api/admin/subscription', { uid: first.uid, days: 30 }, null, { 'x-admin-token': 'secret-admin' });
    assert.equal((await g.json()).state, 'active');
    const open = await (await call('GET', '/api/ideas?lang=ta', undefined, 'dev:trialguy')).json();
    assert.equal(open.stories.length, 10); // 13 stories from 2 books fill the 10-story day
  });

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

describe('past papers over HTTP', () => {
  let server; let port;
  const call = (method, path, body, token = 'dev:ann', extra = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined,
    });
  const PAPER = {
    year: 2025, subject: 'Biology', medium: 'English', type: 'mcq',
    questions: ['A', 'B', 'C', 'D'].map((x, i) => ({ text: `Q${x}`, options: ['1', '2', '3', '4', '5'], answer: i + 1, lesson: i < 2 ? 'Cells' : 'Genetics', explanation: `why ${x}` })),
  };
  before(async () => {
    server = createApp({ ai: null, db: createMemoryDb(), auth: createDevVerifier(), adminToken: 'secret-admin', now: () => NOW, log: () => {} });
    port = await listen(server);
  });
  after(() => close(server));

  test('only the owner can upload a paper; bad papers are explained', async () => {
    assert.equal((await call('POST', '/api/admin/papers', PAPER, null, { 'x-admin-token': 'wrong' })).status, 401);
    assert.equal((await call('POST', '/api/admin/papers', { ...PAPER, medium: 'x' }, null, { 'x-admin-token': 'secret-admin' })).status, 400);
    const ok = await call('POST', '/api/admin/papers', PAPER, null, { 'x-admin-token': 'secret-admin' });
    assert.equal(ok.status, 201);
    assert.equal((await ok.json()).paper.id, 'biology-2025-english-mcq');
  });

  test('login is needed; the question list never contains answers or explanations', async () => {
    assert.equal((await call('GET', '/api/papers', undefined, null)).status, 401);
    const list = await (await call('GET', '/api/papers?subject=biology&year=2025')).json();
    assert.equal(list.papers.length, 1);
    const raw = await (await call('GET', '/api/papers/biology-2025-english-mcq/questions')).text();
    assert.ok(!/answer|explanation|why /.test(raw), 'answers leaked: ' + raw);
    assert.equal(JSON.parse(raw).questions.length, 4);
  });

  test('lesson by lesson: lesson list, wrong quiz, submit across papers, progress sticks', async () => {
    const adm = { 'x-admin-token': 'secret-admin' };
    await call('POST', '/api/admin/papers', { ...PAPER, year: 2024 }, null, adm); // a 2nd paper with the same lessons
    const lessons = await (await call('GET', '/api/lessons?subject=Biology', undefined, 'dev:lea')).json();
    assert.deepEqual(lessons.lessons.map((l) => [l.lesson, l.total, l.correct, l.wrong]), [['Cells', 4, 0, 0], ['Genetics', 4, 0, 0]]); // 2 papers x 2 questions
    assert.equal((await call('GET', '/api/lessons/quiz?subject=Biology&lesson=Cells&mode=wrong', undefined, 'dev:lea')).status, 404); // nothing wrong yet
    const quiz = await (await call('GET', '/api/lessons/quiz?subject=Biology&lesson=Cells&mode=full', undefined, 'dev:lea')).json();
    assert.equal(quiz.questions.length, 4);
    assert.equal(quiz.seconds, 4 * 144);
    assert.ok(!/why |"answer"/.test(JSON.stringify(quiz)), 'quiz leaked an answer');
    // the two 2025 questions are answered right (Q1 = option 1, Q2 = option 2), the two 2024 ones wrong
    const sorted = quiz.questions;
    const answers = {}; sorted.forEach((q) => { answers[q.id] = q.paperId.includes('2025') ? q.number : 5; });
    const res = await (await call('POST', '/api/lessons/submit', { subject: 'Biology', lesson: 'Cells', answers, seconds: 100, today: TODAY, questionIds: sorted.map((q) => q.id) }, 'dev:lea')).json();
    assert.deepEqual([res.total, res.correct, res.percent], [4, 2, 50]);
    const after = await (await call('GET', '/api/lessons?subject=Biology', undefined, 'dev:lea')).json();
    assert.deepEqual(after.lessons.find((l) => l.lesson === 'Cells'), { lesson: 'Cells', total: 4, correct: 2, wrong: 2, percent: 50 });
    const wrongQuiz = await (await call('GET', '/api/lessons/quiz?subject=Biology&lesson=Cells&mode=wrong', undefined, 'dev:lea')).json();
    assert.equal(wrongQuiz.questions.length, 2); // the two 2024 questions
    assert.equal(wrongQuiz.seconds, 2 * 144);
    // the paper pages see the same progress: 2025 has 2 of 4 right (50%), 2024 has none
    const sum = await (await call('GET', `/api/papers-summary?today=${TODAY}`, undefined, 'dev:lea')).json();
    assert.equal(sum.byPaper['biology-2025-english-mcq'].done, 50);
    assert.equal(sum.byPaper['biology-2025-english-mcq'].mark, null); // never sat the full paper
    assert.equal(sum.bySubject.Biology.averageDone, 25); // (50 + 0) / 2 papers
    // the year view marks the questions that are already right
    const paperQs = await (await call('GET', '/api/papers/biology-2025-english-mcq/questions', undefined, 'dev:lea')).json();
    assert.equal(paperQs.correctIds.length, 2);
    // a wrong answer later does not undo a right one
    const q1 = sorted.find((q) => q.number === 1 && q.paperId.includes('2025'));
    await call('POST', '/api/lessons/submit', { subject: 'Biology', lesson: 'Cells', answers: { [q1.id]: 4 }, questionIds: [q1.id], today: TODAY }, 'dev:lea');
    const again = await (await call('GET', '/api/lessons?subject=Biology', undefined, 'dev:lea')).json();
    assert.equal(again.lessons.find((l) => l.lesson === 'Cells').correct, 2);
    assert.equal((await call('POST', '/api/lessons/submit', { subject: 'Biology', lesson: 'Nope', answers: {} }, 'dev:lea')).status, 404);
    await call('DELETE', '/api/admin/papers/biology-2024-english-mcq', undefined, null, adm);
  });

  test('analyze: today numbers, lesson table, comparison stays hidden with few students, and nothing leaks', async () => {
    const d = await (await call('GET', `/api/analyze/papers?today=${TODAY}`, undefined, 'dev:lea')).json();
    assert.equal(d.today.questions, 5); // 4 + 1 answered today
    assert.equal(d.streak.current, 1);
    assert.equal(d.days.length, 14);
    assert.equal(d.comparison.ready, false);
    assert.equal(d.unlock.lesson, 20);
    assert.ok(d.unlock.answered >= 4);
    const les = await (await call('GET', `/api/analyze/lessons?subject=Biology&today=${TODAY}`, undefined, 'dev:lea')).json();
    assert.equal(les.medium, 'English');
    assert.ok(les.lessons.every((l) => l.peerPercent === null)); // not enough students yet
    assert.ok(les.lessons.find((l) => l.lesson === 'Cells'));
    const bob = await (await call('GET', `/api/analyze/papers?today=${TODAY}`, undefined, 'dev:bob')).json();
    assert.equal(bob.today.questions, 0); // another student sees none of lea's numbers
    assert.ok(!JSON.stringify(d).includes('dev:'), 'a student id leaked');
    assert.equal((await call('GET', '/api/analyze/papers', undefined, null)).status, 401);
  });

  test('structured paper: upload, the list never shows points, marking adds ticks up, Analyze counts it', async () => {
    const adm = { 'x-admin-token': 'secret-admin' };
    const paper = { year: 2023, subject: 'Biology', medium: 'Sinhala', type: 'structured', questions: [{ number: 1, section: 'A', outOf: 100, lesson: 'Genetics',
      parts: [{ label: '(a)', text: 'Name two', points: [{ text: 'secret one', marks: 1 }, { text: 'secret two', marks: 1 }] }, { label: '(b)', text: 'Any 1 of 2', marks: 1, points: [{ text: 'x', marks: 1 }, { text: 'y', marks: 1 }] }] }] };
    assert.equal((await call('POST', '/api/admin/papers', paper, 'dev:ann')).status, 401); // students cannot upload
    const up = await call('POST', '/api/admin/papers', paper, null, adm);
    assert.equal(up.status, 201);
    const bad = await call('POST', '/api/admin/papers', { ...paper, questions: [{ ...paper.questions[0], lesson: '' }] }, null, adm);
    assert.equal(bad.status, 400);
    const id = 'biology-2023-sinhala-structured';
    const list = await (await call('GET', '/api/structured?subject=Biology', undefined, 'dev:sam')).json();
    assert.deepEqual(list.papers.map((p) => [p.id, p.marked]), [[id, 0]]);
    assert.equal((await (await call('GET', '/api/papers?subject=Biology', undefined, 'dev:sam')).json()).papers.every((p) => p.type === 'mcq'), true); // the MCQ list is not mixed up
    const raw = await (await call('GET', `/api/structured/${id}`, undefined, 'dev:sam')).text();
    assert.ok(!raw.includes('secret'), 'points leaked before marking');
    const scheme = await (await call('POST', `/api/structured/${id}/reveal`, { number: 1 }, 'dev:sam')).json();
    assert.equal(scheme.scheme.parts[0].points[0].text, 'secret one');
    assert.equal((await call('POST', `/api/structured/${id}/reveal`, { number: 7 }, 'dev:sam')).status, 404);
    const mark = await (await call('POST', `/api/structured/${id}/mark`, { number: 1, ticks: { '0.0': true, '1.0': true, '1.1': true, '5.5': true }, seconds: 60, today: TODAY }, 'dev:sam')).json();
    assert.deepEqual([mark.points, mark.maxPoints, mark.mark], [2, 3, 66.7]); // (a) 1 of 2, (b) capped at 1
    const back = await (await call('GET', `/api/structured/${id}`, undefined, 'dev:sam')).json();
    assert.equal(back.marks[1].mark, 66.7);
    assert.deepEqual((await (await call('POST', `/api/structured/${id}/reveal`, { number: 1 }, 'dev:sam')).json()).ticks, { '0.0': true, '1.0': true, '1.1': true }); // ticks come back for the next time
    const an = await (await call('GET', `/api/analyze/papers?today=${TODAY}`, undefined, 'dev:sam')).json();
    assert.deepEqual([an.structured.count, an.structured.averagePercent], [1, 67]);
    assert.equal((await (await call('GET', `/api/analyze/papers?today=${TODAY}`, undefined, 'dev:bob')).json()).structured.count, 0); // another student sees none of sam's
    assert.equal((await call('GET', '/api/structured/biology-2025-english-mcq', undefined, 'dev:sam')).status, 404); // an MCQ paper is not a structured one
    await call('DELETE', `/api/admin/papers/${id}`, undefined, null, adm);
  });

  test('see-answer, submit (marking + lesson table), retry subset, and progress numbers', async () => {
    const { questions } = await (await call('GET', '/api/papers/biology-2025-english-mcq/questions')).json();
    const rev = await (await call('POST', '/api/papers/biology-2025-english-mcq/reveal', { questionId: questions[0].id })).json();
    assert.equal(rev.correctAnswer, 0); // 0-based: option 1
    assert.equal(rev.explanation, 'why A');
    const answers = { [questions[0].id]: 1, [questions[1].id]: 1, [questions[2].id]: 3 }; // A right, B wrong, C right, D blank
    const res = await (await call('POST', '/api/papers/biology-2025-english-mcq/submit', { answers, seconds: 90, today: TODAY })).json();
    assert.deepEqual([res.correct, res.wrong, res.unanswered, res.percent], [2, 1, 1, 50]);
    const wrong = res.review.filter((r) => !r.isCorrect).map((r) => r.id);
    const retry = await (await call('POST', '/api/papers/biology-2025-english-mcq/submit', { answers: { [questions[1].id]: 2 }, questionIds: wrong, today: TODAY })).json();
    assert.equal(retry.total, 2);
    assert.equal(retry.correct, 1);
    const sum = await (await call('GET', `/api/papers-summary?today=${TODAY}`)).json();
    assert.equal(sum.attempts, 2);
    assert.equal(sum.streakDays, 1);
    const mineSub = sum.bySubject.Biology;
    assert.deepEqual([mineSub.attempts, mineSub.papersDone], [2, 1]);
    assert.equal(sum.byPaper['biology-2025-english-mcq'].done, 75); // 3 of 4 questions have been answered correctly at some point
    assert.equal((await call('GET', `/api/papers-summary?today=${TODAY}`, undefined, 'dev:bob').then((r) => r.json())).attempts, 0); // another student sees none of ann's
    assert.equal((await call('POST', '/api/papers/biology-2025-english-mcq/submit', { answers: { nope: 1 } })).status, 400);
    assert.equal((await call('GET', '/api/papers/missing/questions')).status, 404);
    // owner can list and delete a paper
    assert.equal((await call('GET', '/api/admin/papers')).status, 401);
    const adm = { 'x-admin-token': 'secret-admin' };
    const base = `http://127.0.0.1:${port}`;
    const listed = await (await fetch(`${base}/api/admin/papers`, { headers: adm })).json();
    assert.equal(listed.papers.length, 1);
    assert.equal((await fetch(`${base}/api/admin/papers/biology-2025-english-mcq`, { method: 'DELETE' })).status, 401);
    assert.equal((await fetch(`${base}/api/admin/papers/biology-2025-english-mcq`, { method: 'DELETE', headers: adm })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/papers/biology-2025-english-mcq`, { method: 'DELETE', headers: adm })).status, 404);
    assert.equal((await call('GET', '/api/papers/biology-2025-english-mcq/questions')).status, 404);
    // stream: unknown before, saved after, four valid streams only
    assert.equal((await (await call('GET', '/api/me')).json()).stream, null);
    assert.equal((await call('POST', '/api/stream', { stream: 'Arts' })).status, 400);
    assert.equal((await call('POST', '/api/stream', { stream: '__proto__' })).status, 400);
    const st = await (await call('POST', '/api/stream', { stream: 'Maths' })).json();
    assert.deepEqual(st.subjects, ['Combined Maths', 'Physics', 'Chemistry']);
    assert.deepEqual((await (await call('GET', '/api/me')).json()).subjects, ['Combined Maths', 'Physics', 'Chemistry']);
  });
});

describe('PayHere notify end to end', () => {
  test('a signed form-encoded notify grants 30 days once; a forged one does nothing', async () => {
    const db = createMemoryDb();
    const cfg = { merchantId: '1230000', secret: 'sec', publicUrl: 'https://x.lk', sandbox: true };
    const server = createApp({ ai: null, db, auth: createDevVerifier(), adminToken: '', payhere: cfg, now: () => NOW, log: () => {} });
    const port = await listen(server);
    try {
      await db.saveUser('dev-kim', { sub: { trialStart: new Date(NOW.getTime() - 9 * 86400000).toISOString() } });
      const start = await (await fetch(`http://127.0.0.1:${port}/api/pay/start`, { method: 'POST', headers: { Authorization: 'Bearer dev:kim', 'Content-Type': 'application/json' }, body: '{}' })).json();
      assert.equal(start.fields.amount, '300.00');
      const md5 = (s) => crypto.createHash('md5').update(s).digest('hex').toUpperCase();
      const p = { merchant_id: '1230000', order_id: start.fields.order_id, payhere_amount: '300.00', payhere_currency: 'LKR', status_code: '2', payment_id: 'pay1' };
      const sig = md5(`${p.merchant_id}${p.order_id}${p.payhere_amount}${p.payhere_currency}${p.status_code}${md5('sec')}`);
      const post = (extra) => fetch(`http://127.0.0.1:${port}/api/pay/notify`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...p, md5sig: sig, ...extra }).toString() });
      assert.equal((await post({ md5sig: 'F'.repeat(32) })).status, 400);
      assert.equal((await db.getUser('dev-kim')).sub.paidUntil, undefined);
      assert.equal((await post({})).status, 200);
      const first = (await db.getUser('dev-kim')).sub.paidUntil;
      assert.ok(first);
      await post({}); // same payment id again
      assert.equal((await db.getUser('dev-kim')).sub.paidUntil, first);
    } finally { await close(server); }
  });
});

describe('support token', () => {
  test('a helper token can look up and activate subscriptions but cannot touch papers', async () => {
    const db = createMemoryDb();
    const server = createApp({ ai: null, db, auth: createDevVerifier(), adminToken: 'owner', supportToken: 'helper', now: () => NOW, log: () => {} });
    const port = await listen(server);
    try {
      await db.saveUser('dev-lee', { sub: { trialStart: new Date(NOW.getTime() - 9 * 86400000).toISOString() } });
      const h = (t) => ({ 'x-admin-token': t, 'Content-Type': 'application/json' });
      const base = `http://127.0.0.1:${port}`;
      assert.equal((await fetch(`${base}/api/admin/subscription?uid=dev-lee`, { headers: h('nope') })).status, 401);
      assert.equal((await (await fetch(`${base}/api/admin/subscription?uid=dev-lee`, { headers: h('helper') })).json()).state, 'expired');
      const g = await (await fetch(`${base}/api/admin/subscription`, { method: 'POST', headers: h('helper'), body: JSON.stringify({ uid: 'dev-lee', days: 30 }) })).json();
      assert.equal(g.state, 'active');
      assert.equal((await fetch(`${base}/api/admin/papers`, { headers: h('helper') })).status, 401);
      assert.equal((await fetch(`${base}/api/admin/papers`, { headers: h('owner') })).status, 200);
    } finally { await close(server); }
  });
});

describe('pasted stories', () => {
  test('a pasted story is saved, shows in Ideas for subscribers, can be replaced and deleted', async () => {
    const db = createMemoryDb();
    const server = createApp({ ai: null, db, auth: createDevVerifier(), adminToken: 'owner', supportToken: 'helper', now: () => NOW, log: () => {} });
    const port = await listen(server);
    const base = `http://127.0.0.1:${port}`;
    const h = (t) => ({ 'x-admin-token': t, 'Content-Type': 'application/json' });
    try {
      const text = '### 07. Pasted story\nline 1\nline 2\nline 3\nline 4\nFinal thought: done';
      assert.equal((await fetch(`${base}/api/admin/stories`, { method: 'POST', headers: h('bad'), body: JSON.stringify({ lang: 'en', book: 'Deep Work', text }) })).status, 401);
      const pv = await (await fetch(`${base}/api/admin/stories`, { method: 'POST', headers: h('helper'), body: JSON.stringify({ lang: 'en', book: 'Deep Work', text, dryRun: true }) })).json();
      assert.equal(pv.preview[0].title, 'Pasted story'); assert.ok(pv.preview[0].warnings.includes('Very short story'));
      assert.equal((await (await fetch(`${base}/api/admin/stories`, { headers: h('helper') })).json()).stories.length, 0); // a preview saves nothing
      const add = await (await fetch(`${base}/api/admin/stories`, { method: 'POST', headers: h('helper'), body: JSON.stringify({ lang: 'en', book: 'Deep Work', text }) })).json();
      assert.deepEqual(add.added, ['Pasted story']);
      await fetch(`${base}/api/admin/stories`, { method: 'POST', headers: h('helper'), body: JSON.stringify({ lang: 'en', book: 'Deep Work', text }) }); // same again
      const ideas = await (await fetch(`${base}/api/ideas?lang=en`, { headers: { Authorization: 'Bearer dev:reader' } })).json();
      assert.ok(ideas.stories.filter((r) => r[0] === 'Pasted story').length <= 1); // never twice; the day shows 10 of the 14
      assert.ok(ideas.stories.some((r) => r[2] === 'Deep Work') && ideas.stories.some((r) => r[2] === 'Atomic Habits')); // two books, both shown (max 2 per book)
      const sinhala = await (await fetch(`${base}/api/ideas?lang=si`, { headers: { Authorization: 'Bearer dev:reader' } })).json();
      assert.equal(sinhala.stories.length, 10);
      const list = await (await fetch(`${base}/api/admin/stories`, { headers: h('helper') })).json();
      assert.equal(list.stories.length, 1);
      assert.equal((await fetch(`${base}/api/admin/stories/${list.stories[0].id}`, { method: 'DELETE', headers: h('helper') })).status, 200);
      assert.equal((await (await fetch(`${base}/api/admin/stories`, { headers: h('helper') })).json()).stories.length, 0);
    } finally { await close(server); }
  });
});

describe('streak API', () => {
  test('reading a story counts for today and the streak shows it', async () => {
    const db = createMemoryDb();
    const server = createApp({ ai: null, db, auth: createDevVerifier(), now: () => NOW, log: () => {} });
    const port = await listen(server);
    const base = `http://127.0.0.1:${port}`;
    const auth = { Authorization: 'Bearer dev:fire', 'Content-Type': 'application/json' };
    try {
      assert.equal((await fetch(`${base}/api/streak`)).status, 401);
      const before = await (await fetch(`${base}/api/streak?today=2026-03-10`, { headers: auth })).json();
      assert.equal(before.current, 0);
      assert.equal((await fetch(`${base}/api/streak/read`, { method: 'POST', headers: auth, body: JSON.stringify({ today: '2026-03-10' }) })).status, 200);
      await fetch(`${base}/api/streak/read`, { method: 'POST', headers: auth, body: JSON.stringify({ today: '2026-03-10' }) });
      const after = await (await fetch(`${base}/api/streak?today=2026-03-10`, { headers: auth })).json();
      assert.equal(after.current, 1); assert.equal(after.todayDone, true);
    } finally { await close(server); }
  });
});

describe('saved stories and weekly report', () => {
  test('save, list and remove a story; locked users are refused; weekly works', async () => {
    const db = createMemoryDb();
    const server = createApp({ ai: null, db, auth: createDevVerifier(), now: () => NOW, log: () => {} });
    const port = await listen(server);
    const base = `http://127.0.0.1:${port}`;
    const auth = { Authorization: 'Bearer dev:saver', 'Content-Type': 'application/json' };
    try {
      const ideas = await (await fetch(`${base}/api/ideas?lang=en`, { headers: auth })).json();
      const title = ideas.stories[0][0];
      assert.equal((await fetch(`${base}/api/saved`, { method: 'POST', headers: auth, body: JSON.stringify({ lang: 'en', title: 'nope' }) })).status, 404);
      assert.equal((await fetch(`${base}/api/saved`, { method: 'POST', headers: auth, body: JSON.stringify({ lang: 'en', title }) })).status, 200);
      const list = await (await fetch(`${base}/api/saved`, { headers: auth })).json();
      assert.equal(list.saved.length, 1); assert.equal(list.saved[0].title, title); assert.ok(list.saved[0].body.length > 50);
      await fetch(`${base}/api/saved`, { method: 'POST', headers: auth, body: JSON.stringify({ lang: 'en', title, on: false }) });
      assert.equal((await (await fetch(`${base}/api/saved`, { headers: auth })).json()).saved.length, 0);
      await db.saveUser('dev-saver', { sub: { trialStart: new Date(NOW.getTime() - 9 * 86400000).toISOString() } });
      assert.equal((await fetch(`${base}/api/saved`, { headers: auth })).status, 402);
      const w = await (await fetch(`${base}/api/weekly?today=2026-03-10`, { headers: auth })).json();
      assert.equal(w.ok, true); assert.equal(w.thisWeek.tasksDone, 0);
    } finally { await close(server); }
  });
});

describe('legal pages', () => {
  test('terms, privacy, refund and contact are public and use the owner details', async () => {
    const server = createApp({ ai: null, db: createMemoryDb(), auth: createDevVerifier(), now: () => NOW, log: () => {}, legalEnv: { OWNER_NAME: 'Test <Owner>', CONTACT_EMAIL: 'help@example.lk' } });
    const port = await listen(server);
    try {
      for (const p of ['terms', 'privacy', 'refund', 'contact']) {
        const res = await fetch(`http://127.0.0.1:${port}/${p}`);
        assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /text\/html/);
        const html = await res.text();
        assert.ok(html.includes('help@example.lk')); assert.ok(!html.includes('Test <Owner>')); // escaped
      }
      const contact = await (await fetch(`http://127.0.0.1:${port}/contact`)).text();
      assert.ok(!contact.includes('Phone')); // no phone set, so no phone line
      assert.ok((await (await fetch(`http://127.0.0.1:${port}/refund`)).text()).includes('Rs 300'));
    } finally { await close(server); }
  });
});
