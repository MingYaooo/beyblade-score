// 上位圖：比賽結束後把前三名畫成一張海報（1080×1350，適合分享到 LINE / IG）
//
// drawPodium({ title, sub, team, slots }) → Promise<HTMLCanvasElement>
//   slots: [第1名, 第2名, 第3名]，每個是 [{ name, slogan, record, avatar, color, beys: [{ name, photo, type }] }]
//   （同名次並列時一個 slot 會有多人）
// 圖片只畫得出同網域或 data: 的照片；外部網站的陀螺圖沒有開放跨網域，會改畫成屬性色的圓＋名字

const W = 1080;
const H = 1350;
const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';
const TYPE_COLORS = { attack: '#ff5a3c', defense: '#3d8bff', stamina: '#2fc28a', balance: '#b06bff' };
const TYPE_SHORT = { attack: '攻', defense: '防', stamina: '持', balance: '平' };
const MEDAL = [
  { main: '#ffd23f', dark: '#b8860b', label: '1ST', zh: '冠軍' },
  { main: '#d9e2f0', dark: '#8a96a8', label: '2ND', zh: '亞軍' },
  { main: '#e8925a', dark: '#9a5426', label: '3RD', zh: '季軍' },
];

/** 讀圖片；外部網址沒開放跨網域就放棄（避免整張圖不能存） */
function loadImage(src) {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
    setTimeout(() => resolve(null), 6000);
  });
}

function font(size, weight = 700) {
  return `${weight} ${size}px ${FONT}`;
}

/** 文字太長就縮小字級，最小 minSize，還是太長就截斷加「…」 */
function fitText(g, text, maxW, size, weight = 700, minSize = 18) {
  let s = size;
  g.font = font(s, weight);
  while (g.measureText(text).width > maxW && s > minSize) {
    s -= 2;
    g.font = font(s, weight);
  }
  let t = text;
  while (g.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -2) + '…';
  return t;
}

function drawText(g, text, x, y, { size, weight = 700, color = '#fff', maxW = 900, minSize, shadow = null, align = 'center' }) {
  if (!text) return;
  g.save();
  const t = fitText(g, text, maxW, size, weight, minSize);
  g.textAlign = align;
  g.textBaseline = 'middle';
  if (shadow) {
    g.shadowColor = shadow;
    g.shadowBlur = 18;
  }
  g.fillStyle = color;
  g.fillText(t, x, y);
  g.restore();
}

function circleClip(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.closePath();
}

/** 圓形頭像：照片或彩色底＋名字第一個字；外圈獎牌色 */
async function drawAvatar(g, p, x, y, r, medal) {
  g.save();
  g.shadowColor = medal.main;
  g.shadowBlur = r * 0.35;
  circleClip(g, x, y, r + r * 0.09);
  const ring = g.createLinearGradient(x - r, y - r, x + r, y + r);
  ring.addColorStop(0, medal.main);
  ring.addColorStop(0.5, '#fff8');
  ring.addColorStop(1, medal.dark);
  g.fillStyle = ring;
  g.fill();
  g.restore();

  const img = await loadImage(p.avatar);
  g.save();
  circleClip(g, x, y, r);
  g.clip();
  if (img) {
    const s = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, x - r, y - r, r * 2, r * 2);
  } else {
    g.fillStyle = p.color || '#ff7a1a';
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.fillStyle = '#fff';
    g.font = font(Math.round(r * 0.95), 900);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(p.name || '?').trim()[0] || '?', x, y + r * 0.04);
  }
  g.restore();
}

/** 一顆陀螺：照片，或屬性色的圓＋屬性字；下面寫名字 */
async function drawBey(g, b, x, y, r, nameSize) {
  const img = await loadImage(b.photo);
  g.save();
  circleClip(g, x, y, r);
  g.fillStyle = '#0b1020';
  g.fill();
  g.lineWidth = Math.max(2, r * 0.08);
  g.strokeStyle = TYPE_COLORS[b.type] || '#8a96a8';
  g.stroke();
  g.clip();
  if (img) {
    const s = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, x - r, y - r, r * 2, r * 2);
  } else {
    const grd = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    const c = TYPE_COLORS[b.type] || '#5a6680';
    grd.addColorStop(0, '#fff');
    grd.addColorStop(0.25, c);
    grd.addColorStop(1, '#10162a');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.fillStyle = '#fff';
    g.font = font(Math.round(r * 0.75), 900);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(TYPE_SHORT[b.type] || '?', x, y + r * 0.04);
  }
  g.restore();
  drawText(g, b.name, x, y + r + nameSize * 0.95, { size: nameSize, weight: 600, color: '#c9d3ff', maxW: r * 2.9, minSize: 12 });
}

