// EstiasiAI shell: login -> (first time) quiz -> dashboard. Text is always added as text nodes, never as HTML.
import { h } from './dom.js';
import { renderDashboard } from './dashboard.js';
import { startQuiz, stopQuiz } from './quiz.js';
import { createSession } from './session.js';

const app = document.getElementById('app');
const who = document.getElementById('who');
let session = null;
let config = null;
let routeId = 0; // ignore answers that arrive after the person already moved on

function showError(message) {
  app.replaceChildren(h('section', { class: 'card' }, h('h1', {}, 'EstiasiAI is not ready'), h('div', { class: 'error', role: 'alert' }, message)));
}

function renderLogin() {
  stopQuiz();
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
  const toDashboard = (gp) => { stopQuiz(); renderDashboard(app, { session, config, name: gp?.profile?.name || me.name }); };
  if (me.hasProfile) toDashboard();
  else startQuiz({ session, onDone: toDashboard });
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
