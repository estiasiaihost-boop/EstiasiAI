// Research programme: 10 topics, 52 weeks each, 7 days a week, 30 minutes a day.
// The admin pastes the TEXT the AI wrote (no JSON). This file cuts it into weeks and days and inspects it.
// A week that has a problem is "Fix" (locked), a small doubt is "Check" (warning).
export const TOPICS = [
  { n: 1, si: 'කෘත්‍රිම බුද්ධිය සහ අනාගත තාක්ෂණය', en: 'Artificial Intelligence & Future Technologies' },
  { n: 2, si: 'අභ්‍යවකාශ විද්‍යාව සහ විශ්වයේ රහස්', en: 'Space Science & Cosmology' },
  { n: 3, si: 'මානව මොළය, මනෝවිද්‍යාව සහ බුද්ධිය', en: 'Neuroscience, Psychology & Intelligence' },
  { n: 4, si: 'පරිසර විද්‍යාව සහ දේශගුණික විපර්යාස', en: 'Environmental Science & Climate Change' },
  { n: 5, si: 'ජාන විද්‍යාව සහ ජෛව තාක්ෂණය', en: 'Genetics & Biotechnology' },
  { n: 6, si: 'ලෝක ඉතිහාසය, පුරාවිද්‍යාව සහ ශිෂ්ටාචාර', en: 'History, Archaeology & Civilizations' },
  { n: 7, si: 'ආර්ථික විද්‍යාව, මූල්‍යය සහ ව්‍යවසායකත්වය', en: 'Economics, Finance & Entrepreneurship' },
  { n: 8, si: 'සයිබර් ආරක්ෂාව සහ ඩිජිටල් සමාජය', en: 'Cybersecurity & Digital Society' },
  { n: 9, si: 'උසස් විද්‍යාව සහ නව නිපැයුම්', en: 'Advanced Science & Innovation' },
  { n: 10, si: 'දර්ශනය, ආචාරධර්ම සහ මානව අනාගතය', en: 'Philosophy, Ethics & Future of Humanity' },
];
export const WEEKS = 52;
export const DAY_MINUTES = 30;
export const LIMITS = { item: 1500, weekChars: 60000, perUpload: 60 };

const DASH = '[–—-]';
const RE = {
  week: new RegExp(`^#{1,4}\\s*(?:සතිය|Week)\\s*(\\d{1,3})\\s*${DASH}\\s*(.+)$`, 'i'),
  goal: /^#{1,4}\s*(?:සතියේ ප්‍රධාන අරමුණ|Weekly Goal|Goal of the week)\s*$/i,
  question: /^(?:ප්‍රධාන පර්යේෂණ ප්‍රශ්නය|Main Research Question)\s*[:：]?\s*(.*)$/i,
  day: new RegExp(`^#{1,4}\\s*(?:දිනය|Day)\\s*(\\d{1,2})\\s*${DASH}\\s*(.+)$`, 'i'),
  part: new RegExp(`^(?:පළමු|ඊළඟ|අවසන්|First|Next|Last|Final)\\s*(?:විනාඩි|minutes?)\\s*(\\d{1,2})\\s*(?:${DASH}\\s*(.*))?$`, 'i'),
  output: /^(?:දෛනික ප්‍රතිඵලය|Daily Output)\s*[:：]?\s*(.*)$/i,
  handIn: new RegExp(`^(?:සතිය|Week)\\s*(\\d{1,3})\\s*${DASH}\\s*(?:අවසාන භාරදීම|Final Submission)\\s*$`, 'i'),
  skill: /^(?:සතිය|Week)\s*(\d{1,3})\s*(?:අවසානයේ ලබාගත යුතු හැකියාව|Skill at the end)\s*[:：]\s*(.*)$/i,
  minutesLine: /^(?:විනාඩි|minutes?)\s*\d{1,3}$/i,
};

