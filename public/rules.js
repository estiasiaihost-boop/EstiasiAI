// The "Rules" box (Normal / Advanced) and the reminder helpers. The mode is kept on this device.
import { h } from './dom.js';

const KEY = 'estiasi_rule_mode';
export function getMode() {
  try { return localStorage.getItem(KEY) === 'advanced' ? 'advanced' : 'normal'; } catch { return 'normal'; }
}
function setMode(m) { try { localStorage.setItem(KEY, m); } catch { /* private window: the choice lasts until reload */ } }

export const canNotify = () => typeof Notification !== 'undefined';
export const notifyOn = () => canNotify() && Notification.permission === 'granted';

/** A reminder: a banner on the page always, and a system notification when the student allowed it. */
export function remind(toastHost, title, body) {
  if (toastHost) {
    const t = h('div', { class: 'tt-toast', role: 'status' }, h('b', {}, title), h('span', {}, body), h('button', { type: 'button', class: 'mini', onclick: () => t.remove() }, 'OK'));
    toastHost.prepend(t);
    setTimeout(() => t.remove(), 60000);
  }
  if (notifyOn()) { try { new Notification(title, { body }); } catch { /* some phones only allow it from a service worker */ } }
}

const NORMAL = [
  'Press Start from 10 minutes before to 10 minutes after the start time.',
  'Press Done within 30 minutes after the end time.',
  'Late presses are counted in your week summary.',
  'You get a reminder message for each task.',
];
const ADVANCED = [
  'All the Normal rules.',
  'Start opens a full black focus screen.',
  'Stay on our page. If you leave for 5 minutes, the task is marked not done.',
  'Reminder messages before the task and at its end.',
];

export function rulesCard({ onChange }) {
  const list = h('ul', {});
  const note = h('small', { class: 'muted' });
  const normalBtn = h('button', { type: 'button', class: 'mini' }, 'Normal');
  const advBtn = h('button', { type: 'button', class: 'mini' }, 'Advanced');
  const perm = h('button', { type: 'button', class: 'mini' }, 'Turn on notifications');
  const paint = () => {
    const m = getMode();
    normalBtn.classList.toggle('on', m === 'normal'); advBtn.classList.toggle('on', m === 'advanced');
    normalBtn.setAttribute('aria-pressed', String(m === 'normal')); advBtn.setAttribute('aria-pressed', String(m === 'advanced'));
    list.replaceChildren(...(m === 'advanced' ? ADVANCED : NORMAL).map((t) => h('li', {}, t)));
    perm.hidden = !canNotify() || Notification.permission !== 'default';
    note.textContent = notifyOn() ? 'Notifications are on. They show while this page is open in your browser.' : '';
  };
  const pick = (m) => { setMode(m); paint(); onChange?.(m); };
  normalBtn.addEventListener('click', () => pick('normal'));
  advBtn.addEventListener('click', () => pick('advanced'));
  perm.addEventListener('click', async () => { try { await Notification.requestPermission(); } catch { /* ignore */ } paint(); });
  paint();
  return h('aside', { class: 'card tt-tips tt-rules' }, h('h2', {}, 'Rules'), h('div', { class: 'tt-days' }, normalBtn, advBtn), list, perm, note);
}
