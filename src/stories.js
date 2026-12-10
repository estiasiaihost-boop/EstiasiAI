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

export function parseStories(text, lang) {
  const errors = [];
  if (!LANGS.includes(lang)) return { stories: [], errors: ['Choose a language.'] };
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
    stories.push({ id: storyId(lang, title), lang, n: b.n, title, inspired: inspired.slice(0, 300), story, final: final.slice(0, 600) });
  }
  if (!stories.length && !errors.length) errors.push('No story found. Start each story with a line like "### 01. Title".');
  return { stories, errors };
}

export function storyToIdea(s, date) {
  const L = LABELS[s.lang] || LABELS.en;
  let body = s.story.join('\n');
  if (s.final) body += `\n\n💭 ${L.final}: ${s.final}`;
  if (s.inspired) body += `\n${s.final ? '' : '\n'}🏷 ${L.inspired}: ${s.inspired}`;
  return [s.title, body, date];
}
