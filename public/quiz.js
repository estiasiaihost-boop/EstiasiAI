// Quiz front end. English only. All text is inserted with textContent / text nodes (never innerHTML).
import { h } from './dom.js';

const DOMAIN_LABEL = {
  health_fitness: 'Health & fitness', financial: 'Money', career: 'Career', education_academic: 'Exams & education',
  personal_development: 'Personal development', family_relationships: 'Family & relationships',
  mental_wellbeing: 'Mental wellbeing', business: 'Business', languages: 'Languages',
  hobbies_creative: 'Hobbies & creative', travel: 'Travel', knowledge_growth: 'Knowledge & reading',
  lifestyle_habits: 'Daily habits', social_impact: 'Community', spiritual: 'Spiritual', other: 'Something else',
};
const TYPE_LABEL = {
  exam: 'Pass an exam', skill_learning: 'Learn a skill', habit: 'Build a habit',
  project: 'Make something', outcome: 'Reach a result', other: 'Other',
};
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const DAY_FULL = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const RATING_LABEL = ['', '1 - Never studied it', '2 - Weak', '3 - Okay', '4 - Good', '5 - Very good'];
const FIELD_STEP = [
  [/^profile/, 'profile'], [/^goal/, 'goal'], [/^classification/, 'confirm'], [/^skills/, 'basics'], [/^sleep/, 'sleep'],
  [/^fixedBlocks/, 'fixed'], [/^(familyRestHours|essentialsHours)/, 'family'], [/^(focusTime|restDay|weeklyHoursWanted|deadline)/, 'prefs'],
];

const app = document.getElementById('app');
const progress = document.getElementById('progress');
const bar = document.getElementById('progress-bar');
const label = document.getElementById('progress-label');

const fresh = () => ({
  step: 'profile',
  profile: { name: '', country: '', ageGroup: '', situation: '' },
  goal: '', clarifyRounds: 0, classification: null, decision: null, aiFallback: false,
  questions: [], answers: {}, skills: [], ratings: {},
  life: {
    sleep: { bed: '22:30', wake: '06:00' }, fixedBlocks: [], familyRestHours: '2', essentialsHours: '3',
    focusTime: '', restDay: 'sun', weeklyHoursWanted: '', deadline: '',
  },
  result: null,
});
let state = fresh();

let session = null; // set by startQuiz: gives the login token so the finished quiz is saved to the account
let onDone = () => {};