/** One line of the AI's text, cleaned: pictures, links, bold marks and bullets removed. */
export function cleanLine(raw) {
  let l = String(raw).replace(/\r/g, '').trim();
  if (/^!\[[^\]]*\]\([^)]*\)\s*$/.test(l)) return '';
  l = l.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '').replace(/\\([.\-_()#*])/g, '$1');
  return l.trim();
}
const bullet = (l) => l.replace(/^(?:[*\-•]|\d+[.)])\s+/, '').trim();
const isBullet = (l) => /^(?:[*\-•]|\d+[.)])\s+/.test(l);

/** Cuts the pasted text into weeks. Returns [{ n, title, goal, question, days, handIn, skill, _problems }] (not checked yet). */
export function parseResearchText(text) {
  const lines = String(text || '').split('\n').map(cleanLine).filter(Boolean);
  const weeks = [];
  let week = null; let day = null; let part = null; let mode = null; // mode: goal | question | part | output | handIn
  const addTo = (arr, l) => { if (l) arr.push(isBullet(l) ? bullet(l) : l); };
  for (const l of lines) {
    let m;
    if ((m = RE.week.exec(l))) {
      week = { n: Number(m[1]), title: m[2].trim(), goal: [], question: [], days: [], handIn: [], skill: '' };
      weeks.push(week); day = null; part = null; mode = null; continue;
    }
    if (!week) continue;
    if (RE.goal.test(l)) { mode = 'goal'; continue; }
    if ((m = RE.question.exec(l)) && !day) { mode = 'question'; if (m[1]) week.question.push(m[1]); continue; }
    if ((m = RE.day.exec(l))) { day = { n: Number(m[1]), title: m[2].trim(), parts: [], output: [], minutes: null }; week.days.push(day); part = null; mode = 'day'; continue; }
    if (/^#{1,4}\s/.test(l)) { week = null; day = null; part = null; mode = null; continue; } // any other heading ends the week (progress tables, resources...)
    if (RE.handIn.test(l)) { mode = 'handIn'; day = null; part = null; continue; }
    if ((m = RE.skill.exec(l))) { week.skill = m[2].trim(); mode = null; continue; }
    if (day) {
      if (RE.minutesLine.test(l)) { day.minutes = Number(/\d+/.exec(l)[0]); continue; }
      if ((m = RE.part.exec(l))) { part = { minutes: Number(m[1]), label: (m[2] || '').trim(), items: [] }; day.parts.push(part); mode = 'part'; continue; }
      if ((m = RE.output.exec(l))) { mode = 'output'; if (m[1]) day.output.push(m[1]); continue; }
      if (mode === 'output') { addTo(day.output, l); continue; }
      if (mode === 'part' && part) { addTo(part.items, l); continue; }
      continue;
    }
    if (mode === 'goal') addTo(week.goal, l);
    else if (mode === 'question') addTo(week.question, l);
    else if (mode === 'handIn') addTo(week.handIn, l);
  }
  return weeks.map((w) => ({ ...w, goal: w.goal.join(' '), question: w.question.join(' ') }));
}

/** Checks one parsed week. Returns { n, title, errors, warnings, good }. */
export function inspectWeek(w) {
  const errors = []; const warnings = []; const good = [];
  const tooLong = [];
  if (!Number.isInteger(w.n) || w.n < 1 || w.n > WEEKS) errors.push(`Week number ${w.n} is not between 1 and ${WEEKS}.`);
  if (!w.title || w.title.length < 3) errors.push('The week has no name.');
  if (!w.goal) errors.push('"සතියේ ප්‍රධාන අරමුණ" (the goal of the week) is missing.');
  if (!w.question) errors.push('"ප්‍රධාන පර්යේෂණ ප්‍රශ්නය" (the main research question) is missing.');
  if (w.days.length !== 7) errors.push(`The week has ${w.days.length} day${w.days.length === 1 ? '' : 's'}, it needs exactly 7.`);
  const nums = w.days.map((d) => d.n);
  if (w.days.length && nums.join() !== w.days.map((_, i) => i + 1).join()) errors.push(`The days are numbered ${nums.join(', ')}. They must be 1 to 7 in order.`);
  let daysOk = 0;
  w.days.forEach((d, i) => {
    const tag = `Day ${d.n || i + 1}`;
    const bad = [];
    if (!d.title || d.title.length < 3) bad.push('has no name');
    const sum = d.parts.reduce((n, p) => n + p.minutes, 0);
    if (!d.parts.length) bad.push('has no time parts ("පළමු විනාඩි ...")');
    else if (sum !== DAY_MINUTES) bad.push(`parts add up to ${sum} minutes, they must be ${DAY_MINUTES}`);
    if (d.parts.length && d.parts.length !== (d.n === 7 ? 3 : 4)) warnings.push(`${tag} has ${d.parts.length} parts (usually ${d.n === 7 ? 3 : 4}).`);
    const empty = d.parts.filter((p) => !p.items.length).length;
    if (empty === d.parts.length && d.parts.length) bad.push('every time part is empty');
    else if (empty) warnings.push(`${tag} has ${empty} time part${empty === 1 ? '' : 's'} with no text.`);
    if (d.n !== 7 && !d.output.length) bad.push('"දෛනික ප්‍රතිඵලය" (daily output) is missing');
    for (const t of [...d.parts.flatMap((p) => p.items), ...d.output]) if (t.length > LIMITS.item) tooLong.push(tag);
    if (bad.length) errors.push(`${tag}: ${bad.join('; ')}.`); else daysOk += 1;
  });
  if (tooLong.length) errors.push(`A line is longer than ${LIMITS.item} characters in ${[...new Set(tooLong)].join(', ')}.`);
  if (!w.handIn.length) errors.push('"අවසාන භාරදීම" (the final hand-in list) is missing.');
  else if (w.handIn.length < 3) warnings.push(`The final hand-in has only ${w.handIn.length} item${w.handIn.length === 1 ? '' : 's'} (usually 4 to 6).`);
  if (!w.skill) errors.push('"අවසානයේ ලබාගත යුතු හැකියාව" (the skill at the end of the week) is missing.');
  const chars = JSON.stringify(w).length;
  if (chars > LIMITS.weekChars) errors.push(`The week is too big (${Math.round(chars / 1000)} KB).`);
  if (daysOk === 7) good.push('7 days, each 30 minutes, each with its parts and output.');
  if (w.goal && w.question) good.push('Goal and main research question are there.');
  if (w.handIn.length && w.skill) good.push(`Final hand-in (${w.handIn.length}) and the skill sentence are there.`);
  return { n: w.n, title: w.title, errors, warnings, good };
}

/**
 * Inspects a whole paste. `existing` = the week numbers the topic already has (to say Replace / New).
 * Returns { weeks (clean, ready to save), reports, errors, summary }. Any week with an error locks the whole upload.
 */
export function inspectResearchUpload(text, existing = []) {
  const parsed = parseResearchText(text);
  const reports = parsed.map((w) => ({ ...inspectWeek(w), replaces: existing.includes(w.n) }));
  const errors = [];
  if (!parsed.length) errors.push('No week found. Each week must start with a heading like "### සතිය 01 – Name".');
  if (parsed.length > LIMITS.perUpload) errors.push(`At most ${LIMITS.perUpload} weeks in one upload.`);
  const seen = new Map();
  for (const w of parsed) seen.set(w.n, (seen.get(w.n) || 0) + 1);
  for (const [n, c] of seen) if (c > 1) errors.push(`Week ${n} appears ${c} times in this paste.`);
  const locked = reports.filter((r) => r.errors.length);
  if (locked.length) errors.push(`Locked: ${locked.length} week${locked.length === 1 ? ' has' : 's have'} problems (${locked.map((r) => r.n).join(', ')}). Fix them and check again.`);
  return { weeks: errors.length ? [] : parsed, reports, errors };
}

/** Which of the 52 weeks a topic has. have = week numbers. */
export function coverage(have) {
  const set = new Set(have);
  const board = Array.from({ length: WEEKS }, (_, i) => set.has(i + 1));
  const missing = [];
  for (let i = 1; i <= WEEKS; i += 1) {
    if (set.has(i)) continue;
    const last = missing.at(-1);
    if (last && last[1] === i - 1) last[1] = i; else missing.push([i, i]);
  }
  return { board, count: set.size, complete: set.size === WEEKS, missing: missing.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)) };
}
