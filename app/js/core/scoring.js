// Beyblade X 官方計分（TAKARA TOMY / WBO 標準）

export const FINISHES = {
  spin: { key: 'spin', name: 'Spin', zh: '轉停', points: 1 },
  over: { key: 'over', name: 'Over', zh: '擊飛', points: 2 },
  burst: { key: 'burst', name: 'Burst', zh: '爆裂', points: 2 },
  xtreme: { key: 'xtreme', name: 'Xtreme', zh: '極限', points: 3 },
};

export const FINISH_ORDER = ['spin', 'over', 'burst', 'xtreme'];

/**
 * battles: [{ side: 1 | 2 | 0, type?: 'spin'|'over'|'burst'|'xtreme', foul?: 1 | 2, pen?: true }]
 * side 0 = 不算一局：平手（重打），或 foul = 失誤的選手
 * 失誤：同一局（還沒分出勝負、換下一顆陀螺之前）同一位選手失誤 FOUL_LIMIT 次，對手 +1 分（那筆標 pen）
 */
export const FOUL_LIMIT = 2;
export const FOUL_POINTS = 1;
export const isFoul = (b) => b?.side === 0 && (b.foul === 1 || b.foul === 2);

export function scoreFromBattles(battles = []) {
  let s1 = 0;
  let s2 = 0;
  for (const b of battles) {
    if (isFoul(b)) {
      if (b.pen) {
        if (b.foul === 1) s2 += FOUL_POINTS;
        else s1 += FOUL_POINTS;
      }
      continue;
    }
    const pts = FINISHES[b.type]?.points ?? 0;
    if (b.side === 1) s1 += pts;
    else if (b.side === 2) s2 += pts;
  }
  return [s1, s2];
}

/** 這一局目前某位選手累積幾次失誤（分出勝負就歸零；罰過分也歸零） */
export function foulCount(battles = [], side) {
  let n = 0;
  for (const b of battles) {
    if (b.side === 1 || b.side === 2) n = 0;
    else if (isFoul(b) && b.foul === side) n = b.pen ? 0 : n + 1;
  }
  return n;
}

/** 記一次失誤：回傳要加進 battles 的那一筆（滿 FOUL_LIMIT 次會標 pen） */
export function makeFoul(battles, side) {
  const n = foulCount(battles, side) + 1;
  return n >= FOUL_LIMIT ? { side: 0, foul: side, pen: true } : { side: 0, foul: side };
}

/** 回傳 1 / 2（勝方）或 0（尚未分出勝負） */
export function battleWinner(battles, target) {
  const [s1, s2] = scoreFromBattles(battles);
  if (s1 >= target) return 1;
  if (s2 >= target) return 2;
  return 0;
}
