// Dependency-free Node server. It serves the quiz page and holds the OpenAI key (never sent to the browser).
import { STREAMS } from './streams.js';
import { cleanPdfLink, cspImageHosts } from './images.js';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAI } from './ai.js';
import { LIMITS, TASK_CATEGORIES, TASK_LIMITS } from './constants.js';
import { AuthError } from './auth.js';
import { buildGoalProfile } from './finish.js';
import { decideClassification } from './flow.js';
import { AiError, fallbackClassification, fallbackFollowups } from './sanitize.js';
import crypto from 'node:crypto';
import { lessonAnalysis, paperAnalysis, paperDetail, subjectAnalysis } from './analyze.js';
import { cleanTicks, markStructured, publicStructured, schemeOf, structuredAnalysis, validateStructuredImport } from './structured.js';
import { applyProgress, lessonTable, progressEntries, SECONDS_PER_QUESTION, MEDIUMS, markMcq, publicQuestion, summarizeAttempts, validatePaperImport, validateSubmission } from './papers.js';
import { postsForUser, validatePost } from './posts.js';
import { PACKS, POST_DAYS, TEACHER_SUBJECTS, addCredits, spendCredit, teacherPostRow, teacherStatus, validateTeacherPost } from './teacher.js';
import { computeStats } from './stats.js';
import { buildTimetable, isHHMM, toMinutes } from './timetable.js';
import { cleanWishItems, fallbackWishes, generateEvents, layoutWeek, validateWeekPlan } from './weekplan.js';
import { blocksFor, dayCodeOf, kindOf, mondayOf, plainEvents, weekDates, weekEventsFor, addDaysIso } from './overrides.js';
import { dropExtras, missingTasks, pastWorkStatus, placeItems, quickPlan, validatePastWork, validateQuick } from './advanced.js';
import { bookShape, plannedUpTo, topUpBooks, updateDone, validateBook } from './books.js';
import { TOPICS, coverage, inspectResearchUpload } from './research.js';
import { parseSixSection, looksSixSection } from './storyrules.js';
import { dailyStories, LABELS, parseMultiLanguage, parseStories, storyToIdea } from './stories.js';
import { checkoutFields, ENDPOINTS, verifyNotify } from './payhere.js';
import { grantDays, subscriptionStatus, PAID_DAYS } from './subscription.js';
import { addReadDay, learningStreak } from './streak.js';
import { weeklyReport } from './weekly.js';
import { inspectPaper } from './paperrules.js';
import { MODES, clock, endState, fallbackPoints, isClock, startState, toMin, weekFacts } from './runrules.js';
import { MAX_SESSIONS, cleanStudyResult, fallbackStudy, numbered, validateStudy } from './study.js';
import { MAX_HOMEWORK, homeworkView, setDone, validateHomework } from './homework.js';
import { LEGAL_PAGES, renderLegal } from './legal.js';
import { addDays, categorizeTask, effectiveStatus, isIsoDate, resolveToday, validateTaskInput } from './tasks.js';
import { validateGoalText, validateProfile, clean } from './validate.js';

const IDEAS = Object.fromEntries(['en', 'si', 'ta'].map((l) => [l, JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'ideas', `${l}.json`), 'utf8'))]));
const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://www.gstatic.com https://apis.google.com; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; media-src 'self' blob:; img-src 'self' data: https://lh3.googleusercontent.com " + cspImageHosts() + "; " +
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com; " +
    "frame-src https://*.firebaseapp.com https://accounts.google.com; base-uri 'none'; form-action 'self' https://www.payhere.lk https://sandbox.payhere.lk; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
const MAX_BODY = 32 * 1024;
const MAX_BIG_BODY = 3 * 1024 * 1024; // paper and story imports
const MAX_PDF = 8 * 1024 * 1024; // one original paper or marking scheme PDF (sent as base64, so the body limit is a third bigger)
const MAX_PDF_BODY = Math.ceil(MAX_PDF * 1.4);

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': isJson ? 'application/json; charset=utf-8' : headers['Content-Type'] || 'text/plain; charset=utf-8',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function readJson(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (c) => {
      if (tooBig) return; // discard the rest; the 413 response closes the connection
      size += c.length;
      if (size > limit) {
        tooBig = true;
        chunks.length = 0;
        reject(new HttpError(413, 'body_too_large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooBig) return;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        if (String(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) resolve(Object.fromEntries(new URLSearchParams(text)));
        else resolve(JSON.parse(text || '{}'));
      } catch {
        reject(new HttpError(400, 'invalid_json'));
      }
    });
    req.on('error', () => reject(new HttpError(400, 'read_error')));
  });
}

/** Per-IP limit on AI calls so a stranger cannot run up the OpenAI bill. */
function makeLimiter({ windowMs, max }, now) {
  const hits = new Map();
  return (ip) => {
    const t = now().getTime();
    const recent = (hits.get(ip) || []).filter((x) => t - x < windowMs);
    if (recent.length >= max) {
      hits.set(ip, recent);
      return false;
    }
    recent.push(t);
    hits.set(ip, recent);
    return true;
  };
}

const profileForAi = (p) => ({ country: p.country, ageGroup: p.ageGroup, situation: p.situation }); // the name never leaves the server

