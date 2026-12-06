// Turns whatever Gemini produced (one or more JSON parts, plus a REPORT) and the marking scheme's
// answer key into ONE clean paper. Pure functions, no page access, so it is easy to test.

const LESSON_ALIASES = {
  'chemical basis of life': 'Chemical and Cellular Basis of Life', 'cell biology': 'Chemical and Cellular Basis of Life',
  'cellular basis of life': 'Chemical and Cellular Basis of Life', 'photosynthesis': 'Plant Form and Function',
  'respiration': 'Chemical and Cellular Basis of Life', 'animal form and function - part 1': 'Animal Form and Function',
  'animal form and function - part 2': 'Animal Form and Function', 'animal form and function part 1': 'Animal Form and Function',
  'animal form and function part 2': 'Animal Form and Function', 'molecular biology': MOLECULAR(), 'introduction': 'Introduction to Biology',
};
function MOLECULAR() { return 'Molecular Biology and Recombinant DNA Technology'; }
const fixLesson = (l) => LESSON_ALIASES[String(l || '').trim().toLowerCase()] || String(l || '').trim();

/** Every top-level {...} block in the text that parses as JSON. Fences and REPORT text between parts are ignored. */
export function extractObjects(text) {
  const found = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '{') { i++; continue; }
    let depth = 0, inStr = false, esc = false, j = i;
    for (; j < text.length; j++) {
      const c = text[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) break;
    }
    if (depth !== 0) { found.push({ error: `A JSON part that starts near character ${i} is cut off (no closing bracket).` }); break; }
    try { found.push({ value: JSON.parse(text.slice(i, j + 1)) }); } catch (e) { found.push({ error: `A JSON part near character ${i} is not valid JSON (${e.message.slice(0, 60)}).` }); }
    i = j + 1;
  }
  return found;
}

/** "1:3, 2-4, 3 5, Q4=2, 30: Any, 42: 1/5" -> Map(number -> 3 | 'skip') */
export function parseKey(text) {
  const key = new Map();
  const re = /(?:Q\s*)?(\d{1,3})\s*[:=\-.)\s]\s*(any|\d(?:\s*\/\s*\d)*)/gi;
  let m;
  while ((m = re.exec(text || ''))) {
    const n = Number(m[1]);
    const v = m[2].toLowerCase();
    key.set(n, /^\d$/.test(v) ? Number(v) : 'skip');
  }
  return key;
}

const norm = (s) => String(s || '').replace(/\s+/g, '').slice(0, 30);

export function prepare(jsonText, keyText) {
  const notes = [], errors = [];
  const parts = extractObjects(jsonText || '');
  parts.filter((p) => p.error).forEach((p) => errors.push(p.error));
  const objs = parts.filter((p) => p.value && Array.isArray(p.value.questions)).map((p) => p.value);
  if (!objs.length) return { errors: errors.length ? errors : ['No paper JSON found. Paste the JSON that Gemini gave.'], notes, paper: null };

  const head = objs[0];
  objs.slice(1).forEach((o, i) => { if (o.year !== head.year || o.subject !== head.subject || o.medium !== head.medium) notes.push(`Part ${i + 2} has a different year, subject or medium from part 1. Using part 1's.`); });

  const seen = new Map();
  let auto = 0;
  const all = [];
  objs.forEach((o) => o.questions.forEach((q) => {
    const k = norm(q.text);
    if (seen.has(k)) { notes.push(`A question that appeared twice was kept once (${String(q.text).slice(0, 25)}...).`); return; }
    seen.set(k, true);
    all.push({ ...q, number: Number.isInteger(q.number) ? q.number : null });
  }));
  if (all.some((q) => q.number === null)) { all.forEach((q) => { if (q.number === null) q.number = ++auto; }); notes.push('Some questions had no "number", so they were numbered in the order they came. The answer key then follows that order.'); }

  const key = parseKey(keyText);
  const out = [];
  for (const q of all.sort((a, b) => a.number - b.number)) {
    const k = key.get(q.number);
    if (k === 'skip') { notes.push(`Q${q.number} left out: the marking scheme has two answers or "Any".`); continue; }
    let answer = q.answer;
    if (k !== undefined) { if (k !== Number(answer)) notes.push(`Q${q.number}: answer ${answer} changed to ${k} (marking scheme).`); answer = k; }
    else if (key.size) notes.push(`Q${q.number}: no answer in the key, kept Gemini's ${answer}.`);
    const { number, needsImage, imageNote, ...rest } = q;
    out.push({ ...rest, answer, lesson: fixLesson(q.lesson), explanation: q.explanation || '', ...(needsImage && !q.image ? { _needsImage: imageNote || true } : {}) });
  }
  const nums = all.map((q) => q.number);
  const max = Math.max(...nums, 0);
  const missing = []; for (let n = 1; n <= max; n++) if (!nums.includes(n) && key.get(n) !== 'skip') missing.push(n);
  if (missing.length) notes.push(`Missing question numbers: ${missing.join(', ')}.`);
  const pics = out.filter((q) => q._needsImage).length;
  if (pics) notes.push(`${pics} question(s) need a picture. Add an "image" link to them, then upload again.`);
  out.forEach((q) => delete q._needsImage);
  return { errors, notes, paper: { year: head.year, subject: head.subject, medium: head.medium, type: head.type || 'mcq', questions: out } };
}

