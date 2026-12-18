// The weekly timetable. Two ways in: "Make" (type everything) and "Generate" (say what you want to do,
// the app places it). Either way the week ends up as ONE picture, with Finish and Change.
import { h } from './dom.js';
import { calendarSection } from './calendar.js';
import { sceneTrain } from './trainscene.js';
import { trainState, NOTES } from './trainstate.js';
import { getMode, remind, rulesCard } from './rules.js';
import { clearFocus, openFocus, pendingFocus, wasAwayTooLong } from './focus.js';
import { clock, rowState } from './runrules.js';
import { blocksFor, dayCodeOf, kindOf, mondayOf, plainEvents, weekDates } from './overrides.js';
import { advanceCard } from './advance.js';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const SHORT = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const HOUR = 24; // px per hour in the picture (the CSS grid lines use the same number)
const pad = (n) => String(n).padStart(2, '0');
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const tmin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const isoDate = (iso) => new Date(`${iso}T00:00:00`);
const plusDays = (iso, n) => { const d = isoDate(iso); d.setDate(d.getDate() + n); return ymd(d); };
const WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const TIPS = ['Do yoga once or twice a week.', 'Exercise 3 or 4 times a week.', '1 day = 1%. Small steps every day add up.', 'Sleep 7 to 9 hours. A tired brain forgets.'];
const todayKey = () => DAYS[(new Date().getDay() + 6) % 7];
const firstError = (d) => d?.errors?.[0]?.message || 'Something went wrong. Please try again.';
const blank = () => ({ wake: { all: '06:00', byDay: {} }, sleep: { all: '22:30', byDay: {} }, events: [], wishes: '' });
const copy = (p) => ({ wake: { all: p.wake.all, byDay: { ...p.wake.byDay } }, sleep: { all: p.sleep.all, byDay: { ...p.sleep.byDay } }, events: p.events.map((e) => ({ ...e })), wishes: p.wishes || '' });

