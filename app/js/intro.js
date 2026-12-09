// 出場介紹動畫（大螢幕用）：4 種原創風格，每位選手可以自己選
//   arena  賽場俯視：俯瞰賽場，陀螺從自己那一側發射進場繞圈；開戰時兩顆陀螺螺旋靠近、碰撞爆火花
//   tv     體育轉播：像電視轉播的選手介紹，顯示生涯戰績、勝率、過去交手紀錄
//   launch 發射倒數：速度線＋陀螺衝刺進場；開戰時 3、2、1、GO SHOOT!
//   card   選手卡翻牌：收藏卡翻面亮相；開戰時兩張卡相撞
// 流程：X SIDE 選手出場 → B SIDE 選手出場 → 開戰畫面（用 X SIDE 選手的風格）
// 操作：自動播放；點畫面 / 空白鍵 / → 下一步；← 上一步；P 暫停；M 靜音；Esc 結束
//
// 使用：playIntro({ players: [X 選手, B 選手], h2h: [X 勝場, B 勝場] | null, battleBgm, onClose })
//   選手：{ name, avatarHtml, slogan, deck: [{ name, code, imgHtml, type }], bgm, style, stats: { wins, losses, titles } }
//   bgm：{ kind: 'preset', id } 或 { kind: 'custom', url }；選手出場時播各自的 BGM，開戰畫面換成開戰曲

import { createMusic } from './bgm.js';

export const STYLES = [
  { id: 'classic', name: '經典', desc: '選手介紹後，陀螺一顆一顆亮相，再看牌組總覽' },
  { id: 'arena', name: '賽場俯視', desc: '俯瞰賽場，陀螺從你這一側發射進場繞圈' },
  { id: 'tv', name: '體育轉播', desc: '像電視轉播，秀出生涯戰績、勝率和交手紀錄' },
  { id: 'launch', name: '發射倒數', desc: '速度線衝刺進場，開戰前 3、2、1 倒數' },
  { id: 'card', name: '選手卡翻牌', desc: '收藏卡翻面亮相，開戰時兩張卡相撞' },
];
export const DEFAULT_STYLE = 'classic';
const styleOf = (p) => (STYLES.some((s) => s.id === p?.style) ? p.style : DEFAULT_STYLE);
export const styleName = (id) => (STYLES.find((s) => s.id === id) || STYLES[0]).name;

const DUR = { enter: 4200, bey: 2900, versus: 5600 };
const CLASSIC_DUR = { profile: 2600, bey: 2600, summary: 3200, versus: 4200 };
const MUTE_KEY = 'beyblade-score:intro-mute';
const TYPE_NAME = { attack: '攻擊', defense: '防禦', stamina: '持久', balance: '平衡' };
const SIDES = ['X', 'B'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- 音效（程式產生，沒有版權問題） ----------
let ctx = null;
let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
})();
function audio() {
  if (muted) return null;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}
function noiseBuffer(a, sec) {
  const buf = a.createBuffer(1, a.sampleRate * sec, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
/** 咻：陀螺亮相 */
function sfxWhoosh() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const src = a.createBufferSource();
  src.buffer = noiseBuffer(a, 0.6);
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(3200, t + 0.45);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
  src.stop(t + 0.6);
}
/** 鏘：白光 / 最後一顆 */
function sfxChing(big = false) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  for (const [freq, vol] of [
    [1320, 0.18],
    [1980, 0.12],
    [big ? 2640 : 2490, 0.08],
  ]) {
    const o = a.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const g = a.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 1.4 : 0.8));
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + 1.5);
  }
}
/** 咚：選手登場 / VS */
function sfxBoom() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const o = a.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(140, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.5);
  const g = a.createGain();
  g.gain.setValueAtTime(0.6, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + 0.8);
}


