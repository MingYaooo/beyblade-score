import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as T from '../app/js/core/tournament.js';
import { seedOrder } from '../app/js/core/bracket.js';
import { roundRobinSchedule } from '../app/js/core/roundrobin.js';
import { scoreFromBattles, battleWinner } from '../app/js/core/scoring.js';

const BYE = T.BYE;

// 可重現的亂數
function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const names = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);

/** 把可打的比賽全部隨機打完，必要時產生下一輪 / 進決賽，直到結束 */
function playOut(t, rng, decide) {
  for (let guard = 0; guard < 500; guard++) {
    const st = T.getState(t);
    const ready = st.matches.filter((m) => m.status === 'ready');
    if (ready.length) {
      for (const m of ready) {
        const p1Wins = decide ? decide(m) : rng() < 0.5;
        const lose = Math.floor(rng() * m.target);
        T.recordResult(t, m.id, p1Wins ? { score1: m.target, score2: lose } : { score1: lose, score2: m.target });
      }
      continue;
    }
    if (st.action?.type === 'nextRound') T.nextRound(t);
    else if (st.action?.type === 'startPlayoff') T.startPlayoff(t);
    else return st;
  }
  throw new Error('比賽沒有結束');
}

test('計分：Spin 1 / Over 2 / Burst 2 / Xtreme 3，平手不計分', () => {
  const b = [
    { side: 1, type: 'spin' },
    { side: 2, type: 'xtreme' },
    { side: 0 },
    { side: 1, type: 'over' },
    { side: 1, type: 'burst' },
  ];
  assert.deepEqual(scoreFromBattles(b), [5, 3]);
  assert.equal(battleWinner(b, 4), 1);
  assert.equal(battleWinner(b.slice(0, 2), 4), 0);
});