/** 一位選手：頭像、名次牌、名字、口號、戰績、陀螺 */
async function drawPlayer(g, p, cx, top, scale, medal) {
  const r = 120 * scale;
  const ay = top + r;
  await drawAvatar(g, p, cx, ay, r, medal);
  // 名次牌
  const bw = 120 * scale;
  const bh = 44 * scale;
  g.save();
  g.translate(cx, ay + r - bh * 0.1);
  g.fillStyle = medal.main;
  g.strokeStyle = '#0b1020';
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#1b1200';
  g.font = font(Math.round(26 * scale), 900);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(medal.label, 0, 1);
  g.restore();

  let y = ay + r + 58 * scale;
  drawText(g, p.name, cx, y, { size: Math.round(58 * scale), weight: 900, maxW: 330 * scale + 120, shadow: medal.main });
  y += 46 * scale;
  if (p.slogan) {
    drawText(g, `「${p.slogan}」`, cx, y, { size: Math.round(26 * scale), weight: 600, color: '#dfe6ff', maxW: 330 * scale + 100, minSize: 14 });
    y += 38 * scale;
  }
  if (p.record) {
    drawText(g, p.record, cx, y, { size: Math.round(26 * scale), weight: 800, color: medal.main, maxW: 330 * scale + 100 });
    y += 40 * scale;
  }
  const beys = p.beys || [];
  if (beys.length) {
    const br = 40 * scale;
    const gap = br * 2.9;
    const by = y + br + 6 * scale;
    for (let i = 0; i < beys.length; i++) {
      await drawBey(g, beys[i], cx + (i - (beys.length - 1) / 2) * gap, by, br, Math.round(17 * scale + 3));
    }
  }
}

function drawBackground(g) {
  const bg = g.createRadialGradient(W / 2, H * 0.38, 60, W / 2, H * 0.45, H * 0.85);
  bg.addColorStop(0, '#2a1d5e');
  bg.addColorStop(0.45, '#121a3d');
  bg.addColorStop(1, '#05070f');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // 聚光燈光束
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const [x, ang, a] of [
    [W * 0.5, 0, 0.16],
    [W * 0.12, 0.42, 0.08],
    [W * 0.88, -0.42, 0.08],
  ]) {
    g.save();
    g.translate(x, -40);
    g.rotate(ang);
    const beam = g.createLinearGradient(0, 0, 0, H);
    beam.addColorStop(0, `rgba(255, 220, 120, ${a})`);
    beam.addColorStop(1, 'rgba(255, 220, 120, 0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(-40, 0);
    g.lineTo(40, 0);
    g.lineTo(260, H);
    g.lineTo(-260, H);
    g.closePath();
    g.fill();
    g.restore();
  }
  // 金色亮點（固定種子，每次畫的一樣）
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W;
    const y = rnd() * H * 0.85;
    const s = rnd() * 2.6 + 0.6;
    g.fillStyle = `rgba(255, ${200 + Math.round(rnd() * 55)}, 120, ${0.25 + rnd() * 0.6})`;
    g.beginPath();
    g.arc(x, y, s, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** 頒獎台：中間冠軍最高，左亞軍、右季軍 */
function drawStand(g) {
  const base = H - 110;
  const blocks = [
    { x: 40, w: 330, top: base - 150, m: MEDAL[1], n: '2' },
    { x: 375, w: 330, top: base - 230, m: MEDAL[0], n: '1' },
    { x: 710, w: 330, top: base - 110, m: MEDAL[2], n: '3' },
  ];
  for (const b of blocks) {
    const grd = g.createLinearGradient(0, b.top, 0, base);
    grd.addColorStop(0, b.m.main);
    grd.addColorStop(1, b.m.dark);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 24;
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(b.x, b.top, b.w, base - b.top, [14, 14, 0, 0]);
    g.fill();
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(b.x, b.top, b.w, 6);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.font = font(Math.min(130, (base - b.top) * 0.8), 900);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(b.n, b.x + b.w / 2, (b.top + base) / 2 + 6);
  }
  g.fillStyle = '#0b1020';
  g.fillRect(0, base, W, H - base);
  return blocks;
}

export async function drawPodium({ title, sub, team, slots }) {
  await document.fonts?.ready;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  drawBackground(g);

  // 標題
  drawText(g, '★  FINAL RESULTS  ★', W / 2, 70, { size: 30, weight: 900, color: '#ffd23f' });
  drawText(g, title, W / 2, 132, { size: 64, weight: 900, maxW: 980, shadow: 'rgba(255,210,63,0.7)' });
  drawText(g, sub, W / 2, 190, { size: 26, weight: 600, color: '#b9c3e6', maxW: 980 });

  const blocks = drawStand(g);
  // 每個名次的選手站在對應的台子上（台子 index：亞軍 0、冠軍 1、季軍 2）
  const layout = [
    { slot: 0, block: blocks[1], top: 300, scale: 1 },
    { slot: 1, block: blocks[0], top: 680, scale: 0.68 },
    { slot: 2, block: blocks[2], top: 720, scale: 0.68 },
  ];
  for (const { slot, block, top, scale } of layout) {
    const ps = slots[slot] || [];
    if (!ps.length) continue;
    const n = ps.length;
    const s = n > 1 ? scale * 0.72 : scale;
    for (let i = 0; i < n; i++) {
      const cx = block.x + (block.w * (i + 0.5)) / n;
      await drawPlayer(g, ps[i], cx, top + (n > 1 ? 40 : 0), s, MEDAL[slot]);
    }
  }
  // 冠軍皇冠
  if (slots[0]?.length === 1) {
    g.save();
    g.font = font(80, 400);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#ffd23f';
    g.shadowBlur = 30;
    g.fillText('👑', W / 2, 262);
    g.restore();
  }

  drawText(g, team, W / 2, H - 62, { size: 30, weight: 800, color: '#ffd23f', maxW: 960 });
  drawText(g, 'BEYBLADE X 私人賽', W / 2, H - 24, { size: 20, weight: 600, color: '#7f8bb0' });
  return cv;
}