// ---------- 共用小元件 ----------
const sideTag = (i) => `<div class="in-sidetag s-${SIDES[i].toLowerCase()}">${SIDES[i]} SIDE</div>`;
const rateOf = (s) => (s && s.wins + s.losses ? Math.round((s.wins / (s.wins + s.losses)) * 100) : null);
/** 沒有牌組時，用大頭照當作「陀螺」 */
const discs = (p) => (p.deck.length ? p.deck : [{ name: p.name, imgHtml: `<span class="bey-img bey-img-intro in-avdisc">${p.avatarHtml}</span>` }]);
const statLine = (p) => {
  const s = p.stats;
  if (!s || !(s.wins + s.losses)) return '<span class="in-rookie">首次參賽</span>';
  return `<span><b>${s.wins}</b> 勝 <b>${s.losses}</b> 敗</span><span>勝率 <b>${rateOf(s)}%</b></span>${s.titles ? `<span>🏆 ×<b>${s.titles}</b></span>` : ''}`;
};

// ---------- 賽場俯視 ----------
const arenaBowl = () => `<div class="ar-bowl"><i class="ar-ring r1"></i><i class="ar-ring r2"></i><i class="ar-ring r3"></i><i class="ar-core"></i></div>`;
function arenaEnter(p, i) {
  // 選手在賽場正中央，三顆陀螺像衛星一樣慢慢繞著選手轉（陀螺本身不自轉）
  const sats = discs(p)
    .map(
      (b, k, all) => `<div class="ar-sat" style="--a:${(360 / all.length) * k - 90}deg">
        <div class="ar-sat-bey"><div class="ar-sat-in" style="--d:${0.6 + k * 0.5}s">${b.imgHtml}</div></div>
      </div>`,
    )
    .join('');
  return `<div class="in-scene st-arena ar-enter side-${i ? 'b' : 'x'}">
    <div class="ar-floor"></div>${arenaBowl()}
    <div class="ar-center"><div class="ar-av">${p.avatarHtml}</div></div>
    <div class="ar-sats">${p.deck.length ? sats : ''}</div>
    <div class="ar-plate">
      ${sideTag(i)}
      <div class="ar-name">${esc(p.name)}</div>
      ${p.slogan ? `<div class="ar-slogan">「${esc(p.slogan)}」</div>` : ''}
    </div>
  </div>`;
}
function arenaVersus(ps) {
  const one = (p, i) => `<div class="ar-launch from-${i ? 'right' : 'left'}" style="--d:0.2s">
      <div class="ar-orbit spiral" style="--t:0.9s;--a:${i ? 0 : 180}deg"><div class="ar-bey">${discs(p)[0].imgHtml}</div></div>
    </div>`;
  const plate = (p, i) => `<div class="ar-vsplate p-${i ? 'b' : 'x'}">${sideTag(i)}<div class="ar-av">${p.avatarHtml}</div><div class="ar-name">${esc(p.name)}</div></div>`;
  return `<div class="in-scene st-arena versus">
    <div class="ar-floor"></div>${arenaBowl()}${one(ps[0], 0)}${one(ps[1], 1)}
    <div class="in-spark" style="--d:2.6s"></div>
    ${plate(ps[0], 0)}${plate(ps[1], 1)}
    <div class="in-vs-big" style="--d:2.75s">VS</div>
    <div class="in-go" style="--d:3.3s">BATTLE START!</div>
  </div>`;
}

