// The weekly timetable. Two ways in: "Make" (type everything) and "Generate" (say what you want to do,
// the app places it). Either way the week ends up as ONE picture, with Finish and Change.
import { h } from './dom.js';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const SHORT = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const HOUR = 24; // px per hour in the picture (the CSS grid lines use the same number)
const THINK_SECONDS = 5 * 60;
const pad = (n) => String(n).padStart(2, '0');
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const todayKey = () => DAYS[(new Date().getDay() + 6) % 7];
const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';
const blank = () => ({ wake: { all: '06:00', byDay: {} }, sleep: { all: '22:30', byDay: {} }, events: [], wishes: '' });
const copy = (p) => ({ wake: { all: p.wake.all, byDay: { ...p.wake.byDay } }, sleep: { all: p.sleep.all, byDay: { ...p.sleep.byDay } }, events: p.events.map((e) => ({ ...e })), wishes: p.wishes || '' });

// ---------------------------------------------------------------- the one-picture week
function picture(layout) {
  const body = h('div', { class: 'wk' });
  body.append(h('div', { class: 'wk-corner' }));
  for (const d of DAYS) body.append(h('div', { class: `wk-head${d === todayKey() ? ' today' : ''}` }, SHORT[d]));
  const axis = h('div', { class: 'wk-axis' });
  for (let hr = 0; hr <= 24; hr += 2) {
    const l = h('span', {}, `${pad(hr % 24)}:00`);
    l.style.top = `${hr * HOUR}px`;
    axis.append(l);
  }
  body.append(axis);
  for (const d of DAYS) {
    const col = h('div', { class: `wk-col${d === todayKey() ? ' today' : ''}` });
    for (const b of layout.days[d] || []) {
      const px = ((b.endMin - b.startMin) / 60) * HOUR;
      const el = h('div', { class: `wk-b ${b.kind === 'sleep' ? 'sleep' : `wk-c${hash(b.title) % 6}`}${b.clash ? ' clash' : ''}${b.source === 'auto' ? ' auto' : ''}`, title: `${b.title} ${b.start}-${b.end}` },
        px >= 16 ? h('b', {}, b.title) : null, px >= 36 ? h('small', {}, `${b.start} - ${b.end}`) : null);
      el.style.top = `${(b.startMin / 60) * HOUR}px`;
      el.style.height = `${Math.max(px, 4)}px`;
      col.append(el);
    }
    body.append(col);
  }
  return h('div', { class: 'wk-scroll', role: 'img', 'aria-label': 'Your week in one picture' }, body);
}

// ---------------------------------------------------------------- editor pieces (shared by Make, Change and Generate)
const timeInput = (value, onChange, label) => {
  const i = h('input', { type: 'time', value: value || '', 'aria-label': label });
  i.addEventListener('input', () => onChange(i.value));
  return i;
};

/** Wake-up + sleep: one time for every day, and an optional "different on some days" list. */
function timeSections(draft) {
  const part = (key, number, label) => {
    const state = draft[key];
    const details = h('div', { class: 'wk-days', hidden: !Object.keys(state.byDay).length },
      DAYS.map((d) => h('label', { class: 'wk-dayrow' }, h('span', {}, NAMES[d]), timeInput(state.byDay[d] || '', (v) => { if (v) state.byDay[d] = v; else delete state.byDay[d]; }, `${label} on ${NAMES[d]}`))));
    const toggle = h('button', { type: 'button', class: 'mini' }, details.hidden ? 'Different on some days' : 'Hide days');
    toggle.addEventListener('click', () => { details.hidden = !details.hidden; toggle.textContent = details.hidden ? 'Different on some days' : 'Hide days'; });
    return h('section', { class: 'card' }, h('h2', {}, `${number}. ${label}`),
      h('label', { class: 'wk-dayrow' }, h('span', {}, 'All days'), timeInput(state.all, (v) => { state.all = v; }, `${label}, all days`)),
      toggle, details);
  };
  return [part('wake', 1, 'Wake up time'), part('sleep', 2, 'Sleep time')];
}

