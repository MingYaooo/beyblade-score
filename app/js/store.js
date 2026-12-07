// 統一的資料介面：畫面只跟這裡打交道，不用管資料存在本機還是雲端
//
// 模式：
//  - 'local'：沒有設定 Firebase，或使用者選擇「本機模式」→ 存在這台裝置的 localStorage
//  - 'cloud'：已用 Google 登入 → 存在 Firestore，並即時同步到其他裝置

import * as Local from './storage.js';
import { firebaseConfig } from './firebase-config.js';
import { linkToRoster, mergeData } from './core/roster.js';

const state = {
  configured: !!firebaseConfig,
  mode: 'local',
  authReady: false, // 已知道登入狀態
  ready: false, // 資料已載入
  user: null,
  tournaments: new Map(),
  players: new Map(),
  beys: new Map(), // 陀螺：自訂陀螺、內建陀螺的照片
  loaded: { tournaments: false, players: false, beys: false },
  fromCache: false,
  error: null,
};

let cloud = null;
const listeners = new Set();

/** 註冊變動通知：fn({ remote })，remote = 是否為其他裝置造成的變動 */
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(remote = false) {
  for (const fn of listeners) fn({ remote });
}

export function status() {
  return {
    configured: state.configured,
    mode: state.mode,
    authReady: state.authReady,
    ready: state.ready,
    user: state.user,
    error: state.error,
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
    fromCache: state.fromCache,
    localChosen: Local.getFlag('local-mode') === '1',
  };
}

// ---------- 啟動 ----------
function loadLocalState() {
  const db = Local.loadLocal();
  // 舊版資料（還沒有名冊）：依名字自動建立名冊並連結
  const ts = Object.values(db.tournaments);
  const linked = linkToRoster(ts, Object.values(db.players));
  if (linked.changedPlayers.length || linked.changedTournaments.length) {
    db.players = Object.fromEntries(linked.players.map((p) => [p.id, p]));
    for (const t of linked.changedTournaments) db.tournaments[t.id] = t;
    Local.saveLocal(db);
  }
  state.tournaments = new Map(Object.entries(db.tournaments));
  state.players = new Map(Object.entries(db.players));
  state.beys = new Map(Object.entries(db.beys || {}));
}

function useLocal() {
  state.mode = 'local';
  loadLocalState();
  state.ready = true;
}

export async function init() {
  if (!state.configured) {
    useLocal();
    state.authReady = true;
    emit();
    return;
  }
  // 有設定 Firebase：先用本機資料撐著畫面，等登入狀態確定
  useLocal();
  // 網路很慢時不要一直卡在載入畫面：8 秒後先顯示這台裝置的資料
  setTimeout(() => {
    if (state.authReady) return;
    state.authReady = true;
    state.error = '連線雲端較慢，先顯示這台裝置的資料；連上後會自動切換。';
    emit();
  }, 8000);
  try {
    cloud = await import('./cloud.js');
    await cloud.start(firebaseConfig, {
      onAuth: (user) => {
        state.user = user;
        state.authReady = true;
        if (user) {
          state.mode = 'cloud';
          state.ready = false;
          state.loaded = { tournaments: false, players: false, beys: false };
          state.tournaments = new Map();
          state.players = new Map();
          state.beys = new Map();
        } else {
          useLocal();
        }
        emit();
      },
      onData: (kind, list, remote, meta) => {
        if (state.mode !== 'cloud') return;
        state[kind] = new Map(list.map((x) => [x.id, x]));
        state.loaded[kind] = true;
        state.fromCache = meta.fromCache;
        const wasReady = state.ready;
        state.ready = state.loaded.tournaments && state.loaded.players && state.loaded.beys;
        if (state.ready) emit(remote || !wasReady);
      },
      onError: (e) => {
        console.error(e);
        state.error = friendlyError(e);
        emit();
      },
    });
  } catch (e) {
    console.error(e);
    state.error = '無法連線到雲端服務，目前先使用本機資料。';
    state.authReady = true;
    emit();
  }
}

function friendlyError(e) {
  const code = e?.code || '';
  if (code.includes('permission-denied')) return '雲端拒絕存取：請確認 Firestore 規則已設定完成。';
  if (code.includes('unauthorized-domain')) return '這個網址尚未加入 Firebase 的「授權網域」。';
  if (code.includes('network')) return '網路連線失敗，資料會先存在這台裝置，恢復連線後自動同步。';
  return e?.message || String(e);
}

export function clearError() {
  state.error = null;
}

// ---------- 登入 ----------
export async function signIn() {
  state.error = null;
  if (!cloud) {
    state.error = '雲端服務還沒載入完成（可能是網路較慢），請稍後再試。';
    emit();
    return;
  }
  Local.setFlag('local-mode', null);
  try {
    await cloud.signIn();
  } catch (e) {
    state.error = friendlyError(e);
    emit();
  }
}
export async function signOut() {
  await cloud?.signOut();
}
export function chooseLocal() {
  Local.setFlag('local-mode', '1');
  emit();
}

