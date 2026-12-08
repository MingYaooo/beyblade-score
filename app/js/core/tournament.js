// 比賽主體：建立、推算對戰、記錄結果、晉級、排名

import { BYE, shuffle, uid } from './util.js';
import { buildSingle, buildDouble } from './bracket.js';
import { pairSwissRound, defaultSwissRounds, maxSwissRounds } from './swiss.js';
import { roundRobinSchedule } from './roundrobin.js';
import { computeStandings, computeStats, elimPlacement } from './standings.js';

export { BYE, defaultSwissRounds, maxSwissRounds };

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;

export const FORMATS = {
  swiss: { key: 'swiss', name: '瑞士制', minPlayers: 2, desc: '戰績相近的人互打、不重複對手，打完固定輪數後依勝場與 Buchholz 排名。' },
  single: { key: 'single', name: '單敗淘汰', minPlayers: 2, desc: '輸一場就淘汰，最快產生冠軍。' },
  double: { key: 'double', name: '雙敗淘汰', minPlayers: 3, desc: '輸兩場才淘汰；勝部輸了掉到敗部，還有翻盤機會。人少時敗部可能再遇到同一個對手。' },
  roundrobin: { key: 'roundrobin', name: '積分循環', minPlayers: 2, desc: '每個人都跟其他人打一場，依勝場、淨勝分排名。比賽可以不照順序打。' },
};

export const isLeague = (format) => format === 'swiss' || format === 'roundrobin';

export function normalizeSettings(format, n, s = {}) {
  const int = (v, d, min = 1, max = 99) => {
    const x = parseInt(v, 10);
    return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d;
  };
  const winPoints = int(s.winPoints, 4);
  const finalWinPoints = int(s.finalWinPoints, winPoints);
  const swissRounds = int(s.swissRounds, defaultSwissRounds(n), 1, maxSwissRounds(n));
  let topCut = [0, 2, 4].includes(Number(s.topCut)) ? Number(s.topCut) : 0;
  if (!isLeague(format) || topCut >= n) topCut = 0;
  return {
    winPoints,
    finalWinPoints,
    swissRounds,
    topCut,
    grandFinalReset: s.grandFinalReset !== false,
    seeding: s.seeding === 'order' ? 'order' : 'random',
  };
}

/** 建議的賽制 */
export function recommendFormat(n) {
  return n <= 6 ? 'roundrobin' : 'swiss';
}

/** 預估場數（不含輪空） */
export function estimateMatches(format, n, settings) {
  const s = normalizeSettings(format, n, settings);
  const cut = s.topCut === 4 ? 3 : s.topCut === 2 ? 1 : 0;
  switch (format) {
    case 'swiss':
      return { min: s.swissRounds * Math.floor(n / 2) + cut };
    case 'roundrobin':
      return { min: (n * (n - 1)) / 2 + cut };
    case 'single':
      return { min: n - 1 };
    case 'double':
      return { min: 2 * n - 2, max: s.grandFinalReset ? 2 * n - 1 : 2 * n - 2 };
    default:
      return { min: 0 };
  }
}

/**
 * playerNames：玩家名字（依名單順序）
 * playerRosterIds：對應「玩家名冊」的 id（可省略；有的話照片、生涯戰績會連到名冊）
 */
