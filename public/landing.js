// The public landing page (shown before login): clock hero, ticker, the "Success" formula page, vision tiles, login/sign-up window.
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
const fmt = (n) => Number(n.toFixed(2)).toLocaleString('en-US');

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

  /* ---------- the formula lab ---------- */
  const X0 = 52; const X1 = 500; const Y0 = 256; const Y1 = 16; const YMAX = 640; const TMAX = 8;
  const px = (t) => X0 + (t / TMAX) * (X1 - X0);
  const py = (v) => Y0 - (v / YMAX) * (Y0 - Y1);
  const curvePath = (f) => Array.from({ length: 33 }, (_, i) => `${i ? 'L' : 'M'}${px(i / 4).toFixed(1)} ${py(f * (i / 4) ** 2).toFixed(1)}`).join('');
  const grid = sv('g');
  [0, 160, 320, 480, 640].forEach((v) => {
    grid.append(sv('line', { class: v ? 'grid' : 'ax', x1: X0, x2: X1, y1: py(v), y2: py(v) }));
    const t = sv('text', { class: 'tick', x: X0 - 8, y: py(v) + 4, 'text-anchor': 'end' }); t.textContent = String(v); grid.append(t);
  });
  [0, 2, 4, 6, 8].forEach((v) => { const t = sv('text', { class: 'tick', x: px(v), y: Y0 + 18, 'text-anchor': 'middle' }); t.textContent = `${v}h`; grid.append(t); });
  grid.append(sv('line', { class: 'ax', x1: X0, x2: X0, y1: Y1, y2: Y0 }));
  const area = sv('path', { class: 'area' }); const ghost = sv('path', { class: 'ghost' }); const curve = sv('path', { class: 'curve' });
  const guideV = sv('line', { class: 'guide' }); const guideH = sv('line', { class: 'guide' });
  const dot = sv('circle', { class: 'dot', r: 7 }); const dotLab = sv('text', { class: 'dotlab' });
  const axT = (x, y, txt, anchor) => { const t = sv('text', { class: 'axt', x, y, 'text-anchor': anchor }); t.textContent = txt; return t; };
  const chart = sv('svg', { class: 'lp-chart', viewBox: '0 0 520 300', role: 'img', 'aria-label': 'Chart of success score against hours of focused study' },
    grid, area, ghost, curve, guideV, guideH, dot, dotLab, axT(276, 294, 'Hours of focused study per day', 'middle'), axT(8, 10, 'Score', 'start'));
  const focusIn = h('input', { id: 'lp-focus', type: 'range', min: 1, max: 10, step: 1, value: 6 });
  const timeIn = h('input', { id: 'lp-time', type: 'range', min: 1, max: 8, step: 0.5, value: 4 });
  const focusOut = h('output', {}); const timeOut = h('output', {});
  const eqText = h('span', { class: 'lp-eq' }); const scoreText = h('div', { class: 'lp-score', 'aria-live': 'polite' }); const insight = h('p', { class: 'lp-insight' });
  const lab = () => {
    const f = +focusIn.value; const t = +timeIn.value; const score = f * t * t;
    focusOut.textContent = `${f} / 10`; timeOut.textContent = `${fmt(t)} h`; scoreText.textContent = fmt(score); eqText.textContent = `${f} × ${fmt(t)}² = ${fmt(score)}`;
    const c = curvePath(f); curve.setAttribute('d', c); ghost.setAttribute('d', curvePath(f / 2));
    area.setAttribute('d', `${c}L${px(TMAX)} ${Y0}L${px(0)} ${Y0}Z`);
    const mx = px(t); const my = py(score);
    guideV.setAttribute('x1', mx); guideV.setAttribute('x2', mx); guideV.setAttribute('y1', my); guideV.setAttribute('y2', Y0);
    guideH.setAttribute('x1', X0); guideH.setAttribute('x2', mx); guideH.setAttribute('y1', my); guideH.setAttribute('y2', my);
    dot.setAttribute('cx', mx); dot.setAttribute('cy', my);
    dotLab.textContent = fmt(score); const left = mx > 380;
    dotLab.setAttribute('text-anchor', left ? 'end' : 'start'); dotLab.setAttribute('x', left ? mx - 14 : mx + 14); dotLab.setAttribute('y', Math.max(my - 12, 30));
    insight.replaceChildren('At half the focus, the same hours score ', h('strong', {}, fmt(score / 2)), '. With double the hours at this focus, you would score ', h('strong', {}, fmt(score * 4)), '.');
  };
  focusIn.addEventListener('input', lab); timeIn.addEventListener('input', lab); lab();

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
  const tile = (svgIcon, title, text) => h('article', { class: 'lp-tile' }, svgIcon, h('h3', {}, title), h('p', {}, text));

  const home = h('div', { class: 'lp-home' },
    h('section', { class: 'lp-hero' }, h('div', { class: 'lp-wrap lp-hero-grid' },
      h('div', { class: 'lp-hero-copy' },
        h('span', { class: 'lp-chip' }, h('span', { lang: 'el' }, 'εστίαση'), ' · Greek for focus'),
        h('h1', {}, 'Study with focus. Let time ', h('em', {}, 'compound.')),
        h('p', { class: 'lp-lead' }, 'Estiasi AI gives you real A/L past papers, marks them with you and shows which lessons need your time, so the hours you study are hours that count.'),
        h('div', { class: 'lp-cta' }, authBtn('Sign up free', 'signup', 'lp-primary lp-lg'), authBtn('Log in', 'login', 'lp-ghost lp-lg')),
        h('ul', { class: 'lp-facts' }, h('li', {}, 'Past papers'), h('li', {}, 'Self marking'), h('li', {}, 'Weak lesson report'))),
      h('div', { class: 'lp-clock-side' }, canvas, h('div', { class: 'lp-readout' }, digital, dateText), h('span', { class: 'lp-live' }, h('i'), 'Live · your local time')))),
    h('div', { class: 'lp-marquee', 'aria-hidden': 'true' }, h('div', { class: 'lp-track' }, group(), group())),
    h('section', { class: 'lp-sec lp-band', id: 'formula' }, h('div', { class: 'lp-wrap lp-teaser-wrap' },
      h('span', { class: 'lp-eyebrow' }, 'The Estiasi formula'),
      h('a', { class: 'lp-teaser', href: '#the-formula', 'aria-label': 'Success. Open the Estiasi formula page' }, h('span', { class: 'lp-word' }, 'Success'), h('span', { class: 'lp-go', 'aria-hidden': 'true' }, '→')),
      h('p', { class: 'lp-hint' }, 'Tap the word to see what it is made of.'))),
    h('section', { class: 'lp-sec', id: 'vision' }, h('div', { class: 'lp-wrap' },
      h('span', { class: 'lp-eyebrow' }, 'Our vision'),
      h('h2', {}, 'A study partner that protects your attention.'),
      h('p', { class: 'lp-intro' }, 'Every student gets the same twenty-four hours. We want the ones you spend studying to count: real papers, honest marking and a clear picture of what to fix next.'),
      h('div', { class: 'lp-features' },
        tile(icon(sv('path', { d: 'M6 3h9l4 4v14H6z' }), sv('path', { d: 'M14 3v5h5M9 13h7M9 17h7' })), 'Real past papers', 'Paper I (MCQ) and Paper II (Structured and Essay) from past years, in English and Sinhala.'),
        tile(icon(sv('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }), sv('path', { d: 'M8 12.5l3 3 5-6' })), 'Self marking', 'Write your answers on paper, then tick the official marking scheme point by point. No typing.'),
        tile(icon(sv('path', { d: 'M4 20V4M4 20h16' }), sv('path', { d: 'M7 15l4-4 3 3 5-6' })), 'Weak lesson report', 'See which lessons lose you marks, week by week, and where the next hour should go.'),
        tile(icon(sv('circle', { cx: 12, cy: 13, r: 8 }), sv('path', { d: 'M12 9v4l2.5 2M9 2h6' })), 'Daily focus', 'Plan your tasks, run a timer, keep your streak alive and see how every hour adds up.')))),
    h('section', { class: 'lp-closing' }, h('div', { class: 'lp-wrap' }, h('div', { class: 'lp-cta-card' },
      h('div', {}, h('h2', {}, 'Start your first paper.'), h('p', {}, 'Create an account, pick your stream and sit a real past paper today.')),
      h('div', { class: 'lp-cta' }, authBtn('Sign up free', 'signup', 'lp-primary lp-lg'), authBtn('Log in', 'login', 'lp-ghost lp-lg'))))));

  const detail = h('div', { class: 'lp-detail' }, h('section', { class: 'lp-sec lp-band' },
    h('div', { class: 'lp-wrap lp-back-row' }, h('a', { class: 'lp-back', href: '#top' }, '← Back to home')),
    h('div', { class: 'lp-wrap lp-formula-grid' },
      h('div', { class: 'lp-formula-copy' },
        h('span', { class: 'lp-eyebrow' }, 'The Estiasi formula'),
        h('div', { class: 'lp-formula', 'aria-label': 'Success equals focus times time squared' }, h('span', {}, 'Success'), ' ', h('span', { class: 'op' }, '='), ' ', h('span', { class: 'f' }, 'Focus'), ' ', h('span', { class: 'op' }, '×'), ' ', h('span', { class: 't' }, 'Time', h('sup', {}, '2'))),
        h('p', {}, h('strong', {}, 'Focus'), ' is how fully you are inside the work. ', h('strong', {}, 'Time'), ' is how long you stay there. Time is squared because the fourth unbroken hour is worth more than the first. Double your focused hours and your result does not double. It quadruples.'),
        h('p', { class: 'lp-fine' }, 'A way of thinking about effort, not a lab measurement. Drag the sliders to see the shape of it.')),
      h('div', { class: 'lp-lab' },
        h('div', { class: 'lp-lab-head' }, h('div', {}, h('span', { class: 'lp-eyebrow' }, 'Try the formula'), eqText), scoreText),
        h('div', { class: 'lp-sliders' },
          h('div', { class: 'lp-slider' }, h('label', { for: 'lp-focus' }, 'Focus ', focusOut), focusIn),
          h('div', { class: 'lp-slider' }, h('label', { for: 'lp-time' }, 'Time ', timeOut), timeIn)),
        chart,
        h('div', { class: 'lp-legend' }, h('span', {}, h('i'), 'Your focus'), h('span', {}, h('i', { class: 'dash' }), 'Half the focus')),
        insight))));

  const page = h('div', { class: 'lp' },
    h('header', { class: 'lp-head' }, h('div', { class: 'lp-wrap lp-head-row' },
      h('a', { class: 'lp-brand', href: '#top', 'aria-label': 'Estiasi AI home' }, logoSvg(), 'Estiasi ', h('small', {}, 'AI')),
      h('nav', { class: 'lp-nav', 'aria-label': 'Sections' }, h('a', { href: '#formula' }, 'Formula'), h('a', { href: '#vision' }, 'Vision')),
      h('div', { class: 'lp-actions' }, authBtn('Log in', 'login', 'lp-ghost'), authBtn('Sign up', 'signup', 'lp-primary')))),
    h('main', { id: 'top' }, home, detail),
    h('footer', { class: 'lp-foot' }, h('div', { class: 'lp-wrap lp-foot-row' }, h('span', {}, '© 2026 Estiasi AI'), h('span', { class: 'lp-legal' }, h('a', { href: '/terms' }, 'Terms'), ' · ', h('a', { href: '/privacy' }, 'Privacy'), ' · ', h('a', { href: '/refund' }, 'Refunds'), ' · ', h('a', { href: '/contact' }, 'Contact')), h('span', {}, 'εστίαση · focus'))),
    modal);

  const route = () => {
    const id = location.hash.replace('#', '');
    page.classList.toggle('lp-view-formula', id === 'the-formula');
    if (id === 'the-formula' || !id || id === 'top') { window.scrollTo(0, 0); return; }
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