async function api(path, body) {
  let res;
  try {
    const token = session ? await session.getToken() : null;
    res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (res.status === 429) throw new Error('Too many requests. Please wait a few minutes and try again.');
  if (res.status === 503 && data?.error === 'ai_not_configured') throw new Error('The AI helper is not set up on this server yet.');
  if (!data) throw new Error('Something went wrong. Please try again.');
  return { status: res.status, data };
}

// ---------------------------------------------------------------- navigation
function order() {
  return [
    'profile', 'goal', ...(state.clarifyRounds ? ['clarify'] : []), 'confirm',
    ...state.questions.map((_, i) => `followup:${i}`),
    ...(state.skills.length ? ['basics'] : []),
    'sleep', 'fixed', 'family', 'prefs', 'summary',
  ];
}
function go(step) { state.step = step; render(); window.scrollTo(0, 0); }
function next() { const o = order(); go(o[Math.min(o.indexOf(state.step) + 1, o.length - 1)]); }
function back() { const o = order(); go(o[Math.max(o.indexOf(state.step) - 1, 0)]); }

function frame(title, intro, body, { primary = 'Continue', onNext, showBack = true, hideNext = false } = {}) {
  const errBox = h('div', { class: 'error', hidden: true, role: 'alert' });
  const showErrors = (list) => {
    errBox.replaceChildren(h('ul', {}, list.map((m) => h('li', {}, m))));
    errBox.hidden = false;
    errBox.scrollIntoView({ block: 'nearest' });
  };
  const nextBtn = h('button', { class: 'primary', type: 'button' }, primary);
  nextBtn.addEventListener('click', async () => {
    errBox.hidden = true;
    nextBtn.disabled = true;
    const original = nextBtn.textContent;
    try {
      const problems = await onNext?.(nextBtn);
      if (problems?.length) showErrors(problems);
    } catch (e) {
      showErrors([e.message || 'Something went wrong. Please try again.']);
    } finally {
      nextBtn.disabled = false;
      nextBtn.textContent = original;
    }
  });
  return h('section', { class: 'card' },
    h('h1', {}, title), intro ? h('p', { class: 'muted' }, intro) : null, body, errBox,
    h('div', { class: 'actions' },
      showBack && order().indexOf(state.step) > 0 ? h('button', { type: 'button', onclick: back }, 'Back') : null,
      hideNext ? null : nextBtn));
}

const field = (text, input, hint) => [h('label', {}, text), input, hint ? h('p', { class: 'muted' }, hint) : null];
const val = (root, name) => root.querySelector(`[name="${name}"]`)?.value ?? '';
const picked = (root, name) => root.querySelector(`[name="${name}"]:checked`)?.value ?? '';
const radio = (name, value, text, checked) =>
  h('label', { class: 'choice' }, h('input', { type: 'radio', name, value, checked }), h('span', {}, text));

// ---------------------------------------------------------------- screens
function renderProfile() {
  const p = state.profile;
  const body = h('div', {},
    field('Your first name', h('input', { type: 'text', name: 'name', value: p.name, maxlength: 60, autocomplete: 'given-name' }),
      'Your name stays on this server and is never sent to the AI.'),
    field('Your country', h('input', { type: 'text', name: 'country', value: p.country, maxlength: 60, autocomplete: 'country-name' })),
    h('label', {}, 'Your age group'),
    h('div', { class: 'choices' }, radio('age', 'under18', 'Under 18', p.ageGroup === 'under18'), radio('age', '18plus', '18 or older', p.ageGroup === '18plus')),
    ...field('What best describes you?', h('select', { name: 'situation' },
      h('option', { value: '' }, 'Choose one'),
      [['school', 'School student'], ['university', 'University or college student'], ['working', 'Working'], ['self_employed', 'Running my own business'], ['other', 'Something else']].map(([v, t]) => h('option', { value: v, selected: p.situation === v }, t)))));
  return frame('Let\'s start with you', 'A few quick details so we can understand your situation.', body, {
    showBack: false,
    onNext: () => {
      const next1 = { name: val(body, 'name').trim(), country: val(body, 'country').trim(), ageGroup: picked(body, 'age'), situation: val(body, 'situation') };
      state.profile = next1;
      const problems = [];
      if (!next1.name) problems.push('Please enter your name.');
      if (next1.country.length < 2) problems.push('Please enter your country.');
      if (!next1.ageGroup) problems.push('Please choose your age group.');
      if (!next1.situation) problems.push('Please choose what best describes you.');
      if (problems.length) return problems;
      go('goal');
    },
  });
}

function aiProfile() { const { country, ageGroup, situation } = state.profile; return { country, ageGroup, situation }; }

function renderGoal() {
  const body = h('div', {}, ...field('What do you want to achieve?',
    h('textarea', { name: 'goal', maxlength: 300, placeholder: 'For example: Become a software engineer, lose 5 kg, save for a house, score 7.0 in IELTS, pass my exams' }, state.goal),
    'Any goal is fine. Our AI will work out what kind of goal it is.'));
  return frame('What is your goal?', null, body, {
    primary: 'Continue',
    onNext: async (btn) => {
      state.goal = val(body, 'goal').trim();
      if (state.goal.length < 3) return ['Describe your goal in a few words.'];
      btn.textContent = 'Thinking...';
      state.clarifyRounds = 0;
      const { status, data } = await api('/api/classify', { goal: state.goal, profile: aiProfile() });
      if (status !== 200 || !data.ok) return (data.errors || [{ message: 'Could not read that goal. Try again.' }]).map((e) => e.message);
      handleClassification(data);
    },
  });
}

function handleClassification(data) {
  state.classification = data.classification;
  state.decision = data.decision;
  state.aiFallback = state.aiFallback || data.aiFallback;
  go(data.decision.action === 'clarify' ? 'clarify' : 'confirm');
}

function renderClarify() {
  const body = h('div', {}, ...field(state.decision?.question || 'Can you tell us a bit more?', h('textarea', { name: 'more', maxlength: 300 })));
  return frame('One quick question', 'Your goal could mean a few different things.', body, {
    onNext: async (btn) => {
      const more = val(body, 'more').trim();
      if (more.length < 2) return ['Please type a short answer.'];
      btn.textContent = 'Thinking...';
      state.clarifyRounds = 1;
      const { status, data } = await api('/api/classify', { goal: state.goal, clarification: more, profile: aiProfile() });
      if (status !== 200 || !data.ok) return ['Could not read that. Try again.'];
      state.classification = data.classification;
      state.decision = data.decision.action === 'clarify' ? { action: 'choose', options: [{ domain: data.classification.domain, goalType: data.classification.goalType }] } : data.decision;
      state.aiFallback = state.aiFallback || data.aiFallback;
      go('confirm');
    },
  });
}

function renderConfirm() {
  const c = state.classification;
  // A guess of "other / other" says nothing, so it is never offered as an option.
  const options = (state.decision?.options || [{ domain: c.domain, goalType: c.goalType }])
    .filter((o) => !(o.domain === 'other' && o.goalType === 'other'));
  const sure = state.decision?.action === 'confirm' && options.length > 0;
  const optLabel = (o) => `${DOMAIN_LABEL[o.domain]} · ${TYPE_LABEL[o.goalType]}`;
  const other = h('div', { class: 'row', hidden: options.length > 0 },
    h('select', { name: 'domain', 'aria-label': 'Area' }, Object.entries(DOMAIN_LABEL).map(([v, t]) => h('option', { value: v, selected: v === c.domain }, t))),
    h('select', { name: 'type', 'aria-label': 'Kind of goal' }, Object.entries(TYPE_LABEL).map(([v, t]) => h('option', { value: v, selected: v === c.goalType }, t))));
  const body = h('div', {},
    c.summary ? h('p', {}, h('strong', {}, 'Your goal: '), c.summary) : null,
    h('div', { class: 'choices', onchange: (e) => { other.hidden = e.target.value !== '__other'; } },
      options.map((o, i) => radio('guess', `${o.domain}|${o.goalType}`, optLabel(o), sure && i === 0)),
      radio('guess', '__other', options.length ? 'None of these, let me choose' : 'Let me choose', options.length === 0)),
    other);
  return frame(sure ? 'Did we understand your goal?' : options.length ? 'Which of these fits best?' : 'What kind of goal is this?',
    sure ? 'Please check this is right.' : 'We are not completely sure, so you decide.', body, {
    primary: 'Yes, continue',
    onNext: async (btn) => {
      const choice = picked(body, 'guess');
      if (!choice) return ['Please choose one option.'];
      const [domain, goalType] = choice === '__other' ? [val(body, 'domain'), val(body, 'type')] : choice.split('|');
      state.classification = { ...c, domain, goalType };
      btn.textContent = 'Preparing your questions...';
      const { status, data } = await api('/api/followups', { goal: state.goal, profile: aiProfile(), classification: state.classification });
      if (status !== 200 || !data.ok) return ['Could not prepare your questions. Try again.'];
      state.questions = data.questions;
      state.skills = data.skills;
      state.answers = {};
      state.ratings = {};
      state.aiFallback = state.aiFallback || data.aiFallback;
      next();
    },
  });
}

function renderFollowup(index) {
  const q = state.questions[index];
  const input = q.type === 'choice'
    ? h('div', { class: 'choices' }, q.options.map((o) => radio('ans', o, o, state.answers[q.id] === o)))
    : h('textarea', { name: 'ans', maxlength: 500 }, state.answers[q.id] || '');
  const body = h('div', {}, h('label', {}, q.text), input,
    state.aiFallback && index === 0 ? h('p', { class: 'notice' }, 'Our AI helper is busy, so we are asking a few simple questions instead.') : null,
    state.classification.risk === 'sensitive' ? h('p', { class: 'notice' }, 'This is a time plan, not medical, mental-health or financial advice.') : null);
  return frame(`About your goal (${index + 1} of ${state.questions.length})`, 'You can skip any question.', body, {
    primary: 'Next',
    onNext: () => {
      state.answers[q.id] = q.type === 'choice' ? picked(body, 'ans') : val(body, 'ans').trim();
      next();
    },
  });
}

function renderBasics() {
  const body = h('div', {}, state.skills.map((s) => h('div', {}, ...field(s.name, h('select', { name: s.id },
    h('option', { value: '' }, 'Choose'), [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: String(state.ratings[s.id]) === String(n) }, RATING_LABEL[n]))))))
  );
  return frame('Where are you starting from?', 'Be honest. This only helps us start at the right level.', body, {
    onNext: () => {
      const missing = [];
      for (const s of state.skills) {
        const v = val(body, s.id);
        if (!v) missing.push(`Rate "${s.name}".`);
        state.ratings[s.id] = v;
      }
      if (missing.length) return missing;
      next();
    },
  });
}

