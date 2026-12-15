import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreFromBattles, battleWinner, foulCount, makeFoul } from '../app/js/core/scoring.js';

test('同一局失誤兩次，對手 +1 分，次數歸零', () => {
  let b = [];
  b = [...b, makeFoul(b, 1)];
  assert.equal(foulCount(b, 1), 1);
  assert.deepEqual(scoreFromBattles(b), [0, 0]);
  b = [...b, makeFoul(b, 1)];
  assert.equal(b[1].pen, true);
  assert.deepEqual(scoreFromBattles(b), [0, 1]);
  assert.equal(foulCount(b, 1), 0);
});

test('分出勝負換下一局，失誤次數歸零；平手重打不歸零', () => {
  let b = [];
  b = [...b, makeFoul(b, 2)];
  b = [...b, { side: 0 }]; // 平手重打：同一局
  assert.equal(foulCount(b, 2), 1);
  b = [...b, { side: 1, type: 'spin' }]; // 分出勝負
  assert.equal(foulCount(b, 2), 0);
  b = [...b, makeFoul(b, 2)];
  assert.equal(b[b.length - 1].pen, undefined);
  assert.deepEqual(scoreFromBattles(b), [1, 0]);
});

test('兩位選手的失誤分開算，罰分也能直接拿下比賽', () => {
  let b = [{ side: 2, type: 'xtreme' }];
  b = [...b, makeFoul(b, 1), makeFoul([...b, { side: 0, foul: 1 }], 2)];
  assert.equal(foulCount(b, 1), 1);
  assert.equal(foulCount(b, 2), 1);
  b = [...b, makeFoul(b, 1)];
  assert.deepEqual(scoreFromBattles(b), [0, 4]);
  assert.equal(battleWinner(b, 4), 2);
});
