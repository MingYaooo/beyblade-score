import { test } from 'node:test';
import assert from 'node:assert/strict';

import { beyRecord, deckId } from '../app/js/core/deck.js';

test('每顆陀螺的勝負：依每局記錄的陀螺，平手不算', () => {
  const b = [
    { side: 1, type: 'xtreme', b1: 'A1', b2: 'B1' },
    { side: 0, b1: 'A2', b2: 'B2' },
    { side: 2, type: 'spin', b1: 'A2', b2: 'B2' },
    { side: 1, type: 'over', b1: 'A1', b2: 'B3' },
  ];
  const r = beyRecord(b);
  assert.deepEqual(r.get('A1'), { wins: 2, losses: 0 });
  assert.deepEqual(r.get('A2'), { wins: 0, losses: 1 });
  assert.deepEqual(r.get('B2'), { wins: 1, losses: 0 });
  assert.deepEqual(r.get('B1'), { wins: 0, losses: 1 });
  assert.deepEqual(r.get('B3'), { wins: 0, losses: 1 });
});

test('沒記錄陀螺的局不影響', () => {
  const r = beyRecord([{ side: 1, type: 'spin' }]);
  assert.equal(r.size, 0);
  assert.equal(deckId('t1', 'p2'), 't1_p2');
});
