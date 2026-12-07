// 本機儲存（localStorage）：沒登入雲端時使用，也是上傳到雲端前的資料來源

const KEY = 'beyblade-score:v1';

export function loadLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    const db = raw ? JSON.parse(raw) : null;
    if (db && typeof db.tournaments === 'object') {
      db.players ??= {};
      db.beys ??= {};
      db.boxes ??= {};
      db.decks ??= {};
      db.bgms ??= {};
      return db;
    }
  } catch {
    /* 讀不到就當作空的 */
  }
  return { tournaments: {}, players: {}, beys: {}, boxes: {}, decks: {}, bgms: {} };
}

export function saveLocal(db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    return true;
  } catch {
    return false;
  }
}

export function localCounts() {
  const db = loadLocal();
  return { tournaments: Object.keys(db.tournaments).length, players: Object.keys(db.players).length };
}

// 小設定（例如：是否選擇本機模式、是否已上傳過）
export function getFlag(name) {
  try {
    return localStorage.getItem(`beyblade-score:${name}`);
  } catch {
    return null;
  }
}
export function setFlag(name, value) {
  try {
    if (value === null) localStorage.removeItem(`beyblade-score:${name}`);
    else localStorage.setItem(`beyblade-score:${name}`, value);
  } catch {
    /* 忽略 */
  }
}
