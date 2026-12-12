// Stories pasted on the admin page. Reads the numbered format ("### 01. Title", an inspiration line, the story, a final thought),
// or a single story (first line = title). Stories end up in the Ideas page, in the "stories" group.
import crypto from 'node:crypto';

export const LANGS = ['si', 'en', 'ta'];
export const LABELS = {
  en: { name: 'Student stories (fiction)', final: 'Final thought', inspired: 'Inspired by' },
  si: { name: 'ශිෂ්‍ය කතා (ප්‍රබන්ධ)', final: 'අවසාන සිතුවිල්ල', inspired: 'ආභාසය' },
  ta: { name: 'மாணவர் கதைகள் (கற்பனை)', final: 'இறுதி சிந்தனை', inspired: 'ஆதாரம்' },
};
const FINAL = /^(අවසාන සිතුවිල්ල|ජීවන පාඩම|Final thought|Life lesson|இறுதி சிந்தனை|வாழ்க்கைப் பாடம்)\s*[:：]\s*/i;
const INSPIRED = /^(ආභාසය|සංකල්පය|Atomic Habits සංකල්පය|Inspired by|Concept|ஆதாரம்|கருத்து)\s*[:：]\s*/i;
const SKIP = /^(කතාව\s*[:：]\s*ප්‍රබන්ධයකි\.?|Story\s*[:：]\s*fiction\.?|!\[.*\]\(.*\))\s*$/i;
const HEAD = /^#{1,4}\s*(\d{1,3})\s*[\\.)]*\s*\.?\s*(.+)$/;
const MAX_TITLE = 120; const MAX_LINES = 120; const MAX_LINE = 1200; const MAX_STORIES = 25;

export const storyId = (lang, title) => `${lang}-${crypto.createHash('sha1').update(title.trim().toLowerCase()).digest('hex').slice(0, 12)}`;

export const DEFAULT_BOOK = 'Atomic Habits';

