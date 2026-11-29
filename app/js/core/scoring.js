// Beyblade X 官方計分（TAKARA TOMY / WBO 標準）

export const FINISHES = {
  spin: { key: 'spin', name: 'Spin', zh: '停轉', points: 1 },
  over: { key: 'over', name: 'Over', zh: '出界', points: 2 },
  burst: { key: 'burst', name: 'Burst', zh: '爆裂', points: 2 },
  xtreme: { key: 'xtreme', name: 'Xtreme', zh: '極限', points: 3 },
};

export const FINISH_ORDER = ['spin', 'over', 'burst', 'xtreme'];

/**
 * battles: [{ side: 1 | 2 | 0, type?: 'spin'|'over'|'burst'|'xtreme' }]
 * side 0 = 平手（重打，不計分）
 */
export function scoreFromBattles(battles = []) {
  let s1 = 0;
  let s2 = 0;
  for (const b of battles) {
    const pts = FINISHES[b.type]?.points ?? 0;
    if (b.side === 1) s1 += pts;
    else if (b.side === 2) s2 += pts;
  }
  return [s1, s2];
}

/** 回傳 1 / 2（勝方）或 0（尚未分出勝負） */
export function battleWinner(battles, target) {
  const [s1, s2] = scoreFromBattles(battles);
  if (s1 >= target) return 1;
  if (s2 >= target) return 2;
  return 0;
}
