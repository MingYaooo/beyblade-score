// 出場介紹動畫（大螢幕用）
// 流程：選手 1 介紹 → 白光 → 陀螺 1、2、3 逐顆亮相 → 選手 1 牌組總覽
//      → 選手 2 介紹 → … → 對戰畫面（VS）
// 操作：自動播放；點畫面 / 空白鍵 / → 下一步；← 上一步；P 暫停；M 靜音；Esc 結束
//
// 使用：playIntro({ players: [{ name, avatarHtml, slogan, deck: [{ name, code, imgHtml, type }], bgm }], battleBgm, onClose })
// bgm：{ kind: 'preset', id } 或 { kind: 'custom', url }；選手出場時播各自的 BGM，VS 畫面換成開戰曲

import { createMusic } from './bgm.js';

const DUR = { profile: 2600, bey: 2600, summary: 3200, versus: 4200 };
const MUTE_KEY = 'beyblade-score:intro-mute';
const TYPE_NAME = { attack: '攻擊', defense: '防禦', stamina: '持久', balance: '平衡' };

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

// ---------- 畫面 ----------
function slotsHtml(deck, filled) {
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

function render(step, players) {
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
        <div class="in-slots">${slotsHtml(p.deck, filled)}</div>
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

function buildSteps(players) {
  const steps = [];
  players.forEach((p, i) => {
    steps.push({ kind: 'profile', player: i });
    p.deck.forEach((_, slot) => steps.push({ kind: 'bey', player: i, slot }));
    if (p.deck.length) steps.push({ kind: 'summary', player: i });
  });
  if (players.length === 2) steps.push({ kind: 'versus' });
  return steps;
}

export function playIntro({ players, battleBgm = { kind: 'preset', id: 'battle' }, onClose }) {
  const steps = buildSteps(players);
  const music = createMusic();
  music.setMuted(muted);
  players.forEach((p) => music.preload(p.bgm));
  let i = 0;
  let paused = false;
  let timer = null;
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

  const sfxFor = (step, prev) => {
    if (step.kind === 'bey') {
      sfxWhoosh();
      if (step.slot === players[step.player].deck.length - 1) setTimeout(() => sfxChing(true), 250);
    } else if (step.kind === 'profile' || step.kind === 'versus') sfxBoom();
    if (prev && prev.kind !== step.kind && (step.kind === 'bey' || step.kind === 'profile' || step.kind === 'versus')) sfxChing();
  };

  const show = (n, withFx = true) => {
    clearTimeout(timer);
    const prev = steps[i];
    i = Math.max(0, Math.min(steps.length - 1, n));
    const step = steps[i];
    // 換場景（選手 ↔ 陀螺 ↔ VS）時白光一閃
    if (withFx && (!prev || prev.kind !== step.kind || prev.player !== step.player)) {
      flash.classList.remove('go');
      void flash.offsetWidth;
      flash.classList.add('go');
    }
    stage.innerHTML = render(step, players);
    music.play(step.kind === 'versus' ? battleBgm : players[step.player]?.bgm);
    progress.textContent = `${i + 1} / ${steps.length}`;
    if (withFx) sfxFor(step, prev);
    schedule();
  };
  const schedule = () => {
    clearTimeout(timer);
    if (paused) return;
    const step = steps[i];
    timer = setTimeout(() => (i < steps.length - 1 ? show(i + 1) : close()), DUR[step.kind] || 2500);
  };
  const close = () => {
    clearTimeout(timer);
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
