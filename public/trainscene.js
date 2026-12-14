// The hero picture: one SVG scene that shows the student's train in its current stage (see trainstate.js).
// Healthy: a whole old steam locomotive facing left (boiler, chimney with smoke, cab, small front wheel, three big
// coupled wheels with side rod, piston rod, small rear wheel). Damaged: scratches, breaking tyres, sparks, pushed
// without tyres, scrap iron with someone crying. Recovering: walking, running, a hand trolley, trolley + engine.
// sceneTrain() returns { root, setStage(name), frame({ th, phase, drift, t }) }. No DOM outside the SVG.

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const g = (...kids) => { const e = svg('g'); e.append(...kids); return e; };
const line = (x1, y1, x2, y2, cls) => svg('line', { x1, y1, x2, y2, class: cls });
const rect = (x, y, w, hh, cls, rx = 0) => svg('rect', { x, y, width: w, height: hh, rx, class: cls });
const circle = (cx, cy, r, cls) => svg('circle', { cx, cy, r, class: cls });
const path = (d, cls) => svg('path', { d, class: cls });
const polar = (cx, cy, r, a) => `${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}`;
const show = (el, on) => { el.style.display = on ? '' : 'none'; };

export const R = 92; // radius of the three big wheels
const RAIL_TOP = 262;
const AXLE_Y = RAIL_TOP - R;
const BIG = [96, 284, 472].map((cx) => ({ cx, cy: AXLE_Y, r: R }));
const PILOT = { cx: -142, cy: RAIL_TOP - 42, r: 42 };
const PILOT2 = { cx: -56, cy: RAIL_TOP - 42, r: 42 }; // second small front wheel, in the gap before the big ones
const PIN_R = R * 0.55;
const ROD_LEN = 112;
const PUFFS = 7;
const GAP = 74; // distance between sleepers
const SMOKE_AT = { x: -112, y: -150 };

function wheelGroup({ cx, cy, r }, counterweight) {
  const w = g(circle(cx, cy, r, 'tr-tyre'), circle(cx, cy, r * 0.9, 'tr-rim'));
  const spokes = Math.max(10, Math.round(r / 4.6));
  for (let i = 0; i < spokes; i += 1) {
    const a = (i * 2 * Math.PI) / spokes;
    w.append(line(cx + Math.cos(a) * r * 0.2, cy + Math.sin(a) * r * 0.2, cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9, 'tr-spoke'));
  }
  if (counterweight) {
    const a0 = Math.PI - 1;
    const a1 = Math.PI + 1;
    w.append(path(`M ${polar(cx, cy, r * 0.84, a0)} A ${r * 0.84} ${r * 0.84} 0 0 1 ${polar(cx, cy, r * 0.84, a1)} L ${polar(cx, cy, r * 0.36, a1)} A ${r * 0.36} ${r * 0.36} 0 0 0 ${polar(cx, cy, r * 0.36, a0)} Z`, 'tr-counter'));
  }
  w.append(circle(cx, cy, r * 0.22, 'tr-hubplate'));
  for (let i = 0; i < 6; i += 1) w.append(circle(cx + Math.cos((i * Math.PI) / 3) * r * 0.15, cy + Math.sin((i * Math.PI) / 3) * r * 0.15, 2.4, 'tr-bolt'));
  w.append(circle(cx, cy, r * 0.07, 'tr-hub'));
  return w;
}

