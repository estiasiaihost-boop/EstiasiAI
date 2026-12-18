// Inspection for the 6-section story format:
//   Story name, Core Concepts, The Story, Real-Life Example, Powerful Mottos to Remember, Final Thought.
// Headings may be Sinhala, English or Tamil. A story with a missing section is an ERROR (the admin page locks Add).
import { storyId } from './stories.js';

const H = {
  concepts: /^(ප්‍රධාන සංකල්ප|Core Concepts?|Key Concepts?|முக்கிய கருத்துக(?:ள்|ள்)?|முக்கிய கருத்து)\s*[:：]?\s*(.*)$/i,
  story: /^(කතාව|The Story|Story|கதை)\s*[:：]?\s*$/i,
  example: /^(සැබෑ ජීවිතයේ උදාහරණයක්?|Real[- ]Life Examples?|நிஜ வாழ்க்கை உதாரணம்?)\s*[:：]?\s*$/i,
  mottos: /^(මතක තබාගත යුතු ප්‍රබල ආදර්ශ පාඨ|Powerful Mottos? to Remember|Powerful Mottos?|நினைவில் கொள்ள வேண்டிய (?:சக்திவாய்ந்த|வலிமையான) [^\s]+(?: [^\s]+)?)\s*[:：]?\s*$/i,
  final: /^(අවසාන සිතුවිල්ල|Final Thoughts?|இறுதி சிந்தனை)\s*[:：]?\s*$/i,
};
const ORDER = ['concepts', 'story', 'example', 'mottos', 'final'];
export const NAMES = { title: 'Story name', concepts: 'Core Concepts', story: 'The Story', example: 'Real-Life Example', mottos: 'Powerful Mottos to Remember', final: 'Final Thought' };
const TITLE = /^#{0,4}\s*(?:කතාව|Story|கதை)\s*(\d+)\s*[—–:\-.]\s*(.+)$/i;
export const LIMITS = { story: [8, 120], example: [2, 40], mottos: [1, 8], final: [1, 30], concepts: [1, 12] };

