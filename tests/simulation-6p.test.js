// 6 人、先到 4 分的大量模擬：檢查各賽制在各種情況下有沒有邏輯衝突
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as T from '../app/js/core/tournament.js';
import { FINISHES, FINISH_ORDER, scoreFromBattles, battleWinner } from '../app/js/core/scoring.js';

const BYE = T.BYE;
const N = 6;
const TARGET = 4;
const RUNS = 300;
const NAMES = ['小明', '阿豪', 'Kevin', '小美', '阿傑', 'Leo'];

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** 用真實的逐局方式打一場：隨機終結方式、偶爾平手，直到有人到 target */
function playBattles(rng, target, p1Strength = 0.5) {
  const battles = [];
  while (!battleWinner(battles, target)) {
    if (rng() < 0.08) {
      battles.push({ side: 0 });
      continue;
    }
    const side = rng() < p1Strength ? 1 : 2;
    battles.push({ side, type: FINISH_ORDER[Math.floor(rng() * 4)] });
  }
  const [score1, score2] = scoreFromBattles(battles);
  return { score1, score2, mode: 'battle', battles };
}

/** 不同勝負傾向：random 隨機 / favorite 高種子必勝 / upset 低種子必勝 / skill 依實力機率 */
function makeDecider(style, t, rng) {
  const seed = Object.fromEntries(t.players.map((p) => [p.id, p.seed]));
  return (m) => {
    if (style === 'favorite') return seed[m.p1] < seed[m.p2] ? 0.97 : 0.03;
    if (style === 'upset') return seed[m.p1] > seed[m.p2] ? 0.97 : 0.03;
    if (style === 'skill') return 0.5 + (seed[m.p2] - seed[m.p1]) * 0.08;
    return 0.5;
  };
}

/** 檢查目前狀態下的通用不變量 */
function checkInvariants(t, st, ctx) {
  const ids = new Set(t.players.map((p) => p.id));
  const busy = new Map();
  for (const m of st.matches) {
    // 不會自己打自己
    if (m.p1 && m.p2 && m.p1 !== BYE) assert.notEqual(m.p1, m.p2, `${ctx} ${m.id} 自己打自己`);
    // 對戰者一定是合法玩家
    for (const p of [m.p1, m.p2]) if (p !== undefined && p !== BYE) assert.ok(ids.has(p), `${ctx} ${m.id} 未知玩家 ${p}`);
    // 分數門檻
    const expect = m.final ? t.settings.finalWinPoints : t.settings.winPoints;
    assert.equal(m.target, expect, `${ctx} ${m.id} 目標分數`);
    if (m.status === 'done') {
      const r = m.result;
      assert.notEqual(r.score1, r.score2, `${ctx} ${m.id} 同分`);
      assert.equal(r.winner, r.score1 > r.score2 ? m.p1 : m.p2, `${ctx} ${m.id} 勝者與比分不符`);
      assert.ok(Math.max(r.score1, r.score2) >= m.target, `${ctx} ${m.id} 勝方未達 ${m.target} 分`);
      assert.ok(Math.min(r.score1, r.score2) < m.target, `${ctx} ${m.id} 敗方也到達目標分`);
      if (r.mode === 'battle') assert.deepEqual(scoreFromBattles(r.battles), [r.score1, r.score2], `${ctx} ${m.id} 逐局紀錄與比分不符`);
    }
    // 同一時間一個人不會有兩場可打的比賽（積分循環刻意開放所有輪次自由打，除外）
    if (m.status === 'ready' && t.format !== 'roundrobin') {
      for (const p of [m.p1, m.p2]) {
        assert.ok(!busy.has(p), `${ctx} ${p} 同時在 ${busy.get(p)} 與 ${m.id} 待打`);
        busy.set(p, m.id);
      }
    }
  }
  // 結果紀錄都對應到已完成的比賽
  const doneIds = new Set(st.matches.filter((m) => m.status === 'done').map((m) => m.id));
  for (const id of Object.keys(t.results)) assert.ok(doneIds.has(id), `${ctx} 殘留失效結果 ${id}`);
  // 冠軍出現 ⇔ 沒有可打的比賽、也沒有下一步
  if (st.finished) {
    assert.equal(st.readyCount, 0, `${ctx} 已有冠軍卻還有比賽可打`);
    assert.equal(st.action, null, `${ctx} 已有冠軍卻還有下一步`);
    assert.ok(ids.has(st.champion), `${ctx} 冠軍不是玩家`);
  }
  // 排名表依規則排序
  if (st.standings) {
    const crit = t.format === 'swiss' ? ['wins', 'buchholz', 'diff'] : ['wins', 'diff', 'pf'];
    for (let i = 1; i < st.standings.length; i++) {
      const a = st.standings[i - 1];
      const b = st.standings[i];
      for (const k of crit) {
        if (a[k] !== b[k]) {
          assert.ok(a[k] > b[k], `${ctx} 排名 ${a.name}/${b.name} 的 ${k} 順序錯誤`);
          break;
        }
      }
    }
    // Buchholz 重算驗證
    const wins = Object.fromEntries(st.standings.map((r) => [r.id, r.wins]));
    for (const r of st.standings) assert.equal(r.buchholz, r.opps.reduce((s, o) => s + wins[o], 0), `${ctx} ${r.name} Buchholz 錯誤`);
    // 勝場總和 = 已完成場數 + 輪空數
    const totalW = st.standings.reduce((s, r) => s + r.wins, 0);
    const totalL = st.standings.reduce((s, r) => s + r.losses, 0);
    const mainDone = st.main.filter((m) => m.status === 'done').length;
    const mainBye = st.main.filter((m) => m.status === 'bye').length;
    assert.equal(totalW, mainDone + mainBye, `${ctx} 勝場總和不符`);
    assert.equal(totalL, mainDone, `${ctx} 敗場總和不符`);
  }
}

