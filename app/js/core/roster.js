// 玩家名冊的整理：把比賽裡的玩家連結到名冊、合併兩份名冊（例如本機 → 雲端）

import { uid } from './util.js';

const norm = (s) => String(s || '').trim();

/**
 * 把比賽中「還沒連到名冊」的玩家，依名字連到名冊；名冊裡沒有的就新建一位。
 * 會直接修改傳入的 tournaments（呼叫端請傳副本）。
 * 回傳 { players: 完整名冊, changedPlayers: 新建或補上照片的玩家, changedTournaments }
 */
export function linkToRoster(tournaments, players, now = Date.now()) {
  const roster = new Map(players.map((p) => [p.id, { ...p }]));
  const byName = new Map();
  for (const p of roster.values()) if (!byName.has(norm(p.name))) byName.set(norm(p.name), p.id);
  const changedPlayers = new Map();
  const changedTournaments = [];

  for (const t of tournaments) {
    let changed = false;
    for (const tp of t.players) {
      // 臨時玩家不進名冊；已連過名冊的（即使名冊上的人後來被刪掉）也不重新建立
      if (tp.temp || tp.rosterId) continue;
      const key = norm(tp.name);
      let rid = byName.get(key);
      if (!rid) {
        rid = uid();
        const np = { id: rid, name: key, createdAt: t.createdAt || now, updatedAt: now };
        if (tp.avatar) np.avatar = tp.avatar;
        roster.set(rid, np);
        byName.set(key, rid);
        changedPlayers.set(rid, np);
      } else if (tp.avatar && !roster.get(rid).avatar) {
        const p = roster.get(rid);
        p.avatar = tp.avatar;
        p.updatedAt = now;
        changedPlayers.set(rid, p);
      }
      tp.rosterId = rid;
      changed = true;
    }
    if (changed) changedTournaments.push(t);
  }
  return { players: [...roster.values()], changedPlayers: [...changedPlayers.values()], changedTournaments };
}

/**
 * 把另一份資料（本機 / 備份檔）合併進目前的名冊與比賽：
 *  - 同名玩家視為同一人（沿用目前名冊的 id；目前沒照片時補上照片）
 *  - 比賽中的 rosterId 會改成合併後的 id
 * 回傳需要寫入的 { players, tournaments }
 */
export function mergeData({ players: inPlayers = [], tournaments: inTournaments = [] }, currentPlayers = [], now = Date.now()) {
  const current = new Map(currentPlayers.map((p) => [p.id, p]));
  const byName = new Map();
  for (const p of currentPlayers) if (!byName.has(norm(p.name))) byName.set(norm(p.name), p.id);
  const idMap = new Map();
  const toWrite = new Map();

  for (const lp of inPlayers) {
    const sameId = current.get(lp.id);
    const sameName = byName.get(norm(lp.name));
    if (sameId) {
      idMap.set(lp.id, lp.id);
      if (lp.avatar && !sameId.avatar) toWrite.set(lp.id, { ...sameId, avatar: lp.avatar, updatedAt: now });
    } else if (sameName) {
      idMap.set(lp.id, sameName);
      const cp = toWrite.get(sameName) || current.get(sameName);
      if (lp.avatar && !cp.avatar) toWrite.set(sameName, { ...cp, avatar: lp.avatar, updatedAt: now });
    } else {
      idMap.set(lp.id, lp.id);
      const np = { ...lp, name: norm(lp.name), updatedAt: now };
      toWrite.set(lp.id, np);
      byName.set(norm(lp.name), lp.id);
    }
  }

  const tournaments = inTournaments.map((t) => {
    const c = structuredClone(t);
    for (const tp of c.players) if (tp.rosterId && idMap.has(tp.rosterId)) tp.rosterId = idMap.get(tp.rosterId);
    return c;
  });
  const allPlayers = [...currentPlayers.filter((p) => !toWrite.has(p.id)), ...toWrite.values()];
  const linked = linkToRoster(tournaments, allPlayers, now);
  for (const p of linked.changedPlayers) toWrite.set(p.id, p);
  return { players: [...toWrite.values()], tournaments };
}
