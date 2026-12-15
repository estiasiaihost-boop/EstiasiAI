// The hero picture: one SVG scene that shows the student's train in its current stage (see trainstate.js).
// The engine is a 4-6-0 steam locomotive facing left (cow-catcher, headlamp with beam, smokebox, boiler with bands
// and rivets, stack, bell, domes, cab, a two-wheel front bogie, three coupled driving wheels, cylinder and valve gear).
// Stages: healthy -> scratched -> chipped tyres -> front wheel gone with sparks -> pushed without wheels -> scrap iron
// with someone crying -> walking -> running -> hand trolley -> trolley with a small engine -> healthy again.
// sceneTrain() returns { root, setStage(name), frame({ th, phase, drift, t }), stage }. No DOM outside the SVG.

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const g = (...kids) => { const e = svg('g'); e.append(...kids); return e; };
const line = (x1, y1, x2, y2, cls, sw) => { const e = svg('line', { x1, y1, x2, y2, class: cls }); if (sw) e.setAttribute('stroke-width', sw); return e; };
const rect = (x, y, w, hh, cls, rx = 0) => svg('rect', { x, y, width: w, height: hh, rx, class: cls });
const circle = (cx, cy, r, cls) => svg('circle', { cx, cy, r, class: cls });
const path = (d, cls, sw) => { const e = svg('path', { d, class: cls }); if (sw) e.setAttribute('stroke-width', sw); return e; };
const show = (el, on) => { el.style.display = on ? '' : 'none'; };
const num = (v) => v.toFixed(2);

const GROUND = 418; // y of the rail
const LOCO_X = 70; // the engine is drawn at x 108..716 and shifted right by this
const DRIVE_X = [384, 486, 588];
const DRIVE_Y = 376;
const LEAD = [[222, 392], [284, 392]];
const ROD_LEN = 166;
const CRANK = 14;
const SLEEPER_GAP = 24;
const PUFFS = 14;
const JETS = 6;
const STACK = { x: 223 + LOCO_X, y: 118 };
// the people / scrap / trolley scenes are drawn in their own old units and placed on the same ground
const SIDE = { tx: 361, s: 0.7 };

/** A wheel: tyre, inner rim, spokes, an optional counterweight and a hub; every piece turns together. */
function buildWheel(outerR, innerR, spokes, counterweight) {
  const w = g(svg('circle', { cx: 0, cy: 0, r: outerR, class: 'tr-bodyfill tr-outer' }), circle(0, 0, innerR, 'tr-thin'));
  for (let i = 0; i < spokes; i += 1) {
    const a = (i / spokes) * Math.PI * 2;
    w.append(line(0, 0, Math.cos(a) * innerR, Math.sin(a) * innerR, 'tr-stroke', counterweight ? 2.2 : 1.7));
  }
  if (counterweight) {
    const c = innerR - 2;
    w.append(path(`M ${-c * 0.65},${-c * 0.75} A ${c},${c} 0 0,0 ${-c * 0.65},${c * 0.75} L ${-c * 0.32},${c * 0.38} A ${c * 0.5},${c * 0.5} 0 0,1 ${-c * 0.32},${-c * 0.38} Z`, 'tr-bodyfill'));
  }
  w.append(circle(0, 0, outerR * 0.22, 'tr-bodyfill'));
  return w;
}