/** 打完整場（含下一輪、進決賽），每一步都檢查不變量；可插入「中途改結果」等事件 */
function playOut(t, rng, decide, { onStep } = {}) {
  let step = 0;
  for (let guard = 0; guard < 400; guard++) {
    const st = T.getState(t);
    checkInvariants(t, st, `[${t.format} step${step}]`);
    onStep?.(t, st, step, rng);
    const st2 = T.getState(t);
    const ready = st2.matches.filter((m) => m.status === 'ready');
    if (ready.length) {
      const m = ready[Math.floor(rng() * ready.length)]; // 打的順序也隨機
      T.recordResult(t, m.id, playBattles(rng, m.target, decide(m)));
      step++;
      continue;
    }
    if (st2.action?.type === 'nextRound') T.nextRound(t);
    else if (st2.action?.type === 'startPlayoff') T.startPlayoff(t);
    else {
      checkInvariants(t, st2, `[${t.format} end]`);
      return st2;
    }
  }
  throw new Error('比賽卡住，無法結束');
}

function checkFinal(t, st, ctx) {
  assert.ok(st.finished, `${ctx} 沒有產生冠軍`);
  // 名次表：6 人都在、不重複、從 1 開始
  assert.equal(st.ranking.length, N, `${ctx} 名次人數`);
  assert.equal(new Set(st.ranking.map((r) => r.id)).size, N, `${ctx} 名次有重複玩家`);
  assert.equal(st.ranking[0].id, st.champion, `${ctx} 第一名不是冠軍`);
  assert.equal(st.ranking.filter((r) => r.place === 1).length, 1, `${ctx} 第一名不只一人`);
  for (let i = 1; i < st.ranking.length; i++) assert.ok(st.ranking[i].place >= st.ranking[i - 1].place, `${ctx} 名次未排序`);
  // 名次編號合理（並列後跳號），例如 1,2,3,3,5,5
  st.ranking.forEach((r, i) => {
    const better = st.ranking.filter((q) => q.place < r.place).length;
    assert.equal(r.place, better + 1, `${ctx} 名次編號錯誤`);
  });
  // 匯出 / 匯入後狀態一致
  const copy = JSON.parse(JSON.stringify(t));
  const st2 = T.getState(copy);
  assert.equal(st2.champion, st.champion, `${ctx} 匯入後冠軍不同`);
  assert.deepEqual(st2.ranking, st.ranking, `${ctx} 匯入後名次不同`);
}