// ---------- 體育轉播 ----------
/** 跑馬燈：一開始就鋪滿、無縫循環（換畫面時不會像沒跑完） */
const ticker = (text) => `<div class="tv-ticker"><div class="tv-tick-track">${`<span>${text}</span>`.repeat(6)}</div></div>`;
function tvEnter(p, i, ps) {
  const ds = p.deck;
  const rate = rateOf(p.stats);
  return `<div class="in-scene st-tv side-${i ? 'b' : 'x'}">
    <div class="tv-bg"></div>
    <div class="tv-top"><span class="tv-live">● LIVE</span><span>PLAYER INTRODUCTION</span><span>${i + 1} / ${ps.length}</span></div>
    <div class="tv-main">
      <div class="tv-av">${p.avatarHtml}</div>
      <div class="tv-info">
        ${sideTag(i)}
        <div class="tv-name">${esc(p.name)}</div>
        ${p.slogan ? `<div class="tv-slogan">「${esc(p.slogan)}」</div>` : ''}
        <div class="tv-stats">
          <div class="tv-stat" style="--d:0.9s"><small>生涯戰績</small><b>${p.stats ? `${p.stats.wins} 勝 ${p.stats.losses} 敗` : '—'}</b></div>
          <div class="tv-stat" style="--d:1.15s"><small>勝率</small><b>${rate === null ? '—' : `${rate}%`}</b><i class="tv-bar"><i style="--w:${rate || 0}%"></i></i></div>
          <div class="tv-stat" style="--d:1.4s"><small>冠軍</small><b>${p.stats?.titles ? `🏆 × ${p.stats.titles}` : '—'}</b></div>
        </div>
      </div>
    </div>
    <div class="tv-deck">${
      ds.length
        ? ds.map((b, k) => `<div class="tv-bey" style="--d:${2 + k * 0.6}s">${b.imgHtml}<span>${esc(b.name)}</span>${b.type ? `<small class="t-${b.type}">${TYPE_NAME[b.type] || ''}</small>` : ''}</div>`).join('')
        : '<div class="tv-nodeck">尚未登記出賽牌組</div>'
    }</div>
    ${ticker(`BEYBLADE X 私人賽 ・ ${esc(p.name)} 登場 ・ ${SIDES[i]} SIDE ・ 3ON3 BATTLE ・ `)}
  </div>`;
}
function tvVersus(ps, h2h) {
  const [a, b] = ps;
  const row = (label, x, y, d) => `<div class="tv-cmp" style="--d:${d}s"><b>${x}</b><span>${label}</span><b>${y}</b></div>`;
  const ra = rateOf(a.stats);
  const rb = rateOf(b.stats);
  const side = (p, i) => `<div class="tv-vsside p-${i ? 'b' : 'x'}">${sideTag(i)}<div class="tv-av">${p.avatarHtml}</div><div class="tv-name">${esc(p.name)}</div></div>`;
  return `<div class="in-scene st-tv versus">
    <div class="tv-bg"></div>
    <div class="tv-top"><span class="tv-live">● LIVE</span><span>HEAD TO HEAD</span><span></span></div>
    <div class="tv-vs">
      ${side(a, 0)}
      <div class="tv-cmps">
        <div class="in-vs-big small" style="--d:0.3s">VS</div>
        ${row('勝場', a.stats?.wins ?? 0, b.stats?.wins ?? 0, 0.8)}
        ${row('勝率', ra === null ? '—' : `${ra}%`, rb === null ? '—' : `${rb}%`, 1.05)}
        ${row('冠軍', a.stats?.titles ?? 0, b.stats?.titles ?? 0, 1.3)}
        ${row('過去交手', h2h ? h2h[0] : 0, h2h ? h2h[1] : 0, 1.55)}
      </div>
      ${side(b, 1)}
    </div>
    <div class="in-go" style="--d:2.4s">BATTLE START!</div>
  </div>`;
}

