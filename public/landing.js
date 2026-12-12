// The public landing page (shown before login): clock hero, ticker, what is inside, stories, login/sign-up window.
// Text is always added as text nodes; strict CSP means no inline styles (widths and colours live in landing.css).
import { h } from './dom.js';
import { mountClock } from './clock.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  for (const k of kids.flat()) if (k) e.append(k);
  return e;
};
const icon = (...shapes) => sv('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'lp-ico' }, ...shapes);

export function logoSvg() {
  return sv('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true', class: 'lp-logo' },
    sv('circle', { cx: 16, cy: 16, r: 12.5, class: 'lp-logo-ring' }),
    sv('path', { d: 'M16 8.5V16l5 3', class: 'lp-logo-hand' }));
}

/** Mounts the landing page into `root`. Returns a function that removes it. */
export function renderLanding(root, { session }) {
  let stopClock = () => {};
  let lastFocus = null;
  let mode = 'login';

  /* ---------- login / sign-up window ---------- */
  const dev = session.mode === 'dev';
  const note = h('p', { class: 'lp-note', role: 'status' });
  const nameIn = h('input', { type: 'text', id: 'lp-name', autocomplete: 'name', placeholder: dev ? 'any name, e.g. nimal' : 'Your name', maxlength: 40 });
  const emailIn = h('input', { type: 'email', id: 'lp-email', autocomplete: 'email', placeholder: 'you@example.com' });
  const passIn = h('input', { type: 'password', id: 'lp-pass', autocomplete: 'current-password', placeholder: 'At least 6 characters' });
  const submit = h('button', { class: 'lp-btn lp-primary lp-lg', type: 'submit' }, 'Log in');
  const google = h('button', { class: 'lp-btn lp-ghost lp-lg', type: 'button' }, 'Continue with Google');
  const title = h('h3', { id: 'lp-auth-title' }, 'Welcome back');
  const tabLogin = h('button', { type: 'button', class: 'lp-tab', role: 'tab', 'aria-selected': 'true' }, 'Log in');
  const tabSignup = h('button', { type: 'button', class: 'lp-tab', role: 'tab', 'aria-selected': 'false' }, 'Sign up');
  const nameField = h('div', { class: 'lp-field' }, h('label', { for: 'lp-name' }, dev ? 'Test name (local testing only)' : 'Name'), nameIn);
  const mailField = h('div', { class: 'lp-field' }, h('label', { for: 'lp-email' }, 'Email'), emailIn);
  const passField = h('div', { class: 'lp-field' }, h('label', { for: 'lp-pass' }, 'Password'), passIn);
  const form = h('form', { novalidate: true }, nameField, mailField, passField, submit, note);
  const orRow = h('p', { class: 'lp-or' }, 'or');
  const close = h('button', { class: 'lp-x', type: 'button', 'aria-label': 'Close' }, '×');
  const backdrop = h('div', { class: 'lp-backdrop' });
  const modal = h('div', { class: 'lp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lp-auth-title', hidden: true },
    backdrop, h('div', { class: 'lp-modal-card' }, close, dev ? null : h('div', { class: 'lp-tabs', role: 'tablist' }, tabLogin, tabSignup), title, dev ? null : google, dev ? null : orRow, form));

  const setMode = (m) => {
    mode = dev ? 'login' : m;
    tabLogin.setAttribute('aria-selected', String(mode === 'login'));
    tabSignup.setAttribute('aria-selected', String(mode === 'signup'));
    title.textContent = dev ? 'Test login' : mode === 'signup' ? 'Create your account' : 'Welcome back';
    nameField.hidden = !dev; mailField.hidden = dev; passField.hidden = dev; // only the local test login asks for a plain name
    submit.textContent = dev ? 'Continue' : mode === 'signup' ? 'Create account' : 'Log in';
    passIn.setAttribute('autocomplete', mode === 'signup' ? 'new-password' : 'current-password');
    note.textContent = ''; note.className = 'lp-note';
  };
  const openAuth = (m) => {
    lastFocus = document.activeElement; setMode(m); modal.hidden = false; document.body.classList.add('lp-lock');
    (dev ? nameIn : emailIn).focus();
  };
  const closeAuth = () => { modal.hidden = true; document.body.classList.remove('lp-lock'); lastFocus?.focus?.(); };
  const fail = (e) => { note.className = 'lp-note err'; note.textContent = e.message; };
  const busy = async (fn) => {
    note.className = 'lp-note'; note.textContent = '';
    submit.disabled = true; google.disabled = true;
    try { await fn(); } catch (e) { fail(e); } finally { submit.disabled = false; google.disabled = false; }
  };
  tabLogin.addEventListener('click', () => setMode('login'));
  tabSignup.addEventListener('click', () => setMode('signup'));
  close.addEventListener('click', closeAuth);
  backdrop.addEventListener('click', closeAuth);
  google.addEventListener('click', () => busy(() => session.loginGoogle()));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (dev) return busy(() => session.loginEmail(nameIn.value.trim()));
    const email = emailIn.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(new Error('Enter a valid email address.'));
    if (passIn.value.length < 6) return fail(new Error('Use a password with at least 6 characters.'));
    return busy(() => (mode === 'signup' ? session.signUpEmail(email, passIn.value) : session.loginEmail(email, passIn.value)));
  });
  const onKey = (e) => {
    if (modal.hidden) return;
    if (e.key === 'Escape') closeAuth();
  };
  document.addEventListener('keydown', onKey);

  const authBtn = (label, m, cls) => h('button', { class: `lp-btn ${cls}`, type: 'button', onclick: () => openAuth(m) }, label);

  /* ---------- page ---------- */
  const digital = h('span', { class: 'lp-digital' }, '--:--:--'); const dateText = h('span', { class: 'lp-date' });
  const canvas = h('canvas', { class: 'lp-clock', role: 'img', 'aria-label': 'Animated analog clock showing your local time' });
  const tick = () => {
    const d = new Date();
    digital.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    dateText.textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  };
  tick(); const readout = setInterval(tick, 1000);

  const words = ['Discipline', 'Focus', 'Courage', 'Consistency', 'Patience', 'Resilience'];
  const group = () => h('div', { class: 'lp-grp' }, words.map((w) => [h('span', {}, w), h('span', { class: 'x' }, '×')]));
  // Add real student feedback here: { text, name, detail }. Only real, permitted quotes.
  const FEEDBACK = [];
  const step = (n, t, d) => h('div', { class: 'lp-step' }, h('span', { class: 'lp-step-n' }, n), h('h3', {}, t), h('p', {}, d));
  const tile = (svgIcon, title, text) => h('article', { class: 'lp-tile' }, svgIcon, h('h3', {}, title), h('p', {}, text));

  const home = h('div', { class: 'lp-home' },
    h('section', { class: 'lp-hero' }, h('div', { class: 'lp-wrap lp-hero-grid' },
      h('div', { class: 'lp-hero-copy' },
        h('span', { class: 'lp-chip' }, h('span', { lang: 'el' }, 'εστίαση'), ' · Greek for focus'),
        h('h1', {}, 'Study with', h('br'), 'focus.', h('br'), 'Let time', h('br'), h('em', {}, 'compound.')),
        h('p', { class: 'lp-lead' }, 'Estiasi AI gives you real A/L past papers, marks them with you and shows which lessons need your time, so the hours you study are hours that count.'),
        h('div', { class: 'lp-cta' }, authBtn('Sign up free', 'signup', 'lp-primary lp-lg'), authBtn('Log in', 'login', 'lp-ghost lp-lg')),
        h('ul', { class: 'lp-facts' }, h('li', {}, 'Past papers'), h('li', {}, 'Daily stories'), h('li', {}, 'English · සිංහල · தமிழ்'))),
      h('div', { class: 'lp-clock-side' }, canvas, h('div', { class: 'lp-readout' }, digital, dateText), h('span', { class: 'lp-live' }, h('i'), 'Live · your local time')))),
    h('div', { class: 'lp-marquee', 'aria-hidden': 'true' }, h('div', { class: 'lp-track' }, group(), group())),
    h('section', { class: 'lp-sec lp-band', id: 'features' }, h('div', { class: 'lp-wrap' },
      h('span', { class: 'lp-eyebrow' }, 'What is inside'),
      h('h2', {}, 'A study partner that protects your attention.'),
      h('p', { class: 'lp-intro' }, 'Every student gets the same twenty-four hours. We want the ones you spend studying to count: real papers, honest marking and a clear picture of what to fix next.'),
      h('div', { class: 'lp-features' },
        tile(icon(sv('path', { d: 'M6 3h9l4 4v14H6z' }), sv('path', { d: 'M14 3v5h5M9 13h7M9 17h7' })), 'Real past papers', 'Paper I (MCQ) with instant marking and review, and Paper II (Structured and Essay) with self marking against the official scheme. English and Sinhala.'),
        tile(icon(sv('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }), sv('path', { d: 'M8 12.5l3 3 5-6' })), 'Lesson quizzes', 'Practise lesson by lesson, with a Wrong quiz that replays only the questions you missed.'),
        tile(icon(sv('path', { d: 'M4 20V4M4 20h16' }), sv('path', { d: 'M7 15l4-4 3 3 5-6' })), 'Analyze', 'See which lessons lose you marks, a calendar of your study days, and how you compare with other students.'),
        tile(icon(sv('path', { d: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z' }), sv('path', { d: 'M9 9h6M9 13h6' })), 'Daily stories', 'Ten short stories every day from books like Atomic Habits and Deep Work, in English, Sinhala and Tamil.'),
        tile(icon(sv('circle', { cx: 12, cy: 13, r: 8 }), sv('path', { d: 'M12 9v4l2.5 2M9 2h6' })), 'Tasks, timer and streak', 'Plan your day, run a focus timer and keep your daily streak alive.'),
        tile(icon(sv('rect', { x: 4, y: 5, width: 16, height: 15, rx: 2 }), sv('path', { d: 'M4 10h16M9 3v4M15 3v4' })), 'Weekly report', 'Your tasks, papers and accuracy this week against last week, and the subject that needs your time next.')))),
    h('section', { class: 'lp-sec', id: 'stories' }, h('div', { class: 'lp-wrap' },
      h('span', { class: 'lp-eyebrow' }, 'Stories'),
      h('h2', {}, 'How stories help you reach your goal'),
      h('p', { class: 'lp-intro' }, 'Marks come from what you do every day. Stories keep you focused, and make the right habit feel easy.'),
      h('div', { class: 'lp-steps' },
        step('1', 'Read', 'Ten short stories a day, about five minutes, about students facing the same distractions you do.'),
        step('2', 'Learn one idea', 'Each story is built on one idea from a real book: focus, consistency, saying no, deep work.'),
        step('3', 'Do one small thing', 'Turn the idea into a task, then run the focus timer and finish it.'),
        step('4', 'Keep the streak', 'Reading, tasks and papers all count towards your daily streak, so progress adds up.'))
    )),
    h('section', { class: 'lp-sec', id: 'feedback' }, h('div', { class: 'lp-wrap' },
      h('span', { class: 'lp-eyebrow' }, 'Student feedback'),
      h('h2', {}, 'What students say'),
      h('div', { class: 'lp-quotes' }, ...(FEEDBACK.length
        ? FEEDBACK.map((f) => h('figure', { class: 'lp-quote' }, h('blockquote', {}, f.text), h('figcaption', {}, f.name, f.detail ? ' · ' + f.detail : '')))
        : [1, 2, 3].map(() => h('figure', { class: 'lp-quote lp-quote-empty' }, h('blockquote', {}, 'Real student feedback will appear here soon.'), h('figcaption', {}, 'Be one of the first to try Estiasi AI'))))))),
    h('section', { class: 'lp-closing' }, h('div', { class: 'lp-wrap' }, h('div', { class: 'lp-cta-card' },
      h('div', {}, h('h2', {}, 'Start your first paper.'), h('p', {}, 'Create an account, pick your stream and sit a real past paper today.')),
      h('div', { class: 'lp-cta' }, authBtn('Sign up free', 'signup', 'lp-primary lp-lg'), authBtn('Log in', 'login', 'lp-ghost lp-lg'))))));

  const page = h('div', { class: 'lp' },
    h('header', { class: 'lp-head' }, h('div', { class: 'lp-wrap lp-head-row' },
      h('a', { class: 'lp-brand', href: '#top', 'aria-label': 'Estiasi AI home' }, logoSvg(), 'Estiasi ', h('small', {}, 'AI')),
      h('nav', { class: 'lp-nav', 'aria-label': 'Sections' }, h('a', { href: '#features' }, 'Features'), h('a', { href: '#stories' }, 'Stories')),
      h('div', { class: 'lp-actions' }, authBtn('Log in', 'login', 'lp-ghost'), authBtn('Sign up', 'signup', 'lp-primary')))),
    h('main', { id: 'top' }, home),
    h('footer', { class: 'lp-foot' }, h('div', { class: 'lp-wrap lp-foot-row' }, h('span', {}, '© 2026 Estiasi AI'), h('span', { class: 'lp-legal' }, h('a', { href: '/terms' }, 'Terms'), ' · ', h('a', { href: '/privacy' }, 'Privacy'), ' · ', h('a', { href: '/refund' }, 'Refunds'), ' · ', h('a', { href: '/contact' }, 'Contact')), h('span', {}, 'εστίαση · focus'))),
    modal);

  const route = () => {
    const id = location.hash.replace('#', '');
    if (!id || id === 'top') { window.scrollTo(0, 0); return; }
    const el = document.getElementById(id);
    if (el) setTimeout(() => el.scrollIntoView(), 0);
  };
  window.addEventListener('hashchange', route);

  root.hidden = false;
  root.replaceChildren(page);
  route();
  stopClock = mountClock(canvas);

  return () => {
    stopClock(); clearInterval(readout);
    window.removeEventListener('hashchange', route); document.removeEventListener('keydown', onKey);
    document.body.classList.remove('lp-lock');
    root.replaceChildren(); root.hidden = true;
  };
}
