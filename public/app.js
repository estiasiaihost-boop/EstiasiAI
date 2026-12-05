// EstiasiAI shell: login -> (first time) quiz -> dashboard. Text is always added as text nodes, never as HTML.
import { h } from './dom.js';
import { renderDashboard } from './dashboard.js';
import { renderPapers } from './papers.js';
import { renderWelcome } from './welcome.js';
import { startQuiz, stopQuiz } from './quiz.js';
import { createSession } from './session.js';

const app = document.getElementById('app');
const who = document.getElementById('who');
const sideEl = document.getElementById('side');
const menuBtn = document.getElementById('menu-btn');
menuBtn.addEventListener('click', () => document.body.classList.toggle('menu-open'));
let leaveTab = () => {}; // stops the timers of the tab we are leaving
let session = null;
let config = null;
let routeId = 0; // ignore answers that arrive after the person already moved on

function showError(message) {
  app.replaceChildren(h('section', { class: 'card' }, h('h1', {}, 'EstiasiAI is not ready'), h('div', { class: 'error', role: 'alert' }, message)));
}

function renderLogin() {
  stopQuiz();
  leaveTab();
  document.body.classList.remove('has-side', 'menu-open');
  menuBtn.hidden = true;
  document.body.dataset.theme = '';
  app.classList.remove('wide');
  who.hidden = true;
  const msg = h('div', { class: 'error', role: 'alert', hidden: true });
  const fail = (e) => { msg.hidden = false; msg.textContent = e.message; };
  const busy = (btn, fn) => async (ev) => {
    ev?.preventDefault?.();
    msg.hidden = true; btn.disabled = true;
    try { await fn(); } catch (e) { fail(e); } finally { btn.disabled = false; }
  };

  if (session.mode === 'dev') {
    const name = h('input', { type: 'text', name: 'devname', maxlength: 40, autocomplete: 'off', placeholder: 'any name, e.g. nimal' });
    const go = h('button', { class: 'primary', type: 'submit' }, 'Continue');
    const form = h('form', {}, h('label', {}, 'Test login (local testing only)'), name, h('div', { class: 'actions' }, go), msg);
    form.addEventListener('submit', busy(go, () => session.loginEmail(name.value.trim())));
    app.replaceChildren(h('section', { class: 'card' }, h('h1', {}, 'Welcome to EstiasiAI'),
      h('p', { class: 'muted' }, 'This server is in test-login mode. Real login (Firebase) is switched on with FIREBASE_PROJECT_ID.'), form));
    return;
  }

  let signingUp = false;
  const email = h('input', { type: 'text', name: 'email', autocomplete: 'email', inputmode: 'email' });
  const pw = h('input', { type: 'password', name: 'password', autocomplete: 'current-password' });
  const submit = h('button', { class: 'primary', type: 'submit' }, 'Log in');
  const toggle = h('button', { type: 'button', class: 'link' }, 'New here? Create an account');
  const google = h('button', { type: 'button', class: 'google' }, 'Continue with Google');
  const form = h('form', {}, h('label', {}, 'Email'), email, h('label', {}, 'Password'), pw, h('div', { class: 'actions' }, submit, toggle), msg);
  toggle.addEventListener('click', () => {
    signingUp = !signingUp;
    submit.textContent = signingUp ? 'Create account' : 'Log in';
    toggle.textContent = signingUp ? 'Already have an account? Log in' : 'New here? Create an account';
    pw.setAttribute('autocomplete', signingUp ? 'new-password' : 'current-password');
  });
  form.addEventListener('submit', busy(submit, () => (signingUp ? session.signUpEmail(email.value.trim(), pw.value) : session.loginEmail(email.value.trim(), pw.value))));
  google.addEventListener('click', busy(google, () => session.loginGoogle()));
  app.replaceChildren(h('section', { class: 'card' }, h('h1', {}, 'Welcome to EstiasiAI'),
    h('p', { class: 'muted' }, 'Log in to add your tasks and see your progress.'), google, h('div', { class: 'or' }, 'or'), form));
}

async function route(user) {
  const mine = ++routeId;
  if (!user) return renderLogin();
  who.hidden = false;
  who.replaceChildren(h('span', {}, user.name), h('button', { type: 'button', class: 'link', onclick: () => session.signOut() }, 'Log out'));
  app.replaceChildren(h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Loading...')));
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
  // Menu: Analyze, Task, Post, Past Paper > 3 subjects, Lesson > 3 subjects. The three subjects come from the stream.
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
    if (view === 'pp') { leaveTab = renderPapers(app, { session, subject }); return; }
    if (view === 'lesson') {
      app.replaceChildren(h('div', { class: 'pp' }, h('section', { class: 'pp-hero subject' }, h('div', { class: 'pp-hero-text' }, h('small', {}, 'LESSON BY LESSON'), h('h1', {}, subject), h('p', { class: 'motto' }, 'Practice one lesson at a time. Coming next.'))),
        h('section', { class: 'pp-card' }, h('p', { class: 'muted' }, 'Lesson quizzes will appear here once the real papers are loaded. For now, practise with Past Paper.'))));
      return;
    }
    if (view === 'analyze' || view === 'post') { renderDashboard(app, { session, config, name: me.name, goalText: me.goal?.text || '', view }); return; }
    const toDashboard = (gp) => { stopQuiz(); hasProfile = true; renderDashboard(app, { session, config, name: gp?.profile?.name || me.name, goalText: gp?.goal?.text || me.goal?.text || '', view: 'task' }); };
    if (hasProfile) toDashboard();
    else startQuiz({ session, onDone: toDashboard });
  };
  let open = { pp: true, lesson: false };
  function markMenu(view, subject) { current = { view, subject }; drawMenu(); }
  let current = { view: 'pp', subject: subjects?.[0] };
  function drawMenu() {
    const item = (label, view, subject, icon) => {
      const on = current.view === view && current.subject === subject;
      return h('button', { type: 'button', class: `side-item${on ? ' on' : ''}`, 'aria-current': on ? 'page' : null, onclick: () => go(view, subject) }, icon ? h('span', { class: 'side-icon' }, icon) : null, label);
    };
    const group = (key, label, icon, view) => h('div', { class: 'side-group' },
      h('button', { type: 'button', class: 'side-item head', 'aria-expanded': String(open[key]), onclick: () => { open[key] = !open[key]; drawMenu(); } }, h('span', { class: 'side-icon' }, icon), label, h('span', { class: 'chev' }, open[key] ? '\u25be' : '\u25b8')),
      open[key] ? h('div', { class: 'side-sub' }, subjects.map((sub) => item(sub, view, sub))) : null);
    sideEl.replaceChildren(item('Analyze', 'analyze', undefined, '📈'), item('Task', 'task', undefined, '✅'), item('Post', 'post', undefined, '📣'),
      group('pp', 'Past Paper', '📄', 'pp'), group('lesson', 'Lesson', '📚', 'lesson'));
  }
  const showShell = () => { document.body.classList.add('has-side'); menuBtn.hidden = false; drawMenu(); go('pp', subjects[0]); };
  if (!subjects) {
    document.body.dataset.theme = 'papers';
    renderWelcome(app, { session, name: me.name, onDone: (stream, subs) => { subjects = subs; current = { view: 'pp', subject: subs[0] }; showShell(); } });
    return;
  }
  showShell();
}

(async function boot() {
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
