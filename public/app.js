import { loader } from './loader.js';
// EstiasiAI shell: login -> (first time) quiz -> dashboard. Text is always added as text nodes, never as HTML.
import { h } from './dom.js';
import { icon } from './icons.js';
import { renderAnalyze } from './subject-analyze.js';
import { renderIdeas } from './ideas.js';
import { renderSubscription } from './subscription.js';
import { renderDashboard } from './dashboard.js';
import { renderTimetable } from './timetable.js';
import { renderAdvance } from './advance.js';
import { renderResearch } from './research.js';
import { renderPapers } from './papers.js';
import { renderWelcome } from './welcome.js';
import { startQuiz, stopQuiz } from './quiz.js';
import { createSession } from './session.js';
import { renderLanding } from './landing.js';
import { initLang } from './i18n.js';

const app = document.getElementById('app');
const who = document.getElementById('who');
const sideEl = document.getElementById('side');
const menuBtn = document.getElementById('menu-btn');
menuBtn.addEventListener('click', () => document.body.classList.toggle('menu-open'));
let leaveTab = () => {}; // stops the timers of the tab we are leaving
let session = null;
let config = null;
const fire = h('span', { class: 'fire', hidden: true });
const pad2 = (n) => String(n).padStart(2, '0');
async function refreshFire() { // the 🔥 chip: learning streak in days
  if (!session) return;
  try {
    const d = new Date();
    const { status, data } = await session.call('GET', `/api/streak?today=${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`);
    if (status !== 200) return;
    fire.hidden = false;
    fire.className = `fire${data.todayDone ? ' on' : ''}`;
    fire.replaceChildren(icon('flame', 16), ` ${data.current}`);
    fire.title = `Streak: ${data.current} · Longest: ${data.longest}${data.todayDone ? '' : ' · Do one thing today to keep it'}`;
  } catch { /* the chip is a bonus */ }
}
window.addEventListener('estiasi-streak', refreshFire);
let routeId = 0; // ignore answers that arrive after the person already moved on

const hideBoot = () => document.getElementById('boot')?.remove();
function showError(message) {
  hideBoot();
  app.replaceChildren(h('section', { class: 'card' }, h('h1', {}, 'EstiasiAI is not ready'), h('div', { class: 'error', role: 'alert' }, message)));
}

let leaveLanding = () => {};
function renderLogin() {
  stopQuiz();
  leaveTab();
  document.body.classList.remove('has-side', 'menu-open');
  menuBtn.hidden = true;
  document.body.dataset.theme = '';
  document.body.classList.add('landing');
  app.classList.remove('wide');
  who.hidden = true;
  leaveLanding();
  leaveLanding = renderLanding(document.getElementById('landing'), { session });
}