/** Day cards with event rows (name, start, end) and "Add more". group = list of day keys. */
function daySections(draft, group, heading, number) {
  const wrap = h('section', { class: 'card' }, h('h2', {}, number ? `${number}. ${heading}` : heading));
  const lists = {};
  const drawDay = (d) => {
    const rows = draft.events.map((e, idx) => ({ e, idx })).filter(({ e }) => e.day === d);
    lists[d].replaceChildren(...rows.map(({ e, idx }) => {
      const name = h('input', { type: 'text', maxlength: 60, value: e.title, placeholder: 'e.g. Chemistry class', 'aria-label': `${NAMES[d]} activity` });
      name.addEventListener('input', () => { e.title = name.value; });
      const del = h('button', { type: 'button', class: 'mini', 'aria-label': 'Remove' }, 'Remove');
      del.addEventListener('click', () => { draft.events.splice(idx, 1); drawDay(d); });
      return h('div', { class: `wk-evrow${e.source === 'auto' ? ' auto' : ''}` }, name,
        timeInput(e.start, (v) => { e.start = v; }, 'Start'), h('span', { class: 'muted' }, 'to'), timeInput(e.end, (v) => { e.end = v; }, 'End'), del,
        e.source === 'auto' ? h('small', { class: 'tt-flag soft' }, 'Made for you') : null);
    }));
  };
  for (const d of group) {
    lists[d] = h('div', { class: 'wk-evlist' });
    const add = h('button', { type: 'button', class: 'mini' }, 'Add more');
    add.addEventListener('click', () => { draft.events.push({ day: d, title: '', start: '', end: '', source: 'me' }); drawDay(d); lists[d].querySelector('.wk-evrow:last-child input')?.focus(); });
    wrap.append(h('div', { class: 'wk-day' }, h('h3', {}, NAMES[d]), lists[d], add));
    drawDay(d);
  }
  return wrap;
}

const planBody = (draft, extra = {}) => ({ wake: draft.wake, sleep: draft.sleep, events: draft.events.filter((e) => e.title.trim() || e.start || e.end), ...extra });

