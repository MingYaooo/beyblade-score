// 個人用：把圖鑑裡每顆內建陀螺的圖片，從「BEYBLADE X 戰鬥陀螺瀏覽器」（經站長同意）下載，
// 打包成可以在網頁「同步與備份 → 匯入備份檔」匯入的檔案：private/bey-images.json
//
// ⚠ 圖片版權屬原權利人，這個檔案只供自己學習、私人使用：
//   - 存在 private/ 資料夾（已設定不上傳 GitHub）
//   - 匯入後存在你自己的 Firebase（只有你的帳號看得到），不會出現在公開網站
//
// 用法：npm run download-bey-images

import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const SITE = 'https://beyblade.phstudy.org/';
const { blades } = JSON.parse(await readFile(new URL('app/data/blades.json', ROOT), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(id) {
  const urls = [`${SITE}images/thumb/w192/site/Blade/${encodeURIComponent(id)}.webp`, `${SITE}images/thumb/w192/app/Big/${encodeURIComponent(id)}.webp`];
  for (const url of urls) {
    const res = await fetch(url, { headers: { 'User-Agent': 'beyblade-score (personal use, with permission)' } });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      return `data:image/webp;base64,${buf.toString('base64')}`;
    }
  }
  return null;
}

const beys = [];
const missing = [];
for (const [i, b] of blades.entries()) {
  const photo = await download(b.id);
  if (photo) beys.push({ id: b.id, photo, photoFrom: 'source', updatedAt: Date.now() });
  else missing.push(`${b.code} ${b.name}`);
  if ((i + 1) % 20 === 0) console.log(`  ${i + 1} / ${blades.length}`);
  await sleep(150); // 不要對對方網站造成負擔
}

await mkdir(new URL('private/', ROOT), { recursive: true });
const out = new URL('private/bey-images.json', ROOT);
await writeFile(out, JSON.stringify({ app: 'beyblade-score', version: 2, kind: 'bey-images', players: [], tournaments: [], beys }));
const kb = Math.round(JSON.stringify(beys).length / 1024);
console.log(`完成：${beys.length} 張圖片（約 ${kb} KB）→ private/bey-images.json`);
if (missing.length) console.log(`找不到圖片（${missing.length}）：${missing.join('、')}`);