/** A stick person. place(x, footY, { dir, lean, ph, amp, lift, arms, t }): dir -1 faces left. */
function figure() {
  const head = circle(0, 0, 10, 'tr-head');
  const torso = line(0, 0, 0, 0, 'tr-fig');
  const parts = { legs: [line(0, 0, 0, 0, 'tr-fig'), line(0, 0, 0, 0, 'tr-fig')], arms: [line(0, 0, 0, 0, 'tr-fig'), line(0, 0, 0, 0, 'tr-fig')] };
  const set = (l, x1, y1, x2, y2) => { l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2); };
  const root = g(...parts.legs, torso, ...parts.arms, head);
  return {
    root,
    place(x, y, o = {}) {
      const { dir = -1, lean = 0, ph = 0, amp = 18, lift = 8, arms = 'walk', t = 0 } = o;
      const hip = [x, y - 50];
      const sh = [hip[0] + dir * Math.sin(lean) * 36, hip[1] - Math.cos(lean) * 36];
      const hd = [sh[0] + dir * Math.sin(lean) * 14, sh[1] - Math.cos(lean) * 14];
      parts.legs.forEach((l, i) => {
        const p = ph + i * Math.PI;
        set(l, hip[0], hip[1], x + dir * Math.sin(p) * amp, y - Math.max(0, -Math.cos(p)) * lift);
      });
      set(torso, hip[0], hip[1], sh[0], sh[1]);
      head.setAttribute('cx', hd[0]); head.setAttribute('cy', hd[1]);
      parts.arms.forEach((l, i) => {
        if (arms === 'face') set(l, sh[0], sh[1], hd[0] + (i ? 7 : -7), hd[1] + 4);
        else if (arms === 'push') set(l, sh[0], sh[1], sh[0] + dir * 40, sh[1] + 4 + i * 6);
        else if (arms === 'pump') set(l, sh[0], sh[1], sh[0] + dir * 30, sh[1] + 14 + Math.sin(t * 5 + i * Math.PI) * 12);
        else if (arms === 'hold') set(l, sh[0], sh[1], sh[0] + dir * 26, sh[1] + 20);
        else { const s = Math.sin(ph + (i ? 0 : Math.PI)) * 0.9; set(l, sh[0], sh[1], sh[0] + dir * Math.sin(s) * 22 * (lean ? 1.4 : 1), sh[1] + Math.cos(s) * 24); }
      });
    },
  };
}