// ---------------------------------------------------------------- the one-picture week
function picture(layout, kinds = {}) {
  const body = h('div', { class: 'wk' });
  body.append(h('div', { class: 'wk-corner' }));
  for (const d of DAYS) body.append(h('div', { class: `wk-head${d === todayKey() ? ' today' : ''}${kinds[d] && kinds[d] !== 'normal' ? ' changed' : ''}`, title: kinds[d] === 'day' ? 'Changed for this day' : kinds[d] === 'week' ? 'Changed for this week' : '' }, SHORT[d], kinds[d] && kinds[d] !== 'normal' ? ' *' : ''));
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
  let tick = null;
  let raf = null;
  let selDate = ymd(new Date());
  let done = {};
  let run = {};
  let overrides = { days: {}, weeks: {} };
  let bookSessions = {};
  let extras = {};
  let weekLay = null; // the week picture of the selected week, with changes and books
  let weekLoading = false;
  let repaintRows = null;
  const stateNow = () => ({ overrides, bookSessions, extras });
  const blocksOn = (iso) => blocksFor(plan, stateNow(), iso);
  const sentRem = new Set();
  const toasts = h('div', { class: 'tt-toasts' });
  const trainCtl = { cur: trainState([], ymd(new Date())) };
  let trainTick = 0;
  const stopTimer = () => { clearInterval(timer); timer = null; clearInterval(tick); tick = null; if (raf) cancelAnimationFrame(raf); raf = null; };

  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  const wrap = h('div', { class: 'dash' });
  root.replaceChildren(wrap);
  const put = (...kids) => {
    clearInterval(timer); timer = null;
    wrap.replaceChildren(toasts, ...kids);
    if (!wrap.querySelector('.tt-hero')) { clearInterval(tick); tick = null; stopRaf(); } // the clock and the wheels only run while they are on screen
  };

  async function load() {
    await loadTrain();
    const { status, data } = await session.call('GET', '/api/weekplan');
    if (status !== 200) { put(h('section', { class: 'card wide' }, h('p', { class: 'error' }, 'Could not load your timetable.'))); return; }
    plan = data.plan; layout = data.days ? data : null; done = data.done || {}; run = data.run || {};
    overrides = data.overrides || { days: {}, weeks: {} }; bookSessions = data.bookSessions || {}; extras = data.extras || {}; weekLay = null;
    view();
    resumeFocus();
  }

  async function loadWeek() {
    weekLoading = true;
    const monday = mondayOf(selDate);
    try {
      const { status, data } = await session.call('GET', `/api/weekplan/week?date=${selDate}&today=${ymd(new Date())}`);
      if (status === 200) { weekLay = data; overrides = data.overrides || overrides; bookSessions = data.bookSessions || bookSessions; extras = data.extras || extras; } else weekLay = { monday, ...layout, kinds: {} };
    } catch { weekLay = { monday, ...layout, kinds: {} }; }
    weekLoading = false;
    if (wrap.querySelector('.tt-daycard')) view(); // only when the picture is on screen (not while an editor is open)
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
          h('div', { class: 'wk-choice' }, h('b', {}, 'Generate'), h('p', { class: 'muted' }, 'Think about your week for about 5 minutes. We build the timetable.'), genBtn)), errorBox));
      return;
    }
    const bar = reviewing
      ? h('div', { class: 'wk-bar' }, h('b', {}, note || 'Your timetable is ready.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => { reviewing = false; note = ''; view(); } }, 'Finish'), h('button', { type: 'button', onclick: () => change() }, 'Change')))
      : h('div', { class: 'wk-bar' }, h('b', {}, 'Your week'), h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => change() }, 'Change'), makeBtn, genBtn));
    const wk = weekLay && weekLay.monday === mondayOf(selDate) ? weekLay : null;
    if (!wk && !weekLoading) loadWeek();
    put(hero(), h('div', { class: 'tt-split wide' }, dayCard(), tipsCard()),
      calendarSection({ session, getPlan: () => plan, getLayout: () => layout, getBlocks: blocksOn, getDone: () => done, getSel: () => selDate, onSelect: (iso) => { selDate = iso; view(); } }),
      advanceCard({ session, hasPlan: !!plan, onChanged: () => { weekLay = null; load(); } }),
      h('section', { class: 'card wide' }, bar, errorBox, h('p', { class: 'muted' }, `Week of ${isoDate(mondayOf(selDate)).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}${wk && Object.values(wk.kinds || {}).some((k) => k !== 'normal') ? '. Days marked * are changed.' : ''}`), picture(wk || layout, wk?.kinds || {}),
        layout.warnings.length ? h('ul', { class: 'wk-warn' }, layout.warnings.slice(0, 8).map((w) => h('li', {}, w.message))) : null,
        h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw wk-sw sleepsw' }), 'Sleep'), h('span', {}, h('i', { class: 'sw wk-sw wk-c0' }), 'Your events'), h('span', {}, h('i', { class: 'sw wk-sw wk-c0 auto' }), 'Made for you and book sessions (dashed)'))));
  }

  // ---------------------------------------------------------------- the home: Today / Time + clock, the day's list, tips
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  // The train picture follows the daily tasks (see trainstate.js): how many are done sets the speed, and days with
  // nothing done break it a little more each day. This loop only moves it; trainscene.js draws it.
  const stopRaf = () => { if (raf) cancelAnimationFrame(raf); raf = null; };
  const paceOf = (s) => {
    const sp = s.speed;
    switch (s.stage) {
      case 'train': return { turn: sp.turn, smoke: sp.smoke };
      case 'scratch': return { turn: sp.turn * 1.2, smoke: sp.smoke };
      case 'tyres': return { turn: sp.turn * 1.5, smoke: sp.smoke };
      case 'fire': return { turn: sp.turn * 1.8, smoke: sp.smoke };
      case 'pushed': return { turn: 12, smoke: 5 };
      case 'scrap': return { turn: 0, smoke: 5 };
      case 'walk': return { turn: 14, smoke: 5 };
      case 'cycle': return { turn: 7, smoke: 5 };
      case 'cart': return { turn: 6, smoke: 5 };
      default: return { turn: 4.5, smoke: 5 }; // engine
    }
  };
  function spin(train) {
    stopRaf();
    train.setStage(trainCtl.cur.stage);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { train.frame({ th: 0.6, phase: 0.3, drift: 1, t: 0 }); return; }
    let th = 0; let w = 0; let phase = 0; let last = null;
    const loop = (ts) => {
      const dt = last === null ? 0 : Math.min(0.1, (ts - last) / 1000);
      last = ts;
      const cur = trainCtl.cur;
      if (cur.stage !== train.stage) train.setStage(cur.stage);
      const pace = paceOf(cur);
      const target = pace.turn ? (-Math.PI * 2) / pace.turn : 0; // forward = anticlockwise
      w += (target - w) * Math.min(1, dt * 3);
      th += w * dt;
      phase += dt / pace.smoke;
      train.frame({ th, phase, drift: Math.max(-1, Math.min(1, -w * 1.2)), t: ts / 1000 });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }
  async function loadTrain() {
    const today = ymd(new Date());
    const from = isoDate(today); from.setDate(from.getDate() - 20);
    try {
      const { status, data } = await session.call('GET', `/api/tasks?today=${today}&from=${ymd(from)}&to=${today}`);
      if (status === 200) trainCtl.cur = trainState(data.tasks, today);
    } catch { /* keep the last picture */ }
  }
  const dur = (x) => `${Math.floor(x / 60)}h ${pad(x % 60)}m`;
  function hero() {
    const now = new Date();
    const timeEl = h('div', { class: 'tt-bigtime' });
    const nextEl = h('p', { class: 'tt-next' });
    const train = sceneTrain();
    spin(train);
    const trainNote = h('p', { class: 'tt-trainnote' });
    const dots = h('div', { class: 'tt-hours', 'aria-hidden': 'true' });
    const glassNote = h('p', { class: 'tt-glassnote muted' });
    const key = todayKey();
    const wake = tmin(plan.wake.byDay[key] || plan.wake.all);
    let bed = tmin(plan.sleep.byDay[key] || plan.sleep.all);
    if (bed < 720) bed += 1440; // a bedtime after midnight
    const hoursTotal = Math.max(1, Math.ceil((bed - wake) / 60));
    const dotEls = Array.from({ length: hoursTotal }, () => h('i', {}));
    dots.append(...dotEls);
    const refresh = () => {
      const d = new Date();
      timeEl.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const m = d.getHours() * 60 + d.getMinutes();
      const passed = m >= bed ? hoursTotal : Math.floor(Math.max(0, m - wake) / 60);
      dotEls.forEach((el, i) => { el.className = i < passed ? 'on' : i === passed && m >= wake && m < bed ? 'now' : ''; });
      const cs = trainCtl.cur;
      trainNote.textContent = cs.stage === 'train' && cs.speedName === 'fast' ? NOTES.fast : NOTES[cs.stage];
      if ((trainTick += 1) % 2 === 0) loadTrain();
      glassNote.textContent = m < wake ? 'Your day has not started yet.' : m >= bed ? 'The day is over. Time to rest.' : `${dur(bed - m)} left today`;
      const evs = blocksOn(ymd(new Date()));
      const cur = evs.find((b) => b.startMin <= m && m < b.endMin);
      const nxt = evs.find((b) => b.startMin > m);
      checkReminders(m);
      repaintRows?.();
      nextEl.replaceChildren(...(cur ? [`Now: ${cur.title}, until ${cur.end}`] : nxt ? [`Next: ${nxt.title} at ${nxt.start}`] : ['Nothing more planned today.']));
    };
    refresh();
    clearInterval(tick);
    tick = setInterval(refresh, 10000);
    return h('section', { class: 'card wide tt-hero' },
      h('div', {}, h('small', { class: 'muted' }, 'Today'), h('h1', { class: 'tt-bigday' }, NAMES[todayKey()]),
        h('p', { class: 'muted' }, now.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })), timeEl, nextEl),
      h('div', { class: 'tt-clockwrap' }, train.root, trainNote, dots,
        h('div', { class: 'tt-glasslabels' }, h('span', {}, `Wake ${hhmm(wake)}`), h('span', {}, `Sleep ${hhmm(bed)}`)), glassNote));
  }
  function dayCard() {
    const iso = selDate;
    const dt = isoDate(iso);
    const d = WEEKDAY[dt.getDay()];
    const isToday = iso === ymd(new Date());
    const evs = blocksOn(iso);
    const kind = kindOf(overrides, iso);
    const wake = plan.wake.byDay[d] || plan.wake.all;
    const bed = plan.sleep.byDay[d] || plan.sleep.all;
    const keyOf = (b) => `${d}|${b.start}|${b.title}`;
    const isPast = iso < ymd(new Date());
    const count = h('small', { class: 'muted' });
    const fill = h('i', {});
    const bar = h('div', { class: 'alignbar', role: 'img', 'aria-label': 'Done today' }, fill);
    const rowsEl = h('ul', { class: 'tt-rows' });
    const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
    const stateOf = (b) => rowState({ isToday, isPast, nowMin: nowMin(), startMin: tmin(b.start), endMin: tmin(b.end), run: (run[iso] || {})[keyOf(b)], done: (done[iso] || []).includes(keyOf(b)) });
    const call = async (key, action, extra = {}) => {
      const n = new Date();
      const { status, data } = await session.call('POST', '/api/weekplan/run', { date: iso, key, action, at: `${pad(n.getHours())}:${pad(n.getMinutes())}`, mode: getMode(), today: iso, ...extra });
      if (status !== 200) throw new Error(firstError(data));
      done = data.done || done; run = data.run || run;
      drawRows(); loadTrain();
      window.dispatchEvent(new Event('estiasi-week'));
    };
    const doAct = async (b, action) => {
      showError('');
      try {
        await call(keyOf(b), action);
        if (action === 'start' && getMode() === 'advanced') focusFor(keyOf(b), b.title, b.start, b.end);
      } catch (e) { showError(e.message); }
    };
    function focusFor(key, title, start, end) {
      openFocus({ date: iso, key, title, start, end }, {
        onDone: () => call(key, 'finish').catch((e) => showError(e.message)),
        onGiveUp: () => call(key, 'abandon').catch((e) => showError(e.message)),
        onLeft: () => call(key, 'abandon').then(() => showError('You left the page for 5 minutes, so this task was marked not done.')).catch((e) => showError(e.message)),
      });
    }
    const actCell = (b, st) => {
      const r = (run[iso] || {})[keyOf(b)] || {};
      if (st === 'start') return h('button', { type: 'button', class: 'primary tt-act', onclick: () => doAct(b, 'start') }, 'Start');
      if (st === 'running') return h('span', { class: 'tt-actbox' }, h('small', { class: 'muted' }, `Started ${r.s}`), h('button', { type: 'button', class: 'primary tt-act', onclick: () => doAct(b, 'finish') }, 'Done'),
        getMode() === 'advanced' ? h('button', { type: 'button', class: 'mini', onclick: () => focusFor(keyOf(b), b.title, b.start, b.end) }, 'Focus') : null);
      if (st === 'done') return h('span', { class: 'tt-actbox' }, h('span', { class: 'tt-flag' }, 'Done'), r.ls ? h('small', { class: 'tt-flag bad' }, 'Late start') : null, r.le ? h('small', { class: 'tt-flag bad' }, 'Late end') : null);
      if (st === 'wait') return h('small', { class: 'muted' }, `Opens ${clock(tmin(b.start) - 10)}`);
      if (st === 'missed') return h('span', { class: 'tt-flag bad' }, 'Missed');
      if (st === 'left') return h('span', { class: 'tt-flag bad' }, 'Left the page');
      return null;
    };
    function drawRows() {
      const states = evs.map(stateOf);
      const n = states.filter((x) => x === 'done').length;
      count.textContent = evs.length ? `${n}/${evs.length} done` : '';
      fill.style.width = `${evs.length ? Math.round((n / evs.length) * 100) : 0}%`;
      bar.hidden = !evs.length;
      rowsEl.replaceChildren(edge(wake, 'Wake up'), ...evs.map((b, i) => h('li', { class: `tt-row${states[i] === 'done' ? ' done' : ''}${b.clash ? ' clash' : ''}${b.source && b.source !== 'me' && b.source !== 'auto' ? ' book' : ''}` },
        h('span', { class: 'tt-rtime' }, `${b.start} - ${b.end}`), h('span', { class: 'tt-rtitle' }, b.title, b.source && b.source !== 'me' && b.source !== 'auto' ? h('small', { class: 'tt-flag soft' }, { book: ' Book', makeup: ' Make-up', pastwork: ' Past work', quick: ' Quick table' }[b.source] || ' Extra') : null), actCell(b, states[i]))),
      ...(evs.length ? [] : [h('li', { class: 'muted tt-empty' }, 'Nothing planned for this day.')]), edge(bed, 'Sleep'));
    }
    repaintRows = isToday ? drawRows : null;
    const edge = (time, label) => h('li', { class: 'tt-row edge' }, h('span', { class: 'tt-rtime' }, time), h('span', { class: 'tt-rtitle' }, label));
    const chips = h('div', { class: 'tt-days' }, DAYS.map((k, i) => h('button', { type: 'button', class: `mini${k === d ? ' on' : ''}`, 'aria-pressed': String(k === d), onclick: () => { selDate = plusDays(iso, i - DAYS.indexOf(d)); view(); } }, SHORT[k])));
    drawRows();
    return h('section', { class: 'card tt-daycard' },
      h('small', { class: 'muted' }, 'Time table'), h('h2', { class: 'tt-dayname' }, NAMES[d], isToday ? h('span', { class: 'tt-flag' }, ' Today') : null),
      h('p', { class: 'muted' }, dt.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })), chips,
      kind === 'normal' ? null : h('p', { class: 'tt-changed' }, kind === 'day' ? 'Changed for this day only.' : 'Changed for this week.', ' ',
        h('button', { type: 'button', class: 'mini', onclick: () => backToNormal(iso, kind) }, 'Back to normal')),
      count, bar,
      rowsEl,
      isPast ? null : h('div', { class: 'actions' }, h('button', { type: 'button', class: 'mini', onclick: () => changeEditor(iso, 'day') }, 'Change this day'), h('button', { type: 'button', class: 'mini', onclick: () => changeEditor(iso, 'week') }, 'Change this week')),
      isToday ? null : h('p', { class: 'muted' }, 'You can press Start and Done only on the day itself.'));
  }
  function tipsCard() {
    return rulesCard({ onChange: () => { repaintRows?.(); } });
  }
  // reminders: 10 minutes before a task starts, and when it should end (if it is still running)
  function checkReminders(m) {
    const iso = ymd(new Date());
    if (!plan || !layout) return;
    const k = todayKey();
    for (const b of blocksOn(iso)) {
      const key = `${k}|${b.start}|${b.title}`;
      const r = (run[iso] || {})[key];
      const isDone = (done[iso] || []).includes(key);
      const s0 = tmin(b.start) - 10; const e0 = tmin(b.end);
      if (m >= s0 && m < s0 + 3 && !r?.s && !sentRem.has(`s|${key}`)) { sentRem.add(`s|${key}`); remind(toasts, `Starts at ${b.start}`, `${b.title}. Press Start now (10 minutes before to 10 minutes after).`); }
      if (m >= e0 && m < e0 + 3 && r?.s && !isDone && !sentRem.has(`e|${key}`)) { sentRem.add(`e|${key}`); remind(toasts, `Time is up: ${b.title}`, 'Press Done within 30 minutes.'); }
    }
  }
  // a focus session that was open when the page closed or reloaded
  async function resumeFocus() {
    const f = pendingFocus();
    if (!f) return;
    const iso = ymd(new Date());
    if (f.date !== iso || !(layout?.days)) { clearFocus(); return; }
    const call = async (action) => {
      const n = new Date();
      const { status, data } = await session.call('POST', '/api/weekplan/run', { date: iso, key: f.key, action, at: `${pad(n.getHours())}:${pad(n.getMinutes())}`, mode: 'advanced', today: iso });
      if (status === 200) { done = data.done || done; run = data.run || run; window.dispatchEvent(new Event('estiasi-week')); loadTrain(); view(); } else showError(firstError(data));
    };
    if (wasAwayTooLong(f)) { clearFocus(); await call('abandon'); showError('You left the page for 5 minutes, so this task was marked not done.'); return; }
    openFocus(f, { onDone: () => call('finish'), onGiveUp: () => call('abandon'), onLeft: async () => { await call('abandon'); showError('You left the page for 5 minutes, so this task was marked not done.'); } });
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

  // ---------------------------------------------------------------- change one day / one week (the normal timetable stays)
  async function backToNormal(iso, kind) {
    showError('');
    const { status, data } = await session.call('PUT', '/api/weekplan/override', { scope: kind, date: iso, today: ymd(new Date()), clear: true });
    if (status !== 200) return showError(firstError(data));
    overrides = data.overrides; bookSessions = data.bookSessions; extras = data.extras || extras; weekLay = null; view();
  }
  function changeEditor(iso, scope) {
    const today = ymd(new Date());
    const dates = scope === 'day' ? [iso] : weekDates(mondayOf(iso)).filter((x) => x >= today);
    const draft = { events: dates.flatMap((x) => plainEvents(plan, overrides, x).map((e) => ({ day: dayCodeOf(x), ...e }))) };
    const group = dates.map(dayCodeOf);
    const label = scope === 'day' ? `${NAMES[dayCodeOf(iso)]}, ${isoDate(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}` : 'this week';
    const save = h('button', { type: 'submit', class: 'primary' }, scope === 'day' ? 'Save for this day only' : 'Save for this week');
    const form = h('form', { class: 'wk-form' },
      h('section', { class: 'card wide' }, h('h1', {}, scope === 'day' ? 'Change this day' : 'Change this week'),
        h('p', { class: 'muted' }, scope === 'day' ? `Only ${label} changes. Every other day stays as your normal timetable.` : 'Only this week changes (from today). Next week goes back to your normal timetable. Book sessions are placed again around your changes.'), errorBox),
      daySections(draft, group, scope === 'day' ? label : 'Days of this week'),
      h('div', { class: 'actions' }, save, h('button', { type: 'button', onclick: () => view() }, 'Cancel')));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault(); save.disabled = true;
      try {
        showError('');
        const events = draft.events.filter((e) => e.title.trim() || e.start || e.end).map((e) => ({ day: e.day, title: e.title, start: e.start, end: e.end, source: e.source === 'auto' ? 'auto' : 'me' }));
        const { status, data } = await session.call('PUT', '/api/weekplan/override', { scope, date: iso, today, events });
        if (status !== 200) throw new Error(firstError(data));
        overrides = data.overrides; bookSessions = data.bookSessions; extras = data.extras || extras; weekLay = null; selDate = iso; view();
      } catch (e) { showError(e.message); save.disabled = false; window.scrollTo({ top: 0 }); }
    });
    put(form);
  }

  // ---------------------------------------------------------------- Generate: wishes -> sleep/wake -> fixed events -> picture
  function generate(startDraft) {
    const draft = startDraft || blank();
    const step1 = () => {
      const text = h('textarea', { maxlength: 800, rows: 6, placeholder: 'e.g. Physics paper practice 3 times, Chemistry revision, gym, learn English' });
      text.value = draft.wishes;
      text.addEventListener('input', () => { draft.wishes = text.value; next.disabled = draft.wishes.trim().length < 3; });
      const next = h('button', { type: 'button', class: 'primary', disabled: draft.wishes.trim().length < 3 }, 'Next');
      next.addEventListener('click', step2);
      put(h('section', { class: 'card wide' }, h('p', { class: 'muted' }, 'Step 1 of 3'), h('h1', {}, 'What do you want to do this week?'),
        h('p', { class: 'tt-remind' }, 'Friendly reminder: take about 5 minutes to think about your week first. There is no timer, no rush.'),
        h('p', { class: 'muted' }, 'Studying, classes, sports, rest, anything. Write it in your own words (Sinhala, Tamil or English).'), text,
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