const STYLES = ['random', 'favorite', 'upset', 'skill'];

test('6 人瑞士制（預設 3 輪）× 不接 / 前 2 / 前 4 × 隨機 / 照順序', () => {
  let runs = 0;
  for (const topCut of [0, 2, 4]) {
    for (const seeding of ['random', 'order']) {
      for (let i = 0; i < RUNS; i++) {
        const rng = rngFrom(i * 7919 + topCut * 13 + (seeding === 'order' ? 1 : 0));
        const t = T.createTournament({ name: 's', playerNames: NAMES, format: 'swiss', settings: { winPoints: TARGET, finalWinPoints: TARGET, topCut, seeding } }, rng);
        assert.equal(t.settings.swissRounds, 3);
        const st = playOut(t, rng, makeDecider(STYLES[i % 4], t, rng));
        const ctx = `swiss cut=${topCut} ${seeding} #${i}`;
        checkFinal(t, st, ctx);
        // 3 輪 × 3 場、6 人偶數無輪空
        assert.equal(st.main.length, 9, ctx);
        assert.equal(st.main.filter((m) => m.status === 'bye').length, 0, ctx);
        const pairs = st.main.map((m) => [m.p1, m.p2].sort().join('|'));
        assert.equal(new Set(pairs).size, 9, `${ctx} 重複對戰`);
        for (let r = 1; r <= 3; r++) {
          const inRound = st.main.filter((m) => m.round === r).flatMap((m) => [m.p1, m.p2]);
          assert.equal(new Set(inRound).size, 6, `${ctx} 第 ${r} 輪有人沒排到或重複`);
        }
        // 決賽成員 = 積分前 N 名
        if (topCut) {
          const top = new Set(st.standings.slice(0, topCut).map((r) => r.id));
          const inPlayoff = new Set(st.playoff.flatMap((m) => [m.p1, m.p2]).filter((x) => x && x !== BYE));
          assert.deepEqual([...inPlayoff].sort(), [...top].sort(), `${ctx} 決賽成員不是前 ${topCut} 名`);
          assert.equal(st.playoff.filter((m) => m.status === 'done').length, topCut - 1, ctx);
          const places = st.ranking.map((r) => r.place);
          assert.deepEqual(places, topCut === 4 ? [1, 2, 3, 3, 5, 6] : [1, 2, 3, 4, 5, 6], ctx);
        } else {
          assert.equal(st.champion, st.standings[0].id, ctx);
          assert.deepEqual(st.ranking.map((r) => r.place), [1, 2, 3, 4, 5, 6], ctx);
        }
        runs++;
      }
    }
  }
  assert.equal(runs, RUNS * 6);
});

test('6 人瑞士制：手動加到 4、5 輪時是否會被迫重複對戰', () => {
  const report = {};
  for (const rounds of [4, 5]) {
    let rematchRuns = 0;
    for (let i = 0; i < RUNS; i++) {
      const rng = rngFrom(i * 31 + rounds);
      const t = T.createTournament({ name: 's', playerNames: NAMES, format: 'swiss', settings: { winPoints: TARGET, swissRounds: rounds } }, rng);
      const st = playOut(t, rng, makeDecider(STYLES[i % 4], t, rng));
      checkFinal(t, st, `swiss rounds=${rounds} #${i}`);
      assert.equal(t.swissRound, rounds);
      const pairs = st.main.map((m) => [m.p1, m.p2].sort().join('|'));
      if (new Set(pairs).size !== pairs.length) rematchRuns++;
    }
    report[rounds] = rematchRuns;
  }
  console.log('  瑞士制 6 人重複對戰次數（每種 300 場）：', JSON.stringify(report));
  assert.equal(report[4], 0, '4 輪不應出現重複對戰');
  assert.equal(report[5], 0, '5 輪（=全員互打）不應出現重複對戰');
});

