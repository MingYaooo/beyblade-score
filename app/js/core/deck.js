// 牌組（3on3）：每位玩家帶 3 顆陀螺上場，每局用哪一顆在記分時點選
// 每一局的紀錄會存 b1 / b2（雙方這局用的陀螺 ref）

export const DECK_SIZE = 3;

/** 牌組文件的 id：一場比賽 × 一位比賽中的玩家 */
export const deckId = (tournamentId, pid) => `${tournamentId}_${pid}`;

/** 每顆陀螺的勝負（依每局記錄的 b1 / b2）：回傳 Map<ref, { wins, losses }>；平手不算 */
export function beyRecord(battles = []) {
  const rec = new Map();
  const add = (ref, won) => {
    if (!ref) return;
    const r = rec.get(ref) || { wins: 0, losses: 0 };
    r[won ? 'wins' : 'losses']++;
    rec.set(ref, r);
  };
  for (const b of battles) {
    if (b.side === 0) continue;
    add(b.b1, b.side === 1);
    add(b.b2, b.side === 2);
  }
  return rec;
}
