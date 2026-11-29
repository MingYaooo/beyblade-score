// 玩家生涯戰績：從所有比賽中，彙整名冊上某位玩家的成績

import { getState, FORMATS } from './tournament.js';
import { FINISH_ORDER } from './scoring.js';

const emptyFinishes = () => Object.fromEntries(FINISH_ORDER.map((k) => [k, 0]));

export function emptyCareer() {
  return {
    entered: 0, // 參加的比賽數
    finished: 0, // 已結束的比賽數
    titles: 0, // 冠軍次數
    podiums: 0, // 前三名次數
    bestPlace: null,
    wins: 0,
    losses: 0,
    pf: 0,
    pa: 0,
    finishes: emptyFinishes(), // 自己打出的終結方式（只計逐局記分的比賽）
    conceded: emptyFinishes(), // 被對手打出的終結方式
    history: [],
  };
}

/** 一次算出所有名冊玩家的生涯戰績：回傳 Map<rosterId, career> */
export function computeCareers(tournaments) {
  const careers = new Map();
  const get = (rid) => {
    if (!careers.has(rid)) careers.set(rid, emptyCareer());
    return careers.get(rid);
  };

  for (const t of tournaments) {
    const linked = t.players.filter((p) => p.rosterId);
    if (!linked.length) continue;
    const st = getState(t);
    const byPid = new Map(linked.map((p) => [p.id, p]));
    const perT = new Map(linked.map((p) => [p.id, { wins: 0, losses: 0 }]));

    for (const m of st.matches) {
      if (m.status !== 'done') continue;
      const r = m.result;
      for (const [pid, side] of [
        [m.p1, 1],
        [m.p2, 2],
      ]) {
        const p = byPid.get(pid);
        if (!p) continue;
        const c = get(p.rosterId);
        const won = r.winner === pid;
        c[won ? 'wins' : 'losses']++;
        perT.get(pid)[won ? 'wins' : 'losses']++;
        c.pf += side === 1 ? r.score1 : r.score2;
        c.pa += side === 1 ? r.score2 : r.score1;
        if (r.mode === 'battle') {
          for (const b of r.battles || []) {
            if (!b.type || b.side === 0) continue;
            if (b.side === side) c.finishes[b.type]++;
            else c.conceded[b.type]++;
          }
        }
      }
    }

    const placeOf = new Map((st.ranking || []).map((x) => [x.id, x.place]));
    for (const p of linked) {
      const c = get(p.rosterId);
      const place = st.finished ? placeOf.get(p.id) ?? null : null;
      c.entered++;
      if (st.finished) {
        c.finished++;
        if (place === 1) c.titles++;
        if (place && place <= 3) c.podiums++;
        if (place && (c.bestPlace === null || place < c.bestPlace)) c.bestPlace = place;
      }
      c.history.push({
        tournamentId: t.id,
        name: t.name,
        format: FORMATS[t.format]?.name || t.format,
        createdAt: t.createdAt,
        players: t.players.length,
        finished: st.finished,
        place,
        wins: perT.get(p.id).wins,
        losses: perT.get(p.id).losses,
      });
    }
  }
  for (const c of careers.values()) c.history.sort((a, b) => b.createdAt - a.createdAt);
  return careers;
}
