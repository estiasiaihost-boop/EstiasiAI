// Language switch: English, Sinhala, Tamil. The code keeps writing English text; this file swaps known English
// sentences for their translation after they reach the page (and back again). Anything not in the dictionary
// (question text, lesson names, explanations) stays as it is. Dictionaries live in lang-si.js and lang-ta.js.
const KEY = 'estiasi_lang';
export const LANGS = [['en', 'EN', 'English'], ['si', 'සිං', 'සිංහල'], ['ta', 'தமிழ்', 'தமிழ்']];
const read = () => { try { const v = localStorage.getItem(KEY); return LANGS.some((l) => l[0] === v) ? v : 'en'; } catch { return 'en'; } };
const write = (v) => { try { localStorage.setItem(KEY, v); } catch { /* storage blocked: the choice lasts until reload */ } };

let lang = read();
let dict = null;
let templates = [];
const SKIP = 'script, style, textarea, input, .pp-qtext, .pp-explain, .pp-note, [data-notranslate], #landing, #side, #who'; // the landing page stays English
const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
const textRec = new WeakMap(); // text node -> { en, out }
const attrRec = new WeakMap(); // element -> { attr: { en, out } }
let observer = null;

const escapeRe = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\}/g, '(.+?)');
function build(d) {
  dict = d;
  templates = Object.keys(d).filter((k) => k.includes('{}')).sort((a, b) => b.length - a.length).map((k) => ({ re: new RegExp(`^${escapeRe(k)}$`, 's'), out: d[k] }));
}

/** Translate one English sentence (no surrounding spaces). Returns it unchanged when there is no translation. */
export function tr(s) {
  if (!dict || lang === 'en' || !s) return s;
  if (Object.hasOwn(dict, s)) return dict[s];
  for (const t of templates) {
    const m = t.re.exec(s);
    if (m) { let i = 0; return t.out.replace(/\{\}/g, () => tr(m[++i] ?? '')); }
  }
  return s;
}

function fixText(node) {
  const parent = node.parentElement;
  if (!parent || parent.closest(SKIP)) return;
  const raw = node.data;
  const rec = textRec.get(node);
  const lead = raw.match(/^\s*/)[0]; const trail = raw.match(/\s*$/)[0];
  const core = raw.trim();
  if (!core) return;
  const en = rec && rec.out === core ? rec.en : core; // our own change, or new text written by the page
  const out = tr(en);
  textRec.set(node, { en, out });
  if (out !== core) node.data = lead + out + trail;
}
function fixAttrs(el) {
  if (el.closest?.(SKIP)) return;
  const rec = attrRec.get(el) || {};
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v === null) continue;
    const en = rec[a] && rec[a].out === v ? rec[a].en : v;
    const out = tr(en);
    rec[a] = { en, out };
    if (out !== v) el.setAttribute(a, out);
  }
  attrRec.set(el, rec);
}
function walk(root) {
  if (root.nodeType === 3) { fixText(root); return; }
  if (root.nodeType !== 1) return;
  fixAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) fixText(n); else fixAttrs(n); }
}

function watch() {
  if (observer) return;
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') fixText(r.target);
      else if (r.type === 'attributes') fixAttrs(r.target);
      else r.addedNodes.forEach(walk);
    }
    observer.takeRecords();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export async function setLang(next) {
  if (!LANGS.some((l) => l[0] === next)) return;
  lang = next; write(next);
  document.documentElement.lang = next;
  if (next !== 'en') {
    const mod = await import(next === 'si' ? './lang-si.js' : './lang-ta.js');
    build(mod.DICT);
  }
  walk(document.body);
  drawSwitch();
}

let switchEl = null;
function drawSwitch() {
  if (!switchEl) return;
  switchEl.replaceChildren(...LANGS.map(([code, label, name]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', String(lang === code));
    b.className = `lang-btn${lang === code ? ' on' : ''}`;
    b.addEventListener('click', () => setLang(code));
    return b;
  }));
}

/** Call once at start: adds the switch to the top bar and applies the saved language. */
export async function initLang() {
  const bar = document.querySelector('.topbar');
  if (bar && !switchEl) {
    switchEl = document.createElement('div');
    switchEl.className = 'lang-switch'; switchEl.setAttribute('role', 'group'); switchEl.setAttribute('aria-label', 'Language');
    const who = document.getElementById('who');
    bar.insertBefore(switchEl, who);
  }
  watch();
  await setLang(lang);
}
