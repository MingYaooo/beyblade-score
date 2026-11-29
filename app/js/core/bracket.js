// 單敗 / 雙敗淘汰賽的對戰樹結構
//
// 每一場比賽 (def) 的兩個位置由 sources 描述：
//   { t: 'p', id }   固定玩家
//   { t: 'bye' }     輪空
//   { t: 'w', m }    某場比賽的勝者
//   { t: 'l', m }    某場比賽的敗者
// 實際的對戰者在 tournament.resolveMatches() 依結果推算。

import { nextPow2 } from './util.js';

const W = (m) => ({ t: 'w', m });
const L = (m) => ({ t: 'l', m });

/** 標準種子排列，例如 size 8 → [1,8,4,5,2,7,3,6]，讓高種子到決賽前不相遇 */
export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** ids 依種子順序排列；人數不足 2 的次方時，高種子拿到輪空 */
function seededSlots(ids) {
  const size = nextPow2(Math.max(2, ids.length));
  return seedOrder(size).map((s) => (s <= ids.length ? { t: 'p', id: ids[s - 1] } : { t: 'bye' }));
}

export function buildSingle(ids, { prefix = 'E', stage = 'main' } = {}) {
  const slots = seededSlots(ids);
  const size = slots.length;
  const k = Math.log2(size);
  const defs = [];
  let prev = [];
  for (let r = 1; r <= k; r++) {
    const count = size >> r;
    const cur = [];
    for (let i = 0; i < count; i++) {
      const id = `${prefix}${r}-${i + 1}`;
      const sources = r === 1 ? [slots[2 * i], slots[2 * i + 1]] : [W(prev[2 * i]), W(prev[2 * i + 1])];
      defs.push({ id, stage, kind: 'single', bracket: 'W', round: r, rounds: k, index: i, sources, elimGroup: r, final: r === k });
      cur.push(id);
    }
    prev = cur;
  }
  return defs;
}

export function buildDouble(ids, { grandFinalReset = true, stage = 'main' } = {}) {
  const slots = seededSlots(ids);
  const size = slots.length;
  const k = Math.log2(size);
  const defs = [];

  // 勝部
  const wb = [];
  for (let r = 1; r <= k; r++) {
    const count = size >> r;
    const cur = [];
    for (let i = 0; i < count; i++) {
      const id = `W${r}-${i + 1}`;
      const sources = r === 1 ? [slots[2 * i], slots[2 * i + 1]] : [W(wb[r - 2][2 * i]), W(wb[r - 2][2 * i + 1])];
      defs.push({ id, stage, kind: 'double', bracket: 'W', round: r, rounds: k, index: i, sources, elimGroup: 0 });
      cur.push(id);
    }
    wb.push(cur);
  }
  const wbFinal = wb[k - 1][0];

  // 敗部：奇數輪 = 敗部內互打，偶數輪 = 敗部勝者迎戰勝部掉下來的人
  const lbDefs = [];
  let lr = 0;
  const addL = (sources, i) => {
    const id = `L${lr}-${i + 1}`;
    lbDefs.push({ id, stage, kind: 'double', bracket: 'L', round: lr, index: i, sources, elimGroup: lr });
    return id;
  };
  let lbChamp;
  if (k >= 2) {
    lr = 1;
    let lbPrev = [];
    for (let i = 0; i < size / 4; i++) lbPrev.push(addL([L(wb[0][2 * i]), L(wb[0][2 * i + 1])], i));
    for (let j = 2; j <= k; j++) {
      lr++;
      const drop = wb[j - 1];
      const cnt = drop.length;
      const cur = [];
      for (let i = 0; i < cnt; i++) {
        // 交錯掉落順序，降低剛交手過的人馬上重複相遇
        const di = j % 2 === 0 ? cnt - 1 - i : i;
        cur.push(addL([W(lbPrev[i]), L(drop[di])], i));
      }
      lbPrev = cur;
      if (j < k) {
        lr++;
        const nxt = [];
        for (let i = 0; i < cnt / 2; i++) nxt.push(addL([W(lbPrev[2 * i]), W(lbPrev[2 * i + 1])], i));
        lbPrev = nxt;
      }
    }
    lbChamp = W(lbPrev[0]);
  } else {
    lbChamp = L(wbFinal);
  }
  lbDefs.forEach((d) => (d.rounds = lr));
  defs.push(...lbDefs);

  // 總決賽（勝部冠軍 vs 敗部冠軍）
  defs.push({ id: 'GF', stage, kind: 'double', bracket: 'GF', round: 1, index: 0, sources: [W(wbFinal), lbChamp], elimGroup: 1000, final: true });
  if (grandFinalReset) {
    // 敗部冠軍贏了總決賽，兩人都 1 敗 → 再打一場
    defs.push({ id: 'GF2', stage, kind: 'double', bracket: 'GF2', round: 1, index: 0, sources: [W(wbFinal), lbChamp], cond: { m: 'GF' }, elimGroup: 1001, final: true });
  }
  return defs;
}