const sleepHours = (bed, wake) => {
  const m = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
  if (!bed || !wake) return null;
  return ((m(wake) - m(bed) + 1440) % 1440) / 60;
};

function renderSleep() {
  const s = state.life.sleep;
  const live = h('p', { class: 'muted' });
  const body = h('div', {},
    h('div', { class: 'row' }, h('div', {}, ...field('Usual bedtime', h('input', { type: 'time', name: 'bed', value: s.bed }))),
      h('div', {}, ...field('Usual wake-up time', h('input', { type: 'time', name: 'wake', value: s.wake })))),
    live,
    state.profile.ageGroup === 'under18' ? h('p', { class: 'notice' }, 'We always protect at least 8 hours of sleep for anyone under 18.') : null);
  const update = () => {
    const hrs = sleepHours(val(body, 'bed'), val(body, 'wake'));
    live.textContent = hrs === null ? '' : `That is ${Math.round(hrs * 10) / 10} hours of sleep. We will never plan over it.`;
  };
  body.addEventListener('input', update);
  update();
  return frame('Your sleep', 'Sleep is protected. It is the first thing we put in your week.', body, {
    onNext: () => {
      state.life.sleep = { bed: val(body, 'bed'), wake: val(body, 'wake') };
      if (!state.life.sleep.bed || !state.life.sleep.wake) return ['Enter both times.'];
      if (state.life.sleep.bed === state.life.sleep.wake) return ['Bedtime and wake-up time cannot be the same.'];
      next();
    },
  });
}