test('6 人積分循環 × 不接 / 前 2 / 前 4', () => {
  for (const topCut of [0, 2, 4]) {
    for (let i = 0; i < RUNS; i++) {
      const rng = rngFrom(i * 104729 + topCut);
      const t = T.createTournament({ name: 'r', playerNames: NAMES, format: 'roundrobin', settings: { winPoints: TARGET, topCut } }, rng);
      const st = playOut(t, rng, makeDecider(STYLES[i % 4], t, rng));
      const ctx = `rr cut=${topCut} #${i}`;
      checkFinal(t, st, ctx);
      assert.equal(st.main.length, 15, ctx);
      assert.equal(new Set(st.main.map((m) => [m.p1, m.p2].sort().join('|'))).size, 15, `${ctx} 對戰重複`);
      assert.equal(Math.max(...st.main.map((m) => m.round)), 5, ctx);
      for (const r of st.standings) assert.equal(r.played, 5, `${ctx} ${r.name} 場數`);
    }
  }
});

test('6 人單敗淘汰：輪空給 1、2 號種子，名次 1,2,3,3,5,5', () => {
  for (const seeding of ['random', 'order']) {
    for (let i = 0; i < RUNS; i++) {
      const rng = rngFrom(i * 271 + (seeding === 'order' ? 5 : 0));
      const t = T.createTournament({ name: 'e', playerNames: NAMES, format: 'single', settings: { winPoints: TARGET, finalWinPoints: TARGET, seeding } }, rng);
      const ctx = `single ${seeding} #${i}`;
      const first = T.getState(t).main.filter((m) => m.round === 1);
      const byeSeeds = first.filter((m) => m.status === 'bye').map((m) => t.players.find((p) => p.id === m.winner).seed).sort();
      assert.deepEqual(byeSeeds, [1, 2], `${ctx} 輪空應給 1、2 號種子`);
      const st = playOut(t, rng, makeDecider(STYLES[i % 4], t, rng));
      checkFinal(t, st, ctx);
      assert.equal(st.doneCount, 5, ctx);
      assert.deepEqual(st.ranking.map((r) => r.place), [1, 2, 3, 3, 5, 5], ctx);
      // 冠軍不敗、其他人恰好輸一場
      for (const p of t.players) {
        const l = st.matches.filter((m) => m.status === 'done' && m.loser === p.id).length;
        assert.equal(l, p.id === st.champion ? 0 : 1, `${ctx} ${p.name} 敗場數`);
      }
    }
  }
});

