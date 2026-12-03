import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { createMock, createOpenAI } from '../src/ai.js';
import { createApp } from '../src/server.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = (server) => new Promise((resolve) => server.close(resolve));
const post = (port, path, body) =>
  fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const PROFILE = { country: 'Sri Lanka', ageGroup: '18plus', situation: 'school' };

describe('server with the mock AI', () => {
  let server; let port;
  before(async () => {
    server = createApp({ ai: createMock(), now: () => new Date('2026-12-02T10:00:00Z'), log: () => {} });
    port = await listen(server);
  });
  after(() => close(server));

  test('config and static page, with security headers', async () => {
    const cfg = await (await fetch(`http://127.0.0.1:${port}/api/config`)).json();
    assert.equal(cfg.aiAvailable, true);
    const home = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  });

  test('path traversal and unknown files are refused', async () => {
    for (const p of ['/..%2f..%2fpackage.json', '/../package.json', '/%2e%2e/src/server.js', '/nope.html', '/%00']) {
      const r = await fetch(`http://127.0.0.1:${port}${p}`);
      assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`);
    }
  });

  test('classify: a clear exam goal is confirmed; a vague goal asks one clarifying question', async () => {
    const clear = await (await post(port, '/api/classify', { goal: 'Pass my A/L exam', profile: PROFILE })).json();
    assert.equal(clear.decision.action, 'confirm');
    assert.equal(clear.classification.domain, 'education_academic');
    const vague = await (await post(port, '/api/classify', { goal: 'be successful', profile: PROFILE })).json();
    assert.equal(vague.decision.action, 'clarify');
    assert.ok(vague.decision.question.length > 5);
    const again = await (await post(port, '/api/classify', { goal: 'be successful', clarification: 'still unsure', profile: PROFILE })).json();
    assert.equal(again.decision.action, 'choose');
  });

  test('classify rejects empty goals and bad profiles', async () => {
    const r = await post(port, '/api/classify', { goal: '', profile: { ...PROFILE, ageGroup: 'x' } });
    assert.equal(r.status, 400);
    const body = await r.json();
    assert.ok(body.errors.some((e) => e.field === 'goal'));
    assert.ok(body.errors.some((e) => e.field === 'profile.ageGroup'));
  });

  test('followups returns capped questions and skills', async () => {
    const r = await (await post(port, '/api/followups', {
      goal: 'Pass my A/L exam', profile: PROFILE, classification: { domain: 'education_academic', goalType: 'exam', risk: 'normal' },
    })).json();
    assert.equal(r.ok, true);
    assert.ok(r.questions.length >= 1 && r.questions.length <= 4);
    assert.ok(r.skills.length <= 5);
  });

  test('finish end to end', async () => {
    const r = await post(port, '/api/finish', {
      profile: { name: 'Nimal', ...PROFILE },
      goal: 'Pass my A/L exam',
      classification: { domain: 'education_academic', goalType: 'exam', clarity: 'clear', effortType: 'study', risk: 'normal', confidence: 0.9 },
      classificationConfirmed: true,
      details: [],
      skills: [{ name: 'Physics', rating: 3 }],
      life: {
        sleep: { bed: '22:30', wake: '05:30' },
        fixedBlocks: [{ label: 'School', days: ['mon', 'tue', 'wed', 'thu', 'fri'], start: '07:30', end: '14:00' }],
        familyRestHours: 2, essentialsHours: 3, focusTime: 'evening', restDay: 'sun', weeklyHoursWanted: 12, deadline: '2027-08-01',
      },
      timezone: 'Asia/Colombo',
    });
    const body = await r.json();
    assert.equal(r.status, 200, JSON.stringify(body));
    assert.equal(body.goalProfile.availability.hoursByLayer.sleep, 49);
  });

  test('finish returns every error at once with HTTP 400', async () => {
    const r = await post(port, '/api/finish', { goal: '', life: {} });
    assert.equal(r.status, 400);
    assert.ok((await r.json()).errors.length >= 5);
  });

  test('oversized and malformed bodies are rejected', async () => {
    const big = await post(port, '/api/finish', { junk: 'x'.repeat(40000) });
    assert.equal(big.status, 413);
    assert.equal((await big.json()).error, 'body_too_large');
    const bad = await fetch(`http://127.0.0.1:${port}/api/finish`, { method: 'POST', body: '{not json' });
    assert.equal(bad.status, 400);
    const wrongMethod = await fetch(`http://127.0.0.1:${port}/api/finish`, { method: 'PUT', body: '{}' });
    assert.equal(wrongMethod.status, 405);
  });
});

test('the AI endpoints are rate limited per IP', async () => {
  const server = createApp({ ai: createMock(), rateLimit: { windowMs: 60000, max: 2 }, log: () => {} });
  const port = await listen(server);
  const statuses = [];
  for (let i = 0; i < 3; i += 1) statuses.push((await post(port, '/api/classify', { goal: 'Pass my exam', profile: PROFILE })).status);
  await close(server);
  assert.deepEqual(statuses, [200, 200, 429]);
});

test('without any AI configured the AI endpoints say so clearly (503) and finish still works', async () => {
  const server = createApp({ ai: null, log: () => {} });
  const port = await listen(server);
  const r = await post(port, '/api/classify', { goal: 'Pass my exam', profile: PROFILE });
  assert.equal(r.status, 503);
  assert.equal((await post(port, '/api/finish', {})).status, 400);
  await close(server);
});

// ---------------------------------------------------------------- the real OpenAI client against a fake OpenAI
describe('OpenAI client against a fake OpenAI server', () => {
  let fake; let fakePort; let seen; let mode;
  before(async () => {
    fake = http.createServer((req, res) => {
      let data = '';
      req.on('data', (c) => { data += c; });
      req.on('end', () => {
        seen = { url: req.url, auth: req.headers.authorization, body: JSON.parse(data) };
        const wantsFollowups = seen.body.response_format.json_schema.name === 'goal_followups';
        const good = wantsFollowups
          ? { questions: [{ text: 'Which exam is it?', type: 'text', options: [] }], skills: [{ name: 'Physics' }] }
          : { domain: 'education_academic', goalType: 'exam', clarity: 'clear', effortType: 'study', risk: 'normal', confidence: 0.92, alternatives: [], clarifyingQuestion: '', summary: 'Pass the exam' };
        const respond = (status, payload) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); };
        if (mode === 'ok') return respond(200, { choices: [{ message: { content: JSON.stringify(good) } }] });
        if (mode === 'garbage') return respond(200, { choices: [{ message: { content: 'sure! here is your json' } }] });
        if (mode === 'outside-lists') return respond(200, { choices: [{ message: { content: JSON.stringify({ ...good, domain: 'hacking', goalType: 'evil', confidence: 5 }) } }] });
        if (mode === 'flaky-once') { mode = 'ok'; return respond(500, { error: 'boom' }); }
        if (mode === 'refusal') return respond(200, { choices: [{ message: { content: null, refusal: 'no' } }] });
        if (mode === 'down') return respond(503, { error: 'down' });
        return respond(400, { error: 'bad request' });
      });
    });
    fakePort = await listen(fake);
  });
  after(() => close(fake));

  const client = () => createOpenAI({ apiKey: 'sk-test-123', model: 'test-model', baseUrl: `http://127.0.0.1:${fakePort}/v1`, retryDelayMs: 1, timeoutMs: 2000 });

  test('sends a strict JSON-schema request with the key, and never sends the student name', async () => {
    mode = 'ok';
    const c = await client().classify({ goal: 'Pass my A/L exam', profile: { country: 'Sri Lanka', ageGroup: '18plus', situation: 'school' } });
    assert.equal(seen.url, '/v1/chat/completions');
    assert.equal(seen.auth, 'Bearer sk-test-123');
    assert.equal(seen.body.model, 'test-model');
    assert.equal(seen.body.response_format.type, 'json_schema');
    assert.equal(seen.body.response_format.json_schema.strict, true);
    assert.equal(seen.body.response_format.json_schema.schema.additionalProperties, false);
    assert.equal(c.domain, 'education_academic');
    assert.doesNotMatch(JSON.stringify(seen.body), /Nimal/);
  });

  test('the server never passes the name to the AI, even when the browser sends one', async () => {
    mode = 'ok';
    const server = createApp({ ai: client(), log: () => {} });
    const port = await listen(server);
    await post(port, '/api/classify', { goal: 'Pass my A/L exam', profile: { name: 'Nimal Perera', ...PROFILE } });
    await close(server);
    assert.doesNotMatch(JSON.stringify(seen.body), /Nimal|Perera/);
  });

  test('values outside the allowed lists are cleaned', async () => {
    mode = 'outside-lists';
    const c = await client().classify({ goal: 'x y z', profile: PROFILE });
    assert.equal(c.domain, 'other');
    assert.equal(c.goalType, 'other');
    assert.equal(c.confidence, 1);
  });

  test('one retry on a server error, then success', async () => {
    mode = 'flaky-once';
    const c = await client().classify({ goal: 'Pass my exam', profile: PROFILE });
    assert.equal(c.domain, 'education_academic');
  });

  test('garbage output twice -> the server falls back instead of failing the quiz', async () => {
    mode = 'garbage';
    const server = createApp({ ai: client(), log: () => {} });
    const port = await listen(server);
    const r = await (await post(port, '/api/classify', { goal: 'Pass my exam', profile: PROFILE })).json();
    assert.equal(r.aiFallback, true);
    assert.equal(r.decision.action, 'clarify');
    const f = await (await post(port, '/api/followups', { goal: 'Pass my exam', profile: PROFILE, classification: r.classification })).json();
    assert.equal(f.aiFallback, true);
    assert.ok(f.questions.length >= 3);
    await close(server);
  });

  test('OpenAI down (503) or refusing -> fallback, and the API key never appears in any response', async () => {
    for (const m of ['down', 'refusal']) {
      mode = m;
      const server = createApp({ ai: client(), log: () => {} });
      const port = await listen(server);
      const res = await post(port, '/api/classify', { goal: 'Pass my exam', profile: PROFILE });
      const text = await res.text();
      assert.equal(JSON.parse(text).aiFallback, true);
      assert.doesNotMatch(text, /sk-test/);
      await close(server);
    }
  });

  test('missing API key is refused at startup of the client', () => {
    assert.throws(() => createOpenAI({ apiKey: '' }), /OPENAI_API_KEY/);
  });
});
