// 統一的資料介面：畫面只跟這裡打交道，不用管資料存在本機還是雲端
//
// 模式：
//  - 'local'：沒有設定 Firebase，或使用者選擇「本機模式」→ 存在這台裝置的 localStorage，自己就是管理者
//  - 'cloud'：已用 Google 登入 → 資料存在「社團」底下（Firestore），成員之間即時同步
//
// 社團只有一個（id 固定為 main）：建立的人是管理者，其他人用邀請連結加入成為成員。

import * as Local from './storage.js';
import { firebaseConfig } from './firebase-config.js';
import { linkToRoster, mergeData } from './core/roster.js';
import { uid as newId } from './core/util.js';
import { deckId } from './core/deck.js';

export const CLUB_ID = 'main';
const KINDS = ['tournaments', 'players', 'beys', 'boxes', 'decks'];
const CLOUD_KINDS = [...KINDS, 'members', 'club'];

const emptyLoaded = () => Object.fromEntries(CLOUD_KINDS.map((k) => [k, false]));

const state = {
  configured: !!firebaseConfig,
  mode: 'local',
  authReady: false, // 已知道登入狀態
  ready: false, // 資料已載入
  user: null,
  needsClub: false, // 已登入但還沒加入社團
  club: null,
  me: null, // 自己的成員資料 { uid, role, playerId }
  listenKey: '',
  tournaments: new Map(),
  players: new Map(),
  beys: new Map(), // 陀螺：自訂陀螺、內建陀螺的照片
  boxes: new Map(), // 陀螺盒：{ id: 玩家 id, beys: [{ ref, photo? }], public, ownerUid }
  decks: new Map(), // 牌組：{ id: 比賽id_玩家pid, tournamentId, pid, beys: [{ ref, photo? }], ownerUid, revealed }
  members: new Map(),
  loaded: emptyLoaded(),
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
    needsClub: state.needsClub,
    club: state.club,
    me: state.me,
    error: state.error,
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
    fromCache: state.fromCache,
    localChosen: Local.getFlag('local-mode') === '1',
  };
}

// ---------- 權限 ----------
export const isAdmin = () => state.mode === 'local' || state.me?.role === 'admin';
export const myUid = () => state.user?.uid || null;
export const myPlayerId = () => (state.mode === 'cloud' ? state.me?.playerId || null : null);
/** 可以修改這位玩家（名字、照片、陀螺盒） */
export const canEditPlayer = (p) => isAdmin() || (!!p && !!myUid() && p.ownerUid === myUid());
/** 看得到這位玩家的陀螺盒 */
export function canSeeBox(playerId) {
  if (isAdmin()) return true;
  const p = state.players.get(playerId);
  if (p && p.ownerUid === myUid()) return true;
  return !!state.boxes.get(playerId)?.public;
}

// ---------- 啟動 ----------
/** 舊資料轉換：玩家身上的 beys 搬到陀螺盒 */
function splitBoxes(players, boxes) {
  const outBoxes = new Map(boxes.map((b) => [b.id, b]));
  const outPlayers = [];
  let changed = false;
  for (const p of players) {
    if (Array.isArray(p.beys)) {
      const { beys, ...rest } = p;
      if (!outBoxes.has(p.id) && beys.length) outBoxes.set(p.id, { id: p.id, beys, public: true, ownerUid: p.ownerUid || null });
      outPlayers.push(rest);
      changed = true;
    } else outPlayers.push(p);
  }
  return { players: outPlayers, boxes: [...outBoxes.values()], changed };
}

function loadLocalState() {
  const db = Local.loadLocal();
  db.boxes ??= {};
  let dirty = false;
  // 舊版資料（還沒有名冊）：依名字自動建立名冊並連結
  const linked = linkToRoster(Object.values(db.tournaments), Object.values(db.players));
  if (linked.changedPlayers.length || linked.changedTournaments.length) {
    db.players = Object.fromEntries(linked.players.map((p) => [p.id, p]));
    for (const t of linked.changedTournaments) db.tournaments[t.id] = t;
    dirty = true;
  }
  const split = splitBoxes(Object.values(db.players), Object.values(db.boxes));
  if (split.changed) {
    db.players = Object.fromEntries(split.players.map((p) => [p.id, p]));
    db.boxes = Object.fromEntries(split.boxes.map((b) => [b.id, b]));
    dirty = true;
  }
  if (dirty) Local.saveLocal(db);
  state.tournaments = new Map(Object.entries(db.tournaments));
  state.players = new Map(Object.entries(db.players));
  state.beys = new Map(Object.entries(db.beys || {}));
  state.boxes = new Map(Object.entries(db.boxes || {}));
  state.decks = new Map(Object.entries(db.decks || {}));
  state.members = new Map();
}

