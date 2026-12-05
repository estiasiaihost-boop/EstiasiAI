// Small looping SVG animations for the subject page. Drawn with attributes only (strict CSP: no inline style).
// They stop moving when the device asks for reduced motion (see .art in papers.css).
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  for (const kid of kids) e.append(kid);
  return e;
};
const anim = (attrs) => el('animate', { repeatCount: 'indefinite', ...attrs });
const spin = (dur, from = 0, to = 360, cx = 0, cy = 0) => el('animateTransform', { attributeName: 'transform', type: 'rotate', from: `${from} ${cx} ${cy}`, to: `${to} ${cx} ${cy}`, dur: `${dur}s`, repeatCount: 'indefinite' });
const W = '#ffffff';
const SOFT = '#bff0d8';
const GOLD = '#f2b43c';

function dna(cx = 100, cy = 100, h = 150, a = 34, rungs = 11) {
  const g = el('g', { fill: 'none', 'stroke-linecap': 'round' });
  const frames = 12;
  for (let i = 0; i < rungs; i++) {
    const y = cy - h / 2 + (h / (rungs - 1)) * i;
    const xs = (sign) => Array.from({ length: frames + 1 }, (_, f) => (cx + sign * a * Math.cos(((f / frames) * 2 * Math.PI) + i * 0.62)).toFixed(1)).join(';');
    const line = el('line', { y1: y, y2: y, stroke: SOFT, 'stroke-width': 3, opacity: 0.8 });
    line.append(anim({ attributeName: 'x1', values: xs(1), dur: '4s' }), anim({ attributeName: 'x2', values: xs(-1), dur: '4s' }));
    const a1 = el('circle', { cy: y, r: 5, fill: W }); a1.append(anim({ attributeName: 'cx', values: xs(1), dur: '4s' }));
    const a2 = el('circle', { cy: y, r: 5, fill: GOLD }); a2.append(anim({ attributeName: 'cx', values: xs(-1), dur: '4s' }));
    g.append(line, a1, a2);
  }
  return g;
}

function atom(cx = 100, cy = 100, rx = 62, ry = 22, dur = 3) {
  const g = el('g', { transform: `translate(${cx} ${cy})`, fill: 'none' });
  [0, 60, 120].forEach((deg, i) => {
    const o = el('g', { transform: `rotate(${deg})` });
    const path = `M ${-rx} 0 A ${rx} ${ry} 0 1 0 ${rx} 0 A ${rx} ${ry} 0 1 0 ${-rx} 0`;
    o.append(el('ellipse', { rx, ry, stroke: SOFT, 'stroke-width': 2, opacity: 0.8 }));
    const e = el('circle', { r: 5.5, fill: i === 0 ? GOLD : W });
    e.append(el('animateMotion', { path, dur: `${dur + i * 0.7}s`, repeatCount: 'indefinite' }));
    o.append(e); g.append(o);
  });
  g.append(el('circle', { r: 9, fill: GOLD }));
  return g;
}

function blackHole(cx = 100, cy = 100, r = 24) {
  const g = el('g', { transform: `translate(${cx} ${cy})`, fill: 'none' });
  const disk = el('g', { transform: 'rotate(-18)' });
  disk.append(el('ellipse', { rx: r * 2.9, ry: r * 0.8, stroke: GOLD, 'stroke-width': 5, opacity: 0.55 }));
  const spinner = el('ellipse', { rx: r * 2.3, ry: r * 0.62, stroke: W, 'stroke-width': 3, 'stroke-dasharray': '10 14' });
  spinner.append(el('animate', { attributeName: 'stroke-dashoffset', from: 0, to: -96, dur: '2.4s', repeatCount: 'indefinite' }));
  disk.append(spinner);
  g.append(disk, el('circle', { r, fill: '#0b2a1d', stroke: W, 'stroke-width': 2 }));
  const star = el('circle', { r: 4, fill: W });
  star.append(el('animateMotion', { path: `M ${-r * 3.4} 0 A ${r * 3.4} ${r * 3.4} 0 1 1 ${r * 3.4} 0 A ${r * 3.4} ${r * 3.4} 0 1 1 ${-r * 3.4} 0`, dur: '6s', repeatCount: 'indefinite' }));
  g.append(star);
  return g;
}

// Mini icons for the maths balls (drawn around 0,0 inside a 22 px circle).
const miniDna = () => { const g = el('g', { fill: 'none', stroke: W, 'stroke-width': 2.2, 'stroke-linecap': 'round' }); g.append(el('path', { d: 'M -7 -10 C 9 -4 -9 4 7 10' }), el('path', { d: 'M 7 -10 C -9 -4 9 4 -7 10' })); return g; };
const miniAtom = () => { const g = el('g', { fill: 'none', stroke: W, 'stroke-width': 1.8 }); g.append(el('ellipse', { rx: 11, ry: 4.5 }), el('ellipse', { rx: 11, ry: 4.5, transform: 'rotate(60)' }), el('ellipse', { rx: 11, ry: 4.5, transform: 'rotate(120)' }), el('circle', { r: 2.2, fill: GOLD, stroke: 'none' })); return g; };
const miniHole = () => { const g = el('g', { fill: 'none' }); g.append(el('ellipse', { rx: 12, ry: 4, stroke: GOLD, 'stroke-width': 2, transform: 'rotate(-18)' }), el('circle', { r: 5, fill: '#0b2a1d', stroke: W, 'stroke-width': 1.5 })); return g; };