export function parseStories(text, lang, book = '') {
  const errors = [];
  if (!LANGS.includes(lang)) return { stories: [], errors: ['Choose a language.'] };
  const bookName = String(book || '').trim().slice(0, 80);
  if (!bookName) return { stories: [], errors: ['Write the name of the book these stories come from.'] };
  let raw = String(text || '').replace(/\r/g, '').replace(/\\\./g, '.');
  raw = raw.split(/\n.*(?:කොටස\s*\d+\s*අවසන්|Part\s*\d+\s*(?:is\s*)?(?:done|end))/i)[0]; // drop the chat's closing chatter
  const lines = raw.split('\n').map((l) => l.trim());
  const blocks = []; let cur = null;
  for (const l of lines) {
    const m = HEAD.exec(l);
    if (m && /^#{3,4}\s/.test(l)) { cur = { n: Number(m[1]), title: m[2].replace(/[*_`]/g, '').trim(), body: [] }; blocks.push(cur); } else if (cur) cur.body.push(l);
  }
  if (!blocks.length) { // one story: first non-empty line is the title
    const nonEmpty = lines.filter(Boolean);
    if (nonEmpty.length > 3) blocks.push({ n: 0, title: nonEmpty[0].replace(/^#+\s*/, '').replace(/[*_`]/g, ''), body: nonEmpty.slice(1) });
  }
  const stories = [];
  for (const b of blocks.slice(0, MAX_STORIES)) {
    let final = ''; let inspired = ''; const story = [];
    for (const l of b.body) {
      if (!l || SKIP.test(l) || /^[-_*]{3,}$/.test(l)) continue;
      if (FINAL.test(l)) final = l.replace(FINAL, '').trim();
      else if (INSPIRED.test(l)) inspired = l.replace(INSPIRED, '').trim();
      else story.push(l.replace(/^[*_]+|[*_]+$/g, ''));
    }
    const title = b.title.slice(0, MAX_TITLE);
    if (!title || story.length < 4) { errors.push(`"${title || b.n}" is too short to be a story (needs at least 4 lines).`); continue; }
    if (story.length > MAX_LINES || story.some((l) => l.length > MAX_LINE)) { errors.push(`"${title}" is too long.`); continue; }
    stories.push({ id: storyId(lang, title), lang, book: bookName, n: b.n, title, inspired: inspired.slice(0, 300), story, final: final.slice(0, 600) });
  }
  if (!stories.length && !errors.length) errors.push('No story found. Start each story with a line like "### 01. Title".');
  return { stories, errors };
}

export function storyToIdea(s, date) {
  // [title, body, date, book]
  const L = LABELS[s.lang] || LABELS.en;
  let body = s.story.join('\n');
  if (s.final) body += `\n\n💭 ${L.final}: ${s.final}`;
  if (s.inspired) body += `\n${s.final ? '' : '\n'}🏷 ${L.inspired}: ${s.inspired}`;
  return [s.title, body, date, s.book || DEFAULT_BOOK];
}

// ---- the daily set: up to `perDay` stories, from different books, at most `maxPerBook` from one book.
function seeded(seed) { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
function shuffle(list, rnd) { const a = [...list]; for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/** items: [{ title, body, book }]. Same day gives the same set for everybody; a new day gives a new one. */
export function dailyStories(items, day, perDay = 10, maxPerBook = 2) {
  const rnd = seeded(day * 2654435761);
  const byBook = new Map();
  for (const it of items) { if (!byBook.has(it.book)) byBook.set(it.book, []); byBook.get(it.book).push(it); }
  const books = shuffle([...byBook.keys()].sort(), rnd);
  const lists = new Map(books.map((b) => [b, shuffle(byBook.get(b), rnd)]));
  const out = [];
  for (let round = 0; round < maxPerBook; round += 1) { // first one story per book, then a second from books that have one
    for (const b of books) { if (out.length >= perDay) break; const pick = lists.get(b)[round]; if (pick) out.push(pick); }
  }
  // Not enough books yet to fill the day under the 2-per-book rule (for example only one book so far): fill up with what we have.
  if (out.length < perDay) { const left = books.flatMap((b) => lists.get(b).slice(maxPerBook)); for (const it of left) { if (out.length >= perDay) break; out.push(it); } }
  return out;
}

// ---- one paste with all three languages (ChatGPT's "ENGLISH VERSION / සිංහල අනුවාදය / தமிழ் பதிப்பு" layout) ----
const LANG_MARK = [['en', /ENGLISH VERSION/i], ['si', /සිංහල\s*අනුවාදය/], ['ta', /தமிழ்\s*பதிப்பு/]];
const SHARED_START = /Powerful Lesson|POWERFUL LESSON|24-Hour|Coming Next|NEXT STORY/i; // English-only closing sections, not part of the story
const clean = (l) => l.replace(/\\\./g, '.').replace(/\*\*/g, '').replace(/^[*-]\s+/, '• ').trim();

/** Returns { en: [story], si: [story], ta: [story] } for one pasted story (or several, each with "### STORY NN" in its header). */
export function parseMultiLanguage(text, book) {
  const bookName = String(book || '').trim().slice(0, 80);
  const out = { en: [], si: [], ta: [] };
  if (!bookName) return { stories: out, errors: ['Write the name of the book these stories come from.'] };
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  let n = 0; let topTitle = '';
  for (const l of lines) { const m = /^#{1,4}\s*STORY\s*(\d+)\s*[—–-]\s*(.+)$/i.exec(l); if (m) { n = Number(m[1]); topTitle = m[2].replace(/[*_`]/g, '').trim(); break; } }
  const marks = [];
  lines.forEach((l, i) => { for (const [lang, re] of LANG_MARK) if (/^#{1,4}\s/.test(l) && re.test(l)) marks.push({ lang, i }); });
  if (!marks.length) return { stories: out, errors: ['Could not find the three language sections (ENGLISH VERSION, සිංහල අනුවාදය, தமிழ் பதிப்பு).'] };
  const errors = [];
  marks.forEach((mk, k) => {
    let end = k + 1 < marks.length ? marks[k + 1].i : lines.length;
    const part = lines.slice(mk.i + 1, end);
    const cut = part.findIndex((l) => /^#{1,4}\s/.test(l) && SHARED_START.test(l));
    const body = (cut >= 0 ? part.slice(0, cut) : part);
    let title = ''; const story = [];
    for (const raw of body) {
      if (!raw || /^[-_*]{3,}$/.test(raw) || /^(🏷|📖)/.test(raw)) continue;
      const h = /^#{1,4}\s*(.+)$/.exec(raw);
      if (h) {
        const t = clean(h[1]).replace(/[*_`]/g, '').trim();
        const numbered = /^\d+\.\s*(.*)$/.exec(t);
        const label = numbered ? numbered[1] : t;
        const dash = /^(?:The Story|කතාව|கதை)\s*[—–-]\s*(.+)$/.exec(label); // "1. කතාව — <title>"
        if (!title && dash) { title = dash[1]; continue; }
        if (!title && /^(The Story|කතාව|கதை)$/i.test(label)) { continue; }
        if (!title && !story.length && !numbered && !/^[💡🔥]/u.test(t)) { title = t; continue; }
        if (!title && numbered) { continue; }
        story.push(''); story.push(t.startsWith('💡') || t.startsWith('🔥') || t.startsWith('💭') ? t : `▪ ${label}`); continue;
      }
      story.push(clean(raw));
    }
    const lines2 = story.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '').split('\n');
    const finalTitle = (title || (mk.lang === 'en' ? topTitle : '')).slice(0, MAX_TITLE);
    if (!finalTitle || lines2.filter(Boolean).length < 8) { errors.push(`${mk.lang.toUpperCase()}: could not read a title and story.`); return; }
    out[mk.lang].push({ id: storyId(mk.lang, finalTitle), lang: mk.lang, book: bookName, n, title: finalTitle, inspired: '', story: lines2, final: '' });
  });
  return { stories: out, errors };
}