function renderFixed() {
  const rows = state.life.fixedBlocks;
  const list = h('div', {});
  const sync = () => {
    state.life.fixedBlocks = [...list.querySelectorAll('.fixed-row')].map((r) => ({
      label: r.querySelector('[name="label"]').value.trim(),
      days: [...r.querySelectorAll('[name="day"]:checked')].map((c) => c.value),
      start: r.querySelector('[name="start"]').value,
      end: r.querySelector('[name="end"]').value,
    }));
  };
  const rowEl = (r) => {
    const el = h('div', { class: 'fixed-row' },
      ...field('What is it? (work, a class, travel...)', h('input', { type: 'text', name: 'label', value: r.label, maxlength: 40 })),
      h('div', { class: 'days' }, DAYS.map(([v, t]) => h('label', { class: 'day' }, h('input', { type: 'checkbox', name: 'day', value: v, checked: r.days.includes(v) }), t))),
      h('div', { class: 'row' }, h('div', {}, ...field('Starts', h('input', { type: 'time', name: 'start', value: r.start }))),
        h('div', {}, ...field('Ends', h('input', { type: 'time', name: 'end', value: r.end })))),
      h('div', { class: 'actions' },
        h('button', { type: 'button', onclick: () => { el.querySelectorAll('[name="day"]').forEach((c) => { c.checked = ['mon', 'tue', 'wed', 'thu', 'fri'].includes(c.value); }); } }, 'Mon to Fri'),
        h('button', { type: 'button', onclick: () => { sync(); state.life.fixedBlocks.splice([...list.children].indexOf(el), 1); render(); } }, 'Remove')));
    return el;
  };
  rows.forEach((r) => list.append(rowEl(r)));
  const add = h('button', { type: 'button', onclick: () => { sync(); state.life.fixedBlocks.push({ label: '', days: ['mon', 'tue', 'wed', 'thu', 'fri'], start: '08:00', end: '14:00' }); render(); } }, '+ Add a commitment');
  const body = h('div', {}, list, h('div', { class: 'actions' }, add), h('p', { class: 'muted' }, 'Nothing fixed? You can continue without adding any.'));
  return frame('Your fixed commitments', 'Things that cannot move: work, classes, travel.', body, {
    onNext: () => { sync(); next(); },
  });
}

