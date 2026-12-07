// 從「BEYBLADE X 戰鬥陀螺瀏覽器」（beyblade.phstudy.org，經站長同意使用）
// 下載上蓋（Blade）的名稱、型號、類型資料，整理成 app/data/blades.json。
// 只取文字資料，不下載圖片（圖片版權屬於官方，不在授權範圍內）。
//
// 用法：npm run update-blades

import { writeFile, mkdir } from 'node:fs/promises';

const SRC = 'https://beyblade.phstudy.org/data/main.zh-TW.json';
const OUT = new URL('../app/data/blades.json', import.meta.url);

const res = await fetch(SRC, { headers: { 'User-Agent': 'beyblade-score (personal use, with permission)' } });
if (!res.ok) throw new Error(`下載失敗：HTTP ${res.status}`);
const { data } = await res.json();

const TYPES = new Set(['attack', 'defense', 'stamina', 'balance']);
// 名稱前面的型號（例如「UX-15-01 」）拿掉，型號另外存
const stripCode = (s = '') => s.replace(/^[A-Z]{2,4}-\d+(-\d+)?\s*/, '').trim();
const codeOf = (s = '', fallback = '') => (s.match(/^([A-Z]{2,4}-\d+(-\d+)?)/) || [])[1] || fallback || '';

const blades = Object.values(data.BeybladePartsBlade || {})
  .filter((b) => !b.invalid && b.collection_visible?.['zh-TW'] && b.name?.['zh-TW'])
  .sort((a, b) => (a.collection_order ?? 9999) - (b.collection_order ?? 9999))
  .map((b) => ({
    id: b.id,
    code: codeOf(b.name['zh-TW'], b.base_set_id),
    name: stripCode(b.name['zh-TW']),
    ja: stripCode(b.name['ja-JP']),
    en: stripCode(b.name['en-US']),
    type: TYPES.has(b.type) ? b.type : '',
    spin: b.defaultStatus?.rotation === 'left' ? 'left' : 'right',
  }));

await mkdir(new URL('.', OUT), { recursive: true });
await writeFile(
  OUT,
  JSON.stringify(
    {
      source: 'BEYBLADE X 戰鬥陀螺瀏覽器 https://beyblade.phstudy.org/（經站長同意使用，僅供個人非商業用途）',
      updatedAt: new Date().toISOString().slice(0, 10),
      blades,
    },
    null,
    0,
  ),
);
console.log(`已更新 ${blades.length} 顆上蓋 → app/data/blades.json`);