export function createApp({
  ai, db = null, auth = null, adminToken = '', supportToken = '', webConfig = null, payhere = null, legalEnv = {},
  now = () => new Date(), rateLimit = { windowMs: 10 * 60 * 1000, max: 40 }, log = console.error,
} = {}) {
  const allow = makeLimiter(rateLimit, now);

  async function currentUser(req, { required = true } = {}) {
    const header = req.headers.authorization;
    if (!header) {
      if (required) throw new HttpError(401, 'login_required');
      return null;
    }
    if (!auth) throw new HttpError(503, 'auth_not_configured');
    const m = /^Bearer (.+)$/.exec(header);
    try {
      if (!m) throw new AuthError('bad_token');
      return await auth.verify(m[1]);
    } catch (e) {
      if (e instanceof AuthError) throw new HttpError(401, e.code === 'certs_unavailable' ? 'auth_unavailable' : 'invalid_login');
      throw e;
    }
  }
  // Overrides + book sessions of a user. bookState tops up the book sessions (this week and the next 7) and saves them when they changed.
  const stateOf = (doc) => ({ overrides: doc?.planOverrides || { days: {}, weeks: {} }, bookSessions: doc?.bookSessions || {}, books: doc?.books || [], extras: doc?.extras || {} });
  async function bookState(uid, doc, today, onlyMondays = null, { force = false } = {}) {
    const st = stateOf(doc);
    if (!doc?.weekPlan || !st.books.length) return { ...st, unplaced: [] };
    const m0 = mondayOf(today);
    const horizon = Array.from({ length: 8 }, (_, i) => addDaysIso(m0, 7 * i));
    const forced = force ? horizon : (onlyMondays || []).filter((m) => m >= m0);
    const r = topUpBooks({ plan: doc.weekPlan, overrides: st.overrides, books: st.books, bookSessions: st.bookSessions, extras: st.extras }, today, { weeks: 8, force: forced });
    for (const m of onlyMondays || []) if (m >= m0 && !r.bookSessions[m]) r.bookSessions[m] = [];
    if (JSON.stringify(r.bookSessions) !== JSON.stringify(st.bookSessions)) await needDb().saveUser(uid, { bookSessions: r.bookSessions });
    return { ...st, bookSessions: r.bookSessions, unplaced: r.unplaced };
  }
  const bookView = (b, today) => {
    const sh = bookShape(b);
    const onPlan = plannedUpTo(b, mondayOf(today));
    return { id: b.id, title: b.title, subject: b.subject || '', unitName: b.unitName || '', kind: b.kind || 'book', base: b.base || 0, percentOnPlan: Math.round((onPlan / b.total) * 100), percentStart: Math.round(((b.base || 0) / b.total) * 100), total: b.total, unit: b.unit, start: b.start, end: b.end, sessionsPerWeek: b.sessionsPerWeek, minutes: b.minutes, weeks: sh.weeks, perWeek: sh.perWeek, plannedByNow: plannedUpTo(b, mondayOf(today)) };
  };
  // Advance: what the page needs in one go.
  const nowMinOf = (at) => (isClock(at) ? toMin(at) : null);
  const advView = (doc, today) => {
    const st = stateOf(doc);
    return { missing: doc.weekPlan ? missingTasks(doc.weekPlan, st, doc, today) : [], pastWork: (doc.pastWork || []).map((it) => ({ ...it, ...pastWorkStatus(it, st.extras, doc.planDone) })), quick: doc.planQuick || null, extras: st.extras, overrides: st.overrides, bookSessions: st.bookSessions };
  };
  const pruneExtras = (extras, today) => Object.fromEntries(Object.entries(extras).filter(([d]) => d >= addDays(today, -21)));
  const needPlan = async (req, res, today) => {
    const user = await currentUser(req);
    const doc = await needDb().getUser(user.uid);
    if (!doc?.weekPlan) { send(res, 400, { ok: false, errors: [{ field: 'plan', message: 'Make your timetable first.' }] }); return null; }
    return { user, doc, today };
  };
  // The user's state without the active quick table (a new quick table replaces the old one). asPatch: the fields to save.
  const quickBase = (doc, asPatch = false) => {
    const st = stateOf(doc); const q = doc.planQuick;
    const days = Object.fromEntries(Object.entries(st.overrides.days).filter(([, v]) => !q || v.quick !== q.id));
    const base = { overrides: { days, weeks: st.overrides.weeks }, extras: q ? dropExtras(st.extras, q.id, '0000-00-00') : st.extras, bookSessions: st.bookSessions, books: st.books };
    return asPatch ? { planOverrides: base.overrides, extras: base.extras } : base;
  };
  const needDb = () => {
    if (!db) throw new HttpError(503, 'db_not_configured');
    return db;
  };
  const query = (req) => new URL(req.url, 'http://localhost').searchParams;
  // All questions of a subject (optionally one medium) from every uploaded paper, each marked with its paper's year and id.
  const subjectQuestions = async (database, subject, medium) => {
    const list = await database.listPapers({ subject, medium: MEDIUMS.includes(medium) ? medium : undefined, type: 'mcq' });
    const out = [];
    for (const p of list) for (const q of await database.listQuestions(p.id)) out.push({ ...q, year: p.year });
    return out;
  };
  // Original paper / marking scheme PDFs: which paper has which (flags only, never the file).
  const withPdfs = async (papers) => {
    const map = new Map();
    for (const f of await needDb().listPaperPdfs()) map.set(f.paperId, { ...(map.get(f.paperId) || {}), [f.kind]: { name: f.name, size: f.size } });
    return papers.map((p) => (map.has(p.id) ? { ...p, pdfs: map.get(p.id) } : p));
  };
  const pdfLinks = new Map(); // short-lived links: the PDF opens in a new tab, where no Authorization header can be sent
  const needAdmin = (req) => {
    const given = Buffer.from(String(req.headers['x-admin-token'] || ''));
    const real = Buffer.from(adminToken || '');
    if (!real.length || given.length !== real.length || !crypto.timingSafeEqual(given, real)) throw new HttpError(401, 'admin_only');
  };
  // A second, weaker token for helpers: it can only look up and activate subscriptions, nothing else.
  const needSupport = (req) => {
    const given = Buffer.from(String(req.headers['x-admin-token'] || ''));
    const ok = [adminToken, supportToken].some((t) => { const real = Buffer.from(t || ''); return real.length && given.length === real.length && crypto.timingSafeEqual(given, real); });
    if (!ok) throw new HttpError(401, 'admin_only');
  };
  // Stories pasted on the admin page join the built-in "stories" group (same title: the pasted one wins; a language with none falls back to Sinhala).
  const withStories = async (database, groups, lang) => {
    const all = await database.listStories();
    let mine = all.filter((x) => x.lang === lang);
    for (const alt of ['si', 'en', 'ta']) if (!mine.length) mine = all.filter((x) => x.lang === alt); // no stories in this language: show the ones we have
    if (!mine.length) return groups;
    mine.sort((a, b) => (a.n - b.n) || String(a.addedAt).localeCompare(String(b.addedAt)));
    const base = groups.find((g) => g.k === 'stories') || { k: 'stories', c: LABELS[lang].name, i: [] };
    const have = new Set(mine.map((x) => x.title));
    const items = [...base.i.filter((r) => !have.has(r[0])), ...mine.map((x) => storyToIdea(x, String(x.addedAt || '').slice(0, 10) || '2026-12-11'))];
    return [{ ...base, c: LABELS[lang].name, i: items }, ...groups.filter((g) => g.k !== 'stories')];
  };
  const checkId = (id) => {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new HttpError(404, 'not_found');
    return id;
  };

  // [method, path (string or RegExp with one capture = :id), needs a JSON body?, handler]
  const routes = [
    ['GET', '/api/config', false, async (ctx) => send(ctx.res, 200, {
      aiAvailable: Boolean(ai), provider: ai?.provider || null, maxFollowups: LIMITS.maxAiFollowups, maxSkills: LIMITS.maxSkills,
      auth: { mode: auth?.mode || 'none', firebase: auth?.mode === 'firebase' ? webConfig : null },
      dbAvailable: Boolean(db), categories: TASK_CATEGORIES, taskLimits: TASK_LIMITS,
    })],

    ['GET', '/api/me', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      return send(res, 200, { ok: true, name: doc?.profile?.name || user.name, hasProfile: Boolean(doc?.goalProfile), profile: doc?.profile || null, goal: doc?.goal || null, stream: doc?.stream || null, subjects: STREAMS[doc?.stream] || null });
    }],

    // Subscription: Rs 300 per month, 7 days free from the first visit. Past Papers are free; Ideas need access.
    ['GET', '/api/subscription', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      let doc = await database.getUser(user.uid);
      const peek = query(req).get('peek') === '1'; // the Subscription page only looks: the free days start at the first visit to Stories
      if (!peek && !doc?.sub?.trialStart) { await database.saveUser(user.uid, { sub: { ...(doc?.sub || {}), trialStart: now().toISOString() } }); doc = await database.getUser(user.uid); }
      return send(res, 200, { ok: true, uid: user.uid, ...subscriptionStatus(doc, now()), paidUntil: doc?.sub?.paidUntil || null, payments: Boolean(payhere) });
    }],
    ['GET', '/api/ideas', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const lang = query(req).get('lang');
      const groups = IDEAS[Object.hasOwn(IDEAS, lang) ? lang : 'en'];
      const database = needDb();
      let doc = await database.getUser(user.uid);
      if (!doc?.sub?.trialStart) { await database.saveUser(user.uid, { sub: { ...(doc?.sub || {}), trialStart: now().toISOString() } }); doc = await database.getUser(user.uid); } // the 7 free days start at the first visit
      const st = subscriptionStatus(doc, now());
      if (!st.access) {
        const preview = groups.flatMap((g) => g.i.map(([title, body, , book]) => ({ c: book, title, body: body.split('\n').slice(0, 2).join('\n') }))).slice(0, 3); // a taste: the first lines only
        return send(res, 402, { ok: false, error: 'subscription_required', uid: user.uid, ...st, preview });
      }
      const all = (await withStories(database, groups, Object.hasOwn(IDEAS, lang) ? lang : 'en')).flatMap((g) => g.i.map(([title, body, , book]) => ({ title, body, book })));
      const local = new Date(now().getTime() + 5.5 * 3600000); // Sri Lanka's day
      const day = Math.floor(local.getTime() / 86400000);
      const todays = dailyStories(all, day).map(({ title, body, book }) => [title, body, book]);
      return send(res, 200, { ok: true, ...st, day, total: all.length, stories: todays });
    }],
    // PayHere: start a monthly subscription (checkout form fields), and the notify callback that grants access.
    ['POST', '/api/pay/start', true, async ({ req, res }) => {
      const user = await currentUser(req);
      if (!payhere) return send(res, 503, { ok: false, error: 'payments_not_configured' });
      const doc = await needDb().getUser(user.uid);
      const fields = checkoutFields({ merchantId: payhere.merchantId, secret: payhere.secret, uid: user.uid, name: doc?.profile?.name || user.name, email: user.email, publicUrl: payhere.publicUrl, now: now() });
      return send(res, 200, { ok: true, action: payhere.sandbox ? ENDPOINTS.sandbox : ENDPOINTS.live, fields });
    }],
    // Teacher posts: buy a pack (one-off PayHere payment), then write posts that go to the students of one subject for 3 days.
    ['GET', '/api/teacher', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const doc = await database.getUser(user.uid);
      const today = new Date(now().getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
      const mine = (await database.listPosts()).filter((p) => p.teacherUid === user.uid).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 30)
        .map((p) => ({ id: p.id, title: p.title, subject: p.subject, startsAt: p.startsAt, endsAt: p.endsAt, live: p.active !== false && p.endsAt >= today }));
      return send(res, 200, { ok: true, packs: PACKS, postDays: POST_DAYS, subjects: TEACHER_SUBJECTS, name: doc?.profile?.name || user.name || '', ...teacherStatus(doc, now()), posts: mine, payments: Boolean(payhere) });
    }],
    ['POST', '/api/pay/pack', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      if (!payhere) return send(res, 503, { ok: false, error: 'payments_not_configured' });
      if (typeof body.pack !== 'string' || !Object.hasOwn(PACKS, body.pack)) return send(res, 400, { ok: false, error: 'bad_pack' });
      const doc = await needDb().getUser(user.uid);
      const fields = checkoutFields({ merchantId: payhere.merchantId, secret: payhere.secret, uid: user.uid, name: doc?.profile?.name || user.name, email: user.email, publicUrl: payhere.publicUrl, now: now(), pack: body.pack });
      return send(res, 200, { ok: true, action: payhere.sandbox ? ENDPOINTS.sandbox : ENDPOINTS.live, fields });
    }],
    ['POST', '/api/teacher/post', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const database = needDb();
      const v = validateTeacherPost(body);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const doc = await database.getUser(user.uid);
      const spent = spendCredit(doc, now());
      if (!spent) return send(res, 402, { ok: false, error: 'no_posts_left' });
      await database.saveUser(user.uid, { teacher: spent });
      const post = await database.insertPost(teacherPostRow(v.value, user.uid, now()));
      return send(res, 201, { ok: true, id: post.id, credits: spent.credits, endsAt: post.endsAt });
    }],
    // Owner tools: add posts to a teacher by hand (for example a bank payment), and take a post down.
    ['POST', '/api/admin/teacher-credits', true, async ({ req, res, body }) => {
      needSupport(req);
      if (typeof body.uid !== 'string' || !body.uid || body.uid.length > 200 || typeof body.pack !== 'string' || !Object.hasOwn(PACKS, body.pack)) return send(res, 400, { ok: false, error: 'bad_request' });
      const database = needDb();
      const doc = await database.getUser(body.uid);
      if (!doc) return send(res, 404, { ok: false, error: 'no_such_user' });
      await database.saveUser(body.uid, { teacher: addCredits(doc, body.pack, now()) });
      return send(res, 200, { ok: true, ...teacherStatus(await database.getUser(body.uid), now()) });
    }],
    ['POST', '/api/admin/teacher-posts/remove', true, async ({ req, res, body }) => {
      needAdmin(req);
      if (typeof body.id !== 'string' || !body.id) return send(res, 400, { ok: false, error: 'bad_id' });
      return send(res, 200, { ok: await needDb().removePost(body.id) });
    }],
    ['POST', '/api/pay/notify', true, async ({ res, body }) => {
      if (!payhere) return send(res, 503, { ok: false });
      const v = verifyNotify(body, payhere);
      if (!v.ok) return send(res, v.reason === 'not_success' ? 200 : 400, { ok: false });
      const database = needDb();
      const doc = await database.getUser(v.uid);
      if (!doc) return send(res, 404, { ok: false });
      if (v.packId) { // a teacher bought a pack of posts
        if (v.paymentId && doc.teacher?.lastPaymentId === v.paymentId) return send(res, 200, { ok: true, duplicate: true });
        await database.saveUser(v.uid, { teacher: { ...addCredits(doc, v.packId, now()), lastPaymentId: v.paymentId } });
        return send(res, 200, { ok: true });
      }
      if (v.paymentId && doc.sub?.lastPaymentId === v.paymentId) return send(res, 200, { ok: true, duplicate: true });
      await database.saveUser(v.uid, { sub: { ...grantDays(doc, PAID_DAYS, now()), lastPaymentId: v.paymentId } });
      return send(res, 200, { ok: true });
    }],
    ['GET', '/api/admin/subscription', false, async ({ req, res }) => {
      needSupport(req);
      const uid = (query(req).get('uid') || '').trim();
      if (!uid || uid.length > 200) return send(res, 400, { ok: false, error: 'bad_uid' });
      const doc = await needDb().getUser(uid);
      if (!doc) return send(res, 404, { ok: false, error: 'no_such_user' });
      return send(res, 200, { ok: true, uid, name: doc.profile?.name || '', ...subscriptionStatus(doc, now()), paidUntil: doc.sub?.paidUntil || null });
    }],
    // Paste stories (helper or owner token). They are saved in the database and appear in the Ideas page.
    ['POST', '/api/admin/stories', 'big', async ({ req, res, body }) => {
      needSupport(req);
      let stories; let errors;
      if (body.lang === 'auto') {
        const r = parseMultiLanguage(body.text, body.book);
        stories = [...r.stories.en, ...r.stories.si, ...r.stories.ta]; errors = r.errors;
      } else if (body.lang !== 'auto' && looksSixSection(body.text)) {
        // 6-section format (name, Core Concepts, The Story, Real-Life Example, Powerful Mottos, Final Thought): inspected, and locked when a section is missing.
        const r = parseSixSection(body.text, body.lang, body.book);
        if (body.dryRun) return send(res, 200, { ok: !r.errors.length && r.stories.length > 0, reports: r.reports, preview: r.stories.map((x) => ({ lang: x.lang, n: x.n, title: x.title, lines: x.story.filter(Boolean).length, warnings: [] })), errors: r.errors });
        if (r.errors.length || !r.stories.length) return send(res, 400, { ok: false, reports: r.reports, added: [], errors: r.errors.length ? r.errors : ['No story found.'] });
        for (const s of r.stories) await needDb().upsertStory(s);
        return send(res, 200, { ok: true, reports: r.reports, added: r.stories.map((s) => s.title), errors: [] });
      } else ({ stories, errors } = parseStories(body.text, body.lang, body.book));
      if (body.dryRun) { // look before saving: what was read, and anything that looks wrong
        const have = new Set((await needDb().listStories()).map((x) => x.id));
        const preview = stories.map((x) => {
          const lines = x.story.filter(Boolean).length; const warnings = [];
          if (lines < 15) warnings.push('Very short story');
          if (x.title.length > 100) warnings.push('Title is very long');
          if (have.has(x.id)) warnings.push('Already saved: this will replace it');
          return { lang: x.lang, n: x.n, title: x.title, lines, warnings };
        });
        if (body.lang === 'auto' && stories.length && stories.length !== 3) errors.push(`Expected 3 languages but found ${stories.length}.`);
        return send(res, 200, { ok: stories.length > 0, preview, errors });
      }
      for (const s of stories) await needDb().upsertStory(s);
      return send(res, stories.length ? 200 : 400, { ok: stories.length > 0, added: stories.map((s) => (body.lang === 'auto' ? `${s.lang.toUpperCase()}: ${s.title}` : s.title)), errors });
    }],
    ['GET', '/api/admin/stories', false, async ({ req, res }) => {
      needSupport(req);
      const rows = (await needDb().listStories()).sort((a, b) => a.lang.localeCompare(b.lang) || a.n - b.n);
      return send(res, 200, { ok: true, stories: rows.map(({ id, lang, n, title, book }) => ({ id, lang, n, title, book: book || '' })) });
    }],
    ['DELETE', /^\/api\/admin\/stories\/([^/]+)$/, false, async ({ req, res, id }) => {
      needSupport(req);
      const removed = await needDb().deleteStory(checkId(id));
      return send(res, removed ? 200 : 404, { ok: removed });
    }],
    // Research programme (student): one research topic per account, 7 days a week, 30 minutes a day.
    ['GET', '/api/research', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const rows = await needDb().listResearch();
      const topics = TOPICS.map((t) => {
        const count = rows.filter((x) => x.topic === t.n && x.n).length;
        return { n: t.n, si: t.si, en: t.en, count, state: count ? 'live' : 'soon' }; // only a topic with no week yet is locked
      });
      const mine = doc?.research?.topic ? { topic: doc.research.topic, done: Object.keys(doc.research.done || {}), request: doc.research.request || null, weeks: rows.filter((x) => x.topic === doc.research.topic && x.n).map((x) => x.n).sort((a, b) => a - b) } : null;
      return send(res, 200, { ok: true, topics, mine });
    }],
    ['GET', /^\/api\/research\/week\/(\d{1,2})$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const topic = doc?.research?.topic;
      if (!topic) return send(res, 400, { ok: false, error: 'no_research' });
      const w = (await needDb().listResearch()).find((x) => x.id === `w-${topic}-${Number(id)}`);
      if (!w) return send(res, 404, { ok: false, error: 'no_such_week' });
      const { id: _i, topic: _t, savedAt: _s, ...week } = w;
      return send(res, 200, { ok: true, week });
    }],
    ['POST', '/api/research/choose', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      if (doc?.research?.topic) return send(res, 400, { ok: false, error: 'already_chosen' });
      const topic = Number(body?.topic);
      if (!TOPICS.some((t) => t.n === topic)) return send(res, 400, { ok: false, error: 'bad_topic' });
      const rows = await needDb().listResearch();
      if (!rows.some((x) => x.topic === topic && x.n)) return send(res, 400, { ok: false, error: 'coming_soon' });
      await needDb().saveUser(user.uid, { research: { topic, done: {}, startedAt: now().toISOString() } });
      return send(res, 200, { ok: true });
    }],
    ['POST', '/api/research/done', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      if (!doc?.research?.topic) return send(res, 400, { ok: false, error: 'no_research' });
      const w = Number(body?.week); const d = Number(body?.day);
      if (!Number.isInteger(w) || w < 1 || w > 52 || !Number.isInteger(d) || d < 1 || d > 7) return send(res, 400, { ok: false, error: 'bad_day' });
      const done = { ...(doc.research.done || {}) };
      if (body.done === false) delete done[`${w}-${d}`]; else done[`${w}-${d}`] = true;
      await needDb().saveUser(user.uid, { research: { ...doc.research, done } });
      return send(res, 200, { ok: true, done: Object.keys(done) });
    }],
    ['POST', '/api/research/request', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      if (!doc?.research?.topic) return send(res, 400, { ok: false, error: 'no_research' });
      const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
      if (reason.length < 10) return send(res, 400, { ok: false, error: 'reason_short' });
      await needDb().saveUser(user.uid, { research: { ...doc.research, request: { reason, at: now().toISOString(), status: 'waiting' } } });
      return send(res, 200, { ok: true });
    }],
    // Research programme (admin): paste one phase (about 5 weeks) of a topic. Inspected first; any problem locks the upload.
    // Change requests from students: the admin approves (the student may pick a new topic, old progress is kept) or rejects.
    // Topic viewer: every saved week of one topic in full (admin only).
    ['GET', /^\/api\/admin\/research\/topic\/(\d{1,2})$/, false, async ({ req, res, id }) => {
      needSupport(req);
      const topic = Number(id);
      if (!TOPICS.some((t) => t.n === topic)) return send(res, 404, { ok: false });
      const weeks = (await needDb().listResearch()).filter((x) => x.topic === topic && x.n).sort((a, b) => a.n - b.n)
        .map(({ id: _i, topic: _t, ...w }) => w);
      return send(res, 200, { ok: true, weeks });
    }],
    ['GET', '/api/admin/research/requests', false, async ({ req, res }) => {
      needSupport(req);
      const rows = await needDb().listResearchRequests();
      return send(res, 200, { ok: true, requests: rows.map((r) => ({ uid: r.uid, name: r.name, topic: r.research.topic, reason: r.research.request.reason, at: r.research.request.at, days: Object.keys(r.research.done || {}).length })) });
    }],
    ['POST', '/api/admin/research/decide', true, async ({ req, res, body }) => {
      needSupport(req);
      if (typeof body.uid !== 'string' || !body.uid || body.uid.length > 200) return send(res, 400, { ok: false, error: 'bad_uid' });
      const doc = await needDb().getUser(body.uid);
      const rs = doc?.research;
      if (!rs?.request || rs.request.status !== 'waiting') return send(res, 404, { ok: false, error: 'no_request' });
      if (body.approve) {
        const history = [...(rs.history || []), { topic: rs.topic, done: rs.done || {}, startedAt: rs.startedAt, endedAt: now().toISOString() }].slice(-10);
        await needDb().saveUser(body.uid, { research: { history } }); // no topic: the student can choose again
      } else await needDb().saveUser(body.uid, { research: { ...rs, request: { ...rs.request, status: 'rejected' } } });
      return send(res, 200, { ok: true, approved: !!body.approve });
    }],
    ['POST', '/api/admin/research', 'big', async ({ req, res, body }) => {
      needSupport(req);
      const topic = Number(body.topic);
      if (!TOPICS.some((t) => t.n === topic)) return send(res, 400, { ok: false, errors: ['Choose the research topic first.'], reports: [] });
      const have = (await needDb().listResearch()).filter((x) => x.topic === topic && x.n).map((x) => x.n);
      const r = inspectResearchUpload(typeof body.text === 'string' ? body.text : '', have);
      const ok = !r.errors.length && r.weeks.length > 0;
      if (body.dryRun || !ok) return send(res, ok || body.dryRun ? 200 : 400, { ok, reports: r.reports, errors: r.errors, added: [] });
      for (const w of r.weeks) await needDb().upsertResearch({ id: `w-${topic}-${w.n}`, topic, ...w, savedAt: new Date().toISOString() });
      return send(res, 200, { ok: true, reports: r.reports, errors: [], added: r.weeks.map((w) => w.n) });
    }],
    ['GET', '/api/admin/research', false, async ({ req, res }) => {
      needSupport(req);
      const rows = await needDb().listResearch();
      const topics = TOPICS.map((t) => {
        const weeks = rows.filter((x) => x.topic === t.n && x.n).sort((a, b) => a.n - b.n);
        const meta = rows.find((x) => x.id === `meta-${t.n}`);
        return { ...t, ...coverage(weeks.map((w) => w.n)), published: !!meta?.published, weeks: weeks.map((w) => ({ n: w.n, title: w.title })) };
      });
      return send(res, 200, { ok: true, topics });
    }],
    ['POST', '/api/admin/research/publish', true, async ({ req, res, body }) => {
      needSupport(req);
      const topic = Number(body.topic);
      if (!TOPICS.some((t) => t.n === topic)) return send(res, 400, { ok: false, error: 'bad_topic' });
      const have = (await needDb().listResearch()).filter((x) => x.topic === topic && x.n).map((x) => x.n);
      if (body.published && !coverage(have).complete) return send(res, 400, { ok: false, error: 'not_complete', count: coverage(have).count });
      await needDb().upsertResearch({ id: `meta-${topic}`, topic, published: !!body.published });
      return send(res, 200, { ok: true, published: !!body.published });
    }],
    ['DELETE', /^\/api\/admin\/research\/(\d{1,2}-\d{1,2})$/, false, async ({ req, res, id }) => {
      needSupport(req);
      const [topic, n] = id.split('-').map(Number);
      const removed = await needDb().deleteResearch(`w-${topic}-${n}`);
      if (removed) await needDb().upsertResearch({ id: `meta-${topic}`, topic, published: false }); // a topic with a missing week is not published
      return send(res, removed ? 200 : 404, { ok: removed });
    }],
    ['POST', '/api/admin/subscription', true, async ({ req, res, body }) => {
      needSupport(req);
      if (typeof body.uid !== 'string' || !body.uid || body.uid.length > 200) return send(res, 400, { ok: false, error: 'bad_uid' });
      const days = Number.isInteger(body.days) && body.days > 0 && body.days <= 366 ? body.days : PAID_DAYS;
      const database = needDb();
      const doc = await database.getUser(body.uid);
      if (!doc) return send(res, 404, { ok: false, error: 'no_such_user' });
      await database.saveUser(body.uid, { sub: grantDays(doc, days, now()) });
      return send(res, 200, { ok: true, ...subscriptionStatus(await database.getUser(body.uid), now()) });
    }],

    // The welcome question: which stream. It decides the three subjects in the menu.
    ['POST', '/api/stream', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      if (typeof body.stream !== 'string' || !Object.hasOwn(STREAMS, body.stream)) return send(res, 400, { ok: false, error: 'bad_stream' });
      await needDb().saveUser(user.uid, { stream: body.stream });
      return send(res, 200, { ok: true, stream: body.stream, subjects: STREAMS[body.stream] });
    }],

    ['POST', '/api/classify', true, async ({ req, res, body }) => {
      const goal = validateGoalText(body.goal);
      // Only country, age group and situation are needed here; the name is not collected yet.
      const profile = validateProfile({ name: 'x', ...body.profile });
      const errors = [...goal.errors, ...profile.errors.filter((e) => e.field !== 'profile.name')];
      if (errors.length) return send(res, 400, { ok: false, errors });
      const clarifyRounds = body.clarification ? 1 : 0;
      if (!ai) return send(res, 503, { ok: false, error: 'ai_not_configured' });
      if (!allow(req.socket.remoteAddress)) throw new HttpError(429, 'rate_limited');

      let classification;
      let aiFallback = false;
      try {
        classification = await ai.classify({ goal: goal.value, clarification: clean(body.clarification, LIMITS.answerMax), profile: profileForAi(profile.value) });
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        log(`classify fell back: ${e.code}`);
        classification = fallbackClassification();
        aiFallback = true;
      }
      return send(res, 200, { ok: true, goal: goal.value, classification, decision: decideClassification(classification, { clarifyRounds }), aiFallback });
    }],

    ['POST', '/api/followups', true, async ({ req, res, body }) => {
      const goal = validateGoalText(body.goal);
      const profile = validateProfile({ name: 'x', ...body.profile });
      const c = body.classification || {};
      const errors = [...goal.errors, ...profile.errors.filter((e) => e.field !== 'profile.name')];
      if (errors.length) return send(res, 400, { ok: false, errors });
      if (!ai) return send(res, 503, { ok: false, error: 'ai_not_configured' });
      if (!allow(req.socket.remoteAddress)) throw new HttpError(429, 'rate_limited');

      let result;
      let aiFallback = false;
      try {
        result = await ai.followups({ goal: goal.value, classification: c, profile: profileForAi(profile.value) });
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        log(`followups fell back: ${e.code}`);
        result = fallbackFollowups();
        aiFallback = true;
      }
      return send(res, 200, { ok: true, ...result, aiFallback });
    }],

    // The quiz result. If the person is logged in it is also saved (their profile decides which posts they see).
    ['POST', '/api/finish', true, async ({ req, res, body }) => {
      const user = await currentUser(req, { required: false });
      const result = buildGoalProfile(body, now());
      if (!result.ok) return send(res, 400, result);
      let saved = false;
      if (user && db) {
        const gp = result.goalProfile;
        await db.saveUser(user.uid, {
          profile: { name: gp.profile.name, country: gp.profile.country, ageGroup: gp.profile.ageGroup, situation: gp.profile.situation },
          goal: { text: gp.goal.text, domain: gp.goal.classification.domain, goalType: gp.goal.classification.goalType },
          goalProfile: gp,
        });
        saved = true;
      }
      return send(res, 200, { ...result, saved });
    }],

    ['GET', '/api/tasks', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const today = resolveToday(q.get('today'), now());
      const from = isIsoDate(q.get('from')) ? q.get('from') : today;
      const to = isIsoDate(q.get('to')) ? q.get('to') : from;
      if (to < from || Date.parse(to) - Date.parse(from) > TASK_LIMITS.rangeDaysMax * 86400000) throw new HttpError(400, 'bad_range');
      const tasks = await needDb().listTasks(user.uid, from, to);
      return send(res, 200, { ok: true, today, tasks: tasks.map((t) => ({ ...t, status: effectiveStatus(t, today) })) });
    }],

    // Today's timetable: the day's tasks laid on a clock (start times kept, the rest placed in free gaps).
    ['GET', '/api/timetable', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const today = resolveToday(q.get('today'), now());
      const date = isIsoDate(q.get('date')) ? q.get('date') : today;
      const nowMin = date === today && isHHMM(q.get('now')) ? toMinutes(q.get('now')) : null;
      const rows = (await needDb().listTasks(user.uid, date, date)).map((t) => ({ ...t, status: effectiveStatus(t, today) }));
      return send(res, 200, { ok: true, date, today, ...buildTimetable(rows, { nowMin }) });
    }],

    // The weekly timetable (wake/sleep + events). "Make" saves what the student typed; "generate" places their wishes.
    ['GET', '/api/weekplan', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const plan = doc?.weekPlan || null;
      const st = plan ? await bookState(user.uid, doc, resolveToday(query(req).get('today'), now())) : stateOf(doc);
      return send(res, 200, { ok: true, plan, done: doc?.planDone || {}, run: doc?.planRun || {}, overrides: st.overrides, bookSessions: st.bookSessions, extras: st.extras, books: st.books, ...(plan ? layoutWeek(plan) : { days: null, warnings: [] }) });
    }],

    ['PUT', '/api/weekplan', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const v = validateWeekPlan(body);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const plan = { ...v.value, updatedAt: now().toISOString() };
      await needDb().saveUser(user.uid, { weekPlan: plan });
      return send(res, 200, { ok: true, plan, ...layoutWeek(plan) });
    }],

    // Tick an event of today's weekly timetable. Only today can be ticked; ticks older than 14 days are dropped.
    ['POST', '/api/weekplan/done', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const today = resolveToday(body.today, now());
      const key = typeof body.key === 'string' ? body.key.trim().slice(0, 100) : '';
      if (!isIsoDate(body.date) || body.date !== today || !key || typeof body.done !== 'boolean') {
        return send(res, 400, { ok: false, errors: [{ field: 'key', message: 'You can tick things only on the day itself.' }] });
      }
      const database = needDb();
      const doc = await database.getUser(user.uid);
      if (!doc?.weekPlan) return send(res, 400, { ok: false, errors: [{ field: 'key', message: 'Make your timetable first.' }] });
      const oldest = addDays(today, -14);
      const done = Object.fromEntries(Object.entries(doc.planDone || {}).filter(([d]) => d >= oldest));
      const set = new Set(done[today] || []);
      if (body.done) set.add(key); else set.delete(key);
      done[today] = [...set].slice(0, 80);
      await database.saveUser(user.uid, { planDone: done });
      return send(res, 200, { ok: true, done });
    }],

    // Start / Done / leave for a row of today's timetable (rules in runrules.js). `at` is the student's own clock, HH:MM.
    ['POST', '/api/weekplan/run', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const today = resolveToday(body.today, now());
      const key = typeof body.key === 'string' ? body.key.trim().slice(0, 100) : '';
      const bad = (message, field = 'key') => send(res, 400, { ok: false, errors: [{ field, message }] });
      if (!isIsoDate(body.date) || body.date !== today || !key) return bad('You can do this only on the day itself.');
      if (!['start', 'finish', 'abandon'].includes(body.action)) return bad('Unknown action.', 'action');
      if (!isClock(body.at)) return bad('Time must look like 18:30.', 'at');
      const mode = MODES.includes(body.mode) ? body.mode : 'normal';
      const database = needDb();
      const doc = await database.getUser(user.uid);
      if (!doc?.weekPlan) return bad('Make your timetable first.');
      const [d, startTxt, ...rest] = key.split('|');
      const title = rest.join('|');
      const ev = blocksFor(doc.weekPlan, stateOf(doc), today).find((b) => dayCodeOf(today) === d && b.start === startTxt && b.title === title);
      if (!ev) return bad('This task is not in your timetable.');
      const nowMin = toMin(body.at); const startMin = toMin(ev.start); const endMin = toMin(ev.end);
      const oldest = addDays(today, -21);
      const run = Object.fromEntries(Object.entries(doc.planRun || {}).filter(([x]) => x >= oldest));
      const done = Object.fromEntries(Object.entries(doc.planDone || {}).filter(([x]) => x >= addDays(today, -14)));
      const dayRun = { ...(run[today] || {}) };
      const set = new Set(done[today] || []);
      const cur = dayRun[key];
      if (body.action === 'start') {
        if (set.has(key) || cur?.s) return bad('This task is already started.');
        const st = startState(nowMin, startMin, endMin);
        if (st === 'early') return bad(`Too early. Start opens at ${clock(startMin - 10)}.`);
        if (st === 'missed') return bad('This task time is over.');
        dayRun[key] = { s: body.at, ls: st === 'late', m: mode };
      } else if (body.action === 'finish') {
        if (!cur?.s) return bad('Press Start first.');
        dayRun[key] = { ...cur, e: body.at, le: endState(nowMin, endMin) === 'late' };
        set.add(key);
      } else {
        dayRun[key] = { ...(cur || {}), x: 1, m: mode };
        set.delete(key);
      }
      run[today] = dayRun;
      done[today] = [...set].slice(0, 80);
      await database.saveUser(user.uid, { planRun: run, planDone: done });
      return send(res, 200, { ok: true, done, run });
    }],

    // The week in numbers (worked out here) and a short written summary (AI when available, plain text otherwise).
    ['GET', '/api/weekplan/summary', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const today = resolveToday(query(req).get('today'), now());
      const doc = await database.getUser(user.uid);
      if (!doc?.weekPlan) return send(res, 200, { ok: true, facts: null, points: ['Make your timetable first, then your week summary will appear here.'], aiUsed: false });
      const st = stateOf(doc);
      const dates = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
      const dayKey = (iso) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${iso}T00:00:00Z`).getUTCDay()];
      const tasks = await database.listTasks(user.uid, dates[0], today);
      const extra = {};
      for (const t of tasks) (extra[t.date] ||= []).push(t);
      const facts = weekFacts({
        dates, done: doc.planDone, run: doc.planRun, extra,
        eventsOf: (iso) => blocksFor(doc.weekPlan, st, iso).map((b) => ({ key: `${dayKey(iso)}|${b.start}|${b.title}`, title: b.title })),
      });
      let points = fallbackPoints(facts); let aiUsed = false;
      if (ai?.summarizeWeek && allow(req.socket.remoteAddress) && (facts.planned || facts.extraTotal)) {
        try { const t = await ai.summarizeWeek({ facts }); if (Array.isArray(t) && t.length) { points = t; aiUsed = true; } } catch (e) { log(`week summary fell back: ${e?.code || e?.name}`); }
      }
      return send(res, 200, { ok: true, facts, points, aiUsed });
    }],

    ['POST', '/api/weekplan/generate', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const wishes = clean(body?.wishes, 800);
      if (!wishes || wishes.length < 3) return send(res, 400, { ok: false, errors: [{ field: 'wishes', message: 'Write what you want to do this week.' }] });
      // Only the fixed things the student typed are kept; earlier generated sessions are replaced.
      const fixed = (Array.isArray(body.events) ? body.events : []).filter((e) => e?.source !== 'auto');
      const base = validateWeekPlan({ wake: body.wake, sleep: body.sleep, events: fixed, wishes });
      if (base.errors.length) return send(res, 400, { ok: false, errors: base.errors });
      let items = null;
      let aiUsed = false;
      if (ai && allow(req.socket.remoteAddress)) {
        try { items = cleanWishItems(await ai.extractWishes({ text: wishes })); aiUsed = items.length > 0; } catch (e) { log(`wishes fell back: ${e?.code || e?.name}`); }
      }
      if (!items?.length) items = fallbackWishes(wishes);
      const made = generateEvents(items, base.value);
      const final = validateWeekPlan({ ...base.value, events: [...base.value.events, ...made.events] });
      if (final.errors.length) return send(res, 400, { ok: false, errors: final.errors });
      const plan = { ...final.value, updatedAt: now().toISOString() };
      await needDb().saveUser(user.uid, { weekPlan: plan });
      return send(res, 200, { ok: true, plan, ...layoutWeek(plan), placed: made.events.length, unplaced: made.unplaced, aiUsed });
    }],


    // ---- change one day / one week, and books. The normal plan is never touched by a change.
    ['GET', '/api/weekplan/week', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const today = resolveToday(q.get('today'), now());
      const doc = await needDb().getUser(user.uid);
      if (!doc?.weekPlan) return send(res, 400, { ok: false, errors: [{ field: 'date', message: 'Make your timetable first.' }] });
      const date = isIsoDate(q.get('date')) ? q.get('date') : today;
      const monday = mondayOf(date);
      const st = await bookState(user.uid, doc, today, [monday]);
      const lay = layoutWeek({ ...doc.weekPlan, events: weekEventsFor(doc.weekPlan, st, monday).map((e) => ({ ...e, source: e.source === 'me' ? 'me' : 'auto' })) });
      const kinds = Object.fromEntries(weekDates(monday).map((iso) => [dayCodeOf(iso), kindOf(st.overrides, iso)]));
      return send(res, 200, { ok: true, monday, kinds, ...lay, overrides: st.overrides, bookSessions: st.bookSessions, extras: st.extras });
    }],

    ['PUT', '/api/weekplan/override', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const today = resolveToday(body?.today, now());
      const bad = (message, field = 'date') => send(res, 400, { ok: false, errors: [{ field, message }] });
      const doc = await needDb().getUser(user.uid);
      if (!doc?.weekPlan) return bad('Make your timetable first.');
      if (!isIsoDate(body?.date) || !['day', 'week'].includes(body?.scope)) return bad('Choose a day or a week.');
      const monday = mondayOf(body.date);
      const ov = { days: { ...(doc.planOverrides?.days || {}) }, weeks: { ...(doc.planOverrides?.weeks || {}) } };
      if (body.scope === 'day' && body.date < today) return bad('You can change only today or the days after it.');
      if (body.scope === 'week' && addDaysIso(monday, 6) < today) return bad('You can change only this week or the weeks after it.');
      if (body.clear === true) { if (body.scope === 'day') delete ov.days[body.date]; else delete ov.weeks[monday]; } else {
        const code = dayCodeOf(body.date);
        const rows = (Array.isArray(body.events) ? body.events : []).map((e) => ({ ...e, day: body.scope === 'day' ? code : e?.day }));
        const v = validateWeekPlan({ wake: doc.weekPlan.wake, sleep: doc.weekPlan.sleep, events: rows });
        if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
        if (body.scope === 'day') ov.days[body.date] = { events: v.value.events.map(({ title, start, end, source }) => ({ title, start, end, source })) };
        else ov.weeks[monday] = { from: monday < today ? today : monday, events: v.value.events };
      }
      for (const k of Object.keys(ov.days)) if (k < addDaysIso(today, -30)) delete ov.days[k];
      for (const k of Object.keys(ov.weeks)) if (k < addDaysIso(today, -37)) delete ov.weeks[k];
      const database = needDb();
      await database.saveUser(user.uid, { planOverrides: ov });
      const fresh = await database.getUser(user.uid);
      const st = await bookState(user.uid, fresh, today, [monday]); // the book sessions of that week are placed again around the change
      return send(res, 200, { ok: true, overrides: st.overrides, bookSessions: st.bookSessions, extras: st.extras, kind: kindOf(st.overrides, body.date) });
    }],

    ['GET', '/api/books', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const today = resolveToday(query(req).get('today'), now());
      const doc = await needDb().getUser(user.uid);
      const st = doc?.weekPlan ? await bookState(user.uid, doc, today) : stateOf(doc);
      return send(res, 200, { ok: true, books: st.books.map((b) => bookView(b, today)), hasPlan: !!doc?.weekPlan, subjects: STREAMS[doc?.stream] || [] });
    }],
    ['POST', '/api/books', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const today = resolveToday(body?.today, now());
      const doc = await needDb().getUser(user.uid);
      if (!doc?.weekPlan) return send(res, 400, { ok: false, errors: [{ field: 'title', message: 'Make your timetable first, then add books.' }] });
      const v = validateBook(body, today, doc.books || []);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      await needDb().saveUser(user.uid, { books: [...(doc.books || []), v.value] });
      const fresh = await needDb().getUser(user.uid);
      const r = await bookState(user.uid, fresh, today, null, { force: true });
      return send(res, 200, { ok: true, books: r.books.map((b) => bookView(b, today)), unplaced: r.unplaced });
    }],
    ['POST', '/api/books/optimise', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const today = resolveToday(body?.today, now());
      const doc = await needDb().getUser(user.uid);
      if (!doc?.weekPlan) return send(res, 400, { ok: false, errors: [{ field: 'plan', message: 'Make your timetable first.' }] });
      const r = await bookState(user.uid, doc, today, null, { force: true });
      return send(res, 200, { ok: true, books: r.books.map((b) => bookView(b, today)), unplaced: r.unplaced });
    }],
    // "How much I finished" changed: the rest is planned again from today.
    ['PUT', /^\/api\/books\/([a-f0-9]{1,20})$/, true, async ({ req, res, body, id }) => {
      const user = await currentUser(req);
      const today = resolveToday(body?.today, now());
      const doc = await needDb().getUser(user.uid);
      const book = (doc?.books || []).find((b) => b.id === id);
      if (!book) throw new HttpError(404, 'not_found');
      const v = updateDone(book, body?.done, today);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const books = doc.books.map((b) => (b.id === id ? v.value : b));
      const sessions = Object.fromEntries(Object.entries(doc.bookSessions || {}).map(([m, list]) => [m, list.filter((e) => e.bookId !== id || addDays(m, 6) < today)]));
      await needDb().saveUser(user.uid, { books, bookSessions: sessions });
      const r = await bookState(user.uid, await needDb().getUser(user.uid), today, null, { force: true });
      return send(res, 200, { ok: true, books: r.books.map((b) => bookView(b, today)), unplaced: r.unplaced });
    }],
    // Papers under the Book section: the app's past papers (done or not) and the papers the student added himself.
    ['GET', '/api/papers-board', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const doc = await database.getUser(user.uid);
      const [mcq, structured, progress, marks] = await Promise.all([database.listPapers({ type: 'mcq' }), database.listPapers({ type: 'structured' }), database.listProgress(user.uid), database.listStructuredMarks(user.uid)]);
      const correctBy = new Map();
      for (const x of progress) if (x.status === 'correct') correctBy.set(x.paperId, (correctBy.get(x.paperId) || 0) + 1);
      const markedBy = new Map();
      for (const m of marks) markedBy.set(m.paperId, (markedBy.get(m.paperId) || 0) + 1);
      const pct = (n, total) => (total ? Math.min(100, Math.round((n / total) * 100)) : 0);
      const app = [...mcq.map((p) => ({ id: p.id, subject: p.subject, year: p.year, medium: p.medium, kind: 'MCQ', done: pct(correctBy.get(p.id) || 0, p.questionCount) })),
        ...structured.map((p) => ({ id: p.id, subject: p.subject, year: p.year, medium: p.medium, kind: 'Paper II', done: pct(markedBy.get(p.id) || 0, p.questionCount) }))]
        .sort((a, b) => a.subject.localeCompare(b.subject) || b.year - a.year);
      return send(res, 200, { ok: true, app, own: doc?.ownPapers || [], subjects: STREAMS[doc?.stream] || [] });
    }],
    ['POST', '/api/own-papers', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const own = doc?.ownPapers || [];
      const subject = clean(body?.subject, 30); const label = clean(body?.label, 40);
      const year = Number(body?.year); const percent = body?.percent === undefined || body.percent === '' ? 0 : Number(body.percent);
      const errors = [];
      if (!subject) errors.push({ field: 'subject', message: 'Choose the subject.' });
      if (!Number.isInteger(year) || year < 1990 || year > 2100) errors.push({ field: 'year', message: 'Write the year (for example 2019).' });
      if (!Number.isInteger(percent) || percent < 0 || percent > 100) errors.push({ field: 'percent', message: 'Done: 0 to 100.' });
      if (own.length >= 80) errors.push({ field: 'label', message: 'You can add up to 80 papers.' });
      if (errors.length) return send(res, 400, { ok: false, errors });
      const item = { id: crypto.randomBytes(5).toString('hex'), subject, year, label, percent };
      await needDb().saveUser(user.uid, { ownPapers: [...own, item] });
      return send(res, 200, { ok: true, own: [...own, item] });
    }],
    ['PUT', /^\/api\/own-papers\/([a-f0-9]{1,20})$/, true, async ({ req, res, body, id }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const percent = Number(body?.percent);
      if (!Number.isInteger(percent) || percent < 0 || percent > 100) return send(res, 400, { ok: false, errors: [{ field: 'percent', message: 'Done: 0 to 100.' }] });
      const own = (doc?.ownPapers || []).map((x) => (x.id === id ? { ...x, percent } : x));
      await needDb().saveUser(user.uid, { ownPapers: own });
      return send(res, 200, { ok: true, own });
    }],
    ['DELETE', /^\/api\/own-papers\/([a-f0-9]{1,20})$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const own = (doc?.ownPapers || []).filter((x) => x.id !== id);
      await needDb().saveUser(user.uid, { ownPapers: own });
      return send(res, 200, { ok: true, own });
    }],
    ['GET', '/api/study', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      return send(res, 200, { ok: true, subjects: STREAMS[doc?.stream] || [], sessions: numbered(doc?.study || []).map(({ transcript, ...rest }) => rest) });
    }],
    ['POST', '/api/study', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const have = doc?.study || [];
      const v = validateStudy(body, STREAMS[doc?.stream] || []);
      if (have.length >= MAX_SESSIONS) v.errors.push({ field: 'transcript', message: 'You have saved the most lessons allowed. Remove an old one first.' });
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const x = v.value;
      const fb = fallbackStudy(x);
      let result = fb; let aiUsed = false;
      if (ai?.summarizeStudy && allow(req.socket.remoteAddress)) {
        try { result = cleanStudyResult(await ai.summarizeStudy({ subject: x.subject, hint: x.hint, language: x.lang, transcript: x.transcript }), fb); aiUsed = result !== fb; } catch (e) { log(`study summary fell back: ${e?.code || e?.name}`); }
      }
      const item = { id: crypto.randomBytes(5).toString('hex'), date: x.date, at: now().toISOString(), subject: x.subject, lang: x.lang, studyMin: x.studyMin, explainSec: x.explainSec, ...result, transcript: x.transcript };
      await needDb().saveUser(user.uid, { study: [...have, item] });
      const { transcript, ...shown } = numbered([...have, item]).find((s) => s.id === item.id);
      return send(res, 201, { ok: true, session: shown, aiUsed });
    }],
    ['DELETE', /^\/api\/study\/([a-f0-9]{1,20})$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const study = (doc?.study || []).filter((x) => x.id !== id);
      await needDb().saveUser(user.uid, { study });
      return send(res, 200, { ok: true, removed: (doc?.study || []).length - study.length });
    }],
    // Class homework (tuition class): every week or this week only. Done is remembered per week.
    ['GET', '/api/homework', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const today = resolveToday(query(req).get('today'), now());
      return send(res, 200, { ok: true, subjects: STREAMS[doc?.stream] || [], ...homeworkView(doc?.homework || [], today) });
    }],
    ['POST', '/api/homework', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const have = doc?.homework || [];
      const v = validateHomework(body, STREAMS[doc?.stream] || []);
      if (have.length >= MAX_HOMEWORK) v.errors.push({ field: 'title', message: 'You have the most homework items allowed. Remove an old one first.' });
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const today = resolveToday(body?.today, now());
      const item = { id: crypto.randomBytes(5).toString('hex'), ...v.value, from: today, doneWeeks: [] };
      const list = [...have, item];
      await needDb().saveUser(user.uid, { homework: list });
      return send(res, 201, { ok: true, ...homeworkView(list, today) });
    }],
    ['POST', /^\/api\/homework\/([a-f0-9]{1,20})\/done$/, true, async ({ req, res, id, body }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const today = resolveToday(body?.today, now());
      const list = setDone(doc?.homework || [], id, body?.done !== false, today);
      if (!list) return send(res, 404, { ok: false, error: 'Homework not found.' });
      await needDb().saveUser(user.uid, { homework: list });
      return send(res, 200, { ok: true, ...homeworkView(list, today) });
    }],
    ['DELETE', /^\/api\/homework\/([a-f0-9]{1,20})$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const today = resolveToday(query(req).get('today'), now());
      const list = (doc?.homework || []).filter((x) => x.id !== id);
      await needDb().saveUser(user.uid, { homework: list });
      return send(res, 200, { ok: true, removed: (doc?.homework || []).length - list.length, ...homeworkView(list, today) });
    }],
    ['DELETE', /^\/api\/books\/([a-f0-9]{1,20})$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const books = (doc?.books || []).filter((b) => b.id !== id);
      const sessions = Object.fromEntries(Object.entries(doc?.bookSessions || {}).map(([m, list]) => [m, list.filter((e) => e.bookId !== id)]));
      await needDb().saveUser(user.uid, { books, bookSessions: sessions });
      return send(res, 200, { ok: true, removed: (doc?.books || []).length - books.length });
    }],


    // ---- Advance: missing tasks, past work, quick table
    ['GET', '/api/advanced', false, async ({ req, res }) => {
      const today = resolveToday(query(req).get('today'), now());
      const c = await needPlan(req, res, today); if (!c) return;
      return send(res, 200, { ok: true, ...advView(c.doc, today) });
    }],
    ['POST', '/api/advanced/missing', true, async ({ req, res, body }) => {
      const today = resolveToday(body?.today, now());
      const c = await needPlan(req, res, today); if (!c) return;
      const bad = (message) => send(res, 400, { ok: false, errors: [{ field: 'key', message }] });
      const list = missingTasks(c.doc.weekPlan, stateOf(c.doc), c.doc, today);
      const item = list.find((x) => x.date === body?.date && x.key === body?.key);
      if (!item) return bad('This task is not in the missing list.');
      const handled = Object.fromEntries(Object.entries(c.doc.planHandled || {}).filter(([k]) => k.slice(0, 10) >= addDays(today, -30)));
      if (body.action === 'skip') handled[`${item.date}|${item.key}`] = 'skipped';
      else if (body.action === 'add') {
        const nowMin = nowMinOf(body.at);
        const r = placeItems(c.doc.weekPlan, stateOf(c.doc), [{ title: `${item.title} (make-up)`.slice(0, 60), minutes: Math.max(15, item.minutes), ref: { id: `m:${item.date}|${item.key}` } }], { from: nowMin === null ? addDays(today, 1) : today, today, nowMin, days: 14, dayCap: 240, chunk: 120, source: 'makeup' });
        if (r.unplaced.length) return bad('No free time in the next 14 days. Change your timetable and try again.');
        const extras = { ...stateOf(c.doc).extras };
        for (const e of r.events) (extras[e.date] ||= []).push({ title: e.title, start: e.start, end: e.end, source: e.source, ref: e.ref });
        await needDb().saveUser(c.user.uid, { extras: pruneExtras(extras, today) });
        handled[`${item.date}|${item.key}`] = 'added';
      } else return bad('Unknown action.');
      await needDb().saveUser(c.user.uid, { planHandled: handled });
      return send(res, 200, { ok: true, ...advView(await needDb().getUser(c.user.uid), today) });
    }],
    ['POST', '/api/advanced/pastwork', true, async ({ req, res, body }) => {
      const today = resolveToday(body?.today, now());
      const c = await needPlan(req, res, today); if (!c) return;
      const v = validatePastWork(body, c.doc.pastWork || []);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      await needDb().saveUser(c.user.uid, { pastWork: [...(c.doc.pastWork || []), { ...v.value, added: today }] });
      return send(res, 200, { ok: true, ...advView(await needDb().getUser(c.user.uid), today) });
    }],
    ['DELETE', /^\/api\/advanced\/pastwork\/([a-f0-9]{1,20})$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const doc = await needDb().getUser(user.uid);
      const today = resolveToday(query(req).get('today'), now());
      await needDb().saveUser(user.uid, { pastWork: (doc?.pastWork || []).filter((x) => x.id !== id), extras: dropExtras(doc?.extras, id, today) });
      return send(res, 200, { ok: true });
    }],
    // Put missed lessons into the timetable: "spread" (a little each day) or "oneday" (a whole day, and more days if there is more work).
    ['POST', '/api/advanced/pastwork/plan', true, async ({ req, res, body }) => {
      const today = resolveToday(body?.today, now());
      const c = await needPlan(req, res, today); if (!c) return;
      const bad = (message, field = 'ids') => send(res, 400, { ok: false, errors: [{ field, message }] });
      const all = c.doc.pastWork || [];
      const chosen = body?.ids === 'all' ? all : all.filter((x) => Array.isArray(body?.ids) && body.ids.includes(x.id));
      if (!chosen.length) return bad('Choose what to plan.');
      const nowMin = nowMinOf(body.at);
      const oneday = body.mode === 'oneday';
      let from;
      if (oneday) {
        if (!isIsoDate(body.date) || body.date < today) return bad('Choose today or a later day.', 'date');
        if (body.date === today && nowMin === null) return bad('Choose tomorrow or a later day.', 'date');
        from = body.date;
      } else from = nowMin === null ? addDays(today, 1) : today;
      let extras = stateOf(c.doc).extras;
      for (const it of chosen) extras = dropExtras(extras, it.id, today);
      const label = { recording: 'Recording', pastpaper: 'Past paper', tute: 'Tute', other: 'Missed' };
      const items = chosen.map((it) => ({ title: `${label[it.kind]}: ${it.title}`.slice(0, 60), minutes: it.minutes, ref: { id: it.id } }));
      const r = placeItems(c.doc.weekPlan, { ...stateOf(c.doc), extras }, items, { from, today, nowMin, days: oneday ? 14 : 21, dayCap: oneday ? 720 : 120, chunk: oneday ? 90 : 60, source: 'pastwork' });
      extras = { ...extras };
      for (const e of r.events) (extras[e.date] ||= []).push({ title: e.title, start: e.start, end: e.end, source: e.source, ref: e.ref });
      await needDb().saveUser(c.user.uid, { extras: pruneExtras(extras, today) });
      const fresh = await needDb().getUser(c.user.uid);
      const st = await bookState(c.user.uid, fresh, today, [...new Set(r.events.map((e) => mondayOf(e.date)))]);
      return send(res, 200, { ok: true, unplaced: r.unplaced, placed: r.events.length, ...advView({ ...fresh, bookSessions: st.bookSessions }, today) });
    }],
    ['POST', '/api/advanced/quick/preview', true, async ({ req, res, body }) => {
      const today = resolveToday(body?.today, now());
      const c = await needPlan(req, res, today); if (!c) return;
      const v = validateQuick(body, today);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const base = quickBase(c.doc);
      return send(res, 200, { ok: true, quick: v.value, plan: quickPlan({ plan: c.doc.weekPlan, state: base, today, nowMin: nowMinOf(body.at), quick: v.value }) });
    }],
    ['POST', '/api/advanced/quick/save', true, async ({ req, res, body }) => {
      const today = resolveToday(body?.today, now());
      const c = await needPlan(req, res, today); if (!c) return;
      const v = validateQuick(body, today);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const nowMin = nowMinOf(body.at);
      const base = quickBase(c.doc);
      const plan = quickPlan({ plan: c.doc.weekPlan, state: base, today, nowMin, quick: v.value });
      const accepted = new Set(Array.isArray(body.accept) ? body.accept.map(String) : []);
      const qid = crypto.randomBytes(5).toString('hex');
      const ov = { days: { ...base.overrides.days }, weeks: { ...base.overrides.weeks } };
      let extras = base.extras;
      const dates = [];
      for (const d of plan.days) {
        if (!d.blocks.length) continue;
        dates.push(d.date);
        if (plan.mode === 'intense') {
          const code = dayCodeOf(d.date);
          const keep = d.date === today && nowMin !== null ? plainEvents(c.doc.weekPlan, base.overrides, d.date).filter((e) => toMin(e.start) < nowMin) : [];
          const events = [...keep, ...d.blocks.map((b) => ({ ...b, source: 'auto' })), ...d.suggestions.filter((x) => accepted.has(`${d.date}|${x.start}|${x.title}`)).map((x) => ({ ...x, source: 'me' }))].slice(0, 12);
          const val = validateWeekPlan({ wake: c.doc.weekPlan.wake, sleep: c.doc.weekPlan.sleep, events: events.map((e) => ({ day: code, title: e.title, start: e.start, end: e.end, source: e.source })) });
          if (val.errors.length) return send(res, 400, { ok: false, errors: val.errors });
          ov.days[d.date] = { events: val.value.events.map(({ title, start, end, source }) => ({ title, start, end, source })), quick: qid };
        } else for (const b of d.blocks) (extras[d.date] ||= []).push({ title: b.title, start: b.start, end: b.end, source: 'quick', ref: { id: qid } });
      }
      const quick = { id: qid, examDate: v.value.examDate, mode: plan.mode, items: v.value.items, dates, created: today };
      await needDb().saveUser(c.user.uid, { planOverrides: ov, extras: pruneExtras(extras, today), planQuick: quick });
      const fresh = await needDb().getUser(c.user.uid);
      const st = await bookState(c.user.uid, fresh, today, [...new Set(dates.map(mondayOf))]);
      return send(res, 200, { ok: true, ...advView({ ...fresh, bookSessions: st.bookSessions }, today) });
    }],
    ['POST', '/api/advanced/quick/clear', true, async ({ req, res, body }) => {
      const today = resolveToday(body?.today, now());
      const c = await needPlan(req, res, today); if (!c) return;
      await needDb().saveUser(c.user.uid, { ...quickBase(c.doc, true), planQuick: null });
      const fresh = await needDb().getUser(c.user.uid);
      const st = await bookState(c.user.uid, fresh, today, [mondayOf(today), addDaysIso(mondayOf(today), 7)]);
      return send(res, 200, { ok: true, ...advView({ ...fresh, bookSessions: st.bookSessions }, today) });
    }],

    ['POST', '/api/tasks', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const database = needDb();
      const today = resolveToday(body.today, now());
      const v = validateTaskInput({ date: today, ...body }, { today });
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      if ((await database.countTasksOnDate(user.uid, v.value.date)) >= TASK_LIMITS.perDayMax) {
        return send(res, 400, { ok: false, errors: [{ field: 'date', message: `You can add up to ${TASK_LIMITS.perDayMax} tasks a day.` }] });
      }
      let { category, onGoal } = v.value;
      if (!category || onGoal === undefined) {
        // Over the AI limit? Use the keyword rules instead of failing the task.
        const goalText = (await database.getUser(user.uid))?.goal?.text;
        const guess = await categorizeTask(ai && allow(req.socket.remoteAddress) ? ai : null, v.value.title, goalText, log);
        category = category || guess.category;
        if (onGoal === undefined) onGoal = guess.onGoal;
      }
      const task = await database.insertTask(user.uid, { title: v.value.title, date: v.value.date, minutes: v.value.minutes, category, onGoal, status: 'pending', ...(v.value.start ? { start: v.value.start } : {}) });
      return send(res, 201, { ok: true, task });
    }],

    ['PATCH', /^\/api\/tasks\/([^/]+)$/, true, async ({ req, res, body, id }) => {
      const user = await currentUser(req);
      const today = resolveToday(body.today, now());
      const v = validateTaskInput(body, { today, partial: true });
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      const task = await needDb().updateTask(user.uid, checkId(id), v.value);
      if (!task) throw new HttpError(404, 'not_found');
      return send(res, 200, { ok: true, task });
    }],

    ['DELETE', /^\/api\/tasks\/([^/]+)$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      if (!(await needDb().deleteTask(user.uid, checkId(id)))) throw new HttpError(404, 'not_found');
      return send(res, 200, { ok: true });
    }],

    // The four graphs. Numbers are worked out here in code, never by the AI.
    ['GET', '/api/stats', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const today = resolveToday(q.get('today'), now());
      const days = [7, 14, 30, 90].includes(Number(q.get('days'))) ? Number(q.get('days')) : 14;
      const tasks = await needDb().listTasks(user.uid, addDays(today, -365), today);
      return send(res, 200, { ok: true, ...computeStats(tasks, { today, days }) });
    }],

    // The fire chip: days in a row with any learning activity.
    ['GET', '/api/streak', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const today = resolveToday(query(req).get('today'), now());
      const days = new Set();
      for (const t of await database.listTasks(user.uid, addDays(today, -365), today)) if (effectiveStatus(t, today) === 'done') days.add(t.date);
      for (const a of await database.listAttempts(user.uid)) if (typeof a.date === 'string') days.add(a.date);
      for (const d of (await database.getUser(user.uid))?.readDays || []) days.add(d);
      return send(res, 200, { ok: true, ...learningStreak(days, today) });
    }],
    ['POST', '/api/streak/read', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const database = needDb();
      const today = resolveToday(body.today, now());
      await database.saveUser(user.uid, { readDays: addReadDay((await database.getUser(user.uid))?.readDays, today) });
      return send(res, 200, { ok: true });
    }],

    ['GET', '/api/weekly', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const today = resolveToday(query(req).get('today'), now());
      const [tasks, attempts, doc] = await Promise.all([database.listTasks(user.uid, addDays(today, -13), today), database.listAttempts(user.uid), database.getUser(user.uid)]);
      return send(res, 200, { ok: true, ...weeklyReport({ tasks, attempts, readDays: doc?.readDays }, today) });
    }],

    // Saved (favourite) stories. We keep only the title and language; the text is looked up again when listing.
    ['GET', '/api/saved', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      if (!subscriptionStatus(await database.getUser(user.uid), now()).access) return send(res, 402, { ok: false, error: 'subscription_required' });
      const saved = (await database.getUser(user.uid))?.saved || [];
      const out = [];
      for (const lang of ['en', 'si', 'ta']) {
        const mine = saved.filter((x) => x.lang === lang);
        if (!mine.length) continue;
        const rows = (await withStories(database, IDEAS[lang], lang)).flatMap((g) => g.i.map(([title, body, , book]) => ({ title, body, book })));
        for (const x of mine) { const r = rows.find((y) => y.title === x.title); if (r) out.push({ lang, title: r.title, body: r.body, book: r.book }); }
      }
      return send(res, 200, { ok: true, saved: out, keys: saved.map((x) => `${x.lang}|${x.title}`) });
    }],
    ['POST', '/api/saved', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const database = needDb();
      if (!subscriptionStatus(await database.getUser(user.uid), now()).access) return send(res, 402, { ok: false, error: 'subscription_required' });
      const lang = Object.hasOwn(IDEAS, body.lang) ? body.lang : null;
      const title = typeof body.title === 'string' ? body.title.slice(0, 200) : '';
      if (!lang || !title) return send(res, 400, { ok: false, error: 'bad_story' });
      const exists = (await withStories(database, IDEAS[lang], lang)).some((g) => g.i.some((r) => r[0] === title));
      if (!exists) return send(res, 404, { ok: false, error: 'not_found' });
      const doc = await database.getUser(user.uid);
      const rest = (doc?.saved || []).filter((x) => !(x.lang === lang && x.title === title));
      const saved = body.on === false ? rest : [...rest, { lang, title }].slice(-100);
      await database.saveUser(user.uid, { saved });
      return send(res, 200, { ok: true, count: saved.length });
    }],

    ['GET', '/api/posts/my-feed', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const today = resolveToday(query(req).get('today'), now());
      const doc = await database.getUser(user.uid);
      return send(res, 200, { ok: true, posts: postsForUser(await database.listPosts(), doc, today) });
    }],

    // ---------------------------------------------------------------- past papers (MCQ)
    ['GET', '/api/papers', false, async ({ req, res }) => {
      await currentUser(req);
      const q = query(req);
      const medium = MEDIUMS.includes(q.get('medium')) ? q.get('medium') : undefined;
      const papers = await withPdfs(await needDb().listPapers({ subject: q.get('subject') || undefined, year: q.get('year') || undefined, medium, type: 'mcq' }));
      return send(res, 200, { ok: true, papers });
    }],

    // Questions WITHOUT answers or explanations.
    ['GET', /^\/api\/papers\/([^/]+)\/questions$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const database = needDb();
      const paper = await database.getPaper(checkId(id));
      if (!paper) throw new HttpError(404, 'not_found');
      const mine = (await database.listProgress(user.uid)).filter((x) => x.paperId === paper.id && x.status === 'correct');
      return send(res, 200, { ok: true, paper, seconds: paper.questionCount * SECONDS_PER_QUESTION, correctIds: mine.map((x) => x.questionId), questions: (await database.listQuestions(paper.id)).map(publicQuestion) });
    }],

    // "See answer": practice mode. The student chooses to look, so we tell them.
    ['POST', /^\/api\/papers\/([^/]+)\/reveal$/, true, async ({ req, res, body, id }) => {
      await currentUser(req);
      const qs = await needDb().listQuestions(checkId(id));
      const q = qs.find((x) => x.id === body.questionId);
      if (!q) throw new HttpError(404, 'not_found');
      return send(res, 200, { ok: true, questionId: q.id, correctAnswer: q.answer, ...(q.alsoCorrect ? { alsoCorrect: q.alsoCorrect } : {}), explanation: q.explanation, ...(q.optionNotes ? { optionNotes: q.optionNotes } : {}) });
    }],

    // Marking is done here in code (never by the AI). The attempt is saved for the progress numbers.
    ['POST', /^\/api\/papers\/([^/]+)\/submit$/, true, async ({ req, res, body, id }) => {
      const user = await currentUser(req);
      const database = needDb();
      const paper = await database.getPaper(checkId(id));
      if (!paper) throw new HttpError(404, 'not_found');
      const qs = await database.listQuestions(paper.id);
      const v = validateSubmission(body, qs.map((q) => q.id));
      if (v.error) return send(res, 400, { ok: false, error: v.error });
      const result = markMcq(qs, v.answers, v.subset);
      const today = resolveToday(body.today, now());
      await database.saveAttempt(user.uid, {
        paperId: paper.id, subject: paper.subject, year: paper.year, medium: paper.medium, mode: v.subset ? 'retry' : 'full',
        total: result.total, correct: result.correct, percent: result.percent, byLesson: result.byLesson,
        wrongIds: result.review.filter((r) => !r.isCorrect).map((r) => r.id), seconds: v.seconds, date: today, createdAt: now().toISOString(),
      });
      await database.saveProgress(user.uid, progressEntries(result.review, qs), paper.subject);
      return send(res, 200, { ok: true, paper, ...result, seconds: v.seconds });
    }],

    ['GET', '/api/papers-summary', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const today = resolveToday(query(req).get('today'), now());
      const database = needDb();
      const summary = summarizeAttempts(await database.listAttempts(user.uid), today);
      return send(res, 200, { ok: true, ...applyProgress(summary, await database.listPapers({ type: 'mcq' }), await database.listProgress(user.uid)) });
    }],

    // ---------------------------------------------------------------- structured and essay papers (the student marks it with the scheme)
    ['GET', '/api/structured', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const subject = String(query(req).get('subject') || '').slice(0, 40);
      const marks = await database.listStructuredMarks(user.uid);
      const papers = (await withPdfs(await database.listPapers({ subject, type: 'structured' }))).map((p) => {
        const mine = marks.filter((m) => m.paperId === p.id);
        return { ...p, marked: mine.length, averagePercent: mine.length ? Math.round(mine.reduce((s, m) => s + m.percent, 0) / mine.length) : null };
      });
      return send(res, 200, { ok: true, papers });
    }],

    ['GET', /^\/api\/structured\/([^/]+)$/, false, async ({ req, res, id }) => {
      const user = await currentUser(req);
      const database = needDb();
      const paper = await database.getPaper(checkId(id));
      if (!paper || paper.type !== 'structured') throw new HttpError(404, 'not_found');
      const full = await database.listQuestions(paper.id);
      const marks = {};
      for (const m of await database.listStructuredMarks(user.uid)) {
        if (m.paperId !== paper.id) continue;
        const q = full.find((x) => x.number === m.number);
        marks[m.number] = { mark: m.mark, outOf: m.outOf, percent: m.percent, parts: q ? markStructured(q, m.ticks).parts.filter((x) => x.marks).map((x) => ({ label: x.label, got: x.got, marks: x.marks })) : [] };
      }
      return send(res, 200, { ok: true, paper, marks, questions: full.map(publicStructured) });
    }],

    // The marking scheme of one question, sent when the student presses "Mark it". Also returns what they ticked last time.
    ['POST', /^\/api\/structured\/([^/]+)\/reveal$/, true, async ({ req, res, body, id }) => {
      const user = await currentUser(req);
      const database = needDb();
      const paper = await database.getPaper(checkId(id));
      if (!paper || paper.type !== 'structured') throw new HttpError(404, 'not_found');
      const q = (await database.listQuestions(paper.id)).find((x) => x.number === body.number);
      if (!q) throw new HttpError(404, 'not_found');
      const last = (await database.listStructuredMarks(user.uid)).find((m) => m.paperId === paper.id && m.number === q.number);
      return send(res, 200, { ok: true, scheme: schemeOf(q), ticks: last?.ticks || {} });
    }],

    // The student's ticks are added up here (caps and scaling), then saved for the progress numbers.
    ['POST', /^\/api\/structured\/([^/]+)\/mark$/, true, async ({ req, res, body, id }) => {
      const user = await currentUser(req);
      const database = needDb();
      const paper = await database.getPaper(checkId(id));
      if (!paper || paper.type !== 'structured') throw new HttpError(404, 'not_found');
      const q = (await database.listQuestions(paper.id)).find((x) => x.number === body.number);
      if (!q) throw new HttpError(404, 'not_found');
      const ticks = cleanTicks(q, body.ticks);
      const r = markStructured(q, ticks);
      const seconds = Number.isInteger(body.seconds) && body.seconds >= 0 && body.seconds <= 24 * 3600 ? body.seconds : null;
      await database.saveStructuredMark(user.uid, {
        paperId: paper.id, subject: paper.subject, number: q.number, lesson: q.lesson, ticks, points: r.points, maxPoints: r.maxPoints, outOf: r.outOf,
        mark: r.mark, percent: r.percent, byLesson: r.byLesson, seconds, date: resolveToday(body.today, now()), updatedAt: now().toISOString(),
      });
      return send(res, 200, { ok: true, ...r });
    }],

    // ---------------------------------------------------------------- Analyze (numbers worked out in code; other students only as averages)
    ['GET', '/api/analyze/papers', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const today = resolveToday(query(req).get('today'), now());
      const database = needDb();
      const [attempts, progress, peers, marks] = await Promise.all([database.listAttempts(user.uid), database.listProgress(user.uid), database.peerTotals(), database.listStructuredMarks(user.uid)]);
      return send(res, 200, { ok: true, ...paperAnalysis(attempts, progress, today, peers, user.uid), structured: structuredAnalysis(marks) });
    }],

    // One subject's dashboard: ?subject=Chemistry&days=7|30|0&practice=all|papers|lessons
    ['GET', '/api/analyze/subject', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const database = needDb();
      const subject = String(q.get('subject') || '').slice(0, 40);
      if (!subject) throw new HttpError(400, 'subject_required');
      const days = Number.parseInt(q.get('days'), 10);
      const [questions, progress, attempts, papers] = await Promise.all([subjectQuestions(database, subject), database.listProgress(user.uid), database.listAttempts(user.uid), database.listPapers({ subject, type: 'mcq' })]);
      return send(res, 200, { ok: true, ...subjectAnalysis({ subject, questions, progress, attempts, papers, today: resolveToday(q.get('today'), now()), days: Number.isNaN(days) ? 30 : days, practice: q.get('practice') || 'all' }) });
    }],

    // One past paper: ?paperId=chemistry-2022-sinhala-mcq
    ['GET', '/api/analyze/paper', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const database = needDb();
      const paper = await database.getPaper(checkId(String(query(req).get('paperId') || '')));
      if (!paper || paper.type !== 'mcq') throw new HttpError(404, 'not_found');
      const [questions, progress, attempts] = await Promise.all([database.listQuestions(paper.id), database.listProgress(user.uid), database.listAttempts(user.uid)]);
      return send(res, 200, { ok: true, ...paperDetail({ paper, questions, progress, attempts, today: resolveToday(query(req).get('today'), now()) }) });
    }],

    ['GET', '/api/analyze/lessons', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const database = needDb();
      const today = resolveToday(q.get('today'), now());
      const subject = String(q.get('subject') || '').slice(0, 40);
      const papers = await database.listPapers({ subject, type: 'mcq' });
      const mediums = MEDIUMS.filter((m) => papers.some((p) => p.medium === m));
      const [progress, attempts, peerRows] = await Promise.all([database.listProgress(user.uid), database.listAttempts(user.uid), database.peerLessonProgress(subject)]);
      let medium = q.get('medium');
      if (!mediums.includes(medium)) { // the medium this student practises most
        const count = (m) => progress.filter((x) => papers.some((p) => p.id === x.paperId && p.medium === m)).length;
        medium = mediums.reduce((best, m) => (count(m) > count(best) ? m : best), mediums[0]);
      }
      const questions = medium ? await subjectQuestions(database, subject, medium) : [];
      return send(res, 200, { ok: true, subject, medium: medium || null, mediums, ...lessonAnalysis({ questions, progress, attempts, subject, today, peerRows }) });
    }],

    // ---------------------------------------------------------------- lesson by lesson (questions of one lesson from every paper)
    ['GET', '/api/lessons', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const subject = String(q.get('subject') || '').slice(0, 40);
      const qs = await subjectQuestions(needDb(), subject, q.get('medium'));
      return send(res, 200, { ok: true, subject, lessons: lessonTable(qs, await needDb().listProgress(user.uid)) });
    }],

    // mode=full: every question of the lesson. mode=wrong: only the ones this student got wrong and has not got right since.
    ['GET', '/api/lessons/quiz', false, async ({ req, res }) => {
      const user = await currentUser(req);
      const q = query(req);
      const subject = String(q.get('subject') || '').slice(0, 40);
      const lesson = String(q.get('lesson') || '').slice(0, 80);
      const wrongOnly = q.get('mode') === 'wrong';
      const progress = await needDb().listProgress(user.uid);
      const status = new Map(progress.map((x) => [x.questionId, x.status]));
      let qs = (await subjectQuestions(needDb(), subject, q.get('medium'))).filter((x) => x.lesson === lesson);
      if (wrongOnly) qs = qs.filter((x) => status.get(x.id) === 'wrong');
      if (!qs.length) throw new HttpError(404, 'not_found');
      return send(res, 200, {
        ok: true, subject, lesson, mode: wrongOnly ? 'wrong' : 'full', seconds: qs.length * SECONDS_PER_QUESTION,
        correctIds: qs.filter((x) => status.get(x.id) === 'correct').map((x) => x.id),
        questions: qs.map((x) => ({ ...publicQuestion(x), year: x.year })),
      });
    }],

    ['POST', '/api/lessons/submit', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const database = needDb();
      const subject = String(body.subject || '').slice(0, 40);
      const lesson = String(body.lesson || '').slice(0, 80);
      const all = (await subjectQuestions(database, subject, null)).filter((x) => x.lesson === lesson);
      if (!all.length) throw new HttpError(404, 'not_found');
      const v = validateSubmission(body, all.map((x) => x.id));
      if (v.error) return send(res, 400, { ok: false, error: v.error });
      const result = markMcq(all, v.answers, v.subset || all.map((x) => x.id));
      await database.saveAttempt(user.uid, {
        paperId: null, subject, lesson, mode: body.mode === 'wrong' ? 'lesson-wrong' : 'lesson', total: result.total, correct: result.correct, percent: result.percent,
        byLesson: result.byLesson, wrongIds: result.review.filter((r) => !r.isCorrect).map((r) => r.id), seconds: v.seconds,
        date: resolveToday(body.today, now()), createdAt: now().toISOString(),
      });
      await database.saveProgress(user.uid, progressEntries(result.review, all), subject);
      return send(res, 200, { ok: true, ...result, seconds: v.seconds });
    }],

    // The owner sees every uploaded paper and can delete one (its questions go too; students' old scores stay).
    ['GET', '/api/admin/papers', false, async ({ req, res }) => {
      needAdmin(req);
      return send(res, 200, { ok: true, papers: await withPdfs(await needDb().listPapers({})) });
    }],
    ['DELETE', /^\/api\/admin\/papers\/([^/]+)$/, false, async ({ req, res, id }) => {
      needAdmin(req);
      const removed = await needDb().deletePaper(checkId(id));
      if (!removed) throw new HttpError(404, 'not_found');
      return send(res, 200, { ok: true, deleted: id });
    }],

    // The owner uploads a paper as JSON (see data/sample-biology-2025.json). Same paper id = replaced.
    ['POST', '/api/admin/papers', 'big', async ({ req, res, body }) => {
      needAdmin(req);
      const v = body?.type === 'structured' ? validateStructuredImport(body) : validatePaperImport(body);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      if (body?.strict === true) { // the admin page asks for the full inspection: 50 x 5 MCQ, 4 structured, the essays of the subject
        const r = inspectPaper(body);
        if (r.errors.length) return send(res, 400, { ok: false, errors: r.errors.slice(0, 20).map((message) => ({ field: 'inspection', message })) });
      }
      return send(res, 201, { ok: true, paper: await needDb().upsertPaper(v.value.paper, v.value.questions) });
    }],

    // "I want this paper": a student asks for a year the app does not have yet. The admin sees which ones are asked most.
    ['POST', '/api/paper-requests', true, async ({ req, res, body }) => {
      const user = await currentUser(req);
      const database = needDb();
      const subjects = [...new Set(Object.values(STREAMS).flat())];
      const year = Number(body?.year);
      const kind = body?.kind === 'structured' ? 'structured' : body?.kind === 'mcq' ? 'mcq' : '';
      if (!subjects.includes(body?.subject) || !kind || !MEDIUMS.includes(body?.medium) || !Number.isInteger(year) || year < 2000 || year > 2100) return send(res, 400, { ok: false, error: 'bad_request' });
      const have = await database.listPapers({ subject: body.subject, medium: body.medium, type: kind });
      if (have.some((p) => p.year === year)) return send(res, 400, { ok: false, error: 'already_there' });
      const all = await database.listPaperRequests();
      if (all.filter((r) => r.uids.includes(user.uid)).length >= 60 && !all.some((r) => r.key === `${body.subject}|${year}|${kind}|${body.medium}` && r.uids.includes(user.uid))) return send(res, 400, { ok: false, error: 'too_many' });
      await database.addPaperRequest(`${body.subject}|${year}|${kind}|${body.medium}`, { subject: body.subject, year, kind, medium: body.medium }, user.uid);
      return send(res, 200, { ok: true });
    }],
    ['GET', '/api/paper-requests', false, async ({ req, res }) => {
      const user = await currentUser(req);
      return send(res, 200, { ok: true, mine: (await needDb().listPaperRequests()).filter((r) => r.uids.includes(user.uid)).map((r) => r.key) });
    }],
    ['GET', '/api/admin/paper-requests', false, async ({ req, res }) => {
      needAdmin(req);
      const rows = (await needDb().listPaperRequests()).map((r) => ({ subject: r.subject, year: r.year, kind: r.kind, medium: r.medium, count: r.uids.length }));
      rows.sort((a, b) => b.count - a.count || b.year - a.year);
      return send(res, 200, { ok: true, requests: rows.slice(0, 200) });
    }],
    // PDF-only papers: no questions, just the link to an original paper and/or marking scheme PDF kept in a storage bucket (R2).
    ['GET', '/api/pdf-papers', false, async ({ req, res }) => {
      await currentUser(req);
      const subject = query(req).get('subject') || undefined;
      const list = await needDb().listPdfPapers({ subject });
      return send(res, 200, { ok: true, papers: list.map(({ id, subject: s, year, medium, kind, paperUrl, schemeUrl }) => ({ id, subject: s, year, medium, kind, paperUrl: paperUrl || '', schemeUrl: schemeUrl || '' })) });
    }],
    ['GET', '/api/admin/pdf-papers', false, async ({ req, res }) => {
      needAdmin(req);
      const list = await needDb().listPdfPapers({});
      list.sort((a, b) => a.subject.localeCompare(b.subject) || b.year - a.year);
      return send(res, 200, { ok: true, papers: list });
    }],
    ['POST', '/api/admin/pdf-papers', true, async ({ req, res, body }) => {
      needAdmin(req);
      const subjects = [...new Set(Object.values(STREAMS).flat())];
      const year = Number(body?.year);
      const kind = body?.kind === 'structured' ? 'structured' : body?.kind === 'mcq' ? 'mcq' : '';
      const extra = String(process.env.PDF_HOSTS || '').split(',');
      const paperUrl = cleanPdfLink(body?.paperUrl, extra); const schemeUrl = cleanPdfLink(body?.schemeUrl, extra);
      const errors = [];
      if (!subjects.includes(body?.subject)) errors.push({ field: 'subject', message: 'Choose the subject.' });
      if (!MEDIUMS.includes(body?.medium)) errors.push({ field: 'medium', message: 'Choose the medium.' });
      if (!kind) errors.push({ field: 'kind', message: 'Choose MCQ or Paper II.' });
      if (!Number.isInteger(year) || year < 1990 || year > 2100) errors.push({ field: 'year', message: 'Write the year (for example 2019).' });
      if (paperUrl === null) errors.push({ field: 'paperUrl', message: 'Paper link: use an https link to a .pdf on your R2 bucket (r2.dev).' });
      if (schemeUrl === null) errors.push({ field: 'schemeUrl', message: 'Marking link: use an https link to a .pdf on your R2 bucket (r2.dev).' });
      if (!paperUrl && !schemeUrl) errors.push({ field: 'paperUrl', message: 'Add at least one link (paper or marking scheme).' });
      if (errors.length) return send(res, 400, { ok: false, errors });
      const id = crypto.createHash('sha1').update(`${body.subject}|${year}|${body.medium}|${kind}`).digest('hex').slice(0, 10);
      await needDb().upsertPdfPaper({ id, subject: body.subject, year, medium: body.medium, kind, paperUrl, schemeUrl });
      return send(res, 200, { ok: true, id });
    }],
    ['DELETE', /^\/api\/admin\/pdf-papers\/([a-f0-9]{10})$/, false, async ({ req, res, id }) => {
      needAdmin(req);
      return send(res, 200, { ok: await needDb().deletePdfPaper(id) });
    }],
    // Original paper and marking scheme PDFs. The admin attaches them to an uploaded paper; students open them in a new tab.
    ['POST', /^\/api\/admin\/papers\/([^/]+)\/pdf$/, 'pdf', async ({ req, res, body, id }) => {
      needAdmin(req);
      const database = needDb();
      const paper = await database.getPaper(checkId(id));
      if (!paper) throw new HttpError(404, 'not_found');
      if (body?.kind !== 'paper' && body?.kind !== 'scheme') return send(res, 400, { ok: false, errors: [{ message: 'Choose Paper or Marking scheme.' }] });
      const data = typeof body.data === 'string' && /^[A-Za-z0-9+/=\s]+$/.test(body.data) ? Buffer.from(body.data, 'base64') : null;
      if (!data || !data.length) return send(res, 400, { ok: false, errors: [{ message: 'The file is empty.' }] });
      if (data.length > MAX_PDF) return send(res, 413, { ok: false, errors: [{ message: `The PDF is bigger than ${MAX_PDF / 1024 / 1024} MB.` }] });
      if (data.subarray(0, 5).toString('latin1') !== '%PDF-') return send(res, 400, { ok: false, errors: [{ message: 'That file is not a PDF.' }] });
      const name = String(body.name || `${body.kind}.pdf`).replace(/[^\w.\- ]/g, '_').slice(0, 80);
      await database.savePaperPdf(paper.id, body.kind, { name, size: data.length, data });
      return send(res, 200, { ok: true, kind: body.kind, name, size: data.length });
    }],
    ['DELETE', /^\/api\/admin\/papers\/([^/]+\/(?:paper|scheme))\/pdf$/, false, async ({ req, res, id }) => {
      needAdmin(req);
      const [paperId, kind] = id.split('/');
      return send(res, 200, { ok: await needDb().deletePaperPdf(checkId(paperId), kind) });
    }],
    ['POST', /^\/api\/papers\/([^/]+)\/pdf-link$/, true, async ({ req, res, body, id }) => {
      await currentUser(req);
      const kind = body?.kind === 'scheme' ? 'scheme' : 'paper';
      const file = await needDb().getPaperPdf(checkId(id), kind);
      if (!file) throw new HttpError(404, 'not_found');
      for (const [k, v] of pdfLinks) if (v.until < Date.now()) pdfLinks.delete(k);
      const token = crypto.randomBytes(18).toString('hex');
      pdfLinks.set(token, { paperId: id, kind, until: Date.now() + 5 * 60 * 1000 });
      return send(res, 200, { ok: true, url: `/api/pdf/${token}` });
    }],
    ['GET', /^\/api\/pdf\/([0-9a-f]{36})$/, false, async ({ res, id }) => {
      const link = pdfLinks.get(id);
      if (!link || link.until < Date.now()) throw new HttpError(404, 'not_found');
      const file = await needDb().getPaperPdf(link.paperId, link.kind);
      if (!file) throw new HttpError(404, 'not_found');
      return send(res, 200, file.data, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${file.name}"`, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
    }],
    // Sponsors are added by the owner only, with a secret token (ADMIN_TOKEN).
    ['POST', '/api/admin/posts', true, async ({ req, res, body }) => {
      const given = Buffer.from(String(req.headers['x-admin-token'] || ''));
      const real = Buffer.from(adminToken || '');
      if (!real.length || given.length !== real.length || !crypto.timingSafeEqual(given, real)) throw new HttpError(401, 'admin_only');
      const v = validatePost(body);
      if (v.errors.length) return send(res, 400, { ok: false, errors: v.errors });
      return send(res, 201, { ok: true, post: await needDb().insertPost(v.value) });
    }],
  ];

  async function api(req, res, route) {
    let matched = null;
    let pathMatch = false;
    for (const [method, pattern, , handler] of routes) {
      const m = typeof pattern === 'string' ? (pattern === route ? [] : null) : pattern.exec(route);
      if (!m) continue;
      pathMatch = true;
      if (method === req.method) {
        matched = { handler, hasBody: routes.find((r) => r[3] === handler)[2], id: m[1] };
        break;
      }
    }
    if (!matched) throw new HttpError(pathMatch ? 405 : 404, pathMatch ? 'method_not_allowed' : 'not_found');
    const body = matched.hasBody ? await readJson(req, matched.hasBody === 'pdf' ? MAX_PDF_BODY : matched.hasBody === 'big' ? MAX_BIG_BODY : MAX_BODY) : {};
    return matched.handler({ req, res, body, id: matched.id });
  }

  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed');
    let rel;
    try {
      rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    } catch {
      throw new HttpError(400, 'bad_path');
    }
    const file = path.resolve(PUBLIC_DIR, `.${rel}`);
    if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, 'not_found');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'not_found');
    const type = MIME[path.extname(file)];
    if (!type) throw new HttpError(404, 'not_found');
    return send(res, 200, req.method === 'HEAD' ? '' : fs.readFileSync(file), { 'Content-Type': type });
  }

  return http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname.startsWith('/api/')) return await api(req, res, pathname);
      const legalPage = pathname.replace(/^\/|\/$/g, '');
      if ((req.method === 'GET' || req.method === 'HEAD') && LEGAL_PAGES.includes(legalPage)) return send(res, 200, req.method === 'HEAD' ? '' : renderLegal(legalPage, legalEnv), { 'Content-Type': 'text/html; charset=utf-8' });
      return serveStatic(req, res, pathname);
    } catch (e) {
      if (e instanceof HttpError) {
        // After an oversized upload, close the connection once the answer is sent.
        return send(res, e.status, { ok: false, error: e.code }, e.status === 413 ? { Connection: 'close' } : {});
      }
      log(`server error: ${e?.message}`);
      return send(res, 500, { ok: false, error: 'server_error' });
    }
  });
}

