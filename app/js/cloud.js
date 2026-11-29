// Firebase 雲端同步（Google 登入 + Firestore）
// 資料結構：users/{uid}/tournaments/{id}、users/{uid}/players/{id}
// 每份文件存 { data: JSON 字串, updatedAt }，避免 Firestore 對巢狀陣列 / undefined 的限制。

const VERSION = '10.14.1';
const BASE = `https://www.gstatic.com/firebasejs/${VERSION}`;

let A; // firebase-auth
let F; // firebase-firestore
let auth;
let db;
let uid = null;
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
    uid = user ? user.uid : null;
    cb.onAuth(user ? { uid: user.uid, name: user.displayName, email: user.email, photo: user.photoURL } : null);
    if (user) listen(user.uid);
  });
}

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

function listen(id) {
  const col = (name) => F.collection(db, 'users', id, name);
  unsubs.push(
    F.onSnapshot(
      col('tournaments'),
      (snap) => cb.onData('tournaments', parseDocs(snap), isRemote(snap), snap.metadata),
      (e) => cb.onError(e),
    ),
  );
  unsubs.push(
    F.onSnapshot(
      col('players'),
      (snap) => cb.onData('players', parseDocs(snap), isRemote(snap), snap.metadata),
      (e) => cb.onError(e),
    ),
  );
}

function stopListening() {
  unsubs.forEach((u) => u());
  unsubs = [];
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

const ref = (kind, id) => F.doc(db, 'users', uid, kind, id);

export function write(kind, obj) {
  if (!uid) return Promise.reject(new Error('尚未登入'));
  return F.setDoc(ref(kind, obj.id), { data: JSON.stringify(obj), updatedAt: obj.updatedAt || Date.now() });
}

export function remove(kind, id) {
  if (!uid) return Promise.reject(new Error('尚未登入'));
  return F.deleteDoc(ref(kind, id));
}

/** 一次刪除多筆：items = [{ kind, id }] */
export async function removeMany(items) {
  if (!uid) throw new Error('尚未登入');
  for (let i = 0; i < items.length; i += 400) {
    const batch = F.writeBatch(db);
    for (const { kind, id } of items.slice(i, i + 400)) batch.delete(ref(kind, id));
    await batch.commit();
  }
}

/** 一次寫入多筆（上傳本機資料、匯入備份用） */
export async function writeMany(items) {
  if (!uid) throw new Error('尚未登入');
  for (let i = 0; i < items.length; i += 400) {
    const batch = F.writeBatch(db);
    for (const { kind, obj } of items.slice(i, i + 400)) {
      batch.set(ref(kind, obj.id), { data: JSON.stringify(obj), updatedAt: obj.updatedAt || Date.now() });
    }
    await batch.commit();
  }
}