test('標準種子排列', () => {
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

test('循環賽：每對玩家剛好交手一次', () => {
  for (let n = 2; n <= 10; n++) {
    const ids = names(n);
    const rounds = roundRobinSchedule(ids);
    const seen = new Set();
    for (const pairs of rounds) {
      const inRound = new Set();
      for (const [a, b] of pairs) {
        assert.ok(!inRound.has(a) && !inRound.has(b), '同一輪不能重複出場');
        inRound.add(a);
        inRound.add(b);
        if (b === BYE) continue;
        const key = [a, b].sort().join('|');
        assert.ok(!seen.has(key), `重複對戰 ${key}`);
        seen.add(key);
      }
    }
    assert.equal(seen.size, (n * (n - 1)) / 2);
  }
});

test('瑞士制：不重複對手、每人最多輪空一次、打滿設定輪數', () => {
  for (let n = 3; n <= 10; n++) {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = rngFrom(seed * 100 + n);
      const rounds = T.defaultSwissRounds(n);
      const t = T.createTournament({ name: 'x', playerNames: names(n), format: 'swiss', settings: { swissRounds: rounds } }, rng);
      const st = playOut(t, rng);
      assert.ok(st.finished);
      assert.equal(t.swissRound, rounds);
      const pairs = new Set();
      const byes = {};
      for (const m of st.main) {
        if (m.p2 === BYE) {
          byes[m.p1] = (byes[m.p1] || 0) + 1;
          continue;
        }
        const k = [m.p1, m.p2].sort().join('|');
        assert.ok(!pairs.has(k), `n=${n} seed=${seed} 重複對戰 ${k}`);
        pairs.add(k);
      }
      for (const c of Object.values(byes)) assert.equal(c, 1);
      // 每輪每人剛好出場一次
      for (let r = 1; r <= rounds; r++) {
        const ids = st.main.filter((m) => m.round === r).flatMap((m) => [m.p1, m.p2]).filter((x) => x !== BYE);
        assert.equal(new Set(ids).size, n);
        assert.equal(ids.length, n);
      }
    }
  }
});

test('瑞士制：第二輪勝者對勝者', () => {
  const rng = rngFrom(7);
  const t = T.createTournament({ name: 'x', playerNames: names(8), format: 'swiss', settings: { seeding: 'order' } }, rng);
  for (const m of T.getState(t).matches) T.recordResult(t, m.id, { score1: 4, score2: 1 });
  T.nextRound(t);
  const winners = new Set(T.getState(t).main.filter((m) => m.round === 1).map((m) => m.winner));
  for (const m of T.getState(t).main.filter((m) => m.round === 2)) {
    assert.equal(winners.has(m.p1), winners.has(m.p2), '第二輪應該同戰績互打');
  }
});

test('瑞士制排名：勝場相同時比 Buchholz', () => {
  const t = T.createTournament({ name: 'x', playerNames: names(4), format: 'swiss', settings: { swissRounds: 2, seeding: 'order' } }, rngFrom(1));
  // R1: P1 vs P2, P3 vs P4 → P1、P3 勝
  let st = T.getState(t);
  const r1 = st.main;
  for (const m of r1) T.recordResult(t, m.id, { score1: 4, score2: 0 });
  T.nextRound(t);
  st = T.getState(t);
  // R2: 勝者對勝者 (P1 vs P3)、敗者對敗者 (P2 vs P4)
  for (const m of st.main.filter((x) => x.round === 2)) T.recordResult(t, m.id, { score1: 4, score2: 2 });
  st = T.getState(t);
  assert.ok(st.finished);
  const order = st.standings.map((r) => r.id);
  assert.equal(order[0], 'p1');
  // P3 與 P2 同為 1 勝，P3 的對手（P4 0 勝、P1 2 勝）Buchholz=2；P2 的對手（P1 2 勝、P4 0 勝）=2 → 再比淨勝分
  assert.equal(st.standings[0].wins, 2);
  assert.equal(st.standings[3].wins, 0);
});

test('單敗淘汰：2~10 人都能打出冠軍，總場數 = 人數 - 1', () => {
  for (let n = 2; n <= 10; n++) {
    const rng = rngFrom(n);
    const t = T.createTournament({ name: 'x', playerNames: names(n), format: 'single', settings: {} }, rng);
    const st = playOut(t, rng);
    assert.ok(st.finished, `n=${n}`);
    assert.equal(st.doneCount, n - 1);
    assert.equal(st.ranking[0].place, 1);
    assert.equal(st.ranking.length, n);
    assert.equal(st.ranking.filter((r) => r.place === 1).length, 1);
  }
});

test('雙敗淘汰：3~10 人，每人輸兩場才淘汰，場數為 2n-2 或 2n-1', () => {
  for (let n = 3; n <= 10; n++) {
    for (let seed = 1; seed <= 15; seed++) {
      const rng = rngFrom(seed * 31 + n);
      const t = T.createTournament({ name: 'x', playerNames: names(n), format: 'double', settings: { grandFinalReset: true } }, rng);
      const st = playOut(t, rng);
      assert.ok(st.finished, `n=${n}`);
      assert.ok(st.doneCount === 2 * n - 2 || st.doneCount === 2 * n - 1, `n=${n} 場數 ${st.doneCount}`);
      const losses = {};
      for (const m of st.matches) if (m.status === 'done') losses[m.loser] = (losses[m.loser] || 0) + 1;
      for (const p of t.players) {
        const l = losses[p.id] || 0;
        if (p.id === st.champion) assert.ok(l <= 1);
        else assert.equal(l, 2, `n=${n} ${p.id} 輸了 ${l} 場`);
      }
      assert.equal(st.ranking.length, n);
      assert.equal(st.ranking[0].id, st.champion);
      assert.equal(st.ranking[1].place, 2);
    }
  }
});

test('雙敗：敗部冠軍贏總決賽 → 重打；勝部冠軍贏 → 直接結束', () => {
  const mk = (reset) => T.createTournament({ name: 'x', playerNames: names(4), format: 'double', settings: { seeding: 'order', grandFinalReset: reset } }, rngFrom(1));
  // 高種子 (p1) 一路贏到總決賽，總決賽輸
  const t = mk(true);
  const st1 = playOut(t, rngFrom(2), (m) => {
    if (m.bracket === 'GF') return false; // 敗部冠軍勝
    if (m.bracket === 'GF2') return true; // 勝部冠軍在重打中贏回
    return m.p1 === 'p1' ? true : m.p2 === 'p1' ? false : true;
  });
  assert.equal(st1.champion, 'p1');
  assert.equal(st1.matches.find((m) => m.id === 'GF2').status, 'done');

  const t2 = mk(true);
  const st2 = playOut(t2, rngFrom(2), (m) => (m.bracket === 'GF' ? true : true));
  assert.equal(st2.matches.find((m) => m.id === 'GF2').status, 'void');

  const t3 = mk(false);
  const st3 = playOut(t3, rngFrom(2), (m) => (m.bracket === 'GF' ? false : m.p1 === 'p1' ? true : m.p2 === 'p1' ? false : true));
  assert.ok(st3.finished);
  assert.notEqual(st3.champion, 'p1');
  assert.equal(st3.ranking.find((r) => r.id === 'p1').place, 2);
});

test('修改前面比賽的勝負會清除後續失效的結果', () => {
  const t = T.createTournament({ name: 'x', playerNames: names(4), format: 'single', settings: { seeding: 'order' } }, rngFrom(1));
  let st = T.getState(t);
  for (const m of st.matches.filter((x) => x.round === 1)) T.recordResult(t, m.id, { score1: 4, score2: 0 });
  st = T.getState(t);
  const fin = st.matches.find((m) => m.final);
  T.recordResult(t, fin.id, { score1: 4, score2: 3 });
  assert.ok(T.getState(t).finished);

  const first = st.matches.find((m) => m.round === 1);
  assert.equal(T.countAffected(t, first.id, (c) => T.recordResult(c, first.id, { score1: 0, score2: 4 })), 1);
  T.recordResult(t, first.id, { score1: 0, score2: 4 });
  st = T.getState(t);
  assert.ok(!st.finished);
  assert.equal(st.matches.find((m) => m.final).status, 'ready');
  assert.equal(t.results[fin.id], undefined);
});

test('瑞士制 + 前 4 名淘汰：冠軍來自決賽，第 5 名之後照積分', () => {
  const rng = rngFrom(9);
  const t = T.createTournament({ name: 'x', playerNames: names(8), format: 'swiss', settings: { topCut: 4, winPoints: 4, finalWinPoints: 7 } }, rng);
  const st = playOut(t, rng);
  assert.ok(st.finished);
  assert.equal(st.playoff.length, 3);
  assert.equal(st.playoff.find((m) => m.final).target, 7);
  assert.equal(st.playoff.find((m) => !m.final).target, 4);
  const places = st.ranking.map((r) => r.place);
  assert.deepEqual(places, [1, 2, 3, 3, 5, 6, 7, 8]);
  // 決賽階段的 4 人就是積分前 4
  const top4 = new Set(st.standings.slice(0, 4).map((r) => r.id));
  for (const r of st.ranking.slice(0, 4)) assert.ok(top4.has(r.id));
});

test('積分循環：全部打完後冠軍為積分第一', () => {
  for (let n = 2; n <= 10; n++) {
    const rng = rngFrom(n + 50);
    const t = T.createTournament({ name: 'x', playerNames: names(n), format: 'roundrobin', settings: {} }, rng);
    const st = playOut(t, rng);
    assert.ok(st.finished);
    assert.equal(st.doneCount, (n * (n - 1)) / 2);
    assert.equal(st.champion, st.standings[0].id);
  }
});

test('比分不能相同', () => {
  const t = T.createTournament({ name: 'x', playerNames: names(2), format: 'single', settings: {} }, rngFrom(1));
  const m = T.getState(t).matches[0];
  assert.throws(() => T.recordResult(t, m.id, { score1: 3, score2: 3 }));
});

test('積分循環：奇數人數的輪空不算勝場（還沒打時大家都是 0-0）', () => {
  const t = T.createTournament({ name: 'rr3', playerNames: ['A', 'B', 'C'], format: 'roundrobin', settings: {} });
  const st = T.getState(t);
  for (const r of st.standings) assert.equal(r.wins, 0);
  for (const s of st.stats.values()) assert.equal(s.wins, 0);
});