export function renderWeek(root, { session }) {
  let plan = null;
  let layout = null;
  let reviewing = false;
  let note = '';
  let timer = null;
  const stopTimer = () => { clearInterval(timer); timer = null; };

  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  const wrap = h('div', { class: 'dash' });
  root.replaceChildren(wrap);
  const put = (...kids) => { stopTimer(); wrap.replaceChildren(...kids); };

  async function load() {
    const { status, data } = await session.call('GET', '/api/weekplan');
    if (status !== 200) { put(h('section', { class: 'card wide' }, h('p', { class: 'error' }, 'Could not load your timetable.'))); return; }
    plan = data.plan; layout = data.days ? data : null;
    view();
  }

  // ---------------------------------------------------------------- view: the picture (or the two choices)
  function view() {
    showError('');
    const makeBtn = h('button', { type: 'button', class: plan ? '' : 'primary', onclick: () => make() }, plan ? 'Make new' : 'Make');
    const genBtn = h('button', { type: 'button', class: plan ? '' : 'primary', onclick: () => generate(plan ? { ...copy(plan), events: copy(plan).events.filter((e) => e.source !== 'auto') } : undefined) }, plan ? 'Generate again' : 'Generate');
    if (!plan) {
      put(h('section', { class: 'card wide wk-start' }, h('h2', {}, 'Your week, in one picture'),
        h('p', { class: 'muted' }, 'Make it yourself, or tell us what you want to do and we will place it for you.'),
        h('div', { class: 'wk-choices' },
          h('div', { class: 'wk-choice' }, h('b', {}, 'Make'), h('p', { class: 'muted' }, 'Type your wake-up time, sleep time and what you do each day.'), makeBtn),
          h('div', { class: 'wk-choice' }, h('b', {}, 'Generate'), h('p', { class: 'muted' }, 'Think for 5 minutes about your week. We build the timetable.'), genBtn)), errorBox));
      return;
    }
    const bar = reviewing
      ? h('div', { class: 'wk-bar' }, h('b', {}, note || 'Your timetable is ready.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => { reviewing = false; note = ''; view(); } }, 'Finish'), h('button', { type: 'button', onclick: () => change() }, 'Change')))
      : h('div', { class: 'wk-bar' }, h('b', {}, 'Your week'), h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => change() }, 'Change'), makeBtn, genBtn));
    put(h('section', { class: 'card wide' }, bar, errorBox, picture(layout),
      layout.warnings.length ? h('ul', { class: 'wk-warn' }, layout.warnings.slice(0, 8).map((w) => h('li', {}, w.message))) : null,
      h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw wk-sw sleepsw' }), 'Sleep'), h('span', {}, h('i', { class: 'sw wk-sw wk-c0' }), 'Your events'), h('span', {}, h('i', { class: 'sw wk-sw wk-c0 auto' }), 'Made for you (dashed)'))));
  }

  // ---------------------------------------------------------------- Make / Change: one editor with the four parts
  function editor(draft, { title, intro }) {
    const save = h('button', { type: 'submit', class: 'primary' }, 'Save timetable');
    const form = h('form', { class: 'wk-form' },
      h('section', { class: 'card wide' }, h('h1', {}, title), h('p', { class: 'muted' }, intro), errorBox),
      ...timeSections(draft),
      daySections(draft, DAYS.slice(0, 5), 'Weekdays', 3),
      daySections(draft, DAYS.slice(5), 'Weekend', 4),
      h('div', { class: 'actions' }, save, h('button', { type: 'button', onclick: () => view() }, 'Cancel')));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      save.disabled = true;
      try {
        showError('');
        const { status, data } = await session.call('PUT', '/api/weekplan', planBody(draft, { wishes: draft.wishes }));
        if (status !== 200) throw new Error(firstError(data));
        plan = data.plan; layout = data; reviewing = true; note = 'Your timetable is saved.';
        view();
      } catch (e) { showError(e.message); save.disabled = false; window.scrollTo({ top: 0 }); }
    });
    put(form);
  }
  const make = () => editor(blank(), { title: 'Make your timetable', intro: 'Fill the four parts. You can change everything later.' });
  const change = () => editor(copy(plan), { title: 'Change your timetable', intro: 'Edit any time, add or remove events, then save.' });

  // ---------------------------------------------------------------- Generate: wishes -> sleep/wake -> fixed events -> picture
  function generate(startDraft) {
    const draft = startDraft || blank();
    let left = THINK_SECONDS;
    const step1 = () => {
      const text = h('textarea', { maxlength: 800, rows: 6, placeholder: 'e.g. Physics paper practice 3 times, Chemistry revision, gym, learn English' });
      text.value = draft.wishes;
      text.addEventListener('input', () => { draft.wishes = text.value; next.disabled = draft.wishes.trim().length < 3; });
      const clock = h('div', { class: 'clock', role: 'timer', 'aria-live': 'off' }, '5:00');
      const go = h('button', { type: 'button' }, 'Start 5 minutes');
      const draw = () => { clock.textContent = left > 0 ? `${Math.floor(left / 60)}:${pad(left % 60)}` : 'Time is up. Write it down.'; };
      go.addEventListener('click', () => {
        if (timer) { stopTimer(); go.textContent = 'Resume'; return; }
        if (left <= 0) left = THINK_SECONDS;
        go.textContent = 'Pause';
        timer = setInterval(() => { left -= 1; draw(); if (left <= 0) { stopTimer(); go.textContent = 'Start 5 minutes'; text.focus(); } }, 1000);
      });
      const next = h('button', { type: 'button', class: 'primary', disabled: draft.wishes.trim().length < 3 }, 'Next');
      next.addEventListener('click', step2);
      put(h('section', { class: 'card wide' }, h('p', { class: 'muted' }, 'Step 1 of 3'), h('h1', {}, 'Think for 5 minutes: what do you want to do this week?'),
        h('p', { class: 'muted' }, 'Studying, classes, sports, rest, anything. Write it in your own words (Sinhala, Tamil or English).'),
        clock, h('div', { class: 'actions center' }, go), text,
        h('div', { class: 'actions' }, next, h('button', { type: 'button', onclick: () => view() }, 'Cancel'))));
    };
    const step2 = () => {
      put(h('section', { class: 'card wide' }, h('p', { class: 'muted' }, 'Step 2 of 3'), h('h1', {}, 'Sleep and wake-up time'), h('p', { class: 'muted' }, 'We never put work into your sleep.')),
        ...timeSections(draft),
        h('div', { class: 'actions wide' }, h('button', { type: 'button', class: 'primary', onclick: step3 }, 'Next'), h('button', { type: 'button', onclick: step1 }, 'Back')));
    };
    const step3 = () => {
      const make = h('button', { type: 'button', class: 'primary' }, 'Generate timetable');
      make.addEventListener('click', async () => {
        make.disabled = true;
        try {
          showError('');
          const body = planBody(draft, { wishes: draft.wishes });
          body.events = body.events.filter((e) => e.source !== 'auto');
          const { status, data } = await session.call('POST', '/api/weekplan/generate', body);
          if (status !== 200) throw new Error(firstError(data));
          plan = data.plan; layout = data; reviewing = true;
          note = data.unplaced?.length ? `Ready. There was no room this week for: ${data.unplaced.join(', ')}.` : 'Your timetable is ready.';
          view();
        } catch (e) { showError(e.message); make.disabled = false; }
      });
      put(h('section', { class: 'card wide' }, h('p', { class: 'muted' }, 'Step 3 of 3'), h('h1', {}, 'Things that happen every week'),
        h('p', { class: 'muted' }, 'School, tuition classes, anything fixed. We plan around them.'), errorBox),
        daySections(draft, DAYS.slice(0, 5), 'Weekdays'), daySections(draft, DAYS.slice(5), 'Weekend'),
        h('div', { class: 'actions wide' }, make, h('button', { type: 'button', onclick: step2 }, 'Back')));
    };
    step1();
  }

  guardLoad();
  function guardLoad() { load().catch((e) => put(h('section', { class: 'card wide' }, h('p', { class: 'error' }, e.message)))); }
  return stopTimer;
}
