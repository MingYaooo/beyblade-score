// 牌組（3on3）：每位玩家 3 顆陀螺，照順序輪流出場
//  - 第 1 局用第 1 顆、第 2 局用第 2 顆、第 3 局用第 3 顆，還沒分出勝負就再從第 1 顆輪
//  - 平手重打時用同一顆（平手那局不算輪到下一顆）

export const DECK_SIZE = 3;

/** 第幾局（從 0 開始，不含平手）該用牌組的第幾顆 */
export function slotForRound(round, deckSize = DECK_SIZE) {
  return deckSize ? round % deckSize : 0;
}

/** 目前（下一局）輪到第幾顆：依已經打完、不是平手的局數 */
export function currentSlot(battles = [], deckSize = DECK_SIZE) {
  const done = battles.filter((b) => b.side !== 0).length;
  return slotForRound(done, deckSize);
}

/** 逐局紀錄中，每一局各用了第幾顆：[{ slot, battle }] */
export function slotsOfBattles(battles = [], deckSize = DECK_SIZE) {
  let n = 0;
  return battles.map((b) => {
    const slot = slotForRound(n, deckSize);
    if (b.side !== 0) n++;
    return { slot, battle: b };
  });
}

/** 牌組文件的 id：一場比賽 × 一位比賽中的玩家 */
export const deckId = (tournamentId, pid) => `${tournamentId}_${pid}`;

/** 每顆陀螺的勝負（給之後的陀螺戰績用）：回傳 Map<ref, { wins, losses }> */
export function beyRecord(battles, deck1, deck2) {
  const rec = new Map();
  const add = (ref, won) => {
    if (!ref) return;
    const r = rec.get(ref) || { wins: 0, losses: 0 };
    r[won ? 'wins' : 'losses']++;
    rec.set(ref, r);
  };
  for (const { slot, battle } of slotsOfBattles(battles, DECK_SIZE)) {
    if (battle.side === 0) continue;
    add(deck1?.[slot]?.ref, battle.side === 1);
    add(deck2?.[slot]?.ref, battle.side === 2);
  }
  return rec;
}