// ---------- 發射倒數 ----------
function launchEnter(p, i) {
  const ds = discs(p);
  return `<div class="in-scene st-launch side-${i ? 'b' : 'x'}">
    <div class="ln-lines"></div>
    <div class="ln-plate">
      ${sideTag(i)}
      <div class="ln-av">${p.avatarHtml}</div>
      <div><div class="ln-name">${esc(p.name)}</div>${p.slogan ? `<div class="ln-slogan">「${esc(p.slogan)}」</div>` : ''}</div>
    </div>
    <div class="ln-rail">${ds
      .map((b, k) => `<div class="ln-bey" style="--d:${0.9 + k * 0.7}s"><div class="ln-trail"></div>${b.imgHtml}<span>${esc(b.name)}</span></div>`)
      .join('')}</div>
    <div class="ln-ready" style="--d:3.4s">READY SET!</div>
  </div>`;
}
function launchVersus(ps) {
  const side = (p, i) => `<div class="ln-vsside p-${i ? 'b' : 'x'}">${sideTag(i)}<div class="ln-av">${p.avatarHtml}</div><div class="ln-name">${esc(p.name)}</div></div>`;
  const dash = (p, i) => `<div class="ln-dash from-${i ? 'right' : 'left'}">${discs(p)[0].imgHtml}</div>`;
  return `<div class="in-scene st-launch versus">
    <div class="ln-lines fast"></div>
    ${side(ps[0], 0)}${side(ps[1], 1)}
    <div class="ln-count">${['3', '2', '1'].map((n, k) => `<b style="--d:${0.4 + k * 0.8}s">${n}</b>`).join('')}</div>
    <div class="ln-shoot" style="--d:2.8s">GO SHOOT!</div>
    ${dash(ps[0], 0)}${dash(ps[1], 1)}
    <div class="in-spark" style="--d:3.35s"></div>
  </div>`;
}

// ---------- 選手卡翻牌 ----------
function cardFace(p, i) {
  const rate = rateOf(p.stats);
  const stars = rate === null ? 1 : Math.max(1, Math.min(5, Math.round(rate / 20)));
  return `<div class="cd-face cd-front">
      <div class="cd-head">${sideTag(i)}<span class="cd-stars">${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}</span></div>
      <div class="cd-av">${p.avatarHtml}</div>
      <div class="cd-name">${esc(p.name)}</div>
      ${p.slogan ? `<div class="cd-slogan">「${esc(p.slogan)}」</div>` : '<div class="cd-slogan muted">BLADER</div>'}
      <div class="cd-beys">${discs(p).map((b) => `<span>${b.imgHtml}</span>`).join('')}</div>
      <div class="cd-stats">${statLine(p)}</div>
      <i class="cd-shine"></i>
    </div>
    <div class="cd-face cd-back"><div class="cd-logo">BX</div><div class="cd-backtxt">PLAYER CARD</div></div>`;
}
function cardEnter(p, i) {
  return `<div class="in-scene st-card side-${i ? 'b' : 'x'}">
    <div class="cd-bg"></div>
    <div class="cd-card flip">${cardFace(p, i)}</div>
    <div class="cd-deck">${p.deck.map((b, k) => `<div style="--d:${2 + k * 0.45}s">${esc(b.name)}</div>`).join('')}</div>
  </div>`;
}
function cardVersus(ps) {
  return `<div class="in-scene st-card versus">
    <div class="cd-bg"></div>
    <div class="cd-card clash x">${cardFace(ps[0], 0)}</div>
    <div class="cd-card clash b">${cardFace(ps[1], 1)}</div>
    <div class="in-spark" style="--d:1.05s"></div>
    <div class="in-vs-big" style="--d:1.2s">VS</div>
    <div class="in-go" style="--d:1.9s">BATTLE START!</div>
  </div>`;
}

// ---------- 陀螺逐顆亮相（每種風格各一種畫面） ----------
const beyMeta = (b) =>
  `${b.code ? `<span class="bz-code">${esc(b.code)}</span>` : ''}${b.type ? `<span class="bz-type t-${b.type}">${TYPE_NAME[b.type] || ''}</span>` : ''}`;