export function sceneTrain() {
  const root = svg('svg', { viewBox: '-300 -270 940 580', class: 'tt-wheels', role: 'img', 'aria-label': 'Your train' });

  // ---- ground: rail fixed, sleepers and stones scroll past
  const scroll = g();
  for (let x = -320; x < 700; x += GAP) scroll.append(rect(x, RAIL_TOP + 16, 48, 11, 'tr-sleeper', 2));
  for (let i = 0; i < 20; i += 1) scroll.append(circle(-320 + i * 53, RAIL_TOP + 32 + ((i * 17) % 14), 2 + (i % 3), 'tr-stone'));
  root.append(scroll, rect(-310, RAIL_TOP, 960, 9, 'tr-rail'), rect(-310, RAIL_TOP + 9, 960, 4, 'tr-detail-fill'));

  // ---- the locomotive body (lowered onto the rail when there are no wheels)
  const body = g(
    rect(-140, -60, 620, 92, 'tr-body', 16), rect(-176, -60, 44, 92, 'tr-body', 8), rect(-122, -128, 20, 70, 'tr-body', 2),
    path('M -138 -150 L -86 -150 L -98 -124 L -126 -124 Z', 'tr-body'), rect(120, -92, 64, 34, 'tr-body', 14), rect(262, -84, 44, 26, 'tr-body', 10),
    rect(60, -108, 8, 50, 'tr-body', 3), circle(-176, -14, 11, 'tr-lamp'), rect(470, -138, 170, 14, 'tr-body', 3), rect(480, -124, 150, 156, 'tr-body', 3),
    rect(508, -100, 76, 56, 'tr-window', 3), rect(-176, 32, 806, 10, 'tr-body', 2),
  );
  [-60, 20, 340, 410].forEach((x) => body.append(line(x, -60, x, 32, 'tr-detail')));
  body.append(rect(-240, 56, 880, 24, 'tr-body', 2), rect(-240, 80, 880, 7, 'tr-detail-fill'));
  // the bracket over the small front wheels, the cow-catcher (slatted plough) and the headlamp beams, like the sketch
  body.append(path('M -176 87 L 20 87 L -10 150 L -150 150 Z', 'tr-body'), line(-120, 87, -100, 150, 'tr-detail'), line(-60, 87, -50, 150, 'tr-detail'));
  const plow = g(path('M -176 56 L -176 262 L -300 262 L -176 100 Z', 'tr-body'));
  for (let i = 1; i < 7; i += 1) plow.append(line(-176, 100 + i * 23, -176 - i * 21, 262, 'tr-detail'));
  body.append(plow);
  [-26, -14, -2].forEach((dy, i) => body.append(line(-190, -14 + dy * 0.3, -300, -14 + dy * 1.6, 'tr-beam')));
  BIG.forEach(({ cx }) => {
    body.append(rect(cx - 36, 26, 72, 30, 'tr-body', 4));
    for (let i = 1; i < 5; i += 1) body.append(line(cx - 36, 26 + i * 6, cx + 36, 26 + i * 6, 'tr-detail'));
  });
  // scratches (day 1 and later)
  const scratches = g();
  [[-30, -40, 10, -8], [150, -30, 205, 10], [300, -45, 330, -10], [520, -90, 590, -30], [540, -20, 610, 14], [-100, 0, -75, 24], [380, 40, 440, 48]].forEach(([a, b, c, d]) => scratches.append(line(a, b, c, d, 'tr-scratch'), line(a + 8, b - 3, c + 8, d - 3, 'tr-scratch')));
  body.append(scratches);
  const bodyWrap = g(body);

  // ---- wheels and rods
  const groups = BIG.map((w) => wheelGroup(w, true));
  const pilot = wheelGroup(PILOT, false);
  const pilot2 = wheelGroup(PILOT2, false);
  const bar = (width) => ({ outer: line(0, 0, 0, 0, 'tr-bar'), inner: line(0, 0, 0, 0, 'tr-barin'), width });
  const side = bar(18);
  const piston = bar(13);
  [side, piston].forEach((b) => { b.outer.setAttribute('stroke-width', b.width); b.inner.setAttribute('stroke-width', b.width - 6); });
  const crosshead = rect(0, 0, 26, 24, 'tr-body', 3);
  const bosses = BIG.map(() => circle(0, 0, 17, 'tr-boss'));
  const pinDots = BIG.map(() => circle(0, 0, 5, 'tr-hub'));
  const axles = BIG.map(({ cx }) => line(cx, 56, cx, AXLE_Y, 'tr-detail'));
  const wheelLayer = g(...axles, pilot, pilot2, ...groups, piston.outer, piston.inner, crosshead, side.outer, side.inner, ...bosses, ...pinDots);
  const lost = g(wheelGroup({ cx: -230, cy: RAIL_TOP - 42, r: 42 }, false)); // the front tyre that fell off, rolling away
  const lostWheel = lost.firstChild;

  // ---- fire and sparks at the front (front tyre gone)
  const fire = g();
  const flames = [-176, -150, -124, -98].map((x, i) => {
    const f = path(`M ${x} ${RAIL_TOP - 2} C ${x - 16} ${RAIL_TOP - 24} ${x - 4} ${RAIL_TOP - 40} ${x} ${RAIL_TOP - 62} C ${x + 4} ${RAIL_TOP - 40} ${x + 16} ${RAIL_TOP - 24} ${x} ${RAIL_TOP - 2} Z`, 'tr-flame');
    f.dataset.i = i; return f;
  });
  const inner = flames.map((f, i) => { const x = -176 + i * 26; return path(`M ${x} ${RAIL_TOP - 2} C ${x - 7} ${RAIL_TOP - 12} ${x - 2} ${RAIL_TOP - 20} ${x} ${RAIL_TOP - 30} C ${x + 2} ${RAIL_TOP - 20} ${x + 7} ${RAIL_TOP - 12} ${x} ${RAIL_TOP - 2} Z`, 'tr-flame2'); });
  const sparks = Array.from({ length: 8 }, () => circle(0, 0, 2.5, 'tr-spark'));
  fire.append(...flames, ...inner, ...sparks);

  // ---- people and extra scenes
  const pusher = figure();
  const crier = figure();
  const walker = figure();
  const pumper = figure();
  const tears = Array.from({ length: 3 }, () => circle(0, 0, 3, 'tr-tear'));
  const scrap = g(
    path('M 20 262 L 60 214 L 130 232 L 150 262 Z', 'tr-scrap'), path('M 120 262 L 150 196 L 230 188 L 262 262 Z', 'tr-scrap'),
    path('M 240 262 L 280 224 L 360 236 L 380 262 Z', 'tr-scrap'), path('M 70 214 L 118 170 L 138 188 L 96 232 Z', 'tr-scrap'),
    rect(190, 140, 14, 70, 'tr-scrap', 2), line(150, 196, 150, 150, 'tr-bar'), line(300, 228, 352, 180, 'tr-bar'), line(210, 188, 300, 150, 'tr-bar'),
    circle(330, 236, 26, 'tr-tyre'), circle(330, 236, 5, 'tr-hub'), circle(95, 240, 20, 'tr-tyre'), circle(95, 240, 4, 'tr-hub'),
  );
  [[60, 232], [160, 214], [260, 232], [330, 218]].forEach(([x, y]) => scrap.append(line(x - 14, y, x + 14, y - 6, 'tr-rust'), line(x - 8, y + 8, x + 12, y + 4, 'tr-rust')));
  const bin = g(rect(548, 212, 44, 50, 'tr-body', 4), rect(542, 202, 56, 10, 'tr-body', 3), rect(560, 194, 20, 8, 'tr-body', 2), line(558, 220, 558, 254, 'tr-detail'), line(570, 220, 570, 254, 'tr-detail'), line(582, 220, 582, 254, 'tr-detail'));
  // hand trolley (platform, four small wheels, a pump handle) and the trolley with a small engine
  const cartWheels = [150, 250, 350, 450].map((cx) => wheelGroup({ cx, cy: RAIL_TOP - 16, r: 16 }, false));
  const handle = line(0, 0, 0, 0, 'tr-bar'); handle.setAttribute('stroke-width', 8);
  const cart = g(rect(120, 216, 360, 16, 'tr-body', 3), rect(285, 176, 14, 40, 'tr-body', 2), handle, ...cartWheels);
  const mini = g(rect(150, 150, 150, 66, 'tr-body', 20), rect(160, 126, 20, 26, 'tr-body', 2), path('M 154 126 L 186 126 L 180 110 L 160 110 Z', 'tr-body'), rect(250, 130, 60, 20, 'tr-body', 3), line(230, 150, 230, 216, 'tr-detail'), circle(150, 183, 8, 'tr-lamp'));

  // ---- smoke
  const smoke = Array.from({ length: PUFFS }, () => circle(SMOKE_AT.x, SMOKE_AT.y, 8, 'tr-smoke'));

  root.append(bodyWrap, wheelLayer, lost, fire, scrap, bin, cart, mini, pusher.root, crier.root, walker.root, pumper.root, ...tears, ...smoke);

  const put2 = (b, x1, y1, x2, y2) => { for (const n of [b.outer, b.inner]) { n.setAttribute('x1', x1); n.setAttribute('y1', y1); n.setAttribute('x2', x2); n.setAttribute('y2', y2); } };
  let stage = 'train';
  let emit = { x: SMOKE_AT.x, y: SMOKE_AT.y, on: true };

  function setStage(name) {
    stage = name;
    root.dataset.stage = name;
    const loco = ['train', 'scratch', 'tyres', 'fire', 'pushed'].includes(name);
    const wheeled = ['train', 'scratch', 'tyres', 'fire'].includes(name);
    show(bodyWrap, loco);
    show(wheelLayer, wheeled);
    show(scratches, name !== 'train');
    show(plow, name !== 'pushed');
    show(pilot, name !== 'fire');
    show(lost, name === 'fire');
    show(fire, name === 'fire');
    show(scrap, name === 'scrap');
    show(bin, name === 'scrap');
    show(cart, name === 'cart' || name === 'engine');
    show(mini, name === 'engine');
    show(pusher.root, name === 'pushed');
    show(crier.root, name === 'scrap');
    tears.forEach((c) => show(c, name === 'scrap'));
    show(walker.root, name === 'walk' || name === 'run');
    show(pumper.root, name === 'cart' || name === 'engine');
    // the body sits on the rail when it has no wheels, and tips down at the front when the front tyre is gone
    if (name === 'pushed') bodyWrap.setAttribute('transform', 'translate(0 175)');
    else if (name === 'fire') bodyWrap.setAttribute('transform', 'rotate(-1.6 640 262) translate(0 4)');
    else bodyWrap.removeAttribute('transform');
    emit = name === 'engine' ? { x: 170, y: 110, on: true } : { x: SMOKE_AT.x, y: SMOKE_AT.y, on: ['train', 'scratch', 'tyres', 'fire'].includes(name) };
    smoke.forEach((c) => show(c, emit.on));
  }

  /** th: wheel angle in radians (clockwise positive; going forward it decreases). phase: smoke cycle. drift: -1..1. t: seconds. */
  function frame({ th = 0, phase = 0, drift = 1, t = 0 } = {}) {
    const deg = (th * 180) / Math.PI;
    const ground = -R * th; // how far the ground has slid past
    scroll.setAttribute('transform', `translate(${(((ground % (GAP * 2)) + GAP * 2) % (GAP * 2)) - GAP * 2} 0)`);
    if (['train', 'scratch', 'tyres', 'fire'].includes(stage)) {
      const wob = stage === 'tyres' ? 1 : 0;
      groups.forEach((gr, i) => gr.setAttribute('transform', `translate(0 ${(wob * Math.sin(th * 3 + i) * 2.5).toFixed(2)}) rotate(${deg} ${BIG[i].cx} ${BIG[i].cy})`));
      pilot.setAttribute('transform', `translate(0 ${(wob * Math.sin(th * 3 + 5) * 2).toFixed(2)}) rotate(${deg * (R / PILOT.r)} ${PILOT.cx} ${PILOT.cy})`);
      pilot2.setAttribute('transform', `translate(0 ${(wob * Math.sin(th * 3 + 8) * 2).toFixed(2)}) rotate(${deg * (R / PILOT2.r)} ${PILOT2.cx} ${PILOT2.cy})`);
      const pins = BIG.map((w) => [w.cx + Math.cos(th) * PIN_R, w.cy + Math.sin(th) * PIN_R]);
      put2(side, pins[0][0], pins[0][1], pins[2][0], pins[2][1]);
      pins.forEach(([x, y], i) => { bosses[i].setAttribute('cx', x); bosses[i].setAttribute('cy', y); pinDots[i].setAttribute('cx', x); pinDots[i].setAttribute('cy', y); });
      const dy = pins[0][1] - AXLE_Y;
      const cxh = pins[0][0] - Math.sqrt(ROD_LEN * ROD_LEN - dy * dy);
      put2(piston, pins[0][0], pins[0][1], cxh, AXLE_Y);
      crosshead.setAttribute('x', cxh - 13); crosshead.setAttribute('y', AXLE_Y - 12);
    }
    if (stage === 'fire') {
      lostWheel.setAttribute('transform', `translate(${-((t * 12) % 30)} 0) rotate(${deg * 0.8} -230 ${RAIL_TOP - 42})`);
      flames.forEach((f, i) => f.setAttribute('transform', `translate(0 ${RAIL_TOP}) scale(1 ${(0.75 + 0.35 * Math.abs(Math.sin(t * 9 + i * 1.7))).toFixed(2)}) translate(0 ${-RAIL_TOP})`));
      sparks.forEach((c, i) => {
        const a = (((t * 2.2 + i / sparks.length) % 1) + 1) % 1;
        c.setAttribute('cx', -190 + i * 14 - a * 50); c.setAttribute('cy', RAIL_TOP - 6 - Math.sin(a * Math.PI) * 46); c.setAttribute('opacity', (1 - a).toFixed(2));
      });
    }
    if (stage === 'pushed') pusher.place(560, RAIL_TOP, { dir: -1, lean: 0.32, ph: -ground / 30 * Math.PI, amp: 14, lift: 4, arms: 'push', t });
    if (stage === 'scrap') {
      crier.place(470, RAIL_TOP, { dir: -1, lean: 0.12, ph: 0, amp: 8, lift: 0, arms: 'face', t });
      tears.forEach((c, i) => { const a = (((t * 0.9 + i / 3) % 1) + 1) % 1; c.setAttribute('cx', 457 + i * 3); c.setAttribute('cy', RAIL_TOP - 92 + a * 60); c.setAttribute('opacity', (1 - a).toFixed(2)); });
    }
    if (stage === 'walk' || stage === 'run') {
      const run = stage === 'run';
      walker.place(300, RAIL_TOP, { dir: -1, lean: run ? 0.4 : 0.06, ph: ground / (run ? 34 : 24) * Math.PI, amp: run ? 30 : 18, lift: run ? 22 : 8, arms: 'walk', t });
    }
    if (stage === 'cart' || stage === 'engine') {
      cartWheels.forEach((w, i) => w.setAttribute('transform', `rotate(${(ground / 16) * (-180 / Math.PI)} ${150 + i * 100} ${RAIL_TOP - 16})`));
      const sw = Math.sin(t * 5) * 14;
      handle.setAttribute('x1', 292 - 60); handle.setAttribute('y1', 176 + sw); handle.setAttribute('x2', 292 + 60); handle.setAttribute('y2', 176 - sw);
      pumper.place(stage === 'engine' ? 380 : 330, 216, { dir: -1, lean: 0.1, ph: 0, amp: 6, lift: 0, arms: stage === 'engine' ? 'hold' : 'pump', t });
    }
    if (emit.on) {
      const spread = stage === 'engine' ? 0.6 : 1;
      smoke.forEach((c, i) => {
        const a = (((phase + i / PUFFS) % 1) + 1) % 1;
        c.setAttribute('cx', emit.x + drift * 90 * spread * a);
        c.setAttribute('cy', emit.y - 105 * spread * a);
        c.setAttribute('r', (7 + 26 * a) * spread);
        c.setAttribute('opacity', (0.75 * (1 - a)).toFixed(2));
      });
    }
  }
  setStage('train');
  return { root, setStage, frame, get stage() { return stage; } };
}
