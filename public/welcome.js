// First login: which A/L stream are you in? The answer decides the three subjects in the menu.
import { h } from './dom.js';
import { icon as drawIcon } from './icons.js';

export const STREAM_CHOICES = [
  ['Bio', 'Biology, Physics, Chemistry', 'bio'],
  ['Maths', 'Combined Maths, Physics, Chemistry', 'maths'],
  ['Technology', 'SFT, ET, ICT', 'tech'],
  ['Commerce', 'Accounting, Business Studies, Economics', 'commerce'],
];

export function renderWelcome(root, { session, name, onDone }) {
  const msg = h('div', { class: 'error', role: 'alert', hidden: true });
  const buttons = STREAM_CHOICES.map(([stream, subjects, icon]) => {
    const b = h('button', { type: 'button', class: 'stream-card' }, h('span', { class: 'stream-icon' }, drawIcon(icon, 30)), h('b', {}, stream), h('span', { class: 'muted' }, subjects));
    b.addEventListener('click', async () => {
      buttons.forEach((x) => { x.disabled = true; });
      msg.hidden = true;
      try {
        const { status, data } = await session.call('POST', '/api/stream', { stream });
        if (status !== 200 || !data.ok) throw new Error('Could not save your stream. Please try again.');
        onDone(data.stream, data.subjects);
      } catch (e) {
        msg.hidden = false; msg.textContent = e.message;
        buttons.forEach((x) => { x.disabled = false; });
      }
    });
    return b;
  });
  root.replaceChildren(h('section', { class: 'card welcome' },
    h('h1', {}, `Welcome${name ? `, ${name.split(' ')[0]}` : ''}!`),
    h('p', { class: 'muted' }, 'Which A/L stream are you in? We will set up your three subjects.'),
    h('div', { class: 'stream-grid' }, buttons), msg));
}
