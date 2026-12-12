// Loading indicator: a simple line eye that closes and opens.
import { h } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
function el(name, attrs = {}, ...kids) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  kids.forEach((k) => n.append(k));
  return n;
}

let uid = 0;
export function loader(text = '') {
  const id = `ld-clip-${++uid}`;
  const shape = (cls) => el('path', { d: 'M6 32Q32 10 58 32Q32 54 6 32Z', class: cls });
  // a plain line eye: the upper lid comes down over the iris and goes back up (the animation is in papers.css)
  const svg = el('svg', { viewBox: '0 0 64 64', class: 'ld-svg', 'aria-hidden': 'true' },
    el('defs', {}, el('clipPath', { id }, shape('ld-shape'))),
    shape('ld-white ld-shape'),
    el('g', { 'clip-path': `url(#${id})` },
      el('circle', { cx: 32, cy: 32, r: 9, class: 'ld-iris' }),
      el('circle', { cx: 32, cy: 32, r: 3.6, class: 'ld-pupil' })));
  return h('div', { class: 'ld', role: 'status', 'aria-live': 'polite' }, svg, text ? h('p', { class: 'muted ld-text' }, text) : null);
}