test('6 人雙敗淘汰 × 重打開 / 關', () => {
  const lbRematch = { true: 0, false: 0 };
  for (const reset of [true, false]) {
    for (let i = 0; i < RUNS; i++) {
      const rng = rngFrom(i * 6151 + (reset ? 1 : 0));
      const t = T.createTournament({ name: 'd', playerNames: NAMES, format: 'double', settings: { winPoints: TARGET, finalWinPoints: TARGET, grandFinalReset: reset } }, rng);
      const st = playOut(t, rng, makeDecider(STYLES[i % 4], t, rng));
      const ctx = `double reset=${reset} #${i}`;
      checkFinal(t, st, ctx);
      const losses = {};
      for (const m of st.matches) if (m.status === 'done') losses[m.loser] = (losses[m.loser] || 0) + 1;
      const gf = st.matches.find((m) => m.id === 'GF');
      const gf2 = st.matches.find((m) => m.id === 'GF2');
      for (const p of t.players) {
        const l = losses[p.id] || 0;
        if (p.id === st.champion) assert.ok(l <= 1, `${ctx} 冠軍輸了 ${l} 場`);
        else if (!reset && gf.winner !== gf.p1 && p.id === gf.p1) assert.equal(l, 1, `${ctx} 無重打時勝部冠軍輸 1 場即亞軍`);
        else assert.equal(l, 2, `${ctx} ${p.name} 輸了 ${l} 場`);
      }
      // 重打邏輯
      if (reset) {
        if (gf.winner === gf.p1) assert.equal(gf2.status, 'void', `${ctx} 勝部冠軍贏了卻還重打`);
        else assert.equal(gf2.status, 'done', `${ctx} 敗部冠軍贏了卻沒重打`);
        assert.equal(st.doneCount, gf.winner === gf.p1 ? 10 : 11, ctx);
      } else {
        assert.equal(gf2, undefined);
        assert.equal(st.doneCount, 10, ctx);
      }
      // 第 2 名 = 總決賽敗者；第 3 名 = 敗部決賽敗者
      const lbFinal = st.matches.filter((m) => m.bracket === 'L').sort((a, b) => b.round - a.round)[0];
      assert.equal(st.ranking[1].place, 2, ctx);
      assert.equal(st.ranking[2].id, lbFinal.loser, `${ctx} 第 3 名應為敗部決賽敗者`);
      assert.equal(st.ranking[2].place, 3, ctx);
      // 統計總決賽前就重複交手的次數
      const pairs = st.matches.filter((m) => m.status === 'done' && m.bracket !== 'GF' && m.bracket !== 'GF2').map((m) => [m.p1, m.p2].sort().join('|'));
      if (new Set(pairs).size !== pairs.length) lbRematch[reset]++;
    }
  }
  console.log('  雙敗 6 人「總決賽前」出現重複交手的場次數（每種 300 場）：', JSON.stringify(lbRematch));
});

test('中途修改 / 清除結果後繼續打，不會產生矛盾（淘汰賽）', () => {
  for (const format of ['single', 'double']) {
    for (let i = 0; i < RUNS; i++) {
      const rng = rngFrom(i * 977 + format.length);
      const t = T.createTournament({ name: 'x', playerNames: NAMES, format, settings: { winPoints: TARGET } }, rng);
      let edits = 0;
      const st = playOut(t, rng, () => 0.5, {
        onStep: (tt, s, step, r) => {
          const done = s.matches.filter((m) => m.status === 'done');
          if (!done.length || r() > 0.25 || edits > 6) return;
          const m = done[Math.floor(r() * done.length)];
          const before = Object.keys(tt.results).length;
          const predicted = T.countAffected(tt, m.id, (c) => T.recordResult(c, m.id, { score1: m.result.score2, score2: m.result.score1 }));
          if (r() < 0.5) {
            // 反轉勝負
            T.recordResult(tt, m.id, { score1: m.result.score2, score2: m.result.score1, mode: 'quick' });
            assert.equal(Object.keys(tt.results).length, before - predicted, `${format} #${i} 清除數量與預告不符`);
          } else {
            // 清除結果
            T.clearResult(tt, m.id);
          }
          edits++;
        },
      });
      checkFinal(t, st, `${format} edit #${i}`);
    }
  }
});

test('中途修改結果（瑞士制 / 積分循環）', () => {
  for (const format of ['swiss', 'roundrobin']) {
    for (let i = 0; i < RUNS; i++) {
      const rng = rngFrom(i * 3571 + format.length);
      const t = T.createTournament({ name: 'x', playerNames: NAMES, format, settings: { winPoints: TARGET } }, rng);
      const st = playOut(t, rng, () => 0.5, {
        onStep: (tt, s, step, r) => {
          const done = s.main.filter((m) => m.status === 'done');
          if (!done.length || r() > 0.2) return;
          const m = done[Math.floor(r() * done.length)];
          T.recordResult(tt, m.id, { score1: m.result.score2, score2: m.result.score1, mode: 'quick' });
        },
      });
      checkFinal(t, st, `${format} edit #${i}`);
    }
  }
});