// ---- run directly: node src/server.js
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = process.env;
  // A stray failed promise must not take the whole site down (Render would show 502 while it restarts). It is logged instead.
  process.on('unhandledRejection', (e) => console.error(`unhandled rejection: ${e?.stack || e}`));
  const ai = createAI(env, (m) => console.error(m));
  let db = null;
  if (env.MONGODB_URI) db = await (await import('./db/mongo.js')).createMongoDb({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB || undefined });
  else if (env.DB === 'memory') db = (await import('./db/memory.js')).createMemoryDb();

  const authMod = await import('./auth.js');
  let auth = null;
  let webConfig = null;
  if (env.DEV_AUTH === '1' && env.NODE_ENV !== 'production') auth = authMod.createDevVerifier();
  else if (env.FIREBASE_PROJECT_ID) {
    auth = authMod.createFirebaseVerifier({ projectId: env.FIREBASE_PROJECT_ID });
    webConfig = { apiKey: env.FIREBASE_API_KEY, authDomain: env.FIREBASE_AUTH_DOMAIN, projectId: env.FIREBASE_PROJECT_ID, appId: env.FIREBASE_APP_ID };
  }
  const port = Number(env.PORT) || 3000;
  const host = env.HOST || '127.0.0.1';
  const payhere = env.PAYHERE_MERCHANT_ID && env.PAYHERE_SECRET && env.PUBLIC_URL
    ? { merchantId: env.PAYHERE_MERCHANT_ID, secret: env.PAYHERE_SECRET, publicUrl: env.PUBLIC_URL.replace(/\/$/, ''), sandbox: env.PAYHERE_SANDBOX === '1' } : null;
  createApp({ ai, db, auth, webConfig, payhere, legalEnv: { OWNER_NAME: env.OWNER_NAME, CONTACT_EMAIL: env.CONTACT_EMAIL, CONTACT_PHONE: env.CONTACT_PHONE, PUBLIC_URL: env.PUBLIC_URL }, adminToken: env.ADMIN_TOKEN || '', supportToken: env.SUPPORT_TOKEN || '' }).listen(port, host, () => {
    console.log(`EstiasiAI running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(`AI: ${ai ? ai.provider : 'not configured'} | database: ${db ? db.kind : 'not configured'} | login: ${auth ? auth.mode : 'not configured'}`);
  });
}