const slotDots = (p, slot) => `<div class="bz-dots">${p.deck.map((_, k) => `<i class="${k === slot ? 'on' : k < slot ? 'done' : ''}"></i>`).join('')}</div>`;
/** 陀螺亮相的點綴：每種風格不一樣 */
const DECO = {
  // 賽場俯視：藍色能量波紋＋飄浮光點
  arena: () =>
    `<div class="bz-deco dk-arena">${[0, 0.6, 1.2].map((d) => `<i class="dk-ripple" style="--d:${d}s"></i>`).join('')}${[
      [18, 70, 0], [30, 25, 0.8], [72, 30, 0.4], [84, 66, 1.2], [60, 82, 0.6], [40, 12, 1.5], [10, 40, 1], [90, 45, 0.2],
    ]
      .map(([x, y, d]) => `<b style="--x:${x}%;--y:${y}%;--d:${d}s"></b>`)
      .join('')}</div>`,
  // 體育轉播：掃描光＋兩側跳動的音量條
  tv: () => {
    const bars = (side) =>
      `<div class="dk-eq ${side}">${[0.9, 0.5, 1.2, 0.7, 1.05, 0.6, 1.3, 0.8].map((sp, k) => `<i style="--sp:${sp}s;--d:${k * 0.07}s"></i>`).join('')}</div>`;
    return `<div class="bz-deco dk-tv"><i class="dk-sweep"></i>${bars('l')}${bars('r')}</div>`;
  },
  // 發射倒數：從選手那一側橫向衝過的粉紫速度光
  launch: () =>
    `<div class="bz-deco dk-launch">${[
      [14, 0, 30], [26, 0.35, 18], [38, 0.15, 40], [55, 0.5, 24], [67, 0.25, 34], [80, 0.6, 20], [90, 0.1, 28],
    ]
      .map(([y, d, w]) => `<b style="--y:${y}%;--d:${d}s;--w:${w}vw"></b>`)
      .join('')}</div>`,
  // 選手卡翻牌：閃卡風的彩色星光
  card: () =>
    `<div class="bz-deco dk-card">${[
      [30, 22, 0, 0], [70, 18, 0.4, 1], [24, 70, 0.8, 2], [76, 74, 0.2, 3], [16, 46, 1.1, 4], [84, 44, 0.6, 0], [50, 10, 1.3, 1], [50, 90, 0.9, 2],
    ]
      .map(([x, y, d, c]) => `<b class="c${c}" style="--x:${x}%;--y:${y}%;--d:${d}s">✦</b>`)
      .join('')}</div>`,
};
const beyDeco = (style) => DECO[style]();
const owner = (p, i) => `<div class="bz-owner o-${i ? 'b' : 'x'}">${p.avatarHtml}<span>${esc(p.name)}</span>${sideTag(i)}</div>`;

