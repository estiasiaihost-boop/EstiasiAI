// The weekly timetable. Two ways in: "Make" (type everything) and "Generate" (say what you want to do,
// the app places it). Either way the week ends up as ONE picture, with Finish and Change.
import { h } from './dom.js';
import { calendarSection } from './calendar.js';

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
  let tick = null;
  let raf = null;
  let selDate = ymd(new Date());
  let done = {};
  const stopTimer = () => { clearInterval(timer); timer = null; clearInterval(tick); tick = null; if (raf) cancelAnimationFrame(raf); raf = null; };

  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  const wrap = h('div', { class: 'dash' });
  root.replaceChildren(wrap);
  const put = (...kids) => {
    clearInterval(timer); timer = null;
    wrap.replaceChildren(...kids);
    if (!wrap.querySelector('.tt-hero')) { clearInterval(tick); tick = null; stopRaf(); } // the clock and the wheels only run while they are on screen
  };

  async function load() {
    const { status, data } = await session.call('GET', '/api/weekplan');
    if (status !== 200) { put(h('section', { class: 'card wide' }, h('p', { class: 'error' }, 'Could not load your timetable.'))); return; }
    plan = data.plan; layout = data.days ? data : null; done = data.done || {};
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
          h('div', { class: 'wk-choice' }, h('b', {}, 'Generate'), h('p', { class: 'muted' }, 'Think about your week for about 5 minutes. We build the timetable.'), genBtn)), errorBox));
      return;
    }
    const bar = reviewing
      ? h('div', { class: 'wk-bar' }, h('b', {}, note || 'Your timetable is ready.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => { reviewing = false; note = ''; view(); } }, 'Finish'), h('button', { type: 'button', onclick: () => change() }, 'Change')))
      : h('div', { class: 'wk-bar' }, h('b', {}, 'Your week'), h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => change() }, 'Change'), makeBtn, genBtn));
    put(hero(), h('div', { class: 'tt-split wide' }, dayCard(), tipsCard()),
      calendarSection({ session, getPlan: () => plan, getLayout: () => layout, getDone: () => done, getSel: () => selDate, onSelect: (iso) => { selDate = iso; view(); } }),
      h('section', { class: 'card wide' }, bar, errorBox, picture(layout),
        layout.warnings.length ? h('ul', { class: 'wk-warn' }, layout.warnings.slice(0, 8).map((w) => h('li', {}, w.message))) : null,
        h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw wk-sw sleepsw' }), 'Sleep'), h('span', {}, h('i', { class: 'sw wk-sw wk-c0' }), 'Your events'), h('span', {}, h('i', { class: 'sw wk-sw wk-c0 auto' }), 'Made for you (dashed)'))));
  }

  // ---------------------------------------------------------------- the home: Today / Time + clock, the day's list, tips
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  // An old steam locomotive, close up (like a photo of its drive wheels): three big coupled wheels with many
  // thin spokes, counterweights, bolted hubs and a long side rod across the crank pins, one small wheel at the
  // edge, a piston rod running off to the left, springs above the axles and the rail with its sleepers.
  // It is drawn each frame by requestAnimationFrame and stops when the page is left.
  const R = 92; // radius of the three big wheels
  const RAIL_TOP = 262;
  const AXLE_Y = RAIL_TOP - R;
  const BIG = [96, 284, 472].map((cx) => ({ cx, cy: AXLE_Y, r: R }));
  const SMALL = { cx: 598, cy: RAIL_TOP - 50, r: 50 };
  const PIN_R = R * 0.55;
  const ROD_LEN = 132; // the piston rod from the first crank pin to its crosshead on the left
  function wheels() {
    const root = svg('svg', { viewBox: '-100 0 740 310', class: 'tt-wheels', role: 'img', 'aria-label': 'The drive wheels of an old steam locomotive, turning' });
    const el = (tag, attrs) => svg(tag, attrs);
    const line = (x1, y1, x2, y2, cls) => el('line', { x1, y1, x2, y2, class: cls });
    const rect = (x, y, w, hh, cls, rx = 0) => el('rect', { x, y, width: w, height: hh, rx, class: cls });
    const polar = (cx, cy, r, a) => `${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}`;

    // rail, sleepers, a few stones
    const ground = [rect(-110, RAIL_TOP, 760, 9, 'tr-rail'), rect(-110, RAIL_TOP + 9, 760, 4, 'tr-detail-fill')];
    for (let x = -120; x < 660; x += 74) ground.push(rect(x, RAIL_TOP + 16, 48, 11, 'tr-sleeper', 2));
    for (let i = 0; i < 26; i += 1) ground.push(el('circle', { cx: (i * 53) % 640, cy: RAIL_TOP + 32 + ((i * 17) % 14), r: 2 + (i % 3), class: 'tr-stone' }));
    root.append(...ground);

    // frame beam behind the wheels and a spring stack above every axle
    root.append(rect(-110, 56, 760, 24, 'tr-body', 2), rect(-110, 80, 760, 7, 'tr-detail-fill'));
    BIG.forEach(({ cx }) => {
      root.append(rect(cx - 36, 22, 72, 34, 'tr-body', 4));
      for (let i = 1; i < 6; i += 1) root.append(line(cx - 36, 22 + i * 5.6, cx + 36, 22 + i * 5.6, 'tr-detail'));
      root.append(line(cx, 56, cx, AXLE_Y, 'tr-detail'));
    });

    const wheelGroup = ({ cx, cy, r }, counterweight) => {
      const g = el('g');
      g.append(el('circle', { cx, cy, r, class: 'tr-tyre' }), el('circle', { cx, cy, r: r * 0.9, class: 'tr-rim' }));
      const spokes = Math.round(r / 4.6); // many thin spokes, like the photo
      for (let i = 0; i < spokes; i += 1) {
        const ang = (i * 2 * Math.PI) / spokes;
        g.append(el('line', { x1: cx + Math.cos(ang) * r * 0.2, y1: cy + Math.sin(ang) * r * 0.2, x2: cx + Math.cos(ang) * r * 0.9, y2: cy + Math.sin(ang) * r * 0.9, class: 'tr-spoke' }));
      }
      if (counterweight) { // the crescent plate on the side opposite the crank pin
        const a0 = Math.PI - 1.0;
        const a1 = Math.PI + 1.0;
        g.append(el('path', { d: `M ${polar(cx, cy, r * 0.84, a0)} A ${r * 0.84} ${r * 0.84} 0 0 1 ${polar(cx, cy, r * 0.84, a1)} L ${polar(cx, cy, r * 0.36, a1)} A ${r * 0.36} ${r * 0.36} 0 0 0 ${polar(cx, cy, r * 0.36, a0)} Z`, class: 'tr-counter' }));
      }
      g.append(el('circle', { cx, cy, r: r * 0.22, class: 'tr-hubplate' }));
      for (let i = 0; i < 6; i += 1) g.append(el('circle', { cx: cx + Math.cos((i * Math.PI) / 3) * r * 0.15, cy: cy + Math.sin((i * Math.PI) / 3) * r * 0.15, r: 2.4, class: 'tr-bolt' }));
      g.append(el('circle', { cx, cy, r: r * 0.07, class: 'tr-hub' }));
      return g;
    };
    const groups = BIG.map((w) => wheelGroup(w, true));
    const smallGroup = wheelGroup(SMALL, false);
    root.append(...groups, smallGroup);

    // side rod across the three crank pins (outer dark bar + inner light bar = a metal bar), bosses, piston rod
    const bar = (width, inner) => ({ outer: el('line', { class: 'tr-bar', 'stroke-width': width }), inner: el('line', { class: 'tr-barin', 'stroke-width': width - 6 }), inner2: inner });
    const side = bar(18);
    const piston = bar(13);
    const crosshead = rect(0, 0, 26, 24, 'tr-body', 3);
    const bosses = BIG.map(() => el('circle', { r: 17, class: 'tr-boss' }));
    const pinDots = BIG.map(() => el('circle', { r: 5, class: 'tr-hub' }));
    root.append(piston.outer, piston.inner, crosshead, side.outer, side.inner, ...bosses, ...pinDots);
    const put2 = (b, x1, y1, x2, y2) => { for (const n of [b.outer, b.inner]) { n.setAttribute('x1', x1); n.setAttribute('y1', y1); n.setAttribute('x2', x2); n.setAttribute('y2', y2); } };
    return {
      root,
      set(th) {
        const deg = (th * 180) / Math.PI;
        groups.forEach((g, i) => g.setAttribute('transform', `rotate(${deg} ${BIG[i].cx} ${BIG[i].cy})`));
        smallGroup.setAttribute('transform', `rotate(${deg * (R / SMALL.r)} ${SMALL.cx} ${SMALL.cy})`);
        const pins = BIG.map((w) => [w.cx + Math.cos(th) * PIN_R, w.cy + Math.sin(th) * PIN_R]);
        put2(side, pins[0][0], pins[0][1], pins[2][0], pins[2][1]);
        pins.forEach(([x, y], i) => { bosses[i].setAttribute('cx', x); bosses[i].setAttribute('cy', y); pinDots[i].setAttribute('cx', x); pinDots[i].setAttribute('cy', y); });
        // crosshead slides along a horizontal guide at axle height; its distance follows the crank
        const dy = pins[0][1] - AXLE_Y;
        const cxh = pins[0][0] - Math.sqrt(ROD_LEN * ROD_LEN - dy * dy);
        put2(piston, pins[0][0], pins[0][1], cxh, AXLE_Y);
        crosshead.setAttribute('x', cxh - 13); crosshead.setAttribute('y', AXLE_Y - 12);
      },
    };
  }
  const stopRaf = () => { if (raf) cancelAnimationFrame(raf); raf = null; };
  function spin(train) {
    stopRaf();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { train.set(0.6); return; }
    const loop = (t) => { train.set((t / 4500) * Math.PI * 2); raf = requestAnimationFrame(loop); }; // one turn every 4.5 seconds
    raf = requestAnimationFrame(loop);
  }
  const dur = (x) => `${Math.floor(x / 60)}h ${pad(x % 60)}m`;
  function hero() {
    const now = new Date();
    const timeEl = h('div', { class: 'tt-bigtime' });
    const nextEl = h('p', { class: 'tt-next' });
    const train = wheels();
    spin(train);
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
      glassNote.textContent = m < wake ? 'Your day has not started yet.' : m >= bed ? 'The day is over. Time to rest.' : `${dur(bed - m)} left today`;
      const evs = (layout.days[todayKey()] || []).filter((b) => b.kind === 'event');
      const cur = evs.find((b) => b.startMin <= m && m < b.endMin);
      const nxt = evs.find((b) => b.startMin > m);
      nextEl.replaceChildren(...(cur ? [`Now: ${cur.title}, until ${cur.end}`] : nxt ? [`Next: ${nxt.title} at ${nxt.start}`] : ['Nothing more planned today.']));
    };
    refresh();
    clearInterval(tick);
    tick = setInterval(refresh, 10000);
    return h('section', { class: 'card wide tt-hero' },
      h('div', {}, h('small', { class: 'muted' }, 'Today'), h('h1', { class: 'tt-bigday' }, NAMES[todayKey()]),
        h('p', { class: 'muted' }, now.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })), timeEl, nextEl),
      h('div', { class: 'tt-clockwrap' }, train.root, dots,
        h('div', { class: 'tt-glasslabels' }, h('span', {}, `Wake ${hhmm(wake)}`), h('span', {}, `Sleep ${hhmm(bed)}`)), glassNote));
  }
  function dayCard() {
    const iso = selDate;
    const dt = isoDate(iso);
    const d = WEEKDAY[dt.getDay()];
    const isToday = iso === ymd(new Date());
    const evs = (layout.days[d] || []).filter((b) => b.kind === 'event');
    const wake = plan.wake.byDay[d] || plan.wake.all;
    const bed = plan.sleep.byDay[d] || plan.sleep.all;
    const keyOf = (b) => `${d}|${b.start}|${b.title}`;
    const ticked = new Set(done[iso] || []);
    const count = h('small', { class: 'muted' });
    const fill = h('i', {});
    const bar = h('div', { class: 'alignbar', role: 'img', 'aria-label': 'Done today' }, fill);
    const paint = () => {
      const n = evs.filter((b) => ticked.has(keyOf(b))).length;
      count.textContent = evs.length ? `${n}/${evs.length} done` : '';
      fill.style.width = `${evs.length ? Math.round((n / evs.length) * 100) : 0}%`;
      bar.hidden = !evs.length;
    };
    const row = (b) => {
      const box = h('input', { type: 'checkbox', class: 'tt-check', 'aria-label': `Done: ${b.title}`, disabled: !isToday });
      box.checked = ticked.has(keyOf(b));
      box.addEventListener('change', async () => {
        const want = box.checked;
        if (want) ticked.add(keyOf(b)); else ticked.delete(keyOf(b));
        li.classList.toggle('done', want);
        paint();
        try {
          const { status, data } = await session.call('POST', '/api/weekplan/done', { date: iso, key: keyOf(b), done: want, today: iso });
          if (status !== 200) throw new Error(firstError(data));
          done = data.done || done;
        } catch (e) {
          box.checked = !want; if (want) ticked.delete(keyOf(b)); else ticked.add(keyOf(b)); li.classList.toggle('done', !want); paint(); showError(e.message);
        }
      });
      const li = h('li', { class: `tt-row${box.checked ? ' done' : ''}${b.clash ? ' clash' : ''}` },
        h('span', { class: 'tt-rtime' }, `${b.start} - ${b.end}`), h('span', { class: 'tt-rtitle' }, b.title), box);
      return li;
    };
    const edge = (time, label) => h('li', { class: 'tt-row edge' }, h('span', { class: 'tt-rtime' }, time), h('span', { class: 'tt-rtitle' }, label));
    const chips = h('div', { class: 'tt-days' }, DAYS.map((k, i) => h('button', { type: 'button', class: `mini${k === d ? ' on' : ''}`, 'aria-pressed': String(k === d), onclick: () => { selDate = plusDays(iso, i - DAYS.indexOf(d)); view(); } }, SHORT[k])));
    paint();
    return h('section', { class: 'card tt-daycard' },
      h('small', { class: 'muted' }, 'Time table'), h('h2', { class: 'tt-dayname' }, NAMES[d], isToday ? h('span', { class: 'tt-flag' }, ' Today') : null),
      h('p', { class: 'muted' }, dt.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })), chips, count, bar,
      h('ul', { class: 'tt-rows' }, edge(wake, 'Wake up'), ...evs.map(row), evs.length ? null : h('li', { class: 'muted tt-empty' }, 'Nothing planned for this day.'), edge(bed, 'Sleep')),
      isToday ? null : h('p', { class: 'muted' }, 'You can tick things only on the day itself.'));
  }
  function tipsCard() {
    return h('aside', { class: 'card tt-tips' }, h('h2', {}, 'More tips'), h('ul', {}, TIPS.map((t) => h('li', {}, t))));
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
