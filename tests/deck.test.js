import { test } from 'node:test';
import assert from 'node:assert/strict';

import { currentSlot, slotsOfBattles, beyRecord, deckId } from '../app/js/core/deck.js';

test('牌組照順序輪流：1→2→3→1，平手不算輪到下一顆', () => {
  assert.equal(currentSlot([]), 0);
  const b = [
    { side: 1, type: 'spin' }, // 第 1 顆
    { side: 0 }, // 平手 → 重打仍用第 2 顆
    { side: 2, type: 'over' }, // 第 2 顆
    { side: 1, type: 'burst' }, // 第 3 顆
    { side: 2, type: 'spin' }, // 又回到第 1 顆
  ];
  assert.deepEqual(
    slotsOfBattles(b).map((x) => x.slot),
    [0, 1, 1, 2, 0],
  );
  assert.equal(currentSlot(b), 1);
  assert.equal(currentSlot(b.slice(0, 2)), 1); // 平手之後還是第 2 顆
});

test('每顆陀螺的勝負', () => {
  const d1 = [{ ref: 'A1' }, { ref: 'A2' }, { ref: 'A3' }];
  const d2 = [{ ref: 'B1' }, { ref: 'B2' }, { ref: 'B3' }];
  const b = [{ side: 1, type: 'xtreme' }, { side: 0 }, { side: 2, type: 'spin' }, { side: 1, type: 'over' }];
  const r = beyRecord(b, d1, d2);
  assert.deepEqual(r.get('A1'), { wins: 1, losses: 0 });
  assert.deepEqual(r.get('B1'), { wins: 0, losses: 1 });
  assert.deepEqual(r.get('A2'), { wins: 0, losses: 1 });
  assert.deepEqual(r.get('B2'), { wins: 1, losses: 0 });
  assert.deepEqual(r.get('A3'), { wins: 1, losses: 0 });
  assert.equal(deckId('t1', 'p2'), 't1_p2');
});
