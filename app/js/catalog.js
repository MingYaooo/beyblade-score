// 陀螺圖鑑：內建清單（app/data/blades.json）＋ 使用者自訂的陀螺與照片
//
// 內建清單來源：BEYBLADE X 戰鬥陀螺瀏覽器（beyblade.phstudy.org），經站長同意使用，僅供個人非商業用途。
// 只有文字資料；照片由使用者自己拍攝，存在 beys 資料中：
//  - id 與內建陀螺相同 → 該內建陀螺的照片
//  - id 以 c- 開頭 → 使用者自訂的陀螺（新品、清單裡沒有的）

import * as S from './store.js';

export const SOURCE_NAME = 'BEYBLADE X 戰鬥陀螺瀏覽器';
export const SOURCE_URL = 'https://beyblade.phstudy.org/';
export const TYPES = {
  attack: { name: '攻擊', short: '攻' },
  defense: { name: '防禦', short: '防' },
  stamina: { name: '持久', short: '持' },
  balance: { name: '平衡', short: '平' },
};

let builtin = [];
let builtinById = new Map();
let meta = { updatedAt: '' };
let loading = null;

export function loadBuiltin() {
  loading ??= fetch('./data/blades.json')
    .then((r) => (r.ok ? r.json() : { blades: [] }))
    .then((d) => {
      builtin = d.blades || [];
      builtinById = new Map(builtin.map((b) => [b.id, b]));
      meta = { updatedAt: d.updatedAt || '' };
    })
    .catch(() => {
      loading = null; // 下次再試
    });
  return loading;
}
export const builtinInfo = () => ({ count: builtin.length, updatedAt: meta.updatedAt });

/** 合併後的一筆陀螺：{ id, code, name, ja, en, type, spin, photo, custom } */
export function getBeyEntry(id) {
  if (!id) return null;
  const b = builtinById.get(id);
  const own = S.getBey(id);
  if (b) return { ...b, photo: own?.photo || null, custom: false };
  if (own) return { id, code: own.code || '', name: own.name, ja: '', en: '', type: own.type || '', spin: own.spin || 'right', photo: own.photo || null, custom: true };
  return null;
}

export function listCatalog() {
  const customs = S.listBeys()
    .filter((b) => !builtinById.has(b.id))
    .map((b) => getBeyEntry(b.id))
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return [...customs, ...builtin.map((b) => getBeyEntry(b.id))];
}

/** 系列：BX / UX / CX / 其他 / 自訂 */
export function seriesOf(e) {
  if (e.custom) return 'custom';
  const p = (e.code || '').split('-')[0];
  if (p === 'BX' || p === 'UX' || p === 'CX') return p;
  return 'other';
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
/** 搜尋：型號、中文、日文、英文都可以；空白隔開代表「同時符合」 */
export function searchCatalog(q, { series = 'all', list = listCatalog() } = {}) {
  const terms = String(q || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(norm);
  return list.filter((e) => {
    if (series !== 'all' && seriesOf(e) !== series) return false;
    if (!terms.length) return true;
    const hay = norm(`${e.code} ${e.name} ${e.ja} ${e.en} ${TYPES[e.type]?.name || ''}`);
    return terms.every((t) => hay.includes(t));
  });
}

/**
 * 內建陀螺的圖片：直接顯示來源網站上的縮圖（經站長同意；不複製到本站）
 * 回傳 [主要網址, 備用網址]；自訂陀螺沒有
 */
export function remoteImages(e) {
  if (!e || e.custom || !builtinById.has(e.id)) return [];
  const id = encodeURIComponent(e.id);
  return [`${SOURCE_URL}images/thumb/w192/site/Blade/${id}.webp`, `${SOURCE_URL}images/thumb/w192/app/Big/${id}.webp`];
}

/** 在來源網站查看這顆陀螺 */
export function sourceLink(e) {
  const q = e.code || e.name;
  return `${SOURCE_URL}index.html?category=Blade&search=${encodeURIComponent(q)}`;
}
