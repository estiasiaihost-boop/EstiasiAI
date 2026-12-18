import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSixSection, looksSixSection } from '../src/storyrules.js';

const story = (n = 18) => `කතාව ${n} — පාඩම් වීඩියෝ නැරඹීම නවතා හීනය ගොඩනඟන්න
ප්‍රධාන සංකල්ප: ක්‍රියාකාරී ඉගෙනීම · අරමුණු සහිත පුහුණුව · හැකියාවන් දියුණු කිරීම · ක්‍රියාවට නැංවීම
කතාව
${Array.from({ length: 10 }, (_, i) => `story line ${i + 1}`).join('\n\n')}
සැබෑ ජීවිතයේ උදාහරණයක්
example one
example two
මතක තබාගත යුතු ප්‍රබල ආදර්ශ පාඨ
🔥 "one"
🔥 "two"
🔥 "three"
🔥 "four"
අවසාන සිතුවිල්ල
final one
final two`;

test('a full 6-section story passes and is stored for the Ideas page', () => {
  assert.ok(looksSixSection(story()));
  const r = parseSixSection(story(), 'si', 'Atomic Habits');
  assert.deepEqual(r.errors, []);
  assert.equal(r.stories.length, 1);
  assert.equal(r.stories[0].n, 18);
  assert.match(r.stories[0].inspired, /ක්‍රියාකාරී ඉගෙනීම/);
  assert.ok(r.stories[0].final.includes('final one'));
  assert.equal(r.reports[0].counts.mottos, 4);
});
test('English headings work too', () => {
  const t = 'Story 3 — Name\nCore Concepts: a · b · c · d\nThe Story\n' + Array.from({ length: 9 }, (_, i) => `l${i}`).join('\n') + '\nReal-Life Example\nx\ny\nPowerful Mottos to Remember\n🔥 a\n🔥 b\n🔥 c\n🔥 d\nFinal Thought\nz';
  assert.deepEqual(parseSixSection(t, 'en', 'B').errors, []);
});
test('a missing section locks the story', () => {
  const t = story().replace(/අවසාන සිතුවිල්ල[\s\S]*$/, '');
  const r = parseSixSection(t, 'si', 'B');
  assert.ok(r.errors.length);
  assert.equal(r.stories.length, 0);
  assert.ok(r.reports[0].errors.some((e) => /Final Thought/.test(e)));
});
test('3 mottos is a warning, not a lock', () => {
  const r = parseSixSection(story().replace('🔥 "four"\n', ''), 'si', 'B');
  assert.deepEqual(r.errors, []);
  assert.ok(r.reports[0].warnings.some((w) => /Mottos/.test(w)));
});
test('two stories in one paste are checked one by one', () => {
  const r = parseSixSection(`${story(18)}\n\n${story(19).replace(/සැබෑ ජීවිතයේ[\s\S]*?(?=මතක)/, '')}`, 'si', 'B');
  assert.equal(r.reports.length, 2);
  assert.equal(r.reports[0].errors.length, 0);
  assert.ok(r.reports[1].errors.some((e) => /Real-Life Example/.test(e)));
});