function maths(cx = 100, cy = 100, R = 62) {
  const g = el('g', { transform: `translate(${cx} ${cy})` });
  const pi = el('text', { 'text-anchor': 'middle', y: 18, 'font-size': 52, 'font-weight': 800, fill: W, 'font-family': 'Georgia, serif' }); pi.textContent = 'π';
  const orbit = el('g', {});
  orbit.append(spin(9));
  [miniDna, miniAtom, miniHole].forEach((icon, i) => {
    const a = (i * 2 * Math.PI) / 3;
    const ball = el('g', { transform: `translate(${(R * Math.cos(a)).toFixed(1)} ${(R * Math.sin(a)).toFixed(1)})` });
    const keep = el('g', {}); keep.append(spin(9, 0, -360)); // counter-rotate so the icon stays upright
    keep.append(icon());
    ball.append(el('circle', { r: 24, fill: 'rgba(255,255,255,.14)', stroke: SOFT, 'stroke-width': 1.5 }), keep);
    orbit.append(ball);
  });
  g.append(el('circle', { r: R, fill: 'none', stroke: SOFT, 'stroke-dasharray': '3 6', opacity: 0.6 }), orbit, pi);
  return g;
}

function gear(cx = 100, cy = 100, r = 40, teeth = 10) {
  const g = el('g', { transform: `translate(${cx} ${cy})` });
  const body = el('g', { fill: 'none', stroke: W, 'stroke-width': 4, 'stroke-linejoin': 'round' });
  let d = '';
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth; const rr = i % 2 ? r : r + 12;
    d += `${i ? 'L' : 'M'} ${(rr * Math.cos(a)).toFixed(1)} ${(rr * Math.sin(a)).toFixed(1)} `;
  }
  body.append(el('path', { d: `${d}Z` }), el('circle', { r: 14, stroke: GOLD }), spin(8));
  g.append(body); return g;
}
function bolt(cx = 100, cy = 100) {
  const g = el('g', { transform: `translate(${cx} ${cy})` });
  const b = el('path', { d: 'M 8 -62 L -28 6 L -2 6 L -10 62 L 30 -12 L 2 -12 Z', fill: GOLD, stroke: W, 'stroke-width': 3, 'stroke-linejoin': 'round' });
  b.append(anim({ attributeName: 'opacity', values: '1;.45;1', dur: '1.6s' }));
  g.append(el('circle', { r: 66, fill: 'none', stroke: SOFT, 'stroke-dasharray': '4 7', opacity: 0.6 }), b); return g;
}
function network(cx = 100, cy = 100) {
  const pts = [[-52, -34], [0, -58], [54, -30], [58, 30], [0, 56], [-56, 28]];
  const g = el('g', { transform: `translate(${cx} ${cy})`, stroke: SOFT });
  pts.forEach(([x, y]) => g.append(el('line', { x1: 0, y1: 0, x2: x, y2: y, 'stroke-width': 2, opacity: 0.7 })));
  pts.forEach(([x, y], i) => { const c = el('circle', { cx: x, cy: y, r: 8, fill: W, stroke: 'none' }); c.append(anim({ attributeName: 'r', values: '8;12;8', dur: `${2 + i * 0.3}s` })); g.append(c); });
  g.append(el('circle', { r: 16, fill: GOLD, stroke: 'none' })); return g;
}
function bars(cx = 100, cy = 100) {
  const g = el('g', { transform: `translate(${cx - 60} ${cy + 50})`, fill: W });
  [30, 55, 42, 78, 98].forEach((hgt, i) => {
    const r = el('rect', { x: i * 26, width: 18, rx: 4, y: -hgt, height: hgt, fill: i === 4 ? GOLD : W });
    r.append(anim({ attributeName: 'height', values: `${hgt * 0.55};${hgt};${hgt * 0.55}`, dur: `${3 + i * 0.4}s` }), anim({ attributeName: 'y', values: `${-hgt * 0.55};${-hgt};${-hgt * 0.55}`, dur: `${3 + i * 0.4}s` }));
    g.append(r);
  });
  return g;
}

const ART = { Biology: () => dna(), Chemistry: () => atom(), Physics: () => blackHole(), 'Combined Maths': () => maths(), SFT: () => gear(), ET: () => bolt(), ICT: () => network(), Accounting: () => bars(), 'Business Studies': () => bars(), Economics: () => bars() };

/** An animated SVG for the given subject (a generic one if the subject is not known). */
export function subjectArt(subject) {
  const svg = el('svg', { viewBox: '0 0 200 200', class: 'art', role: 'img', 'aria-label': `${subject} animation` });
  svg.append((ART[subject] || ART.ICT)());
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setTimeout(() => svg.pauseAnimations?.(), 50);
  return svg;
}
