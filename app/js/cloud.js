// Firebase 雲端同步（Google 登入 + Firestore）
//
// 資料結構（社團制）：
//   users/{uid}                         { clubId }：這個帳號屬於哪個社團
//   clubs/{clubId}                      { name, ownerUid, inviteCode }
//   clubs/{clubId}/members/{uid}        { uid, role: 'admin'|'member', playerId, name, email, photo }
//   clubs/{clubId}/tournaments/{id}     { data }                 只有管理者能改
//   clubs/{clubId}/players/{id}         { data, ownerUid }       管理者、或本人能改
//   clubs/{clubId}/boxes/{playerId}     { data, ownerUid, public } 陀螺盒：本人或管理者能改；不公開時只有本人和管理者看得到
//   clubs/{clubId}/beys/{id}            { data }                 圖鑑的照片 / 自訂陀螺（成員都能改）
//   users/{uid}/{tournaments|players|beys}  舊版（個人）資料，只在搬移到社團時讀取
//
// data 是 JSON 字串（避免 Firestore 對巢狀陣列 / undefined 的限制）；
// 權限規則需要用到的欄位（ownerUid、public）另外放在文件頂層。

const VERSION = '10.14.1';
const BASE = `https://www.gstatic.com/firebasejs/${VERSION}`;

let A; // firebase-auth
let F; // firebase-firestore
let auth;
let db;
let uid = null;
let base = null; // 'clubs/{clubId}'
let unsubs = [];
let cb;

export async function start(config, callbacks) {
  cb = callbacks;
  const [appMod, authMod, fsMod] = await Promise.all([import(`${BASE}/firebase-app.js`), import(`${BASE}/firebase-auth.js`), import(`${BASE}/firebase-firestore.js`)]);
  A = authMod;
  F = fsMod;
  const app = appMod.initializeApp(config);
  auth = A.getAuth(app);
  auth.languageCode = 'zh-TW';
  try {
    db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch {
    // 不支援離線快取的瀏覽器（例如部分無痕模式）就用一般模式
    db = F.getFirestore(app);
  }
  A.getRedirectResult(auth).catch((e) => cb.onError(e));
  A.onAuthStateChanged(auth, (user) => {
    stopListening();
    base = null;
    uid = user ? user.uid : null;
    cb.onAuth(user ? { uid: user.uid, name: user.displayName, email: user.email, photo: user.photoURL } : null);
  });
}

export async function signIn() {
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await A.signInWithPopup(auth, provider);
  } catch (e) {
    // 彈出視窗被擋、或在不支援彈窗的環境（例如部分手機 App 模式），改用整頁跳轉
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) {
      await A.signInWithRedirect(auth, provider);
    } else if (e.code !== 'auth/popup-closed-by-user') {
      throw e;
    }
  }
}

export function signOut() {
  return A.signOut(auth);
}

// ---------- 帳號 / 社團 / 成員 ----------
const plain = (snap) => (snap.exists() ? snap.data() : null);

export async function getUserDoc() {
  return plain(await F.getDoc(F.doc(db, 'users', uid)));
}
export function setUserDoc(data) {
  return F.setDoc(F.doc(db, 'users', uid), data, { merge: true });
}
export async function getClub(clubId) {
  return plain(await F.getDoc(F.doc(db, 'clubs', clubId)));
}
export function createClub(clubId, data) {
  return F.setDoc(F.doc(db, 'clubs', clubId), data);
}
export function updateClub(clubId, data) {
  return F.updateDoc(F.doc(db, 'clubs', clubId), data);
}
export async function getMember(clubId, memberUid = uid) {
  return plain(await F.getDoc(F.doc(db, 'clubs', clubId, 'members', memberUid)));
}
export function setMember(clubId, memberUid, data, merge = true) {
  return F.setDoc(F.doc(db, 'clubs', clubId, 'members', memberUid), data, { merge });
}
export function deleteMember(clubId, memberUid) {
  return F.deleteDoc(F.doc(db, 'clubs', clubId, 'members', memberUid));
}

/** 舊版個人資料（users/{uid}/...），搬移到社團時用 */
export async function readLegacy() {
  const out = {};
  for (const kind of ['tournaments', 'players', 'beys']) {
    const snap = await F.getDocs(F.collection(db, 'users', uid, kind));
    out[kind] = parseDocs(snap);
  }
  return out;
}

// ---------- 社團資料的即時同步 ----------
function parseDocs(snap) {
  const out = [];
  for (const d of snap.docs) {
    try {
      out.push(JSON.parse(d.data().data));
    } catch {
      /* 壞掉的文件略過 */
    }
  }
  return out;
}

/** 這次變動是不是來自其他裝置（自己剛寫入的不算） */
const isRemote = (snap) => snap.docChanges().some((c) => !c.doc.metadata.hasPendingWrites);

/**
 * 開始監聽社團資料
 * isAdmin：管理者看得到所有陀螺盒；成員只看得到公開的和自己的（myPlayerId）
 */
