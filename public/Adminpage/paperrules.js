// Inspection of a paper before it is saved. Pure code, shared by the admin page (public/Adminpage/paperrules.js is a copy) and the server.
// Result: { errors: [], warnings: [], good: [] }. Any error locks the Save button. Warnings can be saved.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** Per subject: Section A (structured) and the essay sections with their question numbers and marks. */
export const RULES = {
  chemistry: { name: 'Chemistry', A: { count: 4, outOf: 100 }, essays: { B: { numbers: [5, 6, 7], outOf: 150 }, C: { numbers: [8, 9, 10], outOf: 150 } } },
  biology: { name: 'Biology', A: { count: 4, outOf: 100 }, essays: { B: { numbers: range(5, 10), outOf: 150 } } },
  physics: { name: 'Physics', A: { count: 4, outOf: 20 }, essays: { B: { numbers: range(5, 10), outOf: 30 } } },
};
export const MCQ_RULE = { count: 50, options: 5 };

const ruleFor = (subject) => RULES[String(subject || '').trim().toLowerCase()] || null;
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const marksOf = (p) => {
  const pts = Array.isArray(p?.points) ? p.points : [];
  const sum = pts.reduce((s, x) => s + (typeof x === 'object' && x && x.marks !== undefined ? Number(x.marks) : 1), 0);
  if (!pts.length) return 0;
  return p.marks === undefined ? sum : Math.min(Number(p.marks), sum);
};

export function inspectMcq(paper) {
  const errors = []; const warnings = []; const good = [];
  const qs = Array.isArray(paper?.questions) ? paper.questions : [];
  if (qs.length !== MCQ_RULE.count) errors.push(`The paper has ${qs.length} questions. An MCQ paper must have exactly ${MCQ_RULE.count}.`);
  else good.push(`${MCQ_RULE.count} questions.`);
  const seen = new Set();
  let okQ = 0;
  qs.forEach((q, i) => {
    const n = Number.isInteger(q?.number) ? q.number : i + 1;
    const bad = [];
    if (n !== i + 1) bad.push(`its number is ${n}, expected ${i + 1}`);
    if (seen.has(n)) bad.push('the number is repeated');
    seen.add(n);
    if (!text(q?.text) && !q?.image) bad.push('question text is missing');
    const opts = Array.isArray(q?.options) ? q.options.map(text) : [];
    if (opts.length !== MCQ_RULE.options) bad.push(`it has ${opts.length} options, it needs ${MCQ_RULE.options}`);
    else if (opts.some((o) => !o)) bad.push('an option is empty');
    const ans = Number(q?.answer);
    if (!Number.isInteger(ans) || ans < 1 || ans > MCQ_RULE.options) bad.push(`the answer must be 1 to ${MCQ_RULE.options}`);
    if (!text(q?.lesson)) bad.push('the lesson is missing');
    if (bad.length) errors.push(`Q${n}: ${bad.join('; ')}.`);
    else {
      okQ += 1;
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) warnings.push(`Q${n}: two options have the same text.`);
    }
  });
  if (qs.length && okQ === qs.length) good.push('Every question has text, 5 options, an answer (1-5) and a lesson.');
  return { errors, warnings, good };
}

