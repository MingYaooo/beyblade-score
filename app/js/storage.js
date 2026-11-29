// 存在手機瀏覽器的 localStorage

const KEY = 'beyblade-score:v1';

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    const db = raw ? JSON.parse(raw) : null;
    if (db && typeof db.tournaments === 'object') return db;
  } catch {
    /* 讀不到就當作空的 */
  }
  return { tournaments: {} };
}

function save(db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    return true;
  } catch {
    alert('儲存失敗：瀏覽器可能是無痕模式或空間不足。請記得匯出備份。');
    return false;
  }
}

export function listTournaments() {
  return Object.values(load().tournaments).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getTournament(id) {
  return load().tournaments[id] || null;
}

export function saveTournament(t) {
  const db = load();
  db.tournaments[t.id] = t;
  save(db);
}

export function deleteTournament(id) {
  const db = load();
  delete db.tournaments[id];
  save(db);
}