async function route(user) {
  hideBoot();
  const mine = ++routeId;
  if (!user) return renderLogin();
  leaveLanding(); leaveLanding = () => {};
  document.body.classList.remove('landing');
  who.hidden = false;
  who.replaceChildren(fire, h('span', {}, user.name), h('button', { type: 'button', class: 'link', onclick: () => session.signOut() }, 'Log out'));
  app.replaceChildren(h('section', { class: 'card' }, loader('Loading...')));
  let me;
  try {
    const { status, data } = await session.call('GET', '/api/me');
    if (mine !== routeId) return;
    if (status !== 200) throw new Error(status === 503 ? 'The database is not set up on the server yet.' : 'Could not load your account.');
    me = data;
  } catch (e) {
    if (mine === routeId) showError(e.message);
    return;
  }
  // Menu: Analyze, Task, Timetable > Regular / Advance, Post, Stories, Subscription, Past Paper > 3 subjects, Lesson > 3 subjects.
  // A new member (who has not done the quiz yet) sees only Timetable, and it opens the quiz.
  let payFlag = new URLSearchParams(location.search).get('paid') || ''; // PayHere sends the student back with ?paid=1 or ?paid=0
  if (payFlag) history.replaceState(null, '', location.pathname);
  let hasProfile = me.hasProfile;
  let subjects = me.subjects;
  const go = (view, subject) => {
    leaveTab();
    stopQuiz();
    leaveTab = () => {};
    document.body.dataset.theme = 'papers';
    app.classList.add('wide');
    document.body.classList.remove('menu-open');
    markMenu(view, subject);
    refreshFire();
    if (view === 'pp') { leaveTab = renderPapers(app, { session, subject }); return; }
    if (view === 'lesson') { leaveTab = renderPapers(app, { session, subject, view: 'lessons' }); return; }
    if (view === 'plan') { leaveTab = renderSubscription(app, { session, paid: payFlag }); payFlag = ''; return; }
    if (view === 'start') {
      app.replaceChildren(h('section', { class: 'card' }, h('h1', {}, `Welcome, ${me.name}`), h('p', { class: 'muted' }, 'Answer a short quiz. We use your answers to build your plan and your timetable.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => go('timetable') }, 'Start the quiz'))));
      return;
    }
    if (view === 'timetable' && !hasProfile) { startQuiz({ session, onDone: toDashboard }); return; }
    if (view === 'timetable') { leaveTab = renderTimetable(app, { session, config }); return; }
    if (view === 'advance') { leaveTab = renderAdvance(app, { session }); return; }
    if (view === 'research') { leaveTab = renderResearch(app, { session }); return; }
    if (view === 'ideas') { leaveTab = renderIdeas(app, { session }); return; }
    if (view === 'analyze') { renderAnalyze(app, { session, subjects, go }); return; }
    if (view === 'post') { renderDashboard(app, { session, config, name: me.name, goalText: me.goal?.text || '', view }); return; }
    function toDashboard(gp) { stopQuiz(); hasProfile = true; current = { view: 'task' }; drawMenu(); renderDashboard(app, { session, config, name: gp?.profile?.name || me.name, goalText: gp?.goal?.text || me.goal?.text || '', view: 'task' }); }
    if (hasProfile) toDashboard();
    else startQuiz({ session, onDone: toDashboard });
  };
  let open = { pp: true, lesson: false, tt: false };
  function markMenu(view, subject) { current = { view, subject }; if (view === 'timetable' || view === 'advance') open.tt = true; drawMenu(); }
  let current = { view: 'pp', subject: subjects?.[0] };
  function drawMenu() {
    const item = (label, view, subject, ic) => {
      const on = current.view === view && current.subject === subject;
      return h('button', { type: 'button', class: `side-item${on ? ' on' : ''}`, 'aria-current': on ? 'page' : null, onclick: () => go(view, subject) }, ic ? h('span', { class: 'side-icon' }, icon(ic)) : null, label);
    };
    const group = (key, label, ic, view, kids) => h('div', { class: 'side-group' },
      h('button', { type: 'button', class: 'side-item head', 'aria-expanded': String(open[key]), onclick: () => { open[key] = !open[key]; drawMenu(); } }, h('span', { class: 'side-icon' }, icon(ic)), label, h('span', { class: 'chev' }, open[key] ? '\u25be' : '\u25b8')),
      open[key] ? h('div', { class: 'side-sub' }, kids || subjects.map((sub) => item(sub, view, sub))) : null);
    if (!hasProfile) { sideEl.replaceChildren(item('Timetable', 'timetable', undefined, 'clock')); return; } // a new member sees only Timetable, and it opens the quiz
    sideEl.replaceChildren(item('Analyze', 'analyze', undefined, 'analyze'), item('Task', 'task', undefined, 'task'), group('tt', 'Timetable', 'clock', null, [item('Regular', 'timetable'), item('Advance', 'advance')]), item('Post', 'post', undefined, 'post'), item('Research', 'research', undefined, 'research'), item('Stories', 'ideas', undefined, 'stories'), item('Subscription', 'plan', undefined, 'plan'),
      group('pp', 'Past Paper', 'paper', 'pp'), group('lesson', 'Lesson', 'lesson', 'lesson'));
  }
  const showShell = () => { document.body.classList.add('has-side'); menuBtn.hidden = false; drawMenu(); if (payFlag) go('plan'); else if (!hasProfile) go('start'); else go('pp', subjects[0]); };
  if (!subjects) {
    document.body.dataset.theme = 'papers';
    renderWelcome(app, { session, name: me.name, onDone: (stream, subs) => { subjects = subs; current = { view: 'pp', subject: subs[0] }; showShell(); } });
    return;
  }
  showShell();
}

(async function boot() {
  initLang();
  try {
    config = await (await fetch('/api/config')).json();
  } catch {
    return showError('Could not reach the server.');
  }
  if (config.auth.mode === 'none') return showError('Login is not set up on the server. Set FIREBASE_PROJECT_ID (or DEV_AUTH=1 for local testing).');
  if (!config.dbAvailable) return showError('The database is not set up on the server. Set MONGODB_URI (or DB=memory for local testing).');
  try {
    session = await createSession(config);
  } catch {
    return showError('Could not load the login service. Check your connection and reload.');
  }
  session.onChange(route);
})();
