import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { cleanLine, coverage, inspectResearchUpload, parseResearchText, TOPICS } from '../src/research.js';

const sample = fs.readFileSync(new URL('./fixtures/ai-weeks-1-5.txt', import.meta.url), 'utf8');

test('10 topics', () => { assert.equal(TOPICS.length, 10); assert.deepEqual(TOPICS.map((t) => t.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); });

test('cleaning: pictures, links, bold and escapes', () => {
  assert.equal(cleanLine('![x](https://a.b/c.png)'), '');
  assert.equal(cleanLine('* [Google Scholar](https://scholar.google.com/?utm=1) – papers'), '* Google Scholar – papers');
  assert.equal(cleanLine('**bold** 1\\. two'), 'bold 1. two');
});

test('the real AI text for weeks 1 to 5 is cut into 5 weeks of 7 days and passes the inspection', () => {
  const r = inspectResearchUpload(sample);
  assert.deepEqual(r.errors, [], JSON.stringify(r.reports.filter((x) => x.errors.length), null, 1));
  assert.deepEqual(r.weeks.map((w) => w.n), [1, 2, 3, 4, 5]);
  for (const w of r.weeks) {
    assert.equal(w.days.length, 7);
    assert.ok(w.goal && w.question && w.handIn.length >= 4 && w.skill);
    for (const d of w.days) assert.equal(d.parts.reduce((n, p) => n + p.minutes, 0), 30);
    for (const d of w.days.slice(0, 6)) { assert.deepEqual(d.parts.map((p) => p.minutes), [5, 15, 5, 5]); assert.ok(d.output.length); }
    assert.equal(w.days[6].parts.length, 3); // week 5 of the AI text really is 10/15/5, still 30
  }
  assert.match(r.weeks[0].title, /කෘත්‍රිම බුද්ධිය යනු කුමක්ද/);
  assert.match(r.weeks[0].days[0].parts[1].items[0], /මූලාශ්‍ර/); // "find at least two reliable sources"
  assert.ok(!JSON.stringify(r.weeks).includes('images.openai.com'), 'no picture links are stored');
  assert.ok(!JSON.stringify(r.weeks).includes('ප්‍රගති'), 'the progress tables after week 5 are not part of week 5');
});

test('week numbers can be any, in any order (phase by phase)', () => {
  const one = sample.split(/\n(?=### සතිය 0[1-5] –)/).filter((x) => x.startsWith('### සතිය 03'))[0].replace(/\n### පළමු සති පහේ[\s\S]*$/, '');
  const r = inspectResearchUpload(one.replace('සතිය 03', 'සතිය 27').replace('සතිය 03 අවසානයේ', 'සතිය 27 අවසානයේ').replace('සතිය 03 – අවසාන', 'සතිය 27 – අවසාන'), [27]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.weeks[0].n, 27);
  assert.equal(r.reports[0].replaces, true);
});

test('problems lock the upload, each one said in words', () => {
  const broken = sample
    .replace(/### දිනය 04 –[^\n]*\n/, '') // a day removed from week 1
    .replace('අවසන් විනාඩි 05 – පර්යේෂණ සටහන් ලියන්න', 'අවසන් විනාඩි 10 – පර්යේෂණ සටහන් ලියන්න'); // 5+15+5+10 = 35
  const r = inspectResearchUpload(broken);
  assert.ok(r.errors.length && r.weeks.length === 0);
  const w1 = r.reports.find((x) => x.n === 1);
  assert.ok(w1.errors.some((e) => /exactly 7/.test(e)));
  assert.ok(w1.errors.some((e) => /1 to 7 in order|add up to 35/.test(e)));
  assert.ok(/Locked/.test(r.errors.at(-1)));
});

test('missing pieces are named', () => {
  const r = inspectResearchUpload(sample.replace(/සතිය 02 අවසානයේ ලබාගත යුතු හැකියාව:[^\n]*\n/, '').replace(/ප්‍රධාන පර්යේෂණ ප්‍රශ්නය:\n[^\n]*\n(?=\s*### දිනය 01 – කෘත්‍රිම බුද්ධියේ ආරම්භය)/, ''));
  const w2 = r.reports.find((x) => x.n === 2);
  assert.ok(w2.errors.some((e) => /skill at the end/.test(e)));
  assert.ok(w2.errors.some((e) => /main research question/.test(e)));
});

test('the same week twice in one paste, and nothing at all', () => {
  assert.ok(inspectResearchUpload(`${sample}\n${sample}`).errors.some((e) => /appears 2 times/.test(e)));
  assert.ok(inspectResearchUpload('hello').errors[0].includes('No week found'));
});

test('coverage board and the missing ranges', () => {
  const c = coverage([1, 2, 3, 4, 5, 27]);
  assert.equal(c.count, 6); assert.equal(c.complete, false);
  assert.deepEqual(c.missing, ['6-26', '28-52']);
  assert.equal(c.board[26], true); assert.equal(c.board[5], false);
  assert.equal(coverage(Array.from({ length: 52 }, (_, i) => i + 1)).complete, true);
});