function renderFamily() {
  const l = state.life;
  const body = h('div', {},
    ...field('Family and rest time (hours per day)', h('input', { type: 'number', name: 'fam', min: 0, max: 8, step: 0.25, value: l.familyRestHours, inputmode: 'decimal' }),
      'Time with family, friends and real rest. We protect this every day.'),
    ...field('Meals, bathing and travel (hours per day)', h('input', { type: 'number', name: 'ess', min: 0, max: 8, step: 0.25, value: l.essentialsHours, inputmode: 'decimal' }),
      'Most people need about 3.'));
  return frame('Protected daily time', null, body, {
    onNext: () => {
      l.familyRestHours = val(body, 'fam');
      l.essentialsHours = val(body, 'ess');
      const problems = [];
      for (const [v, t] of [[l.familyRestHours, 'Family and rest time'], [l.essentialsHours, 'Meals, bathing and travel']]) {
        const n = Number(v);
        if (v === '' || !Number.isFinite(n) || n < 0 || n > 8) problems.push(`${t} must be between 0 and 8 hours.`);
      }
      if (problems.length) return problems;
      next();
    },
  });
}

function renderPrefs() {
  const l = state.life;
  const today = new Date().toLocaleDateString('en-CA');
  const body = h('div', {},
    h('label', {}, 'When do you focus best?'),
    h('div', { class: 'choices' }, [['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['night', 'Night']].map(([v, t]) => radio('focus', v, t, l.focusTime === v))),
    ...field('Your weekly rest day', h('select', { name: 'rest' }, DAYS.map(([v]) => h('option', { value: v, selected: l.restDay === v }, DAY_FULL[v]))),
      'No goal tasks will be planned on this day.'),
    ...field('Hours per week you would like to spend on your goal', h('input', { type: 'number', name: 'weekly', min: 1, max: 168, step: 0.5, value: l.weeklyHoursWanted, inputmode: 'decimal' })),
    ...field('Deadline (optional)', h('input', { type: 'date', name: 'deadline', min: today, value: l.deadline }), 'A deadline, an exam date, or the day you want to reach your goal.'));
  return frame('Your preferences', null, body, {
    onNext: () => {
      l.focusTime = picked(body, 'focus');
      l.restDay = val(body, 'rest');
      l.weeklyHoursWanted = val(body, 'weekly');
      l.deadline = val(body, 'deadline');
      const problems = [];
      if (!l.focusTime) problems.push('Choose when you focus best.');
      const w = Number(l.weeklyHoursWanted);
      if (l.weeklyHoursWanted === '' || !Number.isFinite(w) || w <= 0 || w > 168) problems.push('Weekly hours must be more than 0 and no more than 168.');
      if (l.deadline && l.deadline < today) problems.push('That deadline is in the past.');
      if (problems.length) return problems;
      next();
    },
  });
}

function renderSummary() {
  const l = state.life;
  const c = state.classification;
  const dl = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  const body = h('dl', { class: 'summary' },
    ...dl('Goal', state.goal),
    ...dl('Kind of goal', `${DOMAIN_LABEL[c.domain]} · ${TYPE_LABEL[c.goalType]}`),
    ...dl('Sleep', `${l.sleep.bed} to ${l.sleep.wake}`),
    ...dl('Fixed commitments', l.fixedBlocks.length ? l.fixedBlocks.map((b) => `${b.label || 'Commitment'} (${b.days.length} days, ${b.start}-${b.end})`).join('; ') : 'None'),
    ...dl('Family and rest', `${l.familyRestHours} h per day`),
    ...dl('Rest day', DAY_FULL[l.restDay]),
    ...dl('Goal time wanted', `${l.weeklyHoursWanted} h per week`),
    ...dl('Deadline', l.deadline || 'None'));
  return frame('Check your answers', 'If everything looks right, we will build your plan profile.', body, {
    primary: 'Build my plan profile',
    onNext: async (btn) => {
      btn.textContent = 'Working...';
      const payload = {
        profile: state.profile, goal: state.goal, classification: state.classification, classificationConfirmed: true,
        details: state.questions.map((q) => ({ question: q.text, answer: state.answers[q.id] || '' })).filter((d) => d.answer),
        skills: state.skills.map((s) => ({ name: s.name, rating: Number(state.ratings[s.id]) })),
        life: state.life, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      const { data } = await api('/api/finish', payload);
      if (!data.ok) {
        const steps = new Set(data.errors.map((e) => (FIELD_STEP.find(([re]) => re.test(e.field)) || [null, 'profile'])[1]));
        state.errorStep = [...steps][0];
        return [...data.errors.map((e) => e.message), `Go back to "${state.errorStep}" to fix this.`];
      }
      state.result = data.goalProfile;
      if (!data.saved) return ['Your answers could not be saved to your account. Please log in again and retry.'];
      onDone(data.goalProfile);
    },
  });
}

// ---------------------------------------------------------------- router
function render() {
  const o = order();
  const i = o.indexOf(state.step);
  progress.hidden = i < 0;
  if (i >= 0) {
    const pct = Math.round(((i + 1) / o.length) * 100);
    bar.style.width = `${pct}%`;
    label.textContent = `Step ${i + 1} of ${o.length}`;
    progress.setAttribute('aria-valuenow', String(pct));
  }
  let view;
  if (state.step.startsWith('followup:')) view = renderFollowup(Number(state.step.split(':')[1]));
  else {
    view = ({ profile: renderProfile, goal: renderGoal, clarify: renderClarify, confirm: renderConfirm, basics: renderBasics,
      sleep: renderSleep, fixed: renderFixed, family: renderFamily, prefs: renderPrefs, summary: renderSummary })[state.step]();
  }
  app.replaceChildren(view);
  const focusable = view.querySelector('input:not([type=radio]):not([type=checkbox]), textarea, select');
  focusable?.focus({ preventScroll: true });
}

/** Starts (or restarts) the quiz inside #app. opts.session supplies the login; opts.onDone runs after the answers are saved. */
export function startQuiz(opts) {
  session = opts.session;
  onDone = opts.onDone;
  state = fresh();
  render();
}
export function stopQuiz() {
  progress.hidden = true;
}