function arenaBey(p, i, slot) {
  const b = p.deck[slot];
  return `<div class="in-scene st-arena bz side-${i ? 'b' : 'x'}">
    <div class="ar-floor"></div>${arenaBowl()}${beyDeco('arena')}
    <div class="bz-arena-bey from-${i ? 'right' : 'left'}"><div class="bz-wobble">${b.imgHtml}</div></div>
    ${owner(p, i)}
    <div class="bz-info">
      <div class="bz-no">BLADE 0${slot + 1}</div>
      <div class="bz-name">${esc(b.name)}</div>
      <div class="bz-meta">${beyMeta(b)}</div>
    </div>
    ${slotDots(p, slot)}
  </div>`;
}
function tvBey(p, i, slot) {
  const b = p.deck[slot];
  return `<div class="in-scene st-tv bz side-${i ? 'b' : 'x'}">
    <div class="tv-bg"></div>${beyDeco('tv')}
    <div class="tv-top"><span class="tv-live">● LIVE</span><span>BLADE CHECK ${slot + 1} / ${p.deck.length}</span><span>${esc(p.name)}</span></div>
    <div class="bz-tv">
      <div class="bz-tv-img">${b.imgHtml}<i class="bz-tv-scan"></i></div>
      <div class="bz-tv-info">
        <div class="bz-no">${SIDES[i]} SIDE ・ BLADE 0${slot + 1}</div>
        <div class="bz-name">${esc(b.name)}</div>
        <div class="bz-meta">${beyMeta(b)}</div>
        <div class="bz-tv-owner">${p.avatarHtml}<span>${esc(p.name)} 的出賽陀螺</span></div>
      </div>
    </div>
    ${ticker(`BLADE CHECK ・ ${esc(b.name)} ・ ${esc(b.code || '')} ・ ${esc(p.name)} 的出賽陀螺 ・ `)}
  </div>`;
}
function launchBey(p, i, slot) {
  const b = p.deck[slot];
  return `<div class="in-scene st-launch bz side-${i ? 'b' : 'x'}">
    <div class="ln-lines"></div>${beyDeco('launch')}
    <div class="bz-ln-bey"><div class="bz-ln-trail"></div><div class="bz-shake">${b.imgHtml}</div></div>
    ${owner(p, i)}
    <div class="bz-ln-text">
      <div class="bz-no">SHOOT 0${slot + 1}</div>
      <div class="bz-name">${esc(b.name)}</div>
      <div class="bz-meta">${beyMeta(b)}</div>
    </div>
    ${slotDots(p, slot)}
  </div>`;
}
function cardBey(p, i, slot) {
  const b = p.deck[slot];
  return `<div class="in-scene st-card bz side-${i ? 'b' : 'x'}">
    <div class="cd-bg"></div>${beyDeco('card')}
    ${owner(p, i)}
    <div class="cd-card bey-card flip">
      <div class="cd-face cd-front">
        <div class="cd-head">${sideTag(i)}<span class="bz-no small">No.0${slot + 1}</span></div>
        <div class="bz-card-img">${b.imgHtml}</div>
        <div class="cd-name">${esc(b.name)}</div>
        <div class="bz-meta">${beyMeta(b)}</div>
        <i class="cd-shine"></i>
      </div>
      <div class="cd-face cd-back"><div class="cd-logo">BX</div><div class="cd-backtxt">BLADE CARD</div></div>
    </div>
    ${slotDots(p, slot)}
  </div>`;
}

// ---------- 經典（預設）：選手介紹 → 陀螺逐顆亮相 → 牌組總覽 ----------
function classicSlots(deck, filled) {
  return [0, 1, 2]
    .map((i) => {
      const b = deck[i];
      if (!b || i >= filled) return `<div class="in-slot empty"><b>SLOT #${i + 1}</b><span>STANDBY</span></div>`;
      return `<div class="in-slot" style="animation-delay:${i * 0.12}s">
        <div class="in-slot-tag">BLADE 0${i + 1}</div>
        <div class="in-slot-img">${b.imgHtml}</div>
        <div class="in-slot-name">${esc(b.name)}</div>
        <div class="in-slot-code">${esc(b.code || '')}</div>
      </div>`;
    })
    .join('');
}