export function createTournament({ name, playerNames, playerAvatars = [], playerRosterIds = [], format, settings }, rng = Math.random) {
  if (!FORMATS[format]) throw new Error('未知的賽制');
  const n = playerNames.length;
  if (n < FORMATS[format].minPlayers) throw new Error(`${FORMATS[format].name}至少需要 ${FORMATS[format].minPlayers} 人`);
  if (n > MAX_PLAYERS) throw new Error(`最多 ${MAX_PLAYERS} 人`);
  const players = playerNames.map((nm, i) => {
    const p = { id: `p${i + 1}`, name: String(nm).trim() || `玩家${i + 1}` };
    if (playerAvatars[i]) p.avatar = playerAvatars[i];
    if (playerRosterIds[i]) p.rosterId = playerRosterIds[i];
    return p;
  });
  const st = normalizeSettings(format, n, settings);
  const order = st.seeding === 'random' ? shuffle(players.map((p) => p.id), rng) : players.map((p) => p.id);
  order.forEach((id, i) => (players.find((p) => p.id === id).seed = i + 1));

  const t = {
    v: 1,
    id: uid(),
    name: String(name || '').trim() || '陀螺比賽',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    format,
    settings: st,
    players,
    defs: [],
    results: {},
    live: {},
    swissRound: 0,
  };

  switch (format) {
    case 'swiss':
      generateSwissRound(t);
      break;
    case 'roundrobin':
      roundRobinSchedule(order).forEach((pairs, r) => {
        pairs.forEach(([a, b], i) => {
          t.defs.push({ id: `R${r + 1}-${i + 1}`, stage: 'main', kind: 'roundrobin', round: r + 1, index: i, sources: [{ t: 'p', id: a }, b === BYE ? { t: 'bye' } : { t: 'p', id: b }] });
        });
      });
      break;
    case 'single':
      t.defs = buildSingle(order, { prefix: 'E', stage: 'main' });
      break;
    case 'double':
      t.defs = buildDouble(order, { grandFinalReset: st.grandFinalReset, stage: 'main' });
      break;
  }
  return t;
}

export function seededIds(t) {
  return [...t.players].sort((a, b) => a.seed - b.seed).map((p) => p.id);
}

/**
 * 依 defs + results 推算每一場的實際狀態
 * status: waiting（等前面比賽）| ready（可開打）| done | bye（輪空晉級）| void（不需要打）
 */
export function resolveMatches(t) {
  const out = new Map();
  const val = (src) => {
    switch (src.t) {
      case 'p':
        return src.id;
      case 'bye':
        return BYE;
      case 'w':
        return out.get(src.m)?.winner;
      case 'l':
        return out.get(src.m)?.loser;
      default:
        return undefined;
    }
  };
  for (const def of t.defs) {
    const p1 = val(def.sources[0]);
    const p2 = val(def.sources[1]);
    const m = { ...def, p1, p2, status: 'waiting', winner: undefined, loser: undefined, result: null, target: def.final ? t.settings.finalWinPoints : t.settings.winPoints };
    out.set(def.id, m);

    if (def.cond) {
      const g = out.get(def.cond.m);
      if (!g || g.status !== 'done') continue;
      if (g.winner === g.p1) {
        m.status = 'void';
        continue;
      }
    }
    if (p1 === undefined || p2 === undefined) continue;
    if (p1 === BYE && p2 === BYE) {
      Object.assign(m, { status: 'void', winner: BYE, loser: BYE });
    } else if (p1 === BYE || p2 === BYE) {
      Object.assign(m, { status: 'bye', winner: p1 === BYE ? p2 : p1, loser: BYE });
    } else {
      const r = t.results[def.id];
      if (r && r.p1 === p1 && r.p2 === p2) {
        Object.assign(m, { status: 'done', result: r, winner: r.winner, loser: r.winner === p1 ? p2 : p1 });
      } else {
        m.status = 'ready';
        const lv = t.live?.[def.id];
        if (lv && lv.p1 === p1 && lv.p2 === p2) m.live = lv;
      }
    }
  }
  return [...out.values()];
}

/** 移除因前面結果變更而失效的紀錄 */
export function sanitize(t) {
  const map = new Map(resolveMatches(t).map((m) => [m.id, m]));
  for (const id of Object.keys(t.results)) if (map.get(id)?.status !== 'done') delete t.results[id];
  for (const id of Object.keys(t.live || {})) {
    const m = map.get(id);
    if (!m || m.status !== 'ready' || !m.live) delete t.live[id];
  }
}

function findMatch(t, matchId) {
  const m = resolveMatches(t).find((x) => x.id === matchId);
  if (!m || (m.status !== 'ready' && m.status !== 'done')) throw new Error('這場比賽目前無法記分');
  if (isLocked(t, matchId)) throw new Error('決賽階段已開始記分，預賽結果已鎖定');
  return m;
}

const hasPlayoff = (t) => t.defs.some((d) => d.stage === 'playoff');

/** 決賽階段已經有比分時，預賽（瑞士制 / 積分循環）的結果不能再改，避免決賽名單和積分前幾名不一致 */
export function isLocked(t, matchId) {
  const def = t.defs.find((d) => d.id === matchId);
  if (!def || def.stage !== 'main' || !isLeague(t.format)) return false;
  return t.defs.some((d) => d.stage === 'playoff' && (t.results[d.id] || t.live?.[d.id]));
}