function useLocal() {
  state.mode = 'local';
  state.needsClub = false;
  state.club = null;
  state.me = null;
  loadLocalState();
  state.ready = true;
}

function resetCloudState() {
  for (const k of KINDS) state[k] = new Map();
  state.members = new Map();
  state.club = null;
  state.loaded = emptyLoaded();
  state.listenKey = '';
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
      onAuth: async (user) => {
        state.user = user;
        state.authReady = true;
        if (!user) {
          useLocal();
          emit();
          return;
        }
        state.mode = 'cloud';
        state.ready = false;
        state.needsClub = false;
        state.me = null;
        resetCloudState();
        emit();
        try {
          await enterClub();
        } catch (e) {
          console.error(e);
          state.error = friendlyError(e);
          state.needsClub = true;
          state.ready = true;
          emit();
        }
      },
      onData,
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

function onData(kind, list, remote, meta) {
  if (state.mode !== 'cloud') return;
  if (kind === 'club') state.club = list;
  else if (kind === 'members') {
    state.members = new Map(list.map((m) => [m.uid, m]));
    const me = state.members.get(myUid());
    if (me) {
      state.me = me;
      // 角色或連結的玩家改變了：重新監聽（成員要能看到自己的陀螺盒）
      const key = `${me.role}|${me.playerId || ''}`;
      if (key !== state.listenKey) {
        listen();
        return;
      }
    } else if (state.loaded.members) {
      // 自己被移出社團
      cloud.stopListening();
      state.me = null;
      state.needsClub = true;
      state.error = '你已不在社團中。';
      resetCloudState();
      state.ready = true;
      emit();
      return;
    }
  } else state[kind] = new Map(list.map((x) => [x.id, x]));
  state.loaded[kind] = true;
  state.fromCache = meta?.fromCache;
  const wasReady = state.ready;
  state.ready = CLOUD_KINDS.every((k) => state.loaded[k]);
  if (state.ready) emit(remote || !wasReady);
}

function listen() {
  state.listenKey = `${state.me.role}|${state.me.playerId || ''}`;
  const keepLoaded = state.loaded;
  state.loaded = { ...keepLoaded, boxes: false };
  cloud.listenClub(CLUB_ID, { isAdmin: state.me.role === 'admin', myPlayerId: state.me.playerId || null });
}

async function enterClub() {
  const u = await cloud.getUserDoc();
  if (u?.clubId) {
    const m = await cloud.getMember(u.clubId).catch(() => null);
    if (m) {
      state.me = { ...m, uid: myUid() };
      state.needsClub = false;
      listen();
      return;
    }
  }
  // 還沒加入社團
  state.needsClub = true;
  state.ready = true;
  emit();
}

function friendlyError(e) {
  const code = e?.code || '';
  if (code.includes('permission-denied')) return '雲端拒絕存取：可能是邀請碼不對，或 Firestore 規則還沒更新。';
  if (code.includes('unauthorized-domain')) return '這個網址尚未加入 Firebase 的「授權網域」。';
  if (code.includes('popup-blocked')) return '登入視窗被瀏覽器擋住了，請再按一次「使用 Google 帳號登入」。如果一直被擋，請到瀏覽器設定允許這個網站開啟彈出式視窗。';
  if (code.includes('operation-not-supported') || code.includes('web-storage-unsupported'))
    return '這個瀏覽器不支援 Google 登入（常見於 LINE、FB 等 App 內建瀏覽器），請改用 Safari 或 Chrome 開啟網頁。';
  if (code.includes('network') || code.includes('unavailable')) return '網路連線失敗，資料會先存在這台裝置，恢復連線後自動同步。';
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

// ---------- 社團 ----------
const randomCode = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6);
const myProfile = () => ({ uid: myUid(), name: state.user?.name || '', email: state.user?.email || '', photo: state.user?.photo || '' });

export function inviteLink() {
  const code = state.club?.inviteCode;
  if (!code) return '';
  return `${location.origin}${location.pathname}#/join/${code}`;
}

/** 建立社團（管理者）：並把舊的個人雲端資料、這台裝置的本機資料搬進社團 */
export async function createClub(name) {
  try {
    await cloud.createClub(CLUB_ID, { name: name || '陀螺社團', ownerUid: myUid(), inviteCode: randomCode(), createdAt: Date.now() });
  } catch (e) {
    if (String(e.code).includes('permission-denied')) throw new Error('社團已經存在。請向管理者索取邀請連結加入。');
    throw e;
  }
  await cloud.setMember(CLUB_ID, myUid(), { ...myProfile(), role: 'admin', joinedAt: Date.now() }, false);
  await cloud.setUserDoc({ clubId: CLUB_ID });

  // 搬移：舊版個人雲端資料 ＋ 這台裝置的本機資料
  const legacy = await cloud.readLegacy().catch(() => ({ tournaments: [], players: [], beys: [] }));
  const local = Local.loadLocal();
  const merged1 = mergeData({ players: legacy.players, tournaments: legacy.tournaments }, []);
  const allPlayers = merged1.players;
  const merged2 = Local.getFlag(`uploaded:${myUid()}`) ? { players: [], tournaments: [] } : mergeData({ players: Object.values(local.players), tournaments: Object.values(local.tournaments) }, allPlayers);
  const players = [...allPlayers.filter((p) => !merged2.players.some((q) => q.id === p.id)), ...merged2.players];
  const split = splitBoxes(players, Object.values(local.boxes || {}));
  const beys = new Map([...(legacy.beys || []), ...Object.values(local.beys || {})].map((b) => [b.id, b]));
  const items = [
    ...split.players.map((obj) => ({ kind: 'players', obj })),
    ...split.boxes.map((obj) => ({ kind: 'boxes', obj })),
    ...[...merged1.tournaments, ...merged2.tournaments].map((obj) => ({ kind: 'tournaments', obj })),
    ...[...beys.values()].map((obj) => ({ kind: 'beys', obj })),
  ];
  if (items.length) await cloud.writeMany(items, CLUB_ID);
  Local.setFlag(`uploaded:${myUid()}`, String(Date.now()));

  state.me = { ...myProfile(), role: 'admin' };
  state.needsClub = false;
  state.error = null;
  state.ready = false;
  resetCloudState();
  listen();
  emit();
  return { moved: items.length };
}

/** 用邀請碼加入社團（成員） */
export async function joinClub(code) {
  try {
    await cloud.setMember(CLUB_ID, myUid(), { ...myProfile(), role: 'member', inviteCode: String(code || ''), joinedAt: Date.now() }, false);
  } catch (e) {
    if (String(e.code).includes('permission-denied')) throw new Error('邀請連結不正確或已失效，請向管理者索取新的邀請連結。');
    throw e;
  }
  await cloud.setUserDoc({ clubId: CLUB_ID });
  state.me = { ...myProfile(), role: 'member' };
  state.needsClub = false;
  state.error = null;
  state.ready = false;
  resetCloudState();
  listen();
  emit();
}

/** 成員：認領名冊上還沒有人連結的玩家，當作自己 */
export async function claimPlayer(playerId) {
  const p = state.players.get(playerId);
  if (!p) throw new Error('找不到這位玩家');
  if (p.ownerUid && p.ownerUid !== myUid()) throw new Error('這位玩家已經連結到其他帳號');
  savePlayer({ ...p, ownerUid: myUid() });
  const box = state.boxes.get(playerId);
  if (box) saveBox({ ...box, ownerUid: myUid() });
  await cloud.setMember(CLUB_ID, myUid(), { playerId });
}

/** 成員：建立自己的玩家資料 */
export async function createMyPlayer({ name, avatar }) {
  const p = savePlayer({ id: newId(), name, avatar: avatar || undefined, ownerUid: myUid() });
  await cloud.setMember(CLUB_ID, myUid(), { playerId: p.id });
  return p;
}

/** 管理者：把成員連結到名冊上的玩家（playerId 為 null 代表取消連結） */
export async function linkMember(memberUid, playerId) {
  const m = state.members.get(memberUid);
  if (!m) throw new Error('找不到這位成員');
  if (m.playerId && m.playerId !== playerId) {
    const old = state.players.get(m.playerId);
    if (old && old.ownerUid === memberUid) savePlayer({ ...old, ownerUid: null });
    const oldBox = state.boxes.get(m.playerId);
    if (oldBox && oldBox.ownerUid === memberUid) saveBox({ ...oldBox, ownerUid: null });
  }
  if (playerId) {
    const p = state.players.get(playerId);
    if (!p) throw new Error('找不到這位玩家');
    // 這位玩家原本連結到別的成員：那位成員改成未連結（避免兩個人指到同一位玩家）
    const prev = [...state.members.values()].find((x) => x.uid !== memberUid && x.playerId === playerId);
    if (prev) await cloud.setMember(CLUB_ID, prev.uid, { playerId: null });
    savePlayer({ ...p, ownerUid: memberUid });
    const box = state.boxes.get(playerId);
    if (box) saveBox({ ...box, ownerUid: memberUid });
  }
  await cloud.setMember(CLUB_ID, memberUid, { playerId: playerId || null });
}

export async function setMemberRole(memberUid, role) {
  await cloud.setMember(CLUB_ID, memberUid, { role });
}

/** 管理者：把成員移出社團（玩家資料保留，只取消連結） */
export async function removeMember(memberUid) {
  const m = state.members.get(memberUid);
  if (m?.playerId) {
    const p = state.players.get(m.playerId);
    if (p && p.ownerUid === memberUid) savePlayer({ ...p, ownerUid: null });
  }
  await cloud.deleteMember(CLUB_ID, memberUid);
}

/** 成員：離開社團 */
export async function leaveClub() {
  await cloud.deleteMember(CLUB_ID, myUid());
  await cloud.setUserDoc({ clubId: null });
  cloud.stopListening();
  resetCloudState();
  state.me = null;
  state.needsClub = true;
  emit();
}

export async function renameClub(name) {
  await cloud.updateClub(CLUB_ID, { name });
}
export async function regenerateInvite() {
  await cloud.updateClub(CLUB_ID, { inviteCode: randomCode() });
}

/** 手機攝影機的轉送伺服器（TURN）：存在社團文件，只有成員讀得到 */
export const turnConfig = () => state.club?.turn || null;
export async function saveTurn(turn) {
  await cloud.updateClub(CLUB_ID, { turn: turn || null });
}

// ---------- 讀取 ----------
export const listTournaments = () => [...state.tournaments.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
export const getTournament = (id) => (state.tournaments.has(id) ? structuredClone(state.tournaments.get(id)) : null);
export const listPlayers = () => [...state.players.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
export const getPlayer = (id) => state.players.get(id) || null;
export const findPlayerByName = (name) => [...state.players.values()].find((p) => p.name.trim() === String(name).trim()) || null;
export const listBeys = () => [...state.beys.values()];
export const getBey = (id) => state.beys.get(id) || null;
export const getBox = (playerId) => state.boxes.get(playerId) || null;
export const listMembers = () => [...state.members.values()].sort((a, b) => (a.role === b.role ? (a.joinedAt || 0) - (b.joinedAt || 0) : a.role === 'admin' ? -1 : 1));
export const getDeck = (tournamentId, pid) => state.decks.get(deckId(tournamentId, pid)) || null;
export const decksOf = (tournamentId) => [...state.decks.values()].filter((d) => d.tournamentId === tournamentId);
export const memberOfPlayer = (playerId) => [...state.members.values()].find((m) => m.playerId === playerId) || null;

// ---------- 寫入 ----------
function persist(kind, obj) {
  if (state.mode === 'cloud') {
    cloud.write(kind, obj).catch((e) => {
      state.error = friendlyError(e);
      emit();
    });
  } else {
    const db = Local.loadLocal();
    db[kind] ??= {};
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
    if (db[kind]) delete db[kind][id];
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
  for (const d of decksOf(id)) {
    state.decks.delete(d.id);
    unpersist('decks', d.id);
  }
}

/** 這位比賽玩家（pid）的牌組由誰擁有：連到名冊且名冊玩家有連結帳號時，就是那個帳號 */
function deckOwner(t, pid) {
  const tp = t.players.find((x) => x.id === pid);
  const rp = tp?.rosterId ? state.players.get(tp.rosterId) : null;
  return rp?.ownerUid || null;
}
/** 可以設定這位玩家的牌組：管理者；或本人且尚未公開 */
export function canEditDeck(t, pid) {
  const d = getDeck(t.id, pid);
  if (isAdmin()) return true;
  return !!myUid() && deckOwner(t, pid) === myUid() && !d?.revealed;
}
/** 儲存牌組：beys = [{ ref, photo? }]（最多 3 顆，依出場順序） */
export function saveDeck(t, pid, beys) {
  const cur = getDeck(t.id, pid);
  const d = { id: deckId(t.id, pid), tournamentId: t.id, pid, beys: beys.slice(0, 3), ownerUid: deckOwner(t, pid), revealed: !!cur?.revealed, updatedAt: Date.now() };
  state.decks.set(d.id, d);
  persist('decks', d);
  return d;
}
export function clearDeck(t, pid) {
  const id = deckId(t.id, pid);
  state.decks.delete(id);
  unpersist('decks', id);
}
/** 公開牌組（管理者）：pids 不給就是這場比賽全部 */
export function revealDecks(t, pids = null) {
  if (!isAdmin()) return 0;
  let n = 0;
  for (const d of decksOf(t.id)) {
    if (d.revealed || (pids && !pids.includes(d.pid))) continue;
    const nd = { ...d, revealed: true, updatedAt: Date.now() };
    state.decks.set(nd.id, nd);
    persist('decks', nd);
    n++;
  }
  return n;
}
export function savePlayer(p) {
  const name = String(p.name || '').trim();
  if (!name) throw new Error('請輸入名字');
  const dup = [...state.players.values()].find((x) => x.id !== p.id && x.name.trim() === name);
  if (dup) throw new Error(`名冊裡已經有「${name}」了`);
  const now = Date.now();
  const copy = { ...p, name, createdAt: p.createdAt || now, updatedAt: now };
  if (copy.avatar === undefined) delete copy.avatar;
  state.players.set(copy.id, copy);
  persist('players', copy);
  return copy;
}
export function deletePlayer(id) {
  state.players.delete(id);
  unpersist('players', id);
  if (state.boxes.has(id)) {
    state.boxes.delete(id);
    unpersist('boxes', id);
  }
}

/** 陀螺盒：box = { id: 玩家 id, beys, public }；ownerUid 跟著玩家 */
export function saveBox(box) {
  const p = state.players.get(box.id);
  const copy = { ...box, public: box.public !== false, ownerUid: box.ownerUid !== undefined ? box.ownerUid : p?.ownerUid || null, updatedAt: Date.now() };
  state.boxes.set(copy.id, copy);
  persist('boxes', copy);
  return copy;
}

// ---------- 攝影機連線（需要登入雲端） ----------
const needCloud = () => {
  if (state.mode !== 'cloud' || !state.me) throw new Error('手機攝影機需要登入社團帳號');
};
export function camWrite(id, data, merge = true) {
  needCloud();
  return cloud.setRaw('cams', id, { ...data, uid: myUid(), at: Date.now() }, merge);
}
export function camWatch(id, fn) {
  needCloud();
  return cloud.watchRaw('cams', id, fn);
}
export function camDelete(id) {
  if (state.mode === 'cloud') cloud.deleteRaw('cams', id);
}

// ---------- 出場 BGM（自訂曲；只在播放時讀取） ----------
// 每位玩家最多 BGM_SLOTS 首：第 1 格的 id 就是玩家 id（相容舊資料），其他是「玩家id_s2」…
// 對戰曲目（社團共用、管理者上傳）：battle-1 … battle-BATTLE_SLOTS
export const BGM_SLOTS = 5;
export const BATTLE_SLOTS = 5;
export const bgmSlotId = (playerId, slot = 1) => (slot > 1 ? `${playerId}_s${slot}` : playerId);
export const battleTrackId = (n) => `battle-${n}`;
const bgmCache = new Map();
/** 讀取一首自訂曲：{ id, url, name, start, seconds } 或 null */
export async function loadBgm(id) {
  if (bgmCache.has(id)) return bgmCache.get(id);
  let clip = null;
  if (state.mode === 'cloud') clip = await cloud.getOne('bgms', id).catch(() => null);
  else clip = Local.loadLocal().bgms?.[id] || null;
  bgmCache.set(id, clip);
  return clip;
}
/** 存一首自訂曲；playerId 是擁有者（對戰曲目不屬於任何玩家，給 null） */
export function saveBgm(id, clip, playerId = id) {
  const p = playerId ? state.players.get(playerId) : null;
  const obj = { id, ...clip, ownerUid: p?.ownerUid || null, updatedAt: Date.now() };
  bgmCache.set(id, obj);
  persist('bgms', obj);
  return obj;
}
export function deleteBgm(id) {
  bgmCache.set(id, null);
  unpersist('bgms', id);
}
/** 玩家的 5 格自訂曲：[{ slot, clip }] */
export const loadBgmSlots = (playerId) =>
  Promise.all(Array.from({ length: BGM_SLOTS }, (_, i) => loadBgm(bgmSlotId(playerId, i + 1)).catch(() => null).then((clip) => ({ slot: i + 1, clip }))));
/** 社團對戰曲目：[{ n, clip }] */
export const loadBattleTracks = () =>
  Promise.all(Array.from({ length: BATTLE_SLOTS }, (_, i) => loadBgm(battleTrackId(i + 1)).catch(() => null).then((clip) => ({ n: i + 1, clip }))));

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
  const all = [...kinds, ...(kinds.includes('players') ? ['boxes'] : []), ...(kinds.includes('tournaments') ? ['decks'] : [])];
  const items = all.flatMap((kind) => [...state[kind].keys()].map((id) => ({ kind, id })));
  if (state.mode === 'cloud') await cloud.removeMany(items);
  for (const kind of all) state[kind] = new Map();
  // 這台裝置的本機副本也一起清掉（避免登出後又看到測試資料）
  const db = Local.loadLocal();
  for (const kind of all) db[kind] = {};
  Local.saveLocal(db);
  emit();
  return items.length;
}

// ---------- 備份 / 上傳 ----------
export function exportAll() {
  return {
    app: 'beyblade-score',
    version: 3,
    exportedAt: new Date().toISOString(),
    players: listPlayers(),
    boxes: [...state.boxes.values()],
    decks: [...state.decks.values()],
    beys: listBeys(),
    tournaments: listTournaments(),
  };
}

/** 匯入完整備份或單場比賽（舊格式）；同名玩家會合併 */
export async function importData(obj) {
  let input;
  if (obj && Array.isArray(obj.tournaments)) input = { players: obj.players || [], tournaments: obj.tournaments, beys: obj.beys || [], boxes: obj.boxes || [] };
  else if (obj && Array.isArray(obj.players) && Array.isArray(obj.defs)) input = { players: [], tournaments: [obj], beys: [], boxes: [] };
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
  const merged = mergeData(input, listPlayers());
  const split = splitBoxes(merged.players, input.boxes || []);
  await writeAll({ players: split.players, tournaments: merged.tournaments, beys, boxes: split.boxes });
  return { players: split.players.length, tournaments: merged.tournaments.length, beys: beys.length };
}

async function writeAll({ players, tournaments, beys = [], boxes = [] }) {
  if (state.mode === 'cloud') {
    await cloud.writeMany([
      ...players.map((obj) => ({ kind: 'players', obj })),
      ...boxes.map((obj) => ({ kind: 'boxes', obj })),
      ...tournaments.map((obj) => ({ kind: 'tournaments', obj })),
      ...beys.map((obj) => ({ kind: 'beys', obj })),
    ]);
  } else {
    const db = Local.loadLocal();
    db.boxes ??= {};
    for (const p of players) db.players[p.id] = p;
    for (const t of tournaments) db.tournaments[t.id] = t;
    for (const b of beys) db.beys[b.id] = b;
    for (const b of boxes) db.boxes[b.id] = b;
    // 本機模式的瀏覽器空間約 5MB，放不下大量照片
    if (!Local.saveLocal(db)) throw new Error('這台裝置的本機空間不足（約 5MB）。請先登入 Google 帳號，再匯入到雲端。');
  }
  for (const p of players) state.players.set(p.id, p);
  for (const t of tournaments) state.tournaments.set(t.id, t);
  for (const b of beys) state.beys.set(b.id, b);
  for (const b of boxes) state.boxes.set(b.id, b);
  emit();
}

/** 管理者：這台裝置上「還沒上傳」的本機資料數量 */
export function pendingLocalUpload() {
  if (state.mode !== 'cloud' || !state.user || !isAdmin()) return null;
  if (Local.getFlag(`uploaded:${state.user.uid}`)) return null;
  const c = Local.localCounts();
  return c.tournaments || c.players ? c : null;
}

export async function uploadLocalToCloud() {
  const db = Local.loadLocal();
  const merged = mergeData({ players: Object.values(db.players), tournaments: Object.values(db.tournaments) }, listPlayers());
  const split = splitBoxes(merged.players, Object.values(db.boxes || {}));
  const res = { players: split.players, tournaments: merged.tournaments, beys: Object.values(db.beys || {}), boxes: split.boxes };
  await writeAll(res);
  Local.setFlag(`uploaded:${state.user.uid}`, String(Date.now()));
  return { players: res.players.length, tournaments: res.tournaments.length };
}

export function skipLocalUpload() {
  if (state.user) Local.setFlag(`uploaded:${state.user.uid}`, 'skipped');
}
