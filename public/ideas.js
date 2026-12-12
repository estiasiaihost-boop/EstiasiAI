// Stories page: 10 short stories a day, from different books (at most 2 from one book), one at a time with a Next button.
// Text comes from the server as text nodes only. The page is marked data-notranslate because stories are already written in each language.
import { h } from './dom.js';
import { loader } from './loader.js';

const LANG_OK = { en: 1, si: 1, ta: 1 };
const UI = {
  en: { title: 'Stories', sub: "Today's 10 stories, from different books", book: 'From the book', prev: 'Back', next: 'Next', done: "That was all of today's stories. Come back tomorrow for new ones.", again: 'Read again', of: 'of', empty: 'No stories yet.',
    payOff: 'Online payment is not open yet. Please use the steps below.', lockMsg: 'Stories need a subscription. Rs {p} per month, the first 7 days are free.', subscribe: 'Subscribe', payHow: 'To subscribe, pay Rs {p} and send the slip with your ID to the admin. Your ID:', trialLeft: 'Free trial: {d} days left', subLeft: 'Subscribed: {d} days left', taste: 'A taste of what is inside:' },
  si: { title: 'කතා', sub: 'අද දවසේ කතා 10, වෙනස් පොත් වලින්', book: 'පොත', prev: 'ආපසු', next: 'ඊළඟට', done: 'අදට කතා ඉවරයි. හෙට අලුත් කතා එන්න.', again: 'ආයෙත් කියවන්න', of: '/', empty: 'තවම කතා නෑ.',
    payOff: 'Online ගෙවීම තවම විවෘත නෑ. පහත පියවර පාවිච්චි කරන්න.', lockMsg: 'කතා බලන්න subscription එකක් ඕන. මාසයකට රු. {p}, පළමු දවස් 7 නොමිලේ.', subscribe: 'Subscribe', payHow: 'Subscribe වෙන්න රු. {p} ගෙවලා slip එක ඔයාගේ ID එකත් එක්ක admin ට එවන්න. ඔයාගේ ID:', trialLeft: 'නොමිලේ දවස් {d}ක් ඉතිරියි', subLeft: 'Subscribe වී ඇත: දවස් {d}ක් ඉතිරියි', taste: 'ඇතුළේ තියෙන දේවල් ටිකක්:' },
  ta: { title: 'கதைகள்', sub: 'இன்றைய 10 கதைகள், வெவ்வேறு புத்தகங்களிலிருந்து', book: 'புத்தகம்', prev: 'பின்', next: 'அடுத்தது', done: 'இன்றைய கதைகள் முடிந்தன. நாளை புதியவற்றுக்கு வாருங்கள்.', again: 'மீண்டும் படிக்க', of: '/', empty: 'இன்னும் கதைகள் இல்லை.',
    payOff: 'ஆன்லைன் கட்டணம் இன்னும் திறக்கப்படவில்லை. கீழுள்ள வழியைப் பயன்படுத்தவும்.', lockMsg: 'கதைகளைப் பார்க்க சந்தா தேவை. மாதம் ரூ. {p}, முதல் 7 நாட்கள் இலவசம்.', subscribe: 'Subscribe', payHow: 'சந்தா பெற ரூ. {p} செலுத்தி, ரசீதை உங்கள் ID உடன் நிர்வாகிக்கு அனுப்பவும். உங்கள் ID:', trialLeft: 'இலவச சோதனை: {d} நாட்கள் மீதம்', subLeft: 'சந்தா: {d} நாட்கள் மீதம்', taste: 'உள்ளே இருப்பதில் சில:' },
};
const SHARE = { en: ['Save', 'Saved', 'Share', 'Copied!', 'My saved stories', 'Back to today', 'No saved stories yet.'], si: ['Save', 'Saved', 'Share', 'Copy වුණා!', 'මම save කළ කතා', 'අද කතාවලට', 'තවම save කළ කතා නෑ.'], ta: ['Save', 'Saved', 'Share', 'Copy ஆனது!', 'நான் சேமித்த கதைகள்', 'இன்றைய கதைகள்', 'சேமித்த கதைகள் இல்லை.'] };
const getLang = () => { try { const l = localStorage.getItem('estiasi_lang'); return LANG_OK[l] ? l : 'en'; } catch { return 'en'; } };
const POS_KEY = 'estiasi_story_pos'; // { day, i } so a student returns to where they stopped today
const loadPos = (day) => { try { const p = JSON.parse(localStorage.getItem(POS_KEY) || '{}'); return p.day === day ? Number(p.i) || 0 : 0; } catch { return 0; } };
const savePos = (day, i) => { try { localStorage.setItem(POS_KEY, JSON.stringify({ day, i })); } catch { /* ignore */ } };

const pad2 = (n) => String(n).padStart(2, '0');
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

