// Ideas page: 244 ideas for study, life, quantum physics and biology, in English / Sinhala / Tamil.
// Text comes from ideas-data.js and is added as text nodes only. The page is marked data-notranslate
// because the ideas are already written in each language.
import { h } from './dom.js';
import { loader } from './loader.js';

const NEW_DAYS = 7;
const LANG_OK = { en: 1, si: 1, ta: 1 };
const UI = {
  en: { payOff: 'Online payment is not open yet. Please use the steps below.', lockMsg: 'Stories need a subscription. Rs {p} per month, the first 7 days are free.', subscribe: 'Subscribe', payHow: 'To subscribe, pay Rs {p} and send the slip with your ID to the admin. Your ID:', trialLeft: 'Free trial: {d} days left', subLeft: 'Subscribed: {d} days left', taste: 'A taste of what is inside:', week: 'This week', today: 'Story of the day', title: 'Stories', sub: 'Short student stories about small habits', all: 'All', search: 'Search stories...', none: 'No stories match.', count: (n) => `${n} stories`, save: 'Save', saved: 'Saved', mine: 'Saved' },
  si: { payOff: 'Online ගෙවීම තවම විවෘත නෑ. පහත පියවර පාවිච්චි කරන්න.', lockMsg: 'කතා බලන්න subscription එකක් ඕන. මාසයකට රු. {p}, පළමු දවස් 7 නොමිලේ.', subscribe: 'Subscribe', payHow: 'Subscribe වෙන්න රු. {p} ගෙවලා slip එක ඔයාගේ ID එකත් එක්ක admin ට එවන්න. ඔයාගේ ID:', trialLeft: 'නොමිලේ දවස් {d}ක් ඉතිරියි', subLeft: 'Subscribe වී ඇත: දවස් {d}ක් ඉතිරියි', taste: 'ඇතුළේ තියෙන දේවල් ටිකක්:', week: 'මේ සතියේ අලුත්', today: 'අද දවසේ කතාව', title: 'කතා', sub: 'ඉගෙනීම, ජීවිතය, quantum physics සහ biology සඳහා අදහස් 244ක්', all: 'සියල්ල', search: 'කතා සොයන්න...', none: 'ගැලපෙන කතාවක් නැත.', count: (n) => `කතා ${n}`, save: 'Save', saved: 'Saved', mine: 'Saved' },
  ta: { payOff: 'ஆன்லைன் கட்டணம் இன்னும் திறக்கப்படவில்லை. கீழுள்ள வழியைப் பயன்படுத்தவும்.', lockMsg: 'கதைகளைப் பார்க்க சந்தா தேவை. மாதம் ரூ. {p}, முதல் 7 நாட்கள் இலவசம்.', subscribe: 'Subscribe', payHow: 'சந்தா பெற ரூ. {p} செலுத்தி, ரசீதை உங்கள் ID உடன் நிர்வாகிக்கு அனுப்பவும். உங்கள் ID:', trialLeft: 'இலவச சோதனை: {d} நாட்கள் மீதம்', subLeft: 'சந்தா: {d} நாட்கள் மீதம்', taste: 'உள்ளே இருப்பதில் சில:', week: 'இந்த வாரம் புதியது', today: 'இன்றைய கதை', title: 'கதைகள்', sub: 'படிப்பு, வாழ்க்கை, quantum physics மற்றும் biology க்கான 244 யோசனைகள்', all: 'அனைத்தும்', search: 'கதைகளைத் தேடு...', none: 'பொருந்தும் கதை இல்லை.', count: (n) => `${n} கதைகள்`, save: 'Save', saved: 'Saved', mine: 'Saved' },
};
const getLang = () => { try { const l = localStorage.getItem('estiasi_lang'); return LANG_OK[l] ? l : 'en'; } catch { return 'en'; } };
const SAVE_KEY = 'estiasi_ideas_saved';
const loadSaved = () => { try { return new Set(JSON.parse(localStorage.getItem(SAVE_KEY) || '[]')); } catch { return new Set(); } };
const storeSaved = (s) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify([...s])); } catch { /* ignore */ } };

const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayNumber = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);