function classicRender(step, players) {
  const p = players[step.player];
  switch (step.kind) {
    case 'profile':
    case 'summary': {
      const filled = step.kind === 'summary' ? 3 : 0;
      const next = players[step.player + 1];
      return `<div class="in-scene in-profile ${step.kind}">
        <div class="in-rays"></div>
        <div class="in-profile-head">
          <div class="in-avatar">${p.avatarHtml}</div>
          <div>
            <div class="in-chip">◆ CHALLENGER PROFILE</div>
            <div class="in-name">${esc(p.name)}</div>
            ${p.slogan ? `<div class="in-slogan">「${esc(p.slogan)}」</div>` : ''}
          </div>
        </div>
        <div class="in-deck-label">${p.deck.length ? '3ON3 出戰牌組' : '未登記牌組'}</div>
        <div class="in-slots">${classicSlots(p.deck, filled)}</div>
        ${step.kind === 'summary' ? `<div class="in-next">${next ? `下一位挑戰者登場：${esc(next.name)} ›` : '準備開戰！ ›'}</div>` : ''}
      </div>`;
    }
    case 'bey': {
      const b = p.deck[step.slot];
      const last = step.slot === p.deck.length - 1;
      return `<div class="in-scene in-bey ${last ? 'last' : ''}">
        <div class="in-stars"></div>
        <div class="in-owner">${p.avatarHtml}<span>${esc(p.name)}</span></div>
        <div class="in-band"></div>
        <div class="in-bey-center">
          <div class="in-bey-tag">◆ NO.0${step.slot + 1} // BATTLE BLADE</div>
          <div class="in-bey-ring"><div class="in-bey-img">${b.imgHtml}</div></div>
          <div class="in-bey-name">${esc(b.name)}</div>
          <div class="in-bey-meta">${b.code ? `<span>${esc(b.code)}</span>` : ''}${b.type ? `<span class="t-${b.type}">${TYPE_NAME[b.type] || ''}</span>` : ''}</div>
        </div>
        <div class="in-dots">${[0, 1, 2].map((i) => `<i class="${i === step.slot ? 'on' : i < step.slot ? 'done' : ''}"></i>`).join('')}</div>
      </div>`;
    }
    case 'versus': {
      const side = (q, cls) => `<div class="in-vs-side ${cls}">
        <div class="in-avatar">${q.avatarHtml}</div>
        <div class="in-vs-name">${esc(q.name)}</div>
        <div class="in-vs-deck">${q.deck.map((b) => `<div class="in-vs-bey">${b.imgHtml}</div>`).join('')}</div>
      </div>`;
      return `<div class="in-scene in-versus">
        <div class="in-rays"></div>
        ${side(players[0], 'left')}
        <div class="in-vs-mark">VS</div>
        ${side(players[1], 'right')}
        <div class="in-vs-go">BATTLE START!</div>
      </div>`;
    }
    default:
      return '';
  }
}

const RENDER = {
  classic: { versus: (ps) => classicRender({ kind: 'versus' }, ps), clashAt: 0 },
  arena: { enter: arenaEnter, bey: arenaBey, versus: arenaVersus, clashAt: 2600 },
  tv: { enter: tvEnter, bey: tvBey, versus: tvVersus, clashAt: 0 },
  launch: { enter: launchEnter, bey: launchBey, versus: launchVersus, clashAt: 3350, countAt: [400, 1200, 2000], goAt: 2800 },
  card: { enter: cardEnter, bey: cardBey, versus: cardVersus, clashAt: 1050 },
};

function render(step, players, h2h) {
  if (step.classic) return classicRender(step, players);
  if (step.kind === 'enter' || step.kind === 'bey') {
    const p = players[step.player];
    const r = RENDER[styleOf(p)];
    return step.kind === 'bey' ? r.bey(p, step.player, step.slot) : r.enter(p, step.player, players);
  }
  return RENDER[styleOf(players[0])].versus(players, h2h);
}

function buildSteps(players) {
  // 每位選手：出場 → 陀螺逐顆亮相
  const steps = [];
  players.forEach((p, i) => {
    if (styleOf(p) === 'classic') {
      steps.push({ kind: 'profile', player: i, classic: true });
      p.deck.forEach((_, slot) => steps.push({ kind: 'bey', player: i, slot, classic: true }));
      if (p.deck.length) steps.push({ kind: 'summary', player: i, classic: true });
      return;
    }
    steps.push({ kind: 'enter', player: i });
    p.deck.forEach((_, slot) => steps.push({ kind: 'bey', player: i, slot }));
  });
  if (players.length === 2) steps.push({ kind: 'versus' });
  return steps;
}