/** Demo scene 2/3 wheel: chipped, bent rim, cracked and bent spokes, a chip scar. */
function chippedRim(radius, n, seed) {
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2; let r = radius; const wave = Math.sin(i * 1.9 + seed);
    if (wave > 0.78) r = radius - radius * 0.14; else if (wave < -0.72) r = radius - radius * 0.07;
    pts.push(`${num(Math.cos(a) * r)},${num(Math.sin(a) * r)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}
function buildDamaged(outerR, innerR, spokes, seed, cw) {
  const w = g(path(chippedRim(outerR, 28, seed), 'tr-bodyfill'), path(chippedRim(innerR, 24, seed + 1.2), 'tr-thin'));
  for (let i = 0; i < spokes; i += 1) {
    const a = (i / spokes) * Math.PI * 2; const ex = Math.cos(a) * (innerR - 1); const ey = Math.sin(a) * (innerR - 1); const sw = cw ? 2.1 : 1.6;
    if ((i + seed) % 7 === 0) w.append(line(0, 0, Math.cos(a) * innerR * 0.56, Math.sin(a) * innerR * 0.56, 'tr-crack', cw ? 2 : 1.6));
    else if ((i + seed) % 5 === 0) w.append(path(`M 0,0 L ${num(Math.cos(a + 0.12) * innerR * 0.52)},${num(Math.sin(a + 0.12) * innerR * 0.52)} L ${num(ex)},${num(ey)}`, 'tr-stroke', sw));
    else w.append(line(0, 0, ex, ey, 'tr-stroke', sw));
  }
  if (cw) { const c = innerR - 3; w.append(path(`M ${-c * 0.65},${-c * 0.75} A ${c},${c} 0 0,0 ${-c * 0.65},${c * 0.75} L ${-c * 0.32},${c * 0.38} A ${c * 0.5},${c * 0.5} 0 0,1 ${-c * 0.32},${-c * 0.38} Z`, 'tr-bodyfill')); }
  w.append(path(`M ${num(outerR * 0.72)},${num(-outerR * 0.35)} L ${num(outerR * 0.92)},${num(-outerR * 0.22)}`, 'tr-crack'));
  w.append(circle(0, 0, outerR * 0.22, 'tr-bodyfill'));
  return w;
}

/** A thin-spoked wheel for the walking / cycle / handcar rigs. */
function railWheel(r, spokes, hub) {
  const w = g(circle(0, 0, r, 'tr-bodyfill'), circle(0, 0, r - 3.5, 'tr-thin'));
  for (let i = 0; i < spokes; i += 1) { const a = (i / spokes) * Math.PI * 2; w.append(line(0, 0, Math.cos(a) * (r - 3.5), Math.sin(a) * (r - 3.5), 'tr-thin')); }
  w.append(circle(0, 0, hub, 'tr-bodyfill'));
  return w;
}
const setLine = (l, x1, y1, x2, y2) => { l.setAttribute('x1', num(x1)); l.setAttribute('y1', num(y1)); l.setAttribute('x2', num(x2)); l.setAttribute('y2', num(y2)); };

/** Recovery 1: a person walking forward (to the left). */
function makeWalker() {
  const armBack = path('M0,34 L-12,56 L-18,74', 'tr-stroke', 2.6);
  const legBack = path('M0,68 L14,98 L22,128', 'tr-stroke', 3); const footBack = line(22, 128, 12, 128, 'tr-stroke', 3);
  const legFront = path('M0,68 L-14,98 L-22,128', 'tr-stroke', 3); const footFront = line(-22, 128, -32, 128, 'tr-stroke', 3);
  const armFront = path('M0,34 L12,54 L18,72', 'tr-stroke', 2.6);
  const root = g(armBack, legBack, footBack, line(0, 68, -2, 26, 'tr-stroke', 3.2), circle(-3, 13, 10, 'tr-bodyfill'), circle(-7, 11, 1.4, 'tr-eye'), line(-8, 17, -3, 17, 'tr-thin'), legFront, footFront, armFront);
  return {
    root,
    set(phase, mv) {
      const s = Math.sin(phase); const c = Math.cos(phase);
      root.setAttribute('transform', `translate(495 ${num(294 - Math.abs(c) * 3.5 * mv)})`);
      const fy = 128 - Math.max(0, c) * 9; const by = 128 - Math.max(0, -c) * 9;
      legFront.setAttribute('d', `M0,68 L${num(-14 * s)},${num(98 - Math.max(0, c) * 7)} L${num(-22 * s)},${num(fy)}`);
      setLine(footFront, -22 * s, fy, -22 * s - 10, fy);
      legBack.setAttribute('d', `M0,68 L${num(14 * s)},${num(98 - Math.max(0, -c) * 7)} L${num(22 * s)},${num(by)}`);
      setLine(footBack, 22 * s, by, 22 * s - 10, by);
      armFront.setAttribute('d', `M0,34 L${num(16 * s * 0.6)},54 L${num(16 * s)},${num(72 - Math.abs(s) * 4)}`);
      armBack.setAttribute('d', `M0,34 L${num(-16 * s * 0.6)},56 L${num(-16 * s)},${num(74 - Math.abs(s) * 4)}`);
    },
  };
}

/** Recovery 2: riding a cycle forward (to the left). */
function makeCycle() {
  const front = railWheel(34, 12, 4.5); const rear = railWheel(34, 12, 4.5);
  const legBack = path('M128,74 L114,98 L104,120', 'tr-stroke', 3); const pedalBack = line(99, 120, 109, 120, 'tr-stroke', 2.6);
  const legFront = path('M128,74 L116,96 L124,120', 'tr-stroke', 3); const pedalFront = line(119, 120, 129, 120, 'tr-stroke', 2.6);
  const breeze = g(line(196, 36, 242, 36, 'tr-wind'), line(206, 68, 256, 68, 'tr-wind'), line(192, 102, 232, 102, 'tr-wind'));
  const frame = g(
    line(168, 118, 114, 120, 'tr-stroke', 2.2), line(168, 118, 128, 76, 'tr-stroke', 2.2), line(114, 120, 130, 68, 'tr-stroke', 2.6), line(114, 120, 68, 70, 'tr-stroke', 2.6),
    line(128, 76, 68, 70, 'tr-stroke', 2.6), line(68, 70, 52, 118, 'tr-stroke', 2.6), line(68, 70, 63, 52, 'tr-stroke', 2.8), path('M72,50 Q62,46 54,52', 'tr-stroke', 2.8),
    path('M116,66 L142,66 Q142,71 118,71 Q113,69 116,66 Z', 'tr-bodyfill'), circle(114, 120, 10, 'tr-bodyfill'), circle(114, 120, 4, 'tr-thin'),
  );
  const rider = g(legBack, pedalBack, line(128, 74, 106, 36, 'tr-stroke', 3.2), circle(101, 23, 9.5, 'tr-bodyfill'), circle(97, 21, 1.4, 'tr-eye'), line(96, 27, 101, 26.5, 'tr-thin'), path('M108,42 L86,50 L57,51', 'tr-stroke', 2.6), legFront, pedalFront);
  const root = g(breeze, front, rear, frame, rider);
  root.setAttribute('transform', 'translate(365 270)');
  return {
    root,
    set(wheel, pedal, mv, t) {
      const deg = (wheel * 180) / Math.PI;
      front.setAttribute('transform', `translate(52 118) rotate(${num(deg)})`); rear.setAttribute('transform', `translate(168 118) rotate(${num(deg)})`);
      const crank = 11;
      const fx = 114 + Math.cos(pedal) * crank; const fy = 120 + Math.sin(pedal) * crank;
      legFront.setAttribute('d', `M128,74 L${num(122 + Math.cos(pedal) * 7)},${num(96 + Math.sin(pedal) * 4)} L${num(fx)},${num(fy)}`);
      setLine(pedalFront, fx - 5, fy, fx + 5, fy);
      const bx = 114 + Math.cos(pedal + Math.PI) * crank; const by = 120 + Math.sin(pedal + Math.PI) * crank;
      legBack.setAttribute('d', `M128,74 L${num(120 + Math.cos(pedal + Math.PI) * 7)},${num(97 + Math.sin(pedal + Math.PI) * 4)} L${num(bx)},${num(by)}`);
      setLine(pedalBack, bx - 5, by, bx + 5, by);
      breeze.setAttribute('opacity', num(mv > 0.15 ? Math.min(0.8, mv * 0.85) : 0));
      breeze.setAttribute('transform', `translate(${num(Math.sin(t * 25) * 5)} 0)`);
    },
  };
}

/** Recovery 3 and 4: a rail handcar pumped by hand; with `engine` a little steam engine is mounted on it. */
function makeHandcar(engine) {
  const left = railWheel(20, 8, 4); const right = railWheel(20, 8, 4);
  const lever = g(line(-54, 0, 54, 0, 'tr-stroke', 3.2), circle(-54, 0, 3.5, 'tr-bodyfill'), circle(54, 0, 3.5, 'tr-bodyfill'));
  const driveRod = line(46, 136, 174, 136, 'tr-upgrade');
  const throttle = line(94, 56, 152, 56, 'tr-stroke', 2.8);
  const torso = line(68, 66, 64, 30, 'tr-stroke', 3.2); const head = circle(61, 18, 9.5, 'tr-bodyfill'); const eye = circle(57, 16, 1.4, 'tr-eye'); const mouth = line(56, 22, 61, 21.5, 'tr-thin');
  const armA = path('M65,36 L60,44 L56,48', 'tr-stroke', 2.6); const armB = path('M65,36 L58,43 L56,48', 'tr-stroke', 2.6);
  const puffs = [[62, 36, 7.5], [72, 20, 10.5], [86, 6, 13.5]].map(([x, y, r]) => circle(x, y, r, 'tr-steam'));
  const deck = [
    ...(engine ? [] : []),
    rect(28, 114, 164, 10, 'tr-bodyfill', 2), line(46, 124, 46, 136, 'tr-stroke', 2), line(174, 124, 174, 136, 'tr-stroke', 2),
    rect(16, 96, 188, 18, 'tr-bodyfill', 3), ...[52, 88, 124, 160].map((x) => line(x, 96, x, 114, 'tr-thin')),
  ];
  const legs = [path('M68,66 L76,82 L78,96', 'tr-stroke', 3), line(78, 96, 70, 96, 'tr-stroke', 3), path('M68,66 L54,82 L50,96', 'tr-stroke', 3), line(50, 96, 42, 96, 'tr-stroke', 3)];
  let parts;
  if (engine) {
    // the little steam engine on the deck, and the rider on the right holding the throttle lever
    const unit = g(rect(34, 64, 68, 32, 'tr-bodyfill', 4), rect(34, 64, 18, 32, 'tr-dark'), line(68, 64, 68, 96, 'tr-stroke', 1.6), line(88, 64, 88, 96, 'tr-stroke', 1.6),
      path('M52,64 L54,43 L48,39 L65,39 L59,43 L61,64 Z', 'tr-bodyfill'), path('M78,64 L78,54 C78,48 92,48 92,54 L92,64 Z', 'tr-bodyfill'), path('M44,96 L44,116 L58,124', 'tr-upgrade'));
    const frameA = g(path('M108,96 L118,52 L130,52 L140,96 Z', 'tr-bodyfill'), line(113, 74, 135, 74, 'tr-thin'), circle(124, 56, 4.5, 'tr-bodyfill'));
    const rider = g(path('M168,66 L176,82 L178,96', 'tr-stroke', 3), line(178, 96, 170, 96, 'tr-stroke', 3), path('M168,66 L154,82 L150,96', 'tr-stroke', 3), line(150, 96, 142, 96, 'tr-stroke', 3),
      line(168, 66, 163, 30, 'tr-stroke', 3.2), circle(160, 18, 9.5, 'tr-bodyfill'), circle(156, 16, 1.4, 'tr-eye'), line(155, 22, 160, 21.5, 'tr-thin'), path('M164,36 L146,46 L132,54', 'tr-stroke', 2.6));
    parts = [g(...puffs), left, right, driveRod, ...deck, unit, frameA, throttle, rider];
  } else {
    const frameA = g(path('M88,96 L102,44 L118,44 L132,96 Z', 'tr-bodyfill'), line(95, 72, 125, 72, 'tr-thin'), circle(110, 48, 5, 'tr-bodyfill'));
    const lev = g(lever); lev.setAttribute('transform', 'translate(110 48)');
    parts = [left, right, ...deck, frameA, lev, ...legs, torso, head, eye, mouth, armB, armA];
    parts.lever = lev;
  }
  const root = g(...parts);
  root.setAttribute('transform', 'translate(392 266)');
  return {
    root,
    set(wheel, pump, mv, steam) {
      const deg = (wheel * 180) / Math.PI;
      left.setAttribute('transform', `translate(${engine ? 46 : 44} 136) rotate(${num(deg)})`); right.setAttribute('transform', `translate(${engine ? 174 : 176} 136) rotate(${num(deg)})`);
      if (engine) {
        const px = Math.cos(wheel) * 5.5; const py = Math.sin(wheel) * 5.5;
        setLine(driveRod, 46 + px, 136 + py, 174 + px, 136 + py);
        throttle.setAttribute('transform', `translate(124 56) rotate(${num((mv - 0.5) * 16)}) translate(-124 -56)`);
        puffs.forEach((c, i) => { const prog = (steam + i * 0.33) % 1; c.setAttribute('transform', `translate(${num(prog * 30)} ${num(-prog * 24)})`); c.setAttribute('opacity', num(Math.max(0, (1 - prog) * (0.3 + mv * 0.5)))); });
      } else {
        const sn = Math.sin(pump); const ang = sn * 16 * mv; const rad = (ang * Math.PI) / 180;
        parts.lever.setAttribute('transform', `translate(110 48) rotate(${num(ang)})`);
        const hx = 110 - 54 * Math.cos(rad); const hy = 48 - 54 * Math.sin(rad);
        const lx = 64 - sn * 3 * mv; const ly = 30 + Math.abs(sn) * 2.5 * mv;
        setLine(torso, 68, 66, lx, ly); head.setAttribute('cx', num(lx - 3)); head.setAttribute('cy', num(ly - 12)); eye.setAttribute('cx', num(lx - 7)); eye.setAttribute('cy', num(ly - 14)); setLine(mouth, lx - 8, ly - 8, lx - 3, ly - 8.5);
        const ex = (65 + hx) * 0.52; const ey = (36 + hy) * 0.52 + 3;
        armA.setAttribute('d', `M65,36 L${num(ex)},${num(ey)} L${num(hx)},${num(hy)}`); armB.setAttribute('d', `M65,36 L${num(ex - 2)},${num(ey - 2)} L${num(hx)},${num(hy)}`);
      }
    },
  };
}

/** Scene 5 from the demo: the wrecked engine as a waste pile, with a person crying beside it. */
function makeWaste() {
  const pile = g(
    path('M22,126 A30,30 0 0,1 68,108 L58,116 A20,20 0 0,0 28,128 Z', 'tr-bodyfill'), path('M254,126 A28,28 0 0,0 212,106 L220,115 A18,18 0 0,1 248,128 Z', 'tr-bodyfill'),
    line(82, 126, 124, 114, 'tr-rust'), line(154, 125, 196, 118, 'tr-rust'),
    path('M12,126 L48,96 L66,126 Z', 'tr-bodyfill'), path('M36,112 L116,84 L188,96 L274,78 L286,126 L28,126 Z', 'tr-bodyfill'),
    path('M64,92 L92,48 L108,54 L88,92 Z', 'tr-bodyfill'), path('M98,88 C108,60 156,56 176,84 L164,96 L104,96 Z', 'tr-bodyfill'), path('M166,86 L186,44 L232,42 L248,78 Z', 'tr-bodyfill'),
    rect(194, 52, 24, 22, 'tr-dark', 2), path('M74,98 L104,76 L122,88 L152,68 L174,84 L212,62 L242,82', 'tr-rust'), path('M114,106 L146,114 M178,102 L222,112', 'tr-rust'),
  );
  const tag = g(rect(0, 0, 68, 22, 'tr-dark', 4)); tag.setAttribute('transform', 'translate(112 12)');
  const tx = document.createElementNS('http://www.w3.org/2000/svg', 'text'); tx.setAttribute('x', '34'); tx.setAttribute('y', '15'); tx.setAttribute('text-anchor', 'middle'); tx.setAttribute('class', 'tr-wastelabel'); tx.textContent = 'WASTE'; tag.append(tx);
  pile.append(tag); pile.setAttribute('transform', 'translate(220 290)');
  const tl = path('M-4,2 C-6,6 -6,9 -4,10 C-2,9 -2,6 -4,2 Z', 'tr-tear2'); const trr = path('M4,2 C2,6 2,9 4,10 C6,9 6,6 4,2 Z', 'tr-tear2');
  const head = g(circle(0, 0, 10, 'tr-bodyfill'), path('M-5,-1 Q-3,-3 -1,-1', 'tr-thin'), path('M2,-1 Q4,-3 6,-1', 'tr-thin'), path('M-2,5 Q1,3 4,5', 'tr-thin'), tl, trr);
  head.setAttribute('transform', 'translate(16 16)');
  const person = g(path('M22,74 L6,96 L18,118', 'tr-stroke', 3), line(18, 118, 28, 118, 'tr-stroke', 3), path('M24,74 L38,98 L32,118', 'tr-stroke', 3), line(32, 118, 42, 118, 'tr-stroke', 3),
    path('M22,74 Q14,48 16,28', 'tr-stroke', 3.2), head, path('M16,36 L4,24 L10,16', 'tr-stroke', 2.6), path('M18,40 L26,56 L14,62', 'tr-stroke', 2.6));
  person.setAttribute('transform', 'translate(568 314)');
  const root = g(pile, person);
  return { root, set(t) {
    person.setAttribute('transform', `translate(568 ${num(314 + Math.sin(t * 5.2) * 0.7)})`);
    [[tl, 0], [trr, 0.45]].forEach(([el, o]) => { const a = (t * 1.1 + o) % 1; el.setAttribute('transform', `translate(0 ${num(a * 22)})`); el.setAttribute('opacity', num(Math.max(0, (1 - a) * 0.95))); });
  } };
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
  const root = svg('svg', { viewBox: '110 0 770 450', class: 'tt-wheels', role: 'img', 'aria-label': 'Your train' });
  const defs = svg('defs');
  root.append(defs);
  const grad = (id, tag, attrs, stops) => { const e = svg(tag, { id, ...attrs }); stops.forEach(([o, c, op]) => e.append(svg('stop', { offset: o, 'stop-color': c, 'stop-opacity': op }))); defs.append(e); };
  grad('trBeam', 'linearGradient', { x1: '100%', y1: '50%', x2: '0%', y2: '50%' }, [['0%', '#f5b942', 0.5], ['55%', '#f5b942', 0.14], ['100%', '#f5b942', 0]]);
  grad('trScrape', 'radialGradient', { cx: '50%', cy: '65%', r: '55%' }, [['0%', '#fff099', 0.95], ['45%', '#ff6b1a', 0.75], ['100%', '#ff2a00', 0]]);
  grad('trFire', 'radialGradient', { cx: '50%', cy: '50%', r: '50%' }, [['0%', '#ff7b29', 0.85], ['100%', '#ff3b00', 0]]);

  // ---- ground: rails fixed, sleepers scroll past
  const sleepers = g();
  for (let x = 60; x <= 900; x += SLEEPER_GAP) sleepers.append(line(x, 431, x - 6, 442, 'tr-stroke', 2.2));
  const ground = g(line(60, 418, 900, 418, 'tr-thin'), line(60, 424, 900, 424, 'tr-stroke', 2.4), line(60, 431, 900, 431, 'tr-stroke', 1.6), sleepers);

  // ---- headlamp beam and the smoke rings
  const beam = svg('polygon', { points: '218,225 112,168 112,300 218,243', class: 'tr-beam2' });
  const smoke = Array.from({ length: PUFFS }, (_, i) => { const c = circle(STACK.x, STACK.y, 6, 'tr-puff'); c.dataset.seed = String(i * 1.7); return c; });
  const jets = Array.from({ length: JETS }, () => circle(325, 368, 4, 'tr-puff tr-puff-soft'));

  // ---- the engine
  const glow = svg('ellipse', { cx: 615, cy: 336, rx: 46, ry: 22, class: 'tr-fireglow' });
  const under = g( // cow-catcher, buffer beam and cab steps (they go when the body is lowered onto the rail)
    svg('polygon', { points: '108,412 184,332 184,412', class: 'tr-bodyfill' }),
    ...[[122, 346], [136, 361], [150, 376], [164, 391]].map(([x, y]) => line(x, 412, 184, y, 'tr-stroke', 2)),
    rect(166, 316, 22, 22, 'tr-bodyfill', 2), rect(148, 321, 18, 12, 'tr-dark', 2),
    path('M684,316 L684,352 L704,352 L704,316', 'tr-stroke', 2), line(684, 334, 704, 334, 'tr-stroke', 2),
  );
  const rivets = g();
  for (let x = 194; x <= 556; x += 14) rivets.append(circle(x, 196, 1.5, 'tr-rivet'), circle(x, 286, 1.5, 'tr-rivet'));
  const bellClapper = line(0, -12, 0, -2, 'tr-stroke', 2);
  const stack = g(path('M210,190 L216,132 L202,124 L244,124 L230,132 L236,190 Z', 'tr-bodyfill'), line(208, 132, 238, 132, 'tr-thin'));
  const body = g(
    rect(184, 316, 518, 22, 'tr-bodyfill', 2),
    path('M180,292 L548,292 L548,278 L565,278', 'tr-stroke', 2.4),
    rect(488, 192, 84, 100, 'tr-bodyfill'), rect(186, 190, 302, 102, 'tr-bodyfill'), rect(186, 190, 76, 102, 'tr-dark'),
    path('M186,192 C164,196 164,286 186,290 Z', 'tr-bodyfill'), circle(174, 241, 14, 'tr-dark'), line(168, 241, 180, 241, 'tr-stroke', 2),
    ...[262, 336, 412, 488].map((x) => line(x, 190, x, 292, 'tr-stroke', 2.2)),
    rivets,
    line(186, 214, 564, 214, 'tr-stroke', 1.6), ...[224, 300, 376, 452, 526].map((x) => circle(x, 214, 2.5, 'tr-rivet')),
    stack,
    g(path('M-8,0 L-8,-18 Q0,-26 8,-18 L8,0', 'tr-stroke', 2), path('M-7,-14 Q0,-22 7,-14 L9,-5 L-9,-5 Z', 'tr-bodyfill'), bellClapper),
    path('M348,190 L348,162 C348,148 382,148 382,162 L382,190 Z', 'tr-bodyfill'), path('M432,190 L432,166 C432,154 462,154 462,166 L462,190 Z', 'tr-bodyfill'),
    rect(504, 172, 8, 18, 'tr-bodyfill'), rect(518, 166, 6, 24, 'tr-bodyfill'),
    rect(150, 220, 22, 28, 'tr-bodyfill', 3), path('M150,220 L145,216 L145,252 L150,248', 'tr-stroke', 2), svg('ellipse', { cx: 147, cy: 234, rx: 4, ry: 9, class: 'tr-lampbulb' }),
    rect(564, 144, 138, 148, 'tr-bodyfill'), path('M550,144 Q633,128 716,144 L716,151 L550,151 Z', 'tr-bodyfill'),
    rect(582, 166, 44, 52, 'tr-dark', 4), rect(638, 166, 44, 52, 'tr-dark', 4), circle(660, 196, 8, 'tr-rivet'), path('M648,218 Q660,204 672,218 Z', 'tr-rivet'),
    rect(604, 236, 56, 22, 'tr-thin', 2), line(694, 164, 694, 314, 'tr-stroke', 2),
  );
  // the bell group holds the clapper: move it into place
  bellClapper.parentNode.setAttribute('transform', 'translate(284, 190)');

  // damage drawn over the body (scratches in salmon, dents in white)
  const scr = g(
    path('M198,228 L224,242 M204,242 L228,230', 'tr-scr'), path('M276,226 L312,244 L292,254 L324,264', 'tr-scr'), path('M352,232 L394,256 M362,248 L392,264', 'tr-scr'),
    path('M428,222 L464,214 L448,232 L476,226', 'tr-scr'), path('M502,226 L544,246 M510,244 L548,258', 'tr-scr'), path('M210,322 L245,332 M495,321 L536,333 M610,323 L655,331', 'tr-scr'),
    path('M169,208 L181,218 M169,264 L181,274', 'tr-scr'), path('M583,167 L596,181 L591,189', 'tr-scr'), path('M572,232 L600,246 M576,246 L602,258', 'tr-scr'),
    path('M664,234 L690,252 L674,262 L696,272', 'tr-scr'), path('M356,166 L372,175', 'tr-scr'), path('M132,396 L146,388 L139,402', 'tr-scr'),
    path('M390,197 Q402,204 414,197', 'tr-dent'), path('M620,151 Q633,158 646,151', 'tr-dent'), path('M696,212 Q688,224 696,236', 'tr-dent'),
  );

  // wheels, cylinder and the rods
  const leads = LEAD.map(() => buildWheel(22, 16, 8, false));
  const drives = DRIVE_X.map(() => buildWheel(44, 35, 14, true));
  const dLeads = LEAD.map((_, i) => buildDamaged(22, 16, 8, i ? 4 : 1, false));
  const dDrives = DRIVE_X.map((_, i) => buildDamaged(44, 35, 14, [2, 5, 8][i], true));
  const stub = g(line(-18, -2, 12, 3, 'tr-crack', 3), path('M6,-3 L15,2 L8,7', 'tr-crack')); stub.setAttribute('transform', 'translate(222 392)');
  const rod = (cls, sw) => line(0, 0, 0, 0, cls, sw);
  const coupling = rod('tr-stroke', 6.5); const couplingCore = rod('tr-thin');
  const mainRod = rod('tr-stroke', 5.5); const pistonRod = rod('tr-stroke', 3.5); const valveStem = line(282, 322, 334, 322, 'tr-stroke', 2.2);
  const eccRod = rod('tr-thin'); const radiusRod = rod('tr-thin'); const comboLever = rod('tr-stroke', 2);
  const crosshead = rect(308, 339, 22, 18, 'tr-bodyfill', 2);
  const run = g(
    path('M202,376 L304,376 L296,392 L210,392 Z', 'tr-bodyfill'),
    rect(232, 330, 56, 38, 'tr-bodyfill', 4), rect(238, 314, 44, 16, 'tr-bodyfill', 3), line(232, 349, 288, 349, 'tr-thin'),
    line(288, 338, 352, 338, 'tr-stroke', 2.4), line(288, 358, 352, 358, 'tr-stroke', 2.4),
    ...leads, ...drives, ...dLeads, ...dDrives, stub,
    pistonRod, valveStem, eccRod, radiusRod, comboLever, coupling, couplingCore, mainRod, crosshead,
  );
  const loco = g(glow, under, body, scr, run);
  const locoWrap = g(loco);
  locoWrap.setAttribute('transform', `translate(${LOCO_X} 0)`);
  const bodyShift = g(locoWrap);

  const lost = g();
  // scraping fire under the nose when the front wheel is gone (demo scene 3)
  const scrapeGlow = svg('ellipse', { cx: 226, cy: 416, rx: 52, ry: 26, class: 'tr-scrapeglow' });
  const tongue = path('M185,422 L202,402 L214,414 L228,390 L242,412 L258,398 L272,422', 'tr-tongue');
  const fSparks = Array.from({ length: 16 }, () => line(0, 0, 0, 0, 'tr-spark2'));
  const fire = g(scrapeGlow, tongue, ...fSparks);
  // sparks kicked up by chipped rims (demo scene 2)
  const SPARK_X = [292, 354, 454, 556, 658];
  const rSparks = Array.from({ length: 10 }, () => line(0, 0, 0, 0, 'tr-spark2'));
  const rsp = g(...rSparks);

  // ---- people, scrap and trolley (their own units, scaled onto the same ground)
  const pusher = figure(); const crier = figure();
  const waste = makeWaste(); const walker = makeWalker(); const cycler = makeCycle(); const handcar = makeHandcar(false); const steamcar = makeHandcar(true);
  const tears = Array.from({ length: 3 }, () => circle(0, 0, 3, 'tr-tear'));
  const scrap = g(
    path('M 20 262 L 60 214 L 130 232 L 150 262 Z', 'tr-scrap'), path('M 120 262 L 150 196 L 230 188 L 262 262 Z', 'tr-scrap'),
    path('M 240 262 L 280 224 L 360 236 L 380 262 Z', 'tr-scrap'), path('M 70 214 L 118 170 L 138 188 L 96 232 Z', 'tr-scrap'),
    rect(190, 140, 14, 70, 'tr-scrap', 2), line(150, 196, 150, 150, 'tr-bar'), line(300, 228, 352, 180, 'tr-bar'), line(210, 188, 300, 150, 'tr-bar'),
    circle(330, 236, 26, 'tr-tyre'), circle(330, 236, 5, 'tr-hub'), circle(95, 240, 20, 'tr-tyre'), circle(95, 240, 4, 'tr-hub'),
  );
  [[60, 232], [160, 214], [260, 232], [330, 218]].forEach(([x, y]) => scrap.append(line(x - 14, y, x + 14, y - 6, 'tr-rust'), line(x - 8, y + 8, x + 12, y + 4, 'tr-rust')));
  const bin = g(rect(548, 212, 44, 50, 'tr-body', 4), rect(542, 202, 56, 10, 'tr-body', 3), rect(560, 194, 20, 8, 'tr-body', 2), line(558, 220, 558, 254, 'tr-detail'), line(570, 220, 570, 254, 'tr-detail'), line(582, 220, 582, 254, 'tr-detail'));
  const side = g(scrap, bin, pusher.root, crier.root, ...tears);
  side.setAttribute('transform', `translate(${SIDE.tx} ${GROUND}) scale(${SIDE.s}) translate(0 -262)`);

  root.append(ground, beam, bodyShift, lost, fire, rsp, side, waste.root, walker.root, cycler.root, handcar.root, steamcar.root, ...smoke, ...jets);

  const LOCO_STAGES = ['train', 'scratch', 'tyres', 'fire', 'pushed'];
  const WHEELED = ['train', 'scratch', 'tyres', 'fire'];
  let stage = 'train';
  let emit = { x: STACK.x, y: STACK.y, on: true, k: 1 };

  function setStage(name) {
    stage = name;
    root.dataset.stage = name;
    const loco2 = LOCO_STAGES.includes(name);
    show(bodyShift, loco2);
    show(beam, loco2 && name !== 'pushed');
    show(run, WHEELED.includes(name));
    show(under, name !== 'pushed');
    show(glow, WHEELED.includes(name));
    show(scr, name !== 'train');
    const dmg = name === 'tyres' || name === 'fire';
    leads.forEach((w) => show(w, !dmg)); drives.forEach((w) => show(w, !dmg));
    show(dLeads[0], name === 'tyres'); show(dLeads[1], dmg); dDrives.forEach((w) => show(w, dmg)); show(stub, name === 'fire');
    show(fire, name === 'fire'); show(rsp, name === 'tyres');
    show(waste.root, name === 'scrap');
    show(pusher.root, name === 'pushed');
    show(walker.root, name === 'walk'); show(cycler.root, name === 'cycle'); show(handcar.root, name === 'cart'); show(steamcar.root, name === 'engine');
    show(side, name === 'pushed');
    if (name === 'pushed') bodyShift.setAttribute('transform', 'translate(0 80)');
    else if (name === 'fire') bodyShift.setAttribute('transform', 'translate(0 8) rotate(3.2 510 380)');
    else bodyShift.removeAttribute('transform');
    emit = { x: STACK.x, y: STACK.y, on: WHEELED.includes(name), k: 1 };
    smoke.forEach((c) => show(c, emit.on));
    jets.forEach((c) => show(c, WHEELED.includes(name)));
  }

  /** th: wheel angle in radians (clockwise positive; going forward it decreases). phase: smoke cycle. drift: -1..1. t: seconds. */
  function frame({ th = 0, phase = 0, drift = 1, t = 0 } = {}) {
    const deg = (th * 180) / Math.PI;
    const ground2 = -92 * th; // distance the ground has slid for the people / trolley scenes
    const KS = { walk: 180, cycle: 189, cart: 111, engine: 84, pushed: 64 };
    const slide = WHEELED.includes(stage) ? -44 * th : -th * (KS[stage] ?? 64);
    sleepers.setAttribute('transform', `translate(${num((((slide % SLEEPER_GAP) + SLEEPER_GAP) % SLEEPER_GAP) - SLEEPER_GAP)} 0)`);
    const speed = Math.min(1, Math.abs(th - (frame.lastTh ?? th)) * 40);
    frame.lastTh = th;

    if (WHEELED.includes(stage)) {
      const dm = stage === 'tyres' || stage === 'fire';
      const ratio = Math.min(1, speed * 1.2);
      [drives, dDrives].forEach((set) => set.forEach((w, i) => {
        const ph = [0, 2.1, 4.2][i]; const wx = dm ? Math.cos(th + ph) * 2.4 : 0; const wy = dm ? Math.sin(th + ph) * 2.4 : 0;
        w.setAttribute('transform', `translate(${num(DRIVE_X[i] + wx)} ${num(DRIVE_Y + wy)}) rotate(${num(deg)})`);
      }));
      [leads, dLeads].forEach((set) => set.forEach((w, i) => {
        const ph = [1.0, 3.3][i]; const wx = dm ? Math.cos(th * 2 + ph) * 2 : 0; const wy = dm ? Math.sin(th * 2 + ph) * 2 : 0;
        w.setAttribute('transform', `translate(${num(LEAD[i][0] + wx)} ${num(LEAD[i][1] + wy)}) rotate(${num(deg * 2)})`);
      }));
      if (stage === 'tyres') {
        const bump = (Math.abs(Math.sin(th * 2)) * 3.2 + Math.sin(th * 5) * 1.1) * ratio; const pitch = Math.sin(th * 1.5) * 0.85 * ratio;
        bodyShift.setAttribute('transform', `translate(0 ${num(-bump)}) rotate(${num(pitch)} 510 380)`);
        rSparks.forEach((c, i) => {
          const a = (((t * (1.2 + ratio * 1.8) + i / 10) % 1) + 1) % 1; const sx = SPARK_X[i % 5] + a * (45 + (i % 5) * 18); const sy = 422 + (-35 - (i % 4) * 14) * a + 55 * a * a;
          setLine(c, sx, sy, sx - 7, sy - 3); c.setAttribute('opacity', num(ratio > 0.05 ? Math.max(0, (1 - a) * 0.9) : 0));
        });
      }
      if (stage === 'fire') bodyShift.setAttribute('transform', `translate(0 ${num(8 - Math.sin(t * 15) * 2.4 * ratio)}) rotate(${num(3.2 + Math.sin(th * 2) * 1.1 * ratio)} 510 380)`);
      const px = Math.cos(th) * CRANK; const py = Math.sin(th) * CRANK;
      const [c1x, c2x, c3x] = DRIVE_X.map((x) => x + px); const cy = DRIVE_Y + py;
      coupling.setAttribute('x1', num(c1x)); coupling.setAttribute('y1', num(cy)); coupling.setAttribute('x2', num(c3x)); coupling.setAttribute('y2', num(cy));
      couplingCore.setAttribute('x1', num(c1x)); couplingCore.setAttribute('y1', num(cy)); couplingCore.setAttribute('x2', num(c3x)); couplingCore.setAttribute('y2', num(cy));
      const dy = cy - 348;
      const crossX = c2x - Math.sqrt(Math.max(0, ROD_LEN * ROD_LEN - dy * dy));
      crosshead.setAttribute('x', num(crossX - 11));
      pistonRod.setAttribute('x1', 288); pistonRod.setAttribute('y1', 348); pistonRod.setAttribute('x2', num(crossX)); pistonRod.setAttribute('y2', 348);
      mainRod.setAttribute('x1', num(crossX)); mainRod.setAttribute('y1', 348); mainRod.setAttribute('x2', num(c2x)); mainRod.setAttribute('y2', num(cy));
      const eccX = 486 + Math.cos(th + Math.PI / 2) * 8; const eccY = DRIVE_Y + Math.sin(th + Math.PI / 2) * 8;
      const linkX = 412 + Math.sin(th) * 5; const valveX = crossX + 12;
      eccRod.setAttribute('x1', num(eccX)); eccRod.setAttribute('y1', num(eccY)); eccRod.setAttribute('x2', num(linkX)); eccRod.setAttribute('y2', 332);
      radiusRod.setAttribute('x1', num(linkX)); radiusRod.setAttribute('y1', 332); radiusRod.setAttribute('x2', num(valveX)); radiusRod.setAttribute('y2', 322);
      valveStem.setAttribute('x2', num(valveX));
      comboLever.setAttribute('x1', num(valveX)); comboLever.setAttribute('y1', 316); comboLever.setAttribute('x2', num(crossX)); comboLever.setAttribute('y2', 348);
      bellClapper.setAttribute('x2', num(Math.sin(t * 3 * (0.4 + speed)) * 4));
      glow.setAttribute('opacity', num(0.3 + speed * 0.4 + Math.sin(t * 25) * 0.12));
      const rattle = stage === 'train' ? 0 : Math.sin(t * 50) * 0.7 * Math.min(1, speed + 0.2);
      locoWrap.setAttribute('transform', `translate(${LOCO_X} ${num(rattle)})`);
      jets.forEach((c, i) => {
        const a = (((t * (0.6 + speed * 1.2) + i / JETS) % 1) + 1) % 1;
        c.setAttribute('cx', num(325 + a * (50 + speed * 110))); c.setAttribute('cy', num(368 + Math.sin(a * 4) * 8 + a * 14)); c.setAttribute('r', num(3 + a * 12));
        c.setAttribute('opacity', num(speed > 0.05 ? (1 - a) * 0.4 : 0));
      });
    }
    if (stage === 'fire') {
      const r2 = Math.min(1, speed * 1.2); const on = r2 > 0.03;
      const fl = on ? (0.55 + Math.sin(t * 45) * 0.25 + Math.cos(t * 80) * 0.15) * Math.min(1, r2 * 1.4 + 0.25) : 0.35;
      scrapeGlow.setAttribute('opacity', num(fl)); tongue.setAttribute('opacity', num(fl));
      const j = Math.sin(t * 60) * 5;
      tongue.setAttribute('d', `M182,424 L200,${num(398 + j)} L214,415 L228,${num(384 - j)} L244,413 L260,${num(395 + j)} L276,424`);
      fSparks.forEach((c, i) => {
        const a = (((t * (1.5 + r2 * 2.2) + i / 16) % 1) + 1) % 1; const sx = 216 + a * (55 + (i % 6) * 24) * (0.6 + r2); const sy = 422 + (-45 - (i % 5) * 18) * a + 75 * a * a;
        setLine(c, sx, sy, sx - 9, sy - 4); c.setAttribute('opacity', num(Math.max(0, (1 - a) * 0.95)));
      });
    }
    if (stage === 'pushed') pusher.place(677, 262, { dir: -1, lean: 0.32, ph: (-ground2 / 30) * Math.PI, amp: 14, lift: 4, arms: 'push', t });
    if (stage === 'scrap') waste.set(t);

    const mv = Math.min(1, speed * 3);
    if (stage === 'walk') walker.set(-th * 10, mv);
    if (stage === 'cycle') cycler.set(-th * 5.5, -th * 5.5 * 0.65, mv, t);
    if (stage === 'cart') handcar.set(-th * 4.3, -th * 3.3, mv, 0);
    if (stage === 'engine') steamcar.set(-th * 3.2, 0, mv, phase * 2);
    if (emit.on) {
      smoke.forEach((c, i) => {
        const a = (((phase + i / PUFFS) % 1) + 1) % 1;
        const seed = Number(c.dataset.seed);
        const wind = (50 + speed * 160) * emit.k * (drift < 0 ? -1 : 1) * Math.max(0.35, Math.abs(drift));
        c.setAttribute('cx', num(emit.x + a * wind + Math.sin(a * 7 + seed) * 9 * emit.k));
        c.setAttribute('cy', num(emit.y - a * 105 * emit.k));
        c.setAttribute('r', num((5 + a * 22) * emit.k));
        c.setAttribute('opacity', num(Math.max(0, (1 - a) * (0.3 + speed * 0.5))));
      });
    }
  }
  setStage('train');
  return { root, setStage, frame, get stage() { return stage; } };
}