/**
 * Structured / essay papers (Paper II): merges Gemini's parts into one paper. Returns null when the text holds no
 * structured paper (so the MCQ path runs instead). Questions are joined by number (a later part replaces an earlier one).
 */
export function prepareStructured(jsonText) {
  const notes = [], errors = [];
  const parts = extractObjects(jsonText || '');
  const objs = parts.filter((p) => p.value && p.value.type === 'structured' && Array.isArray(p.value.questions)).map((p) => p.value);
  if (!objs.length) return null;
  parts.filter((p) => p.error).forEach((p) => errors.push(p.error));
  const head = objs[0];
  objs.slice(1).forEach((o, i) => { if (o.year !== head.year || o.subject !== head.subject || o.medium !== head.medium) notes.push(`Part ${i + 2} has a different year, subject or medium from part 1. Using part 1's.`); });
  const byNum = new Map();
  let next = 1;
  objs.forEach((o) => o.questions.forEach((q) => {
    let n = Number.isInteger(q.number) ? q.number : null;
    if (n === null) { while (byNum.has(next)) next += 1; n = next; notes.push(`A question had no "number"; it was numbered ${n}.`); }
    if (byNum.has(n)) notes.push(`Question ${n} came twice; the later one was kept.`);
    byNum.set(n, { ...q, number: n });
  }));
  const questions = [...byNum.values()].sort((a, b) => a.number - b.number).map((q) => ({
    ...q, lesson: fixLesson(q.lesson), parts: (Array.isArray(q.parts) ? q.parts : []).map((p) => (p && p.lesson ? { ...p, lesson: fixLesson(p.lesson) } : p)),
  }));
  const max = questions.length ? questions[questions.length - 1].number : 0;
  const missing = []; for (let n = 1; n <= max; n++) if (!byNum.has(n)) missing.push(n);
  if (missing.length) notes.push(`Missing question numbers: ${missing.join(', ')}.`);
  const pics = questions.reduce((n, q) => n + (q.needsImage && !q.image ? 1 : 0) + (q.parts || []).filter((p) => p && p.needsImage && !p.image).length, 0);
  if (pics) notes.push(`${pics} place(s) need a picture. Add an "image" link there, then upload again.`);
  const clean = questions.map(({ needsImage, imageNote, ...q }) => ({ ...q, parts: (q.parts || []).map((p) => { if (!p || typeof p !== 'object') return p; const { needsImage: _n, imageNote: _i, ...rest } = p; return rest; }) }));
  return { errors, notes, paper: { year: head.year, subject: head.subject, medium: head.medium, type: 'structured', ...(head.pdf ? { pdf: head.pdf } : {}), questions: clean } };
}