/** 決賽還沒開打時改了預賽：若前幾名因此改變，就取消舊的決賽名單，讓使用者重新進入決賽 */
function syncPlayoff(t, matchId) {
  const def = t.defs.find((d) => d.id === matchId);
  if (!def || def.stage !== 'main' || !hasPlayoff(t)) return;
  const st = getState(t);
  const leagueComplete = st.main.every(settled) && (t.format !== 'swiss' || t.swissRound >= t.settings.swissRounds);
  const top = st.standings.slice(0, t.settings.topCut).map((r) => r.id).join();
  if (!leagueComplete || top !== (t.playoffSeeds || []).join()) {
    t.defs = t.defs.filter((d) => d.stage !== 'playoff');
    delete t.playoffSeeds;
  }
}

export function recordResult(t, matchId, { score1, score2, mode = 'quick', battles = [] }) {
  const m = findMatch(t, matchId);
  score1 = Number(score1);
  score2 = Number(score2);
  if (!Number.isInteger(score1) || !Number.isInteger(score2) || score1 < 0 || score2 < 0) throw new Error('分數必須是 0 以上的整數');
  if (score1 === score2) throw new Error('比分不能相同，必須分出勝負');
  t.results[matchId] = { p1: m.p1, p2: m.p2, score1, score2, winner: score1 > score2 ? m.p1 : m.p2, mode, battles: mode === 'battle' ? battles : [], at: Date.now() };
  delete t.live[matchId];
  sanitize(t);
  syncPlayoff(t, matchId);
  t.updatedAt = Date.now();
}

export function clearResult(t, matchId) {
  if (isLocked(t, matchId)) throw new Error('決賽階段已開始記分，預賽結果已鎖定');
  delete t.results[matchId];
  delete t.live[matchId];
  sanitize(t);
  syncPlayoff(t, matchId);
  t.updatedAt = Date.now();
}

/** 逐局記分進行中（還沒分出勝負）的暫存 */
export function setLive(t, matchId, battles) {
  const m = findMatch(t, matchId);
  if (battles.length) t.live[matchId] = { p1: m.p1, p2: m.p2, battles, at: Date.now() };
  else delete t.live[matchId];
  t.updatedAt = Date.now();
}

/** 預覽某個變更會讓幾場「其他比賽」的結果被清除 */
export function countAffected(t, matchId, mutate) {
  return previewChange(t, matchId, mutate).lost;
}

/** 預覽變更的影響：lost = 被清除的其他比賽數；playoffCancelled = 決賽名單是否會被取消 */
export function previewChange(t, matchId, mutate) {
  const clone = structuredClone(t);
  mutate(clone);
  return {
    lost: Object.keys(t.results).filter((id) => id !== matchId && !clone.results[id]).length,
    playoffCancelled: hasPlayoff(t) && !hasPlayoff(clone),
  };
}

function generateSwissRound(t) {
  const main = resolveMatches(t).filter((m) => m.stage === 'main');
  const standings = computeStandings(t.players, main, 'swiss');
  const met = {};
  const hadBye = {};
  for (const m of main) {
    if (m.p1 === BYE || m.p2 === BYE) {
      hadBye[m.p1 === BYE ? m.p2 : m.p1] = true;
      continue;
    }
    (met[m.p1] ??= {})[m.p2] = (met[m.p1][m.p2] || 0) + 1;
    (met[m.p2] ??= {})[m.p1] = (met[m.p2][m.p1] || 0) + 1;
  }
  const ranked = standings.map((r) => ({ id: r.id, wins: r.wins, hadBye: !!hadBye[r.id], met: met[r.id] || {} }));
  const round = t.swissRound + 1;
  pairSwissRound(ranked, { roundsLeft: t.settings.swissRounds - round }).forEach(([a, b], i) => {
    t.defs.push({ id: `S${round}-${i + 1}`, stage: 'main', kind: 'swiss', round, index: i, sources: [{ t: 'p', id: a }, b === BYE ? { t: 'bye' } : { t: 'p', id: b }] });
  });
  t.swissRound = round;
}