export function listenClub(clubId, { isAdmin, myPlayerId }) {
  stopListening();
  base = `clubs/${clubId}`;
  const col = (kind) => F.collection(db, 'clubs', clubId, kind);
  const sub = (ref, fn) => unsubs.push(F.onSnapshot(ref, fn, (e) => cb.onError(e)));

  for (const kind of ['tournaments', 'players', 'beys']) {
    sub(col(kind), (snap) => cb.onData(kind, parseDocs(snap), isRemote(snap), snap.metadata));
  }
  sub(col('members'), (snap) => cb.onData('members', snap.docs.map((d) => ({ ...d.data(), uid: d.id })), isRemote(snap), snap.metadata));
  sub(F.doc(db, 'clubs', clubId), (snap) => cb.onData('club', plain(snap), !snap.metadata.hasPendingWrites, snap.metadata));

  // 牌組：管理者看得到全部；成員看得到已公開的和自己的
  if (isAdmin) {
    sub(col('decks'), (snap) => cb.onData('decks', parseDocs(snap), isRemote(snap), snap.metadata));
  } else {
    let open = [];
    let own = [];
    const emitDecks = (snap) => {
      const map = new Map([...open, ...own].map((d) => [d.id, d]));
      cb.onData('decks', [...map.values()], isRemote(snap), snap.metadata);
    };
    sub(F.query(col('decks'), F.where('revealed', '==', true)), (snap) => {
      open = parseDocs(snap);
      emitDecks(snap);
    });
    sub(F.query(col('decks'), F.where('ownerUid', '==', uid)), (snap) => {
      own = parseDocs(snap);
      emitDecks(snap);
    });
  }

  if (isAdmin) {
    sub(col('boxes'), (snap) => cb.onData('boxes', parseDocs(snap), isRemote(snap), snap.metadata));
  } else {
    // 成員：公開的陀螺盒 ＋ 自己的陀螺盒，合併後回報
    let pub = [];
    let mine = [];
    const emit = (snap) => {
      const map = new Map([...pub, ...mine].map((b) => [b.id, b]));
      cb.onData('boxes', [...map.values()], isRemote(snap), snap.metadata);
    };
    sub(F.query(col('boxes'), F.where('public', '==', true)), (snap) => {
      pub = parseDocs(snap);
      emit(snap);
    });
    if (myPlayerId) {
      sub(F.doc(db, 'clubs', clubId, 'boxes', myPlayerId), (snap) => {
        try {
          mine = snap.exists() ? [JSON.parse(snap.data().data)] : [];
        } catch {
          mine = [];
        }
        emit({ docChanges: () => [{ doc: snap }], metadata: snap.metadata });
      });
    } else {
      cb.onData('boxes', [], false, { fromCache: false });
    }
  }
}

export function stopListening() {
  unsubs.forEach((u) => u());
  unsubs = [];
}

/** 讀取一份社團文件（不監聽）：例如出場 BGM，只在播放時才讀，避免每位成員都下載 */
export async function getOne(kind, id) {
  if (!uid || !base) return null;
  const snap = await F.getDoc(F.doc(db, base, kind, id));
  if (!snap.exists()) return null;
  try {
    return JSON.parse(snap.data().data);
  } catch {
    return null;
  }
}

// ---------- 攝影機連線資訊（不是 JSON 包裝，直接存欄位） ----------
export function setRaw(kind, id, data, merge = true) {
  if (!base) return Promise.reject(new Error('尚未加入社團'));
  return F.setDoc(F.doc(db, base, kind, id), data, { merge });
}
export function watchRaw(kind, id, fn) {
  if (!base) throw new Error('尚未加入社團');
  return F.onSnapshot(
    F.doc(db, base, kind, id),
    (snap) => fn(snap.exists() ? snap.data() : null),
    (e) => cb.onError(e),
  );
}
export function deleteRaw(kind, id) {
  if (!base) return Promise.resolve();
  return F.deleteDoc(F.doc(db, base, kind, id)).catch(() => {});
}

// ---------- 寫入 ----------
/** 權限規則需要的頂層欄位 */
function metaOf(kind, obj) {
  if (kind === 'players' || kind === 'bgms') return { ownerUid: obj.ownerUid || null };
  if (kind === 'boxes') return { ownerUid: obj.ownerUid || null, public: !!obj.public };
  if (kind === 'decks') return { ownerUid: obj.ownerUid || null, tournamentId: obj.tournamentId, revealed: !!obj.revealed };
  return {};
}
const docOf = (kind, obj) => ({ data: JSON.stringify(obj), updatedAt: obj.updatedAt || Date.now(), ...metaOf(kind, obj) });
const ref = (kind, id) => F.doc(db, base, kind, id);
const ready = () => {
  if (!uid) throw new Error('尚未登入');
  if (!base) throw new Error('尚未加入社團');
};

export function write(kind, obj) {
  try {
    ready();
  } catch (e) {
    return Promise.reject(e);
  }
  return F.setDoc(ref(kind, obj.id), docOf(kind, obj));
}

export function remove(kind, id) {
  try {
    ready();
  } catch (e) {
    return Promise.reject(e);
  }
  return F.deleteDoc(ref(kind, id));
}

/** 一次刪除多筆：items = [{ kind, id }] */
export async function removeMany(items) {
  ready();
  for (let i = 0; i < items.length; i += 400) {
    const batch = F.writeBatch(db);
    for (const { kind, id } of items.slice(i, i + 400)) batch.delete(ref(kind, id));
    await batch.commit();
  }
}

/** 一次寫入多筆（搬移資料、匯入備份用）；clubId 可指定（建立社團時 base 還沒設定） */
export async function writeMany(items, clubId = null) {
  if (!uid) throw new Error('尚未登入');
  const b = clubId ? `clubs/${clubId}` : base;
  if (!b) throw new Error('尚未加入社團');
  // 每批最多 100 筆，避免含照片時單次請求太大
  for (let i = 0; i < items.length; i += 100) {
    const batch = F.writeBatch(db);
    for (const { kind, obj } of items.slice(i, i + 100)) batch.set(F.doc(db, b, kind, obj.id), docOf(kind, obj));
    await batch.commit();
  }
}
