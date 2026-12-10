// Ideas page: 200 psychology ideas for study and life, in English / Sinhala / Tamil.
// Text comes from ideas-data.js and is added as text nodes only. The page is marked data-notranslate
// because the ideas are already written in each language.
import { h } from './dom.js';
import { IDEAS } from './ideas-data.js';

const UI = {
  en: { title: 'Ideas', sub: '200 psychology ideas for study and life', all: 'All', search: 'Search ideas...', none: 'No ideas match.', count: (n) => `${n} ideas`, save: 'Save', saved: 'Saved', mine: 'Saved' },
  si: { title: 'අදහස්', sub: 'ඉගෙනීමට සහ ජීවිතයට මනෝවිද්‍යා අදහස් 200ක්', all: 'සියල්ල', search: 'අදහස් සොයන්න...', none: 'ගැලපෙන අදහසක් නැත.', count: (n) => `අදහස් ${n}`, save: 'Save', saved: 'Saved', mine: 'Saved' },
  ta: { title: 'யோசனைகள்', sub: 'படிப்பு மற்றும் வாழ்க்கைக்கான 200 உளவியல் யோசனைகள்', all: 'அனைத்தும்', search: 'யோசனைகளைத் தேடு...', none: 'பொருந்தும் யோசனை இல்லை.', count: (n) => `${n} யோசனைகள்`, save: 'Save', saved: 'Saved', mine: 'Saved' },
};
const getLang = () => { try { const l = localStorage.getItem('estiasi_lang'); return IDEAS[l] ? l : 'en'; } catch { return 'en'; } };
const SAVE_KEY = 'estiasi_ideas_saved';
const loadSaved = () => { try { return new Set(JSON.parse(localStorage.getItem(SAVE_KEY) || '[]')); } catch { return new Set(); } };
const storeSaved = (s) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify([...s])); } catch { /* ignore */ } };

export function renderIdeas(root) {
  let lang = getLang(); let cat = 'all'; let q = ''; let onlySaved = false;
  const saved = loadSaved();
  const wrap = h('div', { class: 'pp-stack', 'data-notranslate': '' });
  const draw = () => {
    const t = UI[lang]; const groups = IDEAS[lang];
    const items = [];
    groups.forEach((g) => g.i.forEach(([title, body], n) => items.push({ id: `${g.k}-${n}`, k: g.k, c: g.c, title, body })));
    const needle = q.trim().toLowerCase();
    const shown = items.filter((x) => (cat === 'all' || x.k === cat) && (!onlySaved || saved.has(x.id)) && (!needle || `${x.title} ${x.body}`.toLowerCase().includes(needle)));
    const chip = (label, on, fn) => h('button', { type: 'button', class: `an-chip idea-chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: fn }, label);
    const search = h('input', { type: 'search', class: 'idea-search', placeholder: t.search, value: q, 'aria-label': t.search });
    search.addEventListener('input', () => { q = search.value; drawList(); });
    const list = h('div', { class: 'idea-list' });
    const countEl = h('p', { class: 'muted' });
    function drawList() {
      const needle2 = q.trim().toLowerCase();
      const rows = items.filter((x) => (cat === 'all' || x.k === cat) && (!onlySaved || saved.has(x.id)) && (!needle2 || `${x.title} ${x.body}`.toLowerCase().includes(needle2)));
      countEl.textContent = t.count(rows.length);
      list.replaceChildren(...(rows.length ? rows.map((x) => h('article', { class: 'idea' },
        h('span', { class: 'idea-cat' }, x.c),
        h('h3', {}, x.title),
        h('p', {}, x.body),
        h('button', { type: 'button', class: `mini idea-save${saved.has(x.id) ? ' on' : ''}`, 'aria-pressed': String(saved.has(x.id)), onclick: (e) => { if (saved.has(x.id)) saved.delete(x.id); else saved.add(x.id); storeSaved(saved); e.currentTarget.classList.toggle('on', saved.has(x.id)); e.currentTarget.setAttribute('aria-pressed', String(saved.has(x.id))); e.currentTarget.textContent = saved.has(x.id) ? '★' : '☆'; if (onlySaved) drawList(); } }, saved.has(x.id) ? '★' : '☆'))) : [h('p', { class: 'muted' }, t.none)]));
    }
    wrap.replaceChildren(
      h('section', { class: 'pp-card' }, h('h2', {}, t.title), h('p', { class: 'muted' }, t.sub), search,
        h('div', { class: 'an-legend' },
          chip(t.all, cat === 'all' && !onlySaved, () => { cat = 'all'; onlySaved = false; draw(); }),
          chip('★', onlySaved, () => { onlySaved = !onlySaved; draw(); }),
          ...groups.map((g) => chip(g.c, cat === g.k, () => { cat = g.k; onlySaved = false; draw(); }))),
        countEl),
      list);
    drawList();
    void shown;
  };
  // follow the language switch in the top bar
  const timer = setInterval(() => { const l = getLang(); if (l !== lang) { lang = l; draw(); } }, 400);
  root.replaceChildren(wrap);
  draw();
  return () => clearInterval(timer);
}
