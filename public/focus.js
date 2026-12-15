// Advanced mode: a full black focus screen. If the student is away from the page for 5 minutes the task is cancelled.
import { h } from './dom.js';

const KEY = 'estiasi_focus';
const LEAVE_MS = 5 * 60000;
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const write = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* ignore */ } };

/** A focus session that was running when the page closed: { date, key, title, end, ping } or null. */
export const pendingFocus = () => read();
export const clearFocus = () => write(null);
export const wasAwayTooLong = (f) => !!f && Date.now() - (f.ping || 0) >= LEAVE_MS;

/**
 * Shows the black screen. onDone / onGiveUp / onLeft are called once.
 * info = { date, key, title, start, end }.
 */
export function openFocus(info, { onDone, onGiveUp, onLeft }) {
  write({ ...info, ping: Date.now() });
  let over = false; let hiddenAt = null; let hiddenTimer = null;
  const clockEl = h('div', { class: 'focus-clock' });
  const title = h('h2', {}, info.title);
  const sub = h('p', { class: 'muted' }, `${info.start} - ${info.end}. Stay on this page.`);
  const doneBtn = h('button', { type: 'button', class: 'primary' }, 'Done');
  const giveBtn = h('button', { type: 'button' }, 'Give up');
  const screen = h('div', { class: 'focus-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Focus' }, clockEl, title, sub, h('div', { class: 'actions' }, doneBtn, giveBtn));
  const paint = () => { const d = new Date(); clockEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const finish = (cb) => { if (over) return; over = true; cleanup(); write(null); cb?.(); };
  const away = () => { hiddenAt = Date.now(); clearTimeout(hiddenTimer); hiddenTimer = setTimeout(() => { if (document.hidden) finish(onLeft); }, LEAVE_MS); };
  const back = () => {
    clearTimeout(hiddenTimer);
    if (hiddenAt && Date.now() - hiddenAt >= LEAVE_MS) { finish(onLeft); return; }
    hiddenAt = null;
  };
  const vis = () => (document.hidden ? away() : back());
  const beat = setInterval(() => { paint(); if (!document.hidden) write({ ...info, ping: Date.now() }); }, 5000);
  const clk = setInterval(paint, 10000);
  function cleanup() {
    clearInterval(beat); clearInterval(clk); clearTimeout(hiddenTimer);
    document.removeEventListener('visibilitychange', vis);
    screen.remove();
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch { /* ignore */ }
  }
  document.addEventListener('visibilitychange', vis);
  doneBtn.addEventListener('click', () => finish(onDone));
  giveBtn.addEventListener('click', () => finish(onGiveUp));
  paint();
  document.body.append(screen);
  try { screen.requestFullscreen?.().catch(() => {}); } catch { /* the black page still covers the screen */ }
  doneBtn.focus();
  return { close: () => finish(null) };
}