function bracketChampion(ms) {
  const gf = ms.find((m) => m.bracket === 'GF');
  if (gf) {
    const reset = ms.find((m) => m.bracket === 'GF2');
    if (reset && reset.status === 'done') return reset.winner;
    if (gf.status === 'done' && (!reset || reset.status === 'void')) return gf.winner;
    return null;
  }
  const fin = ms.find((m) => m.final);
  return fin && (fin.status === 'done' || fin.status === 'bye') ? fin.winner : null;
}

const settled = (m) => m.status === 'done' || m.status === 'bye' || m.status === 'void';

/** 一次算出畫面需要的所有狀態 */
export function getState(t) {
  const matches = resolveMatches(t);
  const main = matches.filter((m) => m.stage === 'main');
  const playoff = matches.filter((m) => m.stage === 'playoff');
  const league = isLeague(t.format);
  const mainDone = main.every(settled);
  const leagueComplete = league && mainDone && (t.format !== 'swiss' || t.swissRound >= t.settings.swissRounds);
  const standings = league ? computeStandings(t.players, main, t.format) : null;

  let champion = null;
  if (league) {
    if (leagueComplete) champion = t.settings.topCut ? (playoff.length ? bracketChampion(playoff) : null) : standings[0].id;
  } else {
    champion = bracketChampion(main);
  }

  let action = null;
  if (t.format === 'swiss' && mainDone && t.swissRound < t.settings.swissRounds) action = { type: 'nextRound', round: t.swissRound + 1 };
  else if (leagueComplete && t.settings.topCut && !playoff.length) action = { type: 'startPlayoff', count: t.settings.topCut };

  let ranking = null;
  if (champion) {
    if (t.format === 'single') ranking = elimPlacement(main, { lossLimit: 1, champion, finished: true });
    else if (t.format === 'double') ranking = elimPlacement(main, { lossLimit: 2, champion, finished: true });
    else if (!t.settings.topCut) ranking = standings.map((r) => ({ id: r.id, place: r.rank }));
    else {
      const top = elimPlacement(playoff, { lossLimit: 1, champion, finished: true });
      const topIds = new Set(top.map((r) => r.id));
      ranking = [...top, ...standings.filter((r) => !topIds.has(r.id)).map((r) => ({ id: r.id, place: r.rank }))];
    }
  }

  const liveElim = !league ? elimPlacement(main, { lossLimit: t.format === 'double' ? 2 : 1 }) : null;
  const stats = computeStats(t.players, matches, { countByes: t.format === 'swiss' });

  return {
    matches,
    main,
    playoff,
    standings,
    champion,
    finished: !!champion,
    action,
    ranking,
    liveElim,
    stats,
    doneCount: matches.filter((m) => m.status === 'done').length,
    readyCount: matches.filter((m) => m.status === 'ready').length,
  };
}

export function nextRound(t) {
  const st = getState(t);
  if (st.action?.type !== 'nextRound') throw new Error('目前不能產生下一輪');
  generateSwissRound(t);
  t.updatedAt = Date.now();
}

export function startPlayoff(t) {
  const st = getState(t);
  if (st.action?.type !== 'startPlayoff') throw new Error('目前不能進入決賽階段');
  const ids = st.standings.slice(0, t.settings.topCut).map((r) => r.id);
  t.playoffSeeds = ids;
  t.defs.push(...buildSingle(ids, { prefix: 'P', stage: 'playoff' }));
  t.updatedAt = Date.now();
}

/** 比賽名稱標籤，例如「第 2 輪」「敗部決賽」 */
export function matchLabel(m) {
  if (m.kind === 'swiss' || m.kind === 'roundrobin') return `第 ${m.round} 輪`;
  if (m.kind === 'single') {
    const pre = m.stage === 'playoff' ? '決賽階段・' : '';
    const left = m.rounds - m.round;
    const nm = left === 0 ? '冠軍戰' : left === 1 ? '準決賽' : left === 2 ? '八強' : `第 ${m.round} 輪`;
    return pre + nm;
  }
  if (m.bracket === 'W') return m.round === m.rounds ? '勝部決賽' : `勝部 第 ${m.round} 輪`;
  if (m.bracket === 'L') return m.round === m.rounds ? '敗部決賽' : `敗部 第 ${m.round} 輪`;
  if (m.bracket === 'GF') return '總決賽';
  if (m.bracket === 'GF2') return '總決賽・重打';
  return '';
}