// ---------- 讀取 ----------
export const listTournaments = () => [...state.tournaments.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
export const getTournament = (id) => (state.tournaments.has(id) ? structuredClone(state.tournaments.get(id)) : null);
export const listPlayers = () => [...state.players.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
export const getPlayer = (id) => state.players.get(id) || null;
export const findPlayerByName = (name) => [...state.players.values()].find((p) => p.name.trim() === String(name).trim()) || null;
export const listBeys = () => [...state.beys.values()];
export const getBey = (id) => state.beys.get(id) || null;

// ---------- 寫入 ----------
function persist(kind, obj) {
  if (state.mode === 'cloud') {
    cloud.write(kind, obj).catch((e) => {
      state.error = friendlyError(e);
      emit();
    });
  } else {
    const db = Local.loadLocal();
    db[kind][obj.id] = obj;
    if (!Local.saveLocal(db)) {
      state.error = '儲存失敗：瀏覽器空間不足或在無痕模式。';
    }
  }
}
function unpersist(kind, id) {
  if (state.mode === 'cloud') {
    cloud.remove(kind, id).catch((e) => {
      state.error = friendlyError(e);
      emit();
    });
  } else {
    const db = Local.loadLocal();
    delete db[kind][id];
    Local.saveLocal(db);
  }
}

export function saveTournament(t) {
  t.updatedAt = Date.now();
  const copy = structuredClone(t);
  state.tournaments.set(t.id, copy);
  persist('tournaments', copy);
}
export function deleteTournament(id) {
  state.tournaments.delete(id);
  unpersist('tournaments', id);
}
export function savePlayer(p) {
  const name = String(p.name || '').trim();
  if (!name) throw new Error('請輸入名字');
  const dup = [...state.players.values()].find((x) => x.id !== p.id && x.name.trim() === name);
  if (dup) throw new Error(`名冊裡已經有「${name}」了`);
  const now = Date.now();
  const copy = { ...p, name, createdAt: p.createdAt || now, updatedAt: now };
  state.players.set(copy.id, copy);
  persist('players', copy);
  return copy;
}
export function deletePlayer(id) {
  state.players.delete(id);
  unpersist('players', id);
}

/** 陀螺資料（自訂陀螺，或內建陀螺的照片；id 與內建陀螺相同時代表覆寫） */
export function saveBey(b) {
  const copy = { ...b, updatedAt: Date.now() };
  state.beys.set(copy.id, copy);
  persist('beys', copy);
  return copy;
}
export function deleteBey(id) {
  state.beys.delete(id);
  unpersist('beys', id);
}

/** 清除資料：kinds 例如 ['tournaments'] 或 ['tournaments', 'players'] */
export async function clearAll(kinds) {
  const items = kinds.flatMap((kind) => [...state[kind].keys()].map((id) => ({ kind, id })));
  for (const kind of kinds) state[kind] = new Map();
  if (state.mode === 'cloud') await cloud.removeMany(items);
  // 這台裝置的本機副本也一起清掉（避免登出後又看到測試資料）
  const db = Local.loadLocal();
  for (const kind of kinds) db[kind] = {};
  Local.saveLocal(db);
  emit();
  return items.length;
}

// ---------- 備份 / 上傳 ----------
export function exportAll() {
  return {
    app: 'beyblade-score',
    version: 2,
    exportedAt: new Date().toISOString(),
    players: listPlayers(),
    beys: listBeys(),
    tournaments: listTournaments(),
  };
}

/** 匯入完整備份或單場比賽（舊格式）；同名玩家會合併 */
export async function importData(obj) {
  let input;
  if (obj && Array.isArray(obj.tournaments)) input = { players: obj.players || [], tournaments: obj.tournaments, beys: obj.beys || [] };
  else if (obj && Array.isArray(obj.players) && Array.isArray(obj.defs)) input = { players: [], tournaments: [obj] };
  else throw new Error('看不懂這個檔案的格式');
  for (const t of input.tournaments) {
    t.results ??= {};
    t.live ??= {};
  }
  // 陀螺照片：圖片包（photoFrom: 'source'）不覆蓋使用者自己拍的照片
  const beys = [];
  for (const b of input.beys || []) {
    const cur = state.beys.get(b.id);
    if (b.photoFrom === 'source' && cur?.photo && cur.photoFrom !== 'source') continue;
    beys.push(cur ? { ...cur, ...b } : b);
  }
  const merged = { ...mergeData(input, listPlayers()), beys };
  await writeAll(merged);
  return { players: merged.players.length, tournaments: merged.tournaments.length, beys: beys.length };
}

async function writeAll({ players, tournaments, beys = [] }) {
  if (state.mode === 'cloud') {
    await cloud.writeMany([
      ...players.map((obj) => ({ kind: 'players', obj })),
      ...tournaments.map((obj) => ({ kind: 'tournaments', obj })),
      ...beys.map((obj) => ({ kind: 'beys', obj })),
    ]);
  } else {
    const db = Local.loadLocal();
    for (const p of players) db.players[p.id] = p;
    for (const t of tournaments) db.tournaments[t.id] = t;
    for (const b of beys) db.beys[b.id] = b;
    // 本機模式的瀏覽器空間約 5MB，放不下大量照片
    if (!Local.saveLocal(db)) throw new Error('這台裝置的本機空間不足（約 5MB）。請先登入 Google 帳號，再匯入到雲端。');
  }
  for (const p of players) state.players.set(p.id, p);
  for (const t of tournaments) state.tournaments.set(t.id, t);
  for (const b of beys) state.beys.set(b.id, b);
  emit();
}

/** 這台裝置上「還沒上傳」的本機資料數量（登入雲端時才有意義） */
export function pendingLocalUpload() {
  if (state.mode !== 'cloud' || !state.user) return null;
  if (Local.getFlag(`uploaded:${state.user.uid}`)) return null;
  const c = Local.localCounts();
  return c.tournaments || c.players ? c : null;
}

export async function uploadLocalToCloud() {
  const db = Local.loadLocal();
  const res = { ...mergeData({ players: Object.values(db.players), tournaments: Object.values(db.tournaments) }, listPlayers()), beys: Object.values(db.beys || {}) };
  await writeAll(res);
  Local.setFlag(`uploaded:${state.user.uid}`, String(Date.now()));
  return { players: res.players.length, tournaments: res.tournaments.length };
}

export function skipLocalUpload() {
  if (state.user) Local.setFlag(`uploaded:${state.user.uid}`, 'skipped');
}
