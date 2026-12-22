import test from 'node:test';
import assert from 'node:assert/strict';
import { trainState } from '../public/trainstate.js';

const T = '2026-12-14';
const day = (date, done, total) => Array.from({ length: total }, (_, i) => ({ date, status: i < done ? 'done' : 'pending' }));

test('no tasks: the train is healthy and slow', () => {
  const s = trainState([], T);
  assert.equal(s.stage, 'train');
  assert.equal(s.speedName, 'slow');
});

test('missed days break the train step by step, then it is scrap', () => {
  const missed = (n) => Array.from({ length: n }, (_, i) => day(`2026-12-${String(13 - i).padStart(2, '0')}`, 0, 3)).flat();
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => trainState(missed(n), T).stage), ['scratch', 'tyres', 'fire', 'pushed', 'scrap', 'scrap']);
});

test('days with no tasks change nothing', () => {
  assert.equal(trainState(day('2026-12-10', 0, 2), T).stage, 'scratch');
});

test('working again rebuilds: walk, run, cart, engine, train', () => {
  const broken = [10, 11, 12, 13].flatMap((d) => day(`2026-12-${d}`, 0, 2)).concat(day('2026-12-09', 0, 2)); // scrap
  const stages = [];
  let tasks = broken;
  for (let d = 14; d <= 18; d += 1) {
    tasks = tasks.concat(day(`2026-12-${d}`, 1, 2));
    stages.push(trainState(tasks, `2026-12-${d}`).stage);
  }
  assert.deepEqual(stages, ['walk', 'cycle', 'cart', 'engine', 'train']);
});

test('a scratched train is fixed by one working day', () => {
  assert.equal(trainState(day('2026-12-13', 0, 2).concat(day(T, 1, 2)), T).stage, 'train');
});

test('speed follows how much of today is done', () => {
  assert.equal(trainState(day(T, 4, 5), T).speedName, 'fast');
  assert.equal(trainState(day(T, 3, 5), T).speedName, 'normal');
  assert.equal(trainState(day(T, 1, 5), T).speedName, 'slow');
});

test('today with nothing done yet does not count as a missed day', () => {
  assert.equal(trainState(day(T, 0, 3), T).stage, 'train');
});
