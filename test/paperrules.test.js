import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectMcq, inspectPaper, inspectStructured } from '../src/paperrules.js';
import { validateStructuredImport } from '../src/structured.js';

const mcq = (n = 50) => ({ year: 2022, subject: 'Chemistry', medium: 'English', type: 'mcq', questions: Array.from({ length: n }, (_, i) => ({ number: i + 1, text: `Q${i + 1}`, options: ['a', 'b', 'c', 'd', 'e'], answer: (i % 5) + 1, lesson: 'Atomic structure' })) });
const part = (label, marks) => ({ label, text: 'x', points: Array.from({ length: Math.ceil(marks / 25) }, (_, i) => ({ text: 'p', marks: i < Math.floor(marks / 25) ? 25 : marks - 25 * Math.floor(marks / 25) })).filter((x) => x.marks > 0) });
const question = (number, section, outOf, parts = null) => ({ number, section, lesson: 'L', outOf, parts: parts || [part('(A)', outOf / 2), part('(B)', outOf / 2)] });
const chem = () => ({ year: 2022, subject: 'Chemistry', medium: 'English', type: 'structured', questions: [
  ...[1, 2, 3, 4].map((n) => question(n, 'A', 100)), ...[5, 6, 7].map((n) => question(n, 'B', 150)), ...[8, 9, 10].map((n) => question(n, 'C', 150))] });

test('a good MCQ paper passes', () => {
  const r = inspectMcq(mcq());
  assert.deepEqual(r.errors, []);
});
test('MCQ: 49 questions, a missing answer, 4 options are locked', () => {
  assert.ok(inspectMcq(mcq(49)).errors.some((e) => /49 questions/.test(e)));
  const p = mcq(); p.questions[11].answer = undefined; p.questions[30].options.pop();
  const r = inspectMcq(p);
  assert.ok(r.errors.some((e) => /^Q12:.*answer/.test(e)));
  assert.ok(r.errors.some((e) => /^Q31:.*4 options/.test(e)));
});
test('Chemistry structured with sections A, B and C passes', () => {
  const r = inspectStructured(chem());
  assert.deepEqual(r.errors, []);
});
test('structured: 3 questions in A, wrong outOf and a gap are locked', () => {
  const p = chem(); p.questions = p.questions.filter((q) => q.number !== 3);
  const r = inspectStructured(p);
  assert.ok(r.errors.some((e) => /gaps/.test(e)));
  assert.ok(r.errors.some((e) => /Section A has 3/.test(e)));
  const q = chem(); q.questions[0].outOf = 80;
  assert.ok(inspectStructured(q).errors.some((e) => /outOf is 80/.test(e)));
});
test('structured: marks that do not add up are locked, a small gap is a warning', () => {
  const big = chem(); big.questions[1].parts = [part('(A)', 10)];
  assert.ok(inspectStructured(big).errors.some((e) => /add up to 10/.test(e)));
  const small = chem(); small.questions[5].parts = [part('(A)', 75), part('(B)', 73)];
  const r = inspectStructured(small);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => /add up to 148/.test(w)));
});
test('essay count can differ without locking (warning only)', () => {
  const p = chem(); p.questions = p.questions.filter((q) => q.number !== 10);
  const r = inspectStructured(p);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => /Section C has 2/.test(w)));
});
test('Physics is out of 20 and 30', () => {
  const p = { year: 2022, subject: 'Physics', medium: 'English', type: 'structured', questions: [...[1, 2, 3, 4].map((n) => question(n, 'A', 20)), ...[5, 6, 7, 8, 9, 10].map((n) => question(n, 'B', 30))] };
  assert.deepEqual(inspectPaper(p).errors, []);
  p.questions[0].outOf = 100;
  assert.ok(inspectPaper(p).errors.length > 0);
});
test('the server accepts section C', () => {
  const r = validateStructuredImport(chem());
  assert.deepEqual(r.errors, []);
  assert.equal(r.value.paper.sections.C, 3);
});
