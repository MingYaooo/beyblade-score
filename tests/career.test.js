import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as T from '../app/js/core/tournament.js';
import { computeCareers } from '../app/js/core/career.js';

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

test('生涯戰績：冠軍、勝敗、得失分、終結方式都正確累計', () => {
  // 4 人單敗，照順序：1 號 A 每場都用 Xtreme+Spin 贏（3+1=4）
  const t = T.createTournament(
    { name: '一', playerNames: ['A', 'B', 'C', 'D'], playerRosterIds: ['ra', 'rb', 'rc', null], format: 'single', settings: { seeding: 'order' } },
    rngFrom(1),
  );
  const win = [
    { side: 1, type: 'xtreme' },
    { side: 2, type: 'over' },
    { side: 1, type: 'spin' },
  ];
  const winP2 = win.map((b) => ({ ...b, side: b.side === 1 ? 2 : 1 }));
  for (;;) {
    const ready = T.getState(t).matches.filter((m) => m.status === 'ready');
    if (!ready.length) break;
    for (const m of ready) {
      // A（p1）一律贏；其他場次 p1 贏
      const aIsP2 = m.p2 === 'p1';
      T.recordResult(t, m.id, aIsP2 ? { score1: 2, score2: 4, mode: 'battle', battles: winP2 } : { score1: 4, score2: 2, mode: 'battle', battles: win });
    }
  }
  const st = T.getState(t);
  assert.equal(st.champion, 'p1');

  const c = computeCareers([t]);
  const a = c.get('ra');
  assert.equal(a.entered, 1);
  assert.equal(a.titles, 1);
  assert.equal(a.podiums, 1);
  assert.equal(a.bestPlace, 1);
  assert.equal(a.wins, 2);
  assert.equal(a.losses, 0);
  assert.equal(a.pf, 8);
  assert.equal(a.pa, 4);
  assert.deepEqual(a.finishes, { spin: 2, over: 0, burst: 0, xtreme: 2 });
  assert.deepEqual(a.conceded, { spin: 0, over: 2, burst: 0, xtreme: 0 });
  assert.equal(a.history[0].place, 1);
  // 沒有 rosterId 的玩家不會出現
  assert.equal(c.size, 3);
  // 敗者
  const totalLosses = ['rb', 'rc'].reduce((s, k) => s + c.get(k).losses, 0);
  assert.equal(totalLosses, 2);
});

test('生涯戰績：多場比賽累加、未結束的比賽不算名次', () => {
  const mk = (seed) =>
    T.createTournament({ name: 'x' + seed, playerNames: ['A', 'B', 'C'], playerRosterIds: ['ra', 'rb', 'rc'], format: 'roundrobin', settings: {} }, rngFrom(seed));
  const t1 = mk(1);
  const t2 = mk(2);
  for (const m of T.getState(t1).matches.filter((x) => x.status === 'ready')) T.recordResult(t1, m.id, { score1: 4, score2: 0 });
  const one = T.getState(t2).matches.find((x) => x.status === 'ready');
  T.recordResult(t2, one.id, { score1: 4, score2: 1 });
  const c = computeCareers([t1, t2]);
  let entered = 0;
  let titles = 0;
  let wins = 0;
  for (const v of c.values()) {
    entered += v.entered;
    titles += v.titles;
    wins += v.wins;
  }
  assert.equal(entered, 6);
  assert.equal(titles, 1);
  assert.equal(wins, 3 + 1);
  for (const v of c.values()) {
    const h2 = v.history.find((h) => h.name === 'x2');
    assert.equal(h2.place, null);
    assert.equal(h2.finished, false);
  }
});