const strip = (l) => l.replace(/^#{1,4}\s*/, '').replace(/\*\*/g, '').replace(/[*_`]/g, '').replace(/\\\./g, '.').trim();
const sectionOf = (raw) => {
  const l = strip(raw);
  for (const k of ORDER) { const m = H[k].exec(l); if (m) return { key: k, rest: (k === 'concepts' ? m[2] : '').trim() }; }
  return null;
};
/** How many of the 6-section headings does this text contain? (used to choose this format) */
export const looksSixSection = (text) => new Set(String(text || '').replace(/\r/g, '').split('\n').map((l) => sectionOf(l)?.key).filter(Boolean)).size >= 2;

/** Cut one pasted text into stories: each starts with a title line like "කතාව 18 — Name". One story without a number: first line = title. */
function splitStories(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  const blocks = []; let cur = null;
  for (const l of lines) {
    const m = TITLE.exec(strip(l).replace(/^/, ''));
    if (m && !sectionOf(l)) { cur = { n: Number(m[1]), title: strip(m[2]), body: [] }; blocks.push(cur); } else if (cur) cur.body.push(l);
  }
  if (!blocks.length) {
    const i = lines.findIndex(Boolean);
    if (i >= 0) blocks.push({ n: 0, title: strip(lines[i]), body: lines.slice(i + 1) });
  }
  return blocks;
}

const textLines = (arr) => arr.filter((l) => l && !/^[-_*]{3,}$/.test(l)).map((l) => l.replace(/\*\*/g, '').replace(/\\\./g, '.').trim());

/** Check one block. Returns { report, story|null }. */
function inspectBlock(b, lang, bookName) {
  const errors = []; const warnings = []; const good = [];
  const secs = Object.fromEntries(ORDER.map((k) => [k, null]));
  const seen = []; let cur = null;
  for (const raw of b.body) {
    const s = sectionOf(raw);
    if (s) {
      if (secs[s.key]) { errors.push(`${NAMES[s.key]} appears twice.`); cur = secs[s.key]; continue; }
      secs[s.key] = { lines: [] }; seen.push(s.key); cur = secs[s.key];
      if (s.rest) cur.lines.push(s.rest);
    } else if (cur) cur.lines.push(raw);
  }
  const title = b.title.slice(0, 120);
  if (!title) errors.push('The story name is missing (first line, like "කතාව 18 — Name").'); else good.push(`Story name: ${title}`);
  const data = {};
  for (const k of ORDER) {
    if (!secs[k]) { errors.push(`Section missing: ${NAMES[k]}.`); continue; }
    data[k] = textLines(secs[k].lines);
    const [min, max] = LIMITS[k]; const n = data[k].length;
    if (n < min) errors.push(`${NAMES[k]} is too short (${n} line${n === 1 ? '' : 's'}, needs at least ${min}).`);
    else if (n > max) errors.push(`${NAMES[k]} is too long (${n} lines, at most ${max}).`);
    else good.push(`${NAMES[k]}: ${n} line${n === 1 ? '' : 's'}.`);
    if (data[k].some((l) => l.length > 1200)) errors.push(`${NAMES[k]} has a line over 1200 characters.`);
  }
  const present = seen.filter((k) => ORDER.includes(k));
  if (present.join() !== ORDER.filter((k) => secs[k]).join()) warnings.push(`Sections are not in the usual order (${ORDER.map((k) => NAMES[k]).join(' > ')}).`);
  if (data.concepts) {
    const items = data.concepts.join(' · ').split(/\s*[·•,]\s*/).filter(Boolean);
    if (items.length !== 4) warnings.push(`Core Concepts has ${items.length} item${items.length === 1 ? '' : 's'} (usually 4, separated by "·").`);
  }
  if (data.mottos && data.mottos.length !== 4) warnings.push(`Powerful Mottos has ${data.mottos.length} line${data.mottos.length === 1 ? '' : 's'} (usually 4).`);
  if (data.mottos && data.mottos.some((l) => !/^[🔥"“]/u.test(l))) warnings.push('A motto does not start with 🔥 or a quote mark.');
  if (data.story && data.story.length < 15) warnings.push('The story is short (under 15 lines).');
  if (data.final && data.final.join(' ').length > 2000) errors.push('Final Thought is too long.');

  const counts = Object.fromEntries(ORDER.map((k) => [k, data[k]?.length || 0]));
  const report = { n: b.n, title, lang, errors, warnings, good, counts };
  if (errors.length) return { report, story: null };
  // Stored in the same shape the Ideas page already shows: story lines, "inspired" (concepts), "final".
  const L = { example: { si: 'සැබෑ ජීවිතයේ උදාහරණයක්', en: 'Real-life example', ta: 'நிஜ வாழ்க்கை உதாரணம்' }, mottos: { si: 'ආදර්ශ පාඨ', en: 'Powerful mottos', ta: 'வலிமையான மேற்கோள்கள்' } };
  const storyLines = [...data.story, '', `▪ ${L.example[lang] || L.example.en}`, ...data.example, '', `▪ ${L.mottos[lang] || L.mottos.en}`, ...data.mottos];
  return { report, story: { id: storyId(lang, title), lang, book: bookName, n: b.n, title, inspired: data.concepts.join(' · ').slice(0, 300), story: storyLines, final: data.final.join('\n').slice(0, 2000), sections: data } };
}

export function parseSixSection(text, lang, book = '') {
  const bookName = String(book || '').trim().slice(0, 80);
  if (!['si', 'en', 'ta'].includes(lang)) return { stories: [], reports: [], errors: ['Choose a language.'] };
  if (!bookName) return { stories: [], reports: [], errors: ['Write the name of the book these stories come from.'] };
  const blocks = splitStories(text).slice(0, 25);
  const stories = []; const reports = [];
  for (const b of blocks) { const r = inspectBlock(b, lang, bookName); reports.push(r.report); if (r.story) stories.push(r.story); }
  const errors = reports.some((r) => r.errors.length) ? [`Locked: ${reports.filter((r) => r.errors.length).length} stor${reports.filter((r) => r.errors.length).length === 1 ? 'y has' : 'ies have'} problems. Fix them and check again.`] : [];
  return { stories, reports, errors };
}
