// Loading indicator: the brand clock with an eye in the middle that closes and opens.
import { h } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
function el(name, attrs = {}, ...kids) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  kids.forEach((k) => n.append(k));
  return n;
}

export function loader(text = '') {
  const svg = el('svg', { viewBox: '0 0 64 64', class: 'ld-svg', 'aria-hidden': 'true' },
    el('circle', { cx: 32, cy: 32, r: 27, class: 'ld-ring' }),
    el('path', { d: 'M32 9v4M32 51v4M9 32h4M51 32h4', class: 'ld-tick' }),
    // eye: almond outline, iris and pupil; the lid scales shut and opens again
    el('g', { class: 'ld-eye' },
      el('path', { d: 'M15 32Q32 17 49 32Q32 47 15 32Z', class: 'ld-white' }),
      el('circle', { cx: 32, cy: 32, r: 6.5, class: 'ld-iris' }),
      el('circle', { cx: 32, cy: 32, r: 2.8, class: 'ld-pupil' })),
    el('path', { d: 'M15 32Q32 47 49 32', class: 'ld-lash' }));
  return h('div', { class: 'ld', role: 'status', 'aria-live': 'polite' }, svg, text ? h('p', { class: 'muted ld-text' }, text) : null);
}