export function renderIdeas(root, { session }) {
  let marked = false;
  const markRead = () => { // reading counts for the daily streak
    if (marked) return; marked = true;
    session.call('POST', '/api/streak/read', { today: todayLocal() }).then(() => window.dispatchEvent(new Event('estiasi-streak'))).catch(() => {});
  };
  let lang = getLang();
  const wrap = h('div', { class: 'pp-stack', 'data-notranslate': '' });
  root.replaceChildren(wrap);
  let alive = true; let seq = 0;
  let saved = new Set(); // keys 'lang|title' the student saved
  const loadSaved = async () => { const { status, data } = await session.call('GET', '/api/saved'); if (status === 200) saved = new Set(data.keys || []); return status === 200 ? data.saved : []; };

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
        h('button', { type: 'button', class: 'primary idea-pay', onclick: (e) => pay(e.currentTarget, t) }, t.subscribe + ` · Rs ${d.priceLkr}`),
        h('p', { class: 'muted idea-paymsg', role: 'status' }),
        h('p', { class: 'muted' }, t.payHow.replace('{p}', d.priceLkr)), h('code', { class: 'idea-uid' }, d.uid)),
      h('p', { class: 'muted' }, t.taste),
      h('div', { class: 'idea-list' }, (d.preview || []).map((x) => h('article', { class: 'idea' }, h('span', { class: 'idea-cat' }, x.c), h('h3', {}, x.title), h('p', {}, x.body)))));
  }

  function drawReader(t, data) {
    const list = data.stories || [];
    if (!list.length) { wrap.replaceChildren(h('section', { class: 'pp-card' }, h('h2', {}, t.title), h('p', { class: 'muted' }, t.empty))); return; }
    let i = Math.min(loadPos(data.day), list.length); // list.length means "finished"
    async function showSaved() {
      const rows = await loadSaved(); const sh = SHARE[lang];
      wrap.replaceChildren(h('p', { class: 'muted idea-sub' }, h('button', { type: 'button', class: 'idea-mini', onclick: () => draw() }, `\u2190 ${sh[5]}`)),
        h('section', { class: 'pp-card' }, h('h2', {}, sh[4]), rows.length ? null : h('p', { class: 'muted' }, sh[6])),
        ...rows.filter((r) => r.lang === lang).map((r) => h('article', { class: 'idea' }, h('span', { class: 'idea-cat' }, r.book), h('h3', {}, r.title), h('div', { class: 'idea-story' }, r.body))));
    }
    const draw = () => {
      savePos(data.day, i);
      const head = h('p', { class: 'muted idea-sub' }, (data.state === 'active' ? t.subLeft : t.trialLeft).replace('{d}', data.daysLeft), ' ',
        h('button', { type: 'button', class: 'idea-mini', onclick: showSaved }, `\u2665 ${SHARE[lang][4]}`));
      if (i >= list.length) {
        wrap.replaceChildren(head, h('section', { class: 'pp-card idea-today' }, h('h2', {}, t.title), h('p', {}, t.done),
          h('div', { class: 'idea-nav' }, h('button', { type: 'button', onclick: () => { i = 0; draw(); } }, t.again))));
        return;
      }
      const [title, body, book] = list[i];
      const sh = SHARE[lang]; const key = `${lang}|${title}`;
      const saveBtn = h('button', { type: 'button', class: 'idea-mini', 'aria-pressed': String(saved.has(key)), onclick: async () => {
        const on = !saved.has(key);
        const { status } = await session.call('POST', '/api/saved', { lang, title, on });
        if (status === 200) { if (on) saved.add(key); else saved.delete(key); draw(); }
      } }, saved.has(key) ? `\u2665 ${sh[1]}` : `\u2661 ${sh[0]}`);
      const shareBtn = h('button', { type: 'button', class: 'idea-mini', onclick: async (e) => {
        const text = `${title}\n\n${body.split('\n').slice(0, 4).join('\n')}...\n\n${location.origin}`;
        try { if (navigator.share) { await navigator.share({ title, text, url: location.origin }); return; } await navigator.clipboard.writeText(text); e.currentTarget.textContent = sh[3]; } catch { /* cancelled */ }
      } }, `\u2197 ${sh[2]}`);
      const dots = h('div', { class: 'idea-dots', 'aria-hidden': 'true' }, list.map((_, n) => h('span', { class: `idea-dot${n === i ? ' on' : n < i ? ' seen' : ''}` })));
      wrap.replaceChildren(head,
        h('section', { class: 'pp-card idea-reader' },
          h('div', { class: 'idea-top' }, h('span', { class: 'idea-cat' }, `${t.book}: ${book}`), h('span', { class: 'muted' }, `${i + 1} ${t.of} ${list.length}`)),
          dots, h('h2', { class: 'idea-title' }, title), h('div', { class: 'idea-tools' }, saveBtn, shareBtn), h('div', { class: 'idea-story' }, body),
          h('div', { class: 'idea-nav' },
            h('button', { type: 'button', disabled: i === 0, onclick: () => { i -= 1; draw(); window.scrollTo(0, 0); } }, t.prev),
            h('button', { type: 'button', class: 'primary', onclick: () => { markRead(); i += 1; draw(); window.scrollTo(0, 0); } }, t.next))));
    };
    draw();
  }

  async function draw() {
    const my = ++seq;
    wrap.replaceChildren(loader('Loading...'));
    const t = UI[lang];
    const { status, data } = await session.call('GET', `/api/ideas?lang=${lang}`);
    if (!alive || my !== seq) return;
    if (status === 402) return drawLocked(t, data);
    if (status !== 200) { wrap.replaceChildren(h('section', { class: 'pp-card' }, h('p', { class: 'muted' }, 'Could not load stories.'))); return; }
    await loadSaved();
    if (!alive || my !== seq) return;
    drawReader(t, data);
  }
  // follow the language switch in the top bar
  const timer = setInterval(() => { const l = getLang(); if (l !== lang) { lang = l; draw(); } }, 400);
  draw();
  return () => { alive = false; clearInterval(timer); };
}