export function inspectStructured(paper) {
  const errors = []; const warnings = []; const good = [];
  const rule = ruleFor(paper?.subject);
  const qs = Array.isArray(paper?.questions) ? paper.questions : [];
  if (!rule) warnings.push(`No marks rules are set for "${paper?.subject}". Only the basic checks ran.`);
  if (!qs.length) { errors.push('The paper has no questions.'); return { errors, warnings, good }; }
  const nums = qs.map((q) => q?.number);
  const sorted = [...nums].sort((a, b) => a - b);
  if (sorted.some((n, i) => !Number.isInteger(n) || n !== i + 1)) errors.push(`Question numbers must be 1, 2, 3 ... without gaps or repeats. Found: ${nums.join(', ')}.`);
  else good.push(`Questions numbered 1 to ${qs.length}.`);

  const secOf = (q) => (['A', 'B', 'C'].includes(q?.section) ? q.section : 'A');
  const A = qs.filter((q) => secOf(q) === 'A');
  if (rule) {
    if (A.length !== rule.A.count) errors.push(`Section A has ${A.length} questions. ${rule.name} needs exactly ${rule.A.count}.`);
    else good.push(`Section A: ${rule.A.count} questions.`);
    A.forEach((q) => { if (q.number > rule.A.count) errors.push(`Q${q.number} is in Section A but Section A is Q1 to Q${rule.A.count}.`); });
    const allowed = ['A', ...Object.keys(rule.essays)];
    for (const [sec, def] of Object.entries(rule.essays)) {
      const inSec = qs.filter((q) => secOf(q) === sec);
      if (!inSec.length) warnings.push(`Section ${sec} has no questions. ${rule.name} normally has Q${def.numbers[0]} to Q${def.numbers[def.numbers.length - 1]} there.`);
      else if (inSec.length !== def.numbers.length) warnings.push(`Section ${sec} has ${inSec.length} essays, ${def.numbers.length} is normal.`);
      inSec.forEach((q) => { if (!def.numbers.includes(q.number)) warnings.push(`Q${q.number} is in Section ${sec}; ${rule.name} Section ${sec} is usually Q${def.numbers[0]} to Q${def.numbers[def.numbers.length - 1]}.`); });
    }
    qs.forEach((q) => { if (!allowed.includes(secOf(q))) errors.push(`Q${q.number}: Section ${secOf(q)} does not exist for ${rule.name}.`); });
    const essayCount = qs.length - A.length;
    if (essayCount && Object.keys(rule.essays).every((s) => qs.some((q) => secOf(q) === s))) good.push(`Essays: ${essayCount}.`);
  }

  for (const q of qs) {
    const sec = secOf(q); const n = q?.number;
    const bad = [];
    if (!text(q?.lesson)) bad.push('the lesson is missing');
    const want = rule ? (sec === 'A' ? rule.A.outOf : rule.essays[sec]?.outOf) : undefined;
    const outOf = q?.outOf === undefined ? undefined : Number(q.outOf);
    if (want !== undefined) {
      if (outOf === undefined) bad.push(`outOf is missing, ${rule.name} Section ${sec} is out of ${want}`);
      else if (outOf !== want) bad.push(`outOf is ${outOf}, ${rule.name} Section ${sec} is out of ${want}`);
    }
    const parts = Array.isArray(q?.parts) ? q.parts : [];
    if (!parts.length) bad.push('it has no parts');
    const labels = parts.map((p) => text(p?.label));
    if (labels.some((l) => !l)) bad.push('a part has no label');
    if (new Set(labels).size !== labels.length) bad.push('two parts have the same label');
    parts.forEach((p) => {
      const pts = Array.isArray(p?.points) ? p.points : [];
      if (pts.length && pts.some((x) => !(typeof x === 'object' ? text(x?.text) : text(x)))) bad.push(`part ${text(p?.label) || '?'} has an empty marking point`);
      if (pts.length && !(marksOf(p) > 0)) bad.push(`part ${text(p?.label) || '?'} has no marks`);
    });
    // the letters of the parts go in order: (A), (B), (C) ... with none skipped
    const letters = [];
    labels.forEach((l) => { const m = /\(?([A-Za-z])\)?/.exec(l); if (m) { const L = m[1].toUpperCase(); if (letters[letters.length - 1] !== L) letters.push(L); } });
    const jumped = letters.some((L, i) => i > 0 && L.charCodeAt(0) !== letters[i - 1].charCodeAt(0) + 1);
    if (jumped) warnings.push(`Q${n}: the part letters are not in order (${letters.join(', ')}).`);
    const total = parts.reduce((s, p) => s + marksOf(p), 0);
    const target = outOf ?? want;
    if (target !== undefined && parts.length) {
      const diff = Math.abs(total - target);
      if (diff > 3) bad.push(`the marks of the parts add up to ${total}, but the question is out of ${target}`);
      else if (diff > 0) warnings.push(`Q${n}: the marks of the parts add up to ${total}, the question is out of ${target}.`);
    }
    if (bad.length) errors.push(`Q${n} (Section ${sec}): ${bad.join('; ')}.`);
  }
  if (!errors.length) good.push('Every question has parts, marking points and marks that add up.');
  return { errors, warnings, good };
}

export function inspectPaper(paper) {
  return paper?.type === 'structured' ? inspectStructured(paper) : inspectMcq(paper);
}