export function renderIdeas(root, { session }) {
  let lang = getLang(); let cat = 'all'; let q = ''; let mode = 'all'; // all | saved | new
  const saved = loadSaved();
  const wrap = h('div', { class: 'pp-stack', 'data-notranslate': '' });
  root.replaceChildren(wrap);
  const cache = {};
  let alive = true; let seq = 0;

  // Ask the server for the signed PayHere fields, then post them to PayHere in a hidden form.
  async function pay(btn, t) {
    const msg = wrap.querySelector('.idea-paymsg');
    btn.disabled = true;
    const { status, data } = await session.call('POST', '/api/pay/start', {});
    if (status !== 200) { btn.disabled = false; msg.textContent = t.payOff; return; }
    const form = h('form', { method: 'POST', action: data.action, hidden: true }, Object.entries(data.fields).map(([k, v]) => h('input', { type: 'hidden', name: k, value: v })));
    document.body.append(form);
    form.submit();
  }

  function drawLocked(t, d) {
    wrap.replaceChildren(
      h('section', { class: 'pp-card idea-lock' }, h('h2', {}, '\u{1F512} ' + t.title), h('p', {}, t.lockMsg.replace('{p}', d.priceLkr)),
        h('button', { type: 'button', class: 'primary idea-pay', onclick: (e) => pay(e.currentTarget, t) }, t.subscribe + ` \u00b7 Rs ${d.priceLkr}`),
        h('p', { class: 'muted idea-paymsg', role: 'status' }),
        h('p', { class: 'muted' }, t.payHow.replace('{p}', d.priceLkr)), h('code', { class: 'idea-uid' }, d.uid)),
      h('p', { class: 'muted' }, t.taste),
      h('div', { class: 'idea-list' }, (d.preview || []).map((x) => h('article', { class: 'idea' }, h('span', { class: 'idea-cat' }, x.c), h('h3', {}, x.title), h('p', {}, x.body)))));
  }

  async function draw() {
    const my = ++seq;
    wrap.replaceChildren(loader('Loading...'));
    const t = UI[lang];
    if (!cache[lang]) {
      const { status, data } = await session.call('GET', `/api/ideas?lang=${lang}`);
      if (!alive || my !== seq) return;
      if (status === 402) { drawLocked(t, data); return; }
      if (status !== 200) { wrap.replaceChildren(h('section', { class: 'pp-card' }, h('p', { class: 'muted' }, 'Could not load ideas.'))); return; }
      cache[lang] = data; // { groups, state, daysLeft }
    }
    if (!alive || my !== seq) return;
    const groups = cache[lang].groups; const acc = cache[lang];
    const items = [];
    groups.forEach((g) => g.i.forEach(([title, body, date], n) => items.push({ id: `${g.k}-${n}`, k: g.k, c: g.c, title, body, date })));
    const since = new Date(); since.setDate(since.getDate() - NEW_DAYS); const sinceIso = isoDay(since);
    const fresh = items.filter((x) => x.date >= sinceIso);
    const pick = items[dayNumber() % items.length];
    const chip = (label, on, fn) => h('button', { type: 'button', class: `an-chip idea-chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: fn }, label);
    const search = h('input', { type: 'search', class: 'idea-search', placeholder: t.search, value: q, 'aria-label': t.search });
    search.addEventListener('input', () => { q = search.value; drawList(); });
    const list = h('div', { class: 'idea-list' });
    const countEl = h('p', { class: 'muted' });
    const card = (x) => h('article', { class: 'idea' },
      h('span', { class: 'idea-cat' }, x.c, x.date >= sinceIso ? ' · NEW' : ''),
      h('h3', {}, x.title),
      h('p', {}, x.body),
      h('button', { type: 'button', class: `mini idea-save${saved.has(x.id) ? ' on' : ''}`, 'aria-pressed': String(saved.has(x.id)), onclick: (e) => {
        if (saved.has(x.id)) saved.delete(x.id); else saved.add(x.id);
        storeSaved(saved);
        e.currentTarget.classList.toggle('on', saved.has(x.id)); e.currentTarget.setAttribute('aria-pressed', String(saved.has(x.id)));
        e.currentTarget.textContent = saved.has(x.id) ? '\u2445' : '\u2446';
        if (mode === 'saved') drawList();
      } }, saved.has(x.id) ? '\u2445' : '\u2446'));
    function drawList() {
      const needle = q.trim().toLowerCase();
      const rows = items.filter((x) => (cat === 'all' || x.k === cat) && (mode !== 'saved' || saved.has(x.id)) && (mode !== 'new' || x.date >= sinceIso) && (!needle || `${x.title} ${x.body}`.toLowerCase().includes(needle)));
      countEl.textContent = t.count(rows.length);
      list.replaceChildren(...(rows.length ? rows.map(card) : [h('p', { class: 'muted' }, t.none)]));
    }
    const set = (m, c) => () => { mode = m; cat = c; draw(); };
    wrap.replaceChildren(
      h('p', { class: 'muted idea-sub' }, (acc.state === 'active' ? t.subLeft : t.trialLeft).replace('{d}', acc.daysLeft)),
      h('section', { class: 'pp-card idea-today' }, h('span', { class: 'idea-cat' }, t.today), h('h3', {}, pick.title), h('p', {}, pick.body)),
      h('section', { class: 'pp-card' }, h('h2', {}, t.title), h('p', { class: 'muted' }, t.sub), search,
        h('div', { class: 'an-legend' },
          chip(t.all, mode === 'all' && cat === 'all', set('all', 'all')),
          chip(`${t.week} (${fresh.length})`, mode === 'new', set(mode === 'new' ? 'all' : 'new', 'all')),
          chip('\u2445', mode === 'saved', set(mode === 'saved' ? 'all' : 'saved', 'all')),
          ...(groups.length > 1 ? groups.map((g) => chip(g.c, cat === g.k && mode === 'all', set('all', g.k))) : [])),
        countEl),
      list);
    drawList();
  }
  // follow the language switch in the top bar
  const timer = setInterval(() => { const l = getLang(); if (l !== lang) { lang = l; draw(); } }, 400);
  draw();
  return () => { alive = false; clearInterval(timer); };
}