test('進入決賽後回頭改預賽：決賽名單永遠等於積分前幾名；決賽開打後預賽鎖定', () => {
  let cancelled = 0;
  let lockedHits = 0;
  for (const format of ['swiss', 'roundrobin']) {
    for (const topCut of [2, 4]) {
      for (let i = 0; i < RUNS; i++) {
        const rng = rngFrom(i * 811 + topCut + format.length);
        const t = T.createTournament({ name: 'x', playerNames: NAMES, format, settings: { winPoints: TARGET, topCut } }, rng);
        const ctx = `${format} cut=${topCut} #${i}`;
        const st = playOut(t, rng, () => 0.5, {
          onStep: (tt, s, step, r) => {
            const done = s.main.filter((m) => m.status === 'done');
            if (!s.playoff.length || r() > 0.4) return;
            const m = done[Math.floor(r() * done.length)];
            const flip = { score1: m.result.score2, score2: m.result.score1, mode: 'quick' };
            if (T.isLocked(tt, m.id)) {
              assert.throws(() => T.recordResult(tt, m.id, flip), /鎖定/, ctx);
              assert.throws(() => T.clearResult(tt, m.id), /鎖定/, ctx);
              lockedHits++;
              return;
            }
            const pv = T.previewChange(tt, m.id, (c) => T.recordResult(c, m.id, flip));
            T.recordResult(tt, m.id, flip);
            const s2 = T.getState(tt);
            if (pv.playoffCancelled) {
              cancelled++;
              assert.equal(s2.playoff.length, 0, ctx);
              assert.equal(s2.action?.type, 'startPlayoff', `${ctx} 取消後應可重新進入決賽`);
            } else {
              const top = s2.standings.slice(0, topCut).map((x) => x.id).sort().join();
              assert.equal(top, [...tt.playoffSeeds].sort().join(), `${ctx} 決賽名單與積分不一致`);
            }
          },
        });
        checkFinal(t, st, ctx);
        const top = st.standings.slice(0, topCut).map((x) => x.id).sort().join();
        const inPO = [...new Set(st.playoff.flatMap((m) => [m.p1, m.p2]).filter((x) => x && x !== BYE))].sort().join();
        assert.equal(inPO, top, `${ctx} 最終決賽名單與積分前 ${topCut} 名不一致`);
      }
    }
  }
  console.log(`  改預賽導致決賽名單重排 ${cancelled} 次、決賽開打後嘗試改預賽被擋 ${lockedHits} 次`);
  assert.ok(cancelled > 0 && lockedHits > 0);
});

test('逐局進行中的暫存：前一場結果改變後，對手換人時暫存會被清掉', () => {
  const t = T.createTournament({ name: 'x', playerNames: NAMES, format: 'single', settings: { winPoints: TARGET, seeding: 'order' } }, rngFrom(1));
  let st = T.getState(t);
  // 第 1 輪：3v6、4v5（1、2 號輪空）
  for (const m of st.main.filter((x) => x.status === 'ready')) T.recordResult(t, m.id, { score1: 4, score2: 1 });
  st = T.getState(t);
  const semi = st.main.find((m) => m.status === 'ready');
  T.setLive(t, semi.id, [{ side: 1, type: 'over' }]);
  assert.ok(T.getState(t).matches.find((m) => m.id === semi.id).live);
  // 改掉送人進準決賽的那一場
  const feeder = st.main.find((m) => m.round === 1 && m.status === 'done' && (m.winner === semi.p1 || m.winner === semi.p2));
  T.recordResult(t, feeder.id, { score1: 1, score2: 4 });
  const after = T.getState(t).matches.find((m) => m.id === semi.id);
  assert.equal(after.live, undefined, '對手換人後暫存應清除');
  assert.equal(t.live[semi.id], undefined);
});
