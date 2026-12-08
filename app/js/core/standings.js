// 排名計算

import { BYE } from './util.js';

/** 依已完成比賽統計每位玩家的勝敗與得失分 */
export function computeStats(players, matches, { countByes = true } = {}) {
  const rows = new Map(
    players.map((p) => [p.id, { id: p.id, name: p.name, seed: p.seed, played: 0, wins: 0, losses: 0, byes: 0, pf: 0, pa: 0, opps: [] }]),
  );
  for (const m of matches) {
    if (m.status === 'done') {
      const r = m.result;
      const a = rows.get(m.p1);
      const b = rows.get(m.p2);
      if (!a || !b) continue;
      a.played++;
      b.played++;
      a.pf += r.score1;
      a.pa += r.score2;
      b.pf += r.score2;
      b.pa += r.score1;
      if (r.winner === m.p1) {
        a.wins++;
        b.losses++;
      } else {
        b.wins++;
        a.losses++;
      }
      a.opps.push(b.id);
      b.opps.push(a.id);
    } else if (m.status === 'bye' && countByes) {
      const w = rows.get(m.winner);
      if (w) {
        w.wins++;
        w.byes++;
      }
    }
  }
  for (const r of rows.values()) r.diff = r.pf - r.pa;
  return rows;
}

/**
 * 瑞士制：勝場 → Buchholz（對手勝場總和）→ 淨勝分 → 直接對戰 → 種子
 * 積分循環：勝場 → 淨勝分 → 總得分 → 直接對戰 → 種子
 * 積分循環的輪空是一開始就排好的（每人剛好一次），不算勝場，否則還沒打就會顯示 1-0
 */
export function computeStandings(players, matches, format) {
  const rows = computeStats(players, matches, { countByes: format !== 'roundrobin' });
  for (const r of rows.values()) r.buchholz = r.opps.reduce((s, o) => s + rows.get(o).wins, 0);
  const crit = format === 'swiss' ? ['wins', 'buchholz', 'diff'] : ['wins', 'diff', 'pf'];
  const list = [...rows.values()].sort((a, b) => {
    for (const k of crit) if (b[k] !== a[k]) return b[k] - a[k];
    return 0;
  });

  const out = [];
  let i = 0;
  while (i < list.length) {
    let j = i + 1;
    while (j < list.length && crit.every((k) => list[j][k] === list[i][k])) j++;
    const group = list.slice(i, j);
    if (group.length > 1) {
      const ids = new Set(group.map((g) => g.id));
      const mini = {};
      for (const m of matches) {
        if (m.status === 'done' && ids.has(m.p1) && ids.has(m.p2)) mini[m.result.winner] = (mini[m.result.winner] || 0) + 1;
      }
      group.forEach((g) => (g.h2h = mini[g.id] || 0));
      group.sort((a, b) => b.h2h - a.h2h || a.seed - b.seed);
    }
    out.push(...group);
    i = j;
  }
  out.forEach((r, idx) => (r.rank = idx + 1));
  return out;
}

/**
 * 淘汰賽名次：同一輪被淘汰的人名次相同（例如單敗的兩位四強敗者並列第 3）
 * lossLimit: 單敗 1、雙敗 2
 */
export function elimPlacement(matches, { lossLimit, champion = null, finished = false }) {
  const losses = {};
  const key = {};
  const last = {};
  const participants = new Set();
  for (const m of matches) {
    for (const p of [m.p1, m.p2]) if (p && p !== BYE) participants.add(p);
    if (m.status !== 'done') continue;
    last[m.p1] = m.elimGroup;
    last[m.p2] = m.elimGroup;
    const l = m.loser;
    losses[l] = (losses[l] || 0) + 1;
    if (losses[l] === lossLimit) key[l] = m.elimGroup;
  }
  const res = [...participants].map((id) => {
    let k = key[id];
    let eliminated = k !== undefined;
    if (k === undefined) {
      if (finished && id !== champion) {
        k = last[id] ?? -1;
        eliminated = true;
      } else k = Infinity;
    }
    return { id, key: k, eliminated };
  });
  res.forEach((r) => (r.place = 1 + res.filter((q) => q.key > r.key).length));
  res.sort((a, b) => a.place - b.place);
  return res;
}