export function playIntro({ players, h2h = null, battleBgm = { kind: 'preset', id: 'battle' }, onClose }) {
  const steps = buildSteps(players);
  const music = createMusic();
  music.setMuted(muted);
  players.forEach((p) => music.preload(p.bgm));
  music.preload(battleBgm);
  let i = 0;
  let paused = false;
  let timer = null;
  let fxTimers = [];
  const root = document.createElement('div');
  root.className = 'intro';
  root.innerHTML = `<div class="in-stage"></div><div class="in-flash"></div>
    <div class="in-bar">
      <button data-in="prev" title="上一步（←）">◀</button>
      <button data-in="pause" title="暫停 / 繼續（P）">⏸</button>
      <button data-in="next" title="下一步（空白鍵）">▶</button>
      <span class="in-progress"></span>
      <button data-in="mute" title="靜音（M）">${muted ? '🔇' : '🔊'}</button>
      <button data-in="close" title="結束（Esc）">✕</button>
    </div>`;
  document.body.appendChild(root);
  document.body.classList.add('intro-open');
  const stage = root.querySelector('.in-stage');
  const flash = root.querySelector('.in-flash');
  const progress = root.querySelector('.in-progress');

  const doFlash = () => {
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
  };
  const later = (ms, fn) => fxTimers.push(setTimeout(fn, ms));
  const sfxFor = (step) => {
    if (step.kind === 'enter' || step.kind === 'profile') {
      sfxBoom();
      return;
    }
    if (step.kind === 'summary') return;
    if (step.kind === 'bey') {
      sfxWhoosh();
      later(450, () => sfxChing(step.slot === players[step.player].deck.length - 1));
      return;
    }
    const r = RENDER[styleOf(players[0])];
    sfxWhoosh();
    (r.countAt || []).forEach((ms) => later(ms, () => sfxChing()));
    if (r.goAt) later(r.goAt, () => sfxChing(true));
    later(r.clashAt || 300, () => {
      sfxBoom();
      if (r.clashAt) doFlash();
    });
  };

  const show = (n, withFx = true) => {
    clearTimeout(timer);
    fxTimers.forEach(clearTimeout);
    fxTimers = [];
    i = Math.max(0, Math.min(steps.length - 1, n));
    const step = steps[i];
    if (withFx) doFlash();
    stage.innerHTML = render(step, players, h2h);
    music.play(step.kind === 'versus' ? battleBgm : players[step.player]?.bgm);
    progress.textContent = `${i + 1} / ${steps.length}`;
    if (withFx) sfxFor(step);
    schedule();
  };
  const schedule = () => {
    clearTimeout(timer);
    if (paused) return;
    const step = steps[i];
    const dur = step.classic || (step.kind === 'versus' && styleOf(players[0]) === 'classic') ? CLASSIC_DUR[step.kind] : DUR[step.kind];
    timer = setTimeout(() => (i < steps.length - 1 ? show(i + 1) : close()), dur || 5000);
  };
  const close = () => {
    clearTimeout(timer);
    fxTimers.forEach(clearTimeout);
    music.stop(0.9);
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    document.body.classList.remove('intro-open');
    onClose?.();
  };
  const next = () => (i < steps.length - 1 ? show(i + 1) : close());
  const prevStep = () => show(i - 1);
  const togglePause = () => {
    paused = !paused;
    root.querySelector('[data-in="pause"]').textContent = paused ? '▶︎▶︎' : '⏸';
    root.classList.toggle('paused', paused);
    schedule();
  };
  const toggleMute = () => {
    muted = !muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* 忽略 */
    }
    root.querySelector('[data-in="mute"]').textContent = muted ? '🔇' : '🔊';
    music.setMuted(muted);
  };
  function onKey(e) {
    const k = e.key;
    if (k === 'Escape') close();
    else if (k === ' ' || k === 'ArrowRight' || k === 'Enter') next();
    else if (k === 'ArrowLeft') prevStep();
    else if (k === 'p' || k === 'P') togglePause();
    else if (k === 'm' || k === 'M') toggleMute();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  document.addEventListener('keydown', onKey, true);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-in]');
    if (!b) return next();
    e.stopPropagation();
    ({ prev: prevStep, next, pause: togglePause, mute: toggleMute, close })[b.dataset.in]?.();
  });

  show(0);
  return { close };
}
