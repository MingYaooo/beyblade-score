// 瑞士制配對
//
// 原則（參考 FIDE / WBO 常見做法）：
//  1. 戰績（勝場）相近的人互打
//  2. 盡量不重複交手
//  3. 人數為奇數時，排名最後且尚未輪空過的人輪空（輪空算勝，每人最多一次）
// 人數 ≤ 10，直接用位元 DP 找「總成本最低」的完美配對，保證找到最佳解。

import { BYE } from './util.js';

export function defaultSwissRounds(n) {
  return Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));
}

/** 不重複交手時最多可打的輪數 */
export function maxSwissRounds(n) {
  return n % 2 ? n : n - 1;
}

/** 列出 m 個節點所有的完美配對（只用 edgeOk 允許的組合） */
function forEachMatching(m, edgeOk, cb) {
  const used = new Array(m).fill(false);
  const cur = [];
  let stop = false;
  const rec = () => {
    if (stop) return;
    let i = 0;
    while (i < m && used[i]) i++;
    if (i === m) {
      if (cb(cur.slice()) === false) stop = true;
      return;
    }
    used[i] = true;
    for (let j = i + 1; j < m && !stop; j++) {
      if (used[j] || !edgeOk(i, j)) continue;
      used[j] = true;
      cur.push([i, j]);
      rec();
      cur.pop();
      used[j] = false;
    }
    used[i] = false;
  };
  rec();
}

/**
 * 往後看：在目前的交手紀錄下，還能不能再排出 roundsLeft 輪「不重複對手、不重複輪空」的配對
 * 人數小（≤10），直接搜尋；超過搜尋上限就當作可以（避免卡住）
 */
function canFinish(m, byeIdx, played, byeUsed, roundsLeft, budget, memo) {
  if (roundsLeft <= 0) return true;
  const key = `${roundsLeft}|${[...played].sort().join(',')}|${[...byeUsed].sort().join(',')}`;
  if (memo.has(key)) return memo.get(key);
  const ok = (i, j) => {
    if (played.has(`${i}-${j}`)) return false;
    if (j === byeIdx && byeUsed.has(i)) return false;
    return true;
  };
  let found = false;
  forEachMatching(m, ok, (pairs) => {
    if (--budget.left <= 0) {
      found = true;
      return false;
    }
    const p2 = new Set(played);
    const b2 = new Set(byeUsed);
    for (const [i, j] of pairs) {
      if (j === byeIdx) b2.add(i);
      else p2.add(`${i}-${j}`);
    }
    if (canFinish(m, byeIdx, p2, b2, roundsLeft - 1, budget, memo)) {
      found = true;
      return false;
    }
    return true;
  });
  memo.set(key, found);
  return found;
}

/**
 * ranked: 依目前排名排序的 [{ id, wins, hadBye, met: { [oppId]: 次數 } }]
 * roundsLeft: 這一輪之後還要打幾輪（用來避免後面被迫重複對戰）
 * 回傳 [[idA, idB | BYE], ...]
 */
export function pairSwissRound(ranked, { roundsLeft = 0 } = {}) {
  const nodes = ranked.map((p, i) => ({ ...p, met: p.met || {}, rank: i }));
  if (nodes.length % 2 === 1) nodes.push({ id: BYE, bye: true, rank: nodes.length });
  const m = nodes.length;
  if (m > 12) throw new Error('瑞士制配對最多支援 12 人');

  const cost = (a, b) => {
    if (a.bye || b.bye) {
      const p = a.bye ? b : a;
      return (p.hadBye ? 1e7 : 0) + p.wins * 2000 + (m - 1 - p.rank);
    }
    const meet = a.met[b.id] || 0;
    const dw = a.wins - b.wins;
    return meet * 1e6 + dw * dw * 1000 + Math.abs(a.rank - b.rank);
  };

  // 列出所有配對方式，依成本（戰績差、重複對戰、輪空）由好到壞排序
  const candidates = [];
  forEachMatching(m, () => true, (pairs) => {
    candidates.push({ pairs, c: pairs.reduce((s, [i, j]) => s + cost(nodes[i], nodes[j]), 0) });
  });
  candidates.sort((a, b) => a.c - b.c);

  // 目前已交手 / 已輪空的紀錄（以節點索引表示）
  const byeIdx = nodes.findIndex((n) => n.bye);
  const played = new Set();
  const byeUsed = new Set();
  for (let i = 0; i < m; i++) {
    if (nodes[i].bye) continue;
    if (nodes[i].hadBye) byeUsed.add(i);
    for (let j = i + 1; j < m; j++) if (!nodes[j].bye && nodes[i].met[nodes[j].id]) played.add(`${i}-${j}`);
  }
  const clean = (pairs) => pairs.every(([i, j]) => (j === byeIdx ? !byeUsed.has(i) : !played.has(`${i}-${j}`)));

  // 選「成本最低、而且之後的輪次仍排得出不重複對戰」的配對；都做不到才退回成本最低
  const budget = { left: 200000 };
  const memo = new Map();
  let chosen = candidates[0];
  if (roundsLeft > 0 && clean(chosen.pairs)) {
    for (const cand of candidates) {
      if (!clean(cand.pairs)) continue;
      const p2 = new Set(played);
      const b2 = new Set(byeUsed);
      for (const [i, j] of cand.pairs) {
        if (j === byeIdx) b2.add(i);
        else p2.add(`${i}-${j}`);
      }
      if (canFinish(m, byeIdx, p2, b2, roundsLeft, budget, memo)) {
        chosen = cand;
        break;
      }
    }
  }
  const { pairs } = chosen;
  return pairs
    .map(([i, j]) => {
      const a = nodes[i];
      const b = nodes[j];
      return a.bye ? [b.id, BYE] : [a.id, b.id];
    })
    .sort((x, y) => {
      if ((x[1] === BYE) !== (y[1] === BYE)) return x[1] === BYE ? 1 : -1;
      const rx = Math.min(...x.map((id) => nodes.find((n) => n.id === id).rank));
      const ry = Math.min(...y.map((id) => nodes.find((n) => n.id === id).rank));
      return rx - ry;
    });
}
