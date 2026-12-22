import test from 'node:test';
import assert from 'node:assert/strict';
import { endState, fallbackPoints, leftTooLong, rowState, startState, toMin, weekFacts } from '../src/runrules.js';

test('start window: 10 min before to 10 min after is on time', () => {
  const s = toMin('07:00'); const e = toMin('09:00');
  assert.equal(startState(toMin('06:49'), s, e), 'early');
  assert.equal(startState(toMin('06:50'), s, e), 'ontime');
  assert.equal(startState(toMin('07:10'), s, e), 'ontime');
  assert.equal(startState(toMin('07:11'), s, e), 'late');
  assert.equal(startState(toMin('09:30'), s, e), 'late');
  assert.equal(startState(toMin('09:31'), s, e), 'missed');
});
test('end window: within 30 min after the end time', () => {
  assert.equal(endState(toMin('09:30'), toMin('09:00')), 'ontime');
  assert.equal(endState(toMin('09:31'), toMin('09:00')), 'late');
});
test('away for 5 minutes cancels', () => {
  assert.equal(leftTooLong(299999), false);
  assert.equal(leftTooLong(300000), true);
});
test('row states', () => {
  const base = { isToday: true, isPast: false, startMin: 420, endMin: 540 };
  assert.equal(rowState({ ...base, nowMin: 400 }), 'wait');
  assert.equal(rowState({ ...base, nowMin: 420 }), 'start');
  assert.equal(rowState({ ...base, nowMin: 430, run: { s: '07:10' } }), 'running');
  assert.equal(rowState({ ...base, nowMin: 430, run: { x: 1 } }), 'left');
  assert.equal(rowState({ ...base, nowMin: 430, done: true }), 'done');
  assert.equal(rowState({ ...base, nowMin: 600 }), 'missed');
  assert.equal(rowState({ isToday: false, isPast: false, nowMin: 0, startMin: 420, endMin: 540 }), 'future');
});
test('week facts and summary', () => {
  const ev = [{ key: 'a', title: 'Physics' }, { key: 'b', title: 'Maths' }];
  const f = weekFacts({ dates: ['2026-12-14', '2026-12-15'], eventsOf: () => ev, done: { '2026-12-14': ['a'] }, run: { '2026-12-14': { a: { s: '07:00', e: '09:00', ls: false, le: true } } }, extra: { '2026-12-15': [{ status: 'done', minutes: 30 }] } });
  assert.equal(f.planned, 4); assert.equal(f.done, 1); assert.equal(f.onTimeStart, 1); assert.equal(f.lateEnd, 1); assert.equal(f.extraDone, 1); assert.equal(f.extraMinutes, 30);
  assert.match(fallbackPoints(f)[0], /1 of 4/);
  assert.ok(Array.isArray(fallbackPoints(f)) && fallbackPoints(f).length >= 3);
});
