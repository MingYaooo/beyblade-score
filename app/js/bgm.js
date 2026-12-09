// 出場 BGM：程式產生的預設曲（沒有版權問題）＋ 使用者上傳的自訂曲
//
// source：{ kind: 'preset', id } 或 { kind: 'custom', url }（url 為 data: 音檔）
// 用法：const m = createMusic(); m.play(source); m.play(other) 會交叉淡入淡出；m.stop()

export const PRESETS = [
  { id: 'hot', name: '熱血戰鬥', desc: '快節奏、充滿幹勁' },
  { id: 'edm', name: '電音節奏', desc: '電子舞曲、重低音' },
  { id: 'epic', name: '史詩登場', desc: '氣勢磅礡、像王者登場' },
  { id: 'rush', name: '極速衝刺', desc: '超快節奏、緊張刺激' },
];
export const BATTLE = { id: 'battle', name: '開戰' };
export const presetName = (id) => (id === 'battle' ? BATTLE.name : PRESETS.find((p) => p.id === id)?.name || '');

const N = (m) => 440 * 2 ** ((m - 69) / 12); // MIDI → Hz
const X = null;

// 每首曲子：bpm、和弦進行（根音 MIDI，每個和弦 1 小節＝16 步）、鼓組 16 步、旋律型態
const SONGS = {
  hot: {
    bpm: 152,
    chords: [
      [57, 'm'],
      [53, ''],
      [48, ''],
      [55, ''],
    ],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    bass: [0, X, 0, X, 0, X, 12, X, 0, X, 0, X, 7, X, 12, X],
    arp: [0, 7, 12, 7, 15, 12, 7, 12, 0, 7, 12, 7, 19, 15, 12, 7],
    lead: 'square',
    leadOct: 12,
  },
  edm: {
    bpm: 128,
    chords: [
      [50, 'm'],
      [46, ''],
      [53, ''],
      [48, ''],
    ],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
    bass: [X, X, 0, 0, X, X, 0, 0, X, X, 0, 0, X, X, 12, 0],
    arp: [0, 12, 7, 12, 3, 12, 7, 12, 0, 12, 7, 12, 3, 15, 7, 12],
    lead: 'sawtooth',
    leadOct: 12,
    sidechain: true,
  },
  epic: {
    bpm: 112,
    chords: [
      [45, 'm'],
      [41, ''],
      [43, ''],
      [40, ''],
    ],
    kick: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1],
    hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
    bass: [0, X, X, X, X, X, X, X, 0, X, X, X, 7, X, X, X],
    arp: [12, X, X, 15, X, X, 19, X, 24, X, X, 19, X, 15, X, X],
    lead: 'sawtooth',
    leadOct: 12,
    pad: true,
  },
  rush: {
    bpm: 176,
    chords: [
      [52, 'm'],
      [48, ''],
      [50, ''],
      [47, ''],
    ],
    kick: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    bass: [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 12, 0, 12],
    arp: [0, 3, 7, 12, 7, 3, 0, 3, 7, 12, 15, 12, 7, 3, 7, 12],
    lead: 'square',
    leadOct: 12,
  },
  // 開戰曲：快板、破音低音騎兵節奏＋強力和弦、Am → F → G → E（和聲小調的史詩感）
  battle: {
    bpm: 168,
    chords: [
      [45, 'm'],
      [41, ''],
      [43, ''],
      [40, ''],
    ],
    kick: [1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 1],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    snareFill: [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1, 1],
    hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
    bass: [0, X, 0, 0, 0, X, 0, 0, 0, X, 0, 0, 0, X, 12, 0],
    stab: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    arp: [12, X, 12, 15, 19, X, 15, X, 24, X, 19, X, 15, X, 12, X],
    arpBars: [
      [12, X, 12, 15, 19, X, 15, X, 24, X, 19, X, 15, X, 12, X],
      [12, X, 15, 19, 24, X, 19, X, 15, X, 19, X, 24, X, X, X],
      [19, X, 15, X, 12, X, 15, 19, 24, X, X, X, 19, X, 15, X],
      [12, 15, 19, 15, 12, 15, 19, 24, 24, X, 19, X, 24, X, 27, X],
    ],
    lead: 'sawtooth',
    leadOct: 12,
    pad: true,
    dist: true,
    crash: true,
  },
};

const third = (q) => (q === 'm' ? 3 : 4);

let ctx = null;
function audio() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

let noiseBuf = null;
function noise(a) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

/** 一首程式產生的曲子：回傳 { stop() }，輸出接到 out */
function startSong(a, out, song) {
  const step = 60 / song.bpm / 4; // 16 分音符
  let next = a.currentTime + 0.05;
  let i = 0;
  const duck = a.createGain(); // 側鏈：大鼓時其他聲音壓低
  duck.connect(out);
  // 破音（低音、強力和弦用）
  let drive = duck;
  if (song.dist) {
    const sh = a.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let k = 0; k < curve.length; k++) {
      const x = (k / (curve.length - 1)) * 2 - 1;
      curve[k] = Math.tanh(x * 4);
    }
    sh.curve = curve;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3800;
    const g = a.createGain();
    g.gain.value = 0.55;
    sh.connect(lp).connect(g).connect(duck);
    drive = sh;
  }

  const env = (g, t, peak, dur) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  };
  const kick = (t) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    env(g, t, 0.9, 0.22);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.25);
    if (song.sidechain) {
      duck.gain.setValueAtTime(0.35, t);
      duck.gain.linearRampToValueAtTime(1, t + 0.18);
    }
  };
  const snare = (t) => {
    const s = a.createBufferSource();
    s.buffer = noise(a);
    const f = a.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 1200;
    const g = a.createGain();
    env(g, t, 0.45, 0.16);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 0.5);
    s.stop(t + 0.2);
    const o = a.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 190;
    const g2 = a.createGain();
    env(g2, t, 0.3, 0.08);
    o.connect(g2).connect(out);
    o.start(t);
    o.stop(t + 0.1);
  };
  const hat = (t, open) => {
    const s = a.createBufferSource();
    s.buffer = noise(a);
    const f = a.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 8000;
    const g = a.createGain();
    env(g, t, 0.12, open ? 0.12 : 0.04);
    s.connect(f).connect(g).connect(duck);
    s.start(t, Math.random() * 0.5);
    s.stop(t + 0.15);
  };
  const synth = (t, freq, type, dur, peak, cutoff, dest = duck) => {
    const o = a.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = a.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff / 4), t + dur);
    const g = a.createGain();
    env(g, t, peak, dur);
    o.connect(f).connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  };
  // 強力和弦（根音＋五度＋八度，破音）
  const stab = (t, root, dur) => {
    for (const iv of [0, 7, 12]) synth(t, N(root + iv), 'sawtooth', dur, 0.16, 2600, drive);
  };
  // 段落開頭：鈸＋低頻重擊
  const crash = (t) => {
    const s = a.createBufferSource();
    s.buffer = noise(a);
    s.loop = true;
    const f = a.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 4500;
    const g = a.createGain();
    env(g, t, 0.22, 1.6);
    s.connect(f).connect(g).connect(out);
    s.start(t);
    s.stop(t + 1.7);
    const o = a.createOscillator();
    const g2 = a.createGain();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 0.7);
    env(g2, t, 0.8, 0.8);
    o.connect(g2).connect(out);
    o.start(t);
    o.stop(t + 0.85);
  };
  const pad = (t, root, q, dur) => {
    for (const iv of [0, third(q), 7, 12]) {
      const o = a.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = N(root + 12 + iv);
      o.detune.value = (Math.random() - 0.5) * 14;
      const f = a.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1400;
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.25);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(duck);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  };

  const schedule = () => {
    while (next < a.currentTime + 0.15) {
      const s = i % 16;
      const bar = Math.floor(i / 16) % song.chords.length;
      const [root, q] = song.chords[bar];
      const t = next;
      const lastBar = bar === song.chords.length - 1;
      if (song.crash && s === 0 && bar === 0) crash(t);
      if (song.kick[s]) kick(t);
      if ((lastBar && song.snareFill ? song.snareFill : song.snare)[s]) snare(t);
      if (song.hat[s]) hat(t, s % 4 === 2);
      const b = song.bass[s];
      if (b !== X) synth(t, N(root - 12 + b), 'sawtooth', step * (song.dist ? 0.9 : 1.6), song.dist ? 0.5 : 0.32, song.dist ? 1400 : 900, song.dist ? drive : duck);
      if (song.stab?.[s]) stab(t, root, step * 5);
      const ar = (song.arpBars ? song.arpBars[bar] : song.arp)[s];
      if (ar !== X) {
        // 旋律依和弦調整：小調用小三度，大調用大三度
        const iv = ar % 12 === 3 || ar % 12 === 4 ? third(q) + (ar - (ar % 12)) : ar;
        synth(t, N(root + song.leadOct + iv), song.lead, step * 1.4, 0.13, 3200);
      }
      if (song.pad && s === 0) pad(t, root, q, step * 16);
      next += step;
      i++;
    }
  };
  schedule();
  const timer = setInterval(schedule, 30);
  return {
    stop() {
      clearInterval(timer);
      setTimeout(() => duck.disconnect(), 1500);
    },
  };
}

const decoded = new Map();
async function decode(a, url) {
  if (decoded.has(url)) return decoded.get(url);
  const buf = await fetch(url)
    .then((r) => r.arrayBuffer())
    .then((ab) => a.decodeAudioData(ab));
  decoded.set(url, buf);
  return buf;
}

/** 音樂播放器：可交叉淡入淡出切換曲子 */
/**
 * 軟性限幅：0.65 以下原封不動，超過的部分圓滑地壓到 0.9 以下（留空間給濾波過衝），保證不會破音
 * （WaveShaper 只吃 -1～1 的輸入，所以先縮一半、曲線再放回來，可處理到 2 倍音量）
 */
function softLimiter(a) {
  const pre = a.createGain();
  pre.gain.value = 0.5;
  const sh = a.createWaveShaper();
  const n = 4096;
  const curve = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const x = ((k / (n - 1)) * 2 - 1) * 2; // 實際音量 -2～2
    const ax = Math.abs(x);
    const y = ax <= 0.65 ? ax : 0.65 + 0.25 * Math.tanh((ax - 0.65) / 0.25);
    curve[k] = Math.sign(x) * y;
  }
  sh.curve = curve;
  sh.oversample = '2x';
  pre.connect(sh);
  return { input: pre, output: sh };
}

export function createMusic({ volume = 0.7 } = {}) {
  const a = audio();
  if (!a) return { play() {}, stop() {}, setMuted() {}, preload() {} };
  const master = a.createGain();
  master.gain.value = volume;
  // 限幅器：太大聲的部分自動壓下來，避免破音（預設曲、開戰曲、自訂音樂都適用）
  const comp = a.createDynamicsCompressor();
  comp.threshold.value = -8;
  comp.knee.value = 2;
  comp.ratio.value = 20;
  comp.attack.value = 0.002;
  comp.release.value = 0.2;
  const lim = softLimiter(a);
  master.connect(comp).connect(lim.input);
  lim.output.connect(a.destination);
  let current = null; // { key, gain, stop }
  let token = 0;

  const fadeOut = (track, sec = 0.7) => {
    if (!track) return;
    const t = a.currentTime;
    track.gain.gain.cancelScheduledValues(t);
    track.gain.gain.setValueAtTime(track.gain.gain.value, t);
    track.gain.gain.linearRampToValueAtTime(0.0001, t + sec);
    setTimeout(() => track.stop(), sec * 1000 + 100);
  };

  async function play(source, { fade = 0.7 } = {}) {
    if (!source) return;
    const key = source.kind === 'custom' ? `c:${source.url.length}:${source.url.slice(-32)}` : `p:${source.id}`;
    if (current?.key === key) return;
    const my = ++token;
    const gain = a.createGain();
    gain.gain.value = 0.0001;
    gain.connect(master);
    let stopFn;
    if (source.kind === 'custom') {
      let buf;
      try {
        buf = await decode(a, source.url);
      } catch {
        return play({ kind: 'preset', id: 'hot' }, { fade });
      }
      if (my !== token) return;
      const src = a.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(gain);
      src.start();
      stopFn = () => {
        try {
          src.stop();
        } catch {
          /* 已停止 */
        }
        gain.disconnect();
      };
    } else {
      const song = SONGS[source.id] || SONGS.hot;
      const s = startSong(a, gain, song);
      stopFn = () => {
        s.stop();
        setTimeout(() => gain.disconnect(), 1500);
      };
    }
    fadeOut(current, fade);
    const t = a.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(1, t + fade);
    current = { key, gain, stop: stopFn };
  }

  return {
    play,
    stop(sec = 0.8) {
      token++;
      fadeOut(current, sec);
      current = null;
    },
    setMuted(m) {
      const t = a.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(m ? 0.0001 : volume, t + 0.2);
    },
    /** 先解碼自訂曲，播放時才不會延遲 */
    preload(source) {
      if (source?.kind === 'custom') decode(a, source.url).catch(() => {});
    },
  };
}

// ---------- 試聽 ----------
let previewer = null;
let previewTimer = null;
/** 試聽 seconds 秒；再呼叫一次會換成新的 */
export function preview(source, seconds = 8) {
  previewer ??= createMusic();
  clearTimeout(previewTimer);
  previewer.play(source, { fade: 0.3 });
  previewTimer = setTimeout(() => stopPreview(), seconds * 1000);
}
export function stopPreview() {
  clearTimeout(previewTimer);
  previewer?.stop(0.4);
}

// ---------- 自訂曲：截取一段並壓縮 ----------
export const CLIP_SECONDS = 20; // 最長可以存幾秒
export const MIN_CLIP_SECONDS = 5;
export const INTRO_SECONDS_PER_PLAYER = 14; // 每位選手出場介紹大約幾秒

/** 波形：把音樂分成 n 段，每段的最大音量（0～1），畫波形圖用 */
export function waveform(buffer, n = 300) {
  const data = buffer.getChannelData(0);
  const size = Math.floor(data.length / n) || 1;
  const out = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let max = 0;
    const end = Math.min(data.length, (i + 1) * size);
    for (let j = i * size; j < end; j += 16) {
      const v = Math.abs(data[j]);
      if (v > max) max = v;
    }
    out[i] = max;
  }
  const peak = Math.max(...out) || 1;
  return out.map((v) => v / peak);
}

/** 讀取音樂檔，回傳 AudioBuffer（用來選起點、試聽） */
export async function decodeFile(file) {
  const a = audio();
  if (!a) throw new Error('這個瀏覽器不支援播放音樂');
  const ab = await file.arrayBuffer();
  try {
    // 用 callback 寫法：舊版 iPhone Safari 的 decodeAudioData 不回傳 Promise
    return await new Promise((resolve, reject) => {
      const r = a.decodeAudioData(ab, resolve, reject);
      if (r && typeof r.then === 'function') r.then(resolve, reject);
    });
  } catch {
    throw new Error('讀不到這個音樂檔，請換 mp3 或 m4a 格式');
  }
}

/** 從 buffer 的 start 秒試聽 */
let clipSrc = null;
export function previewBuffer(buffer, start, seconds = CLIP_SECONDS) {
  stopBuffer();
  const a = audio();
  const g = a.createGain();
  g.connect(a.destination);
  const src = a.createBufferSource();
  src.buffer = buffer;
  src.connect(g);
  const t = a.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.8, t + 0.3);
  g.gain.setValueAtTime(0.8, t + seconds - 0.6);
  g.gain.linearRampToValueAtTime(0.0001, t + seconds);
  src.start(t, start, seconds);
  clipSrc = src;
}
export function stopBuffer() {
  try {
    clipSrc?.stop();
  } catch {
    /* 已停止 */
  }
  clipSrc = null;
}

let lameLoading = null;
function loadLame() {
  if (window.lamejs) return Promise.resolve(window.lamejs);
  lameLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js';
    s.onload = () => (window.lamejs ? resolve(window.lamejs) : reject(new Error('mp3 編碼器載入失敗')));
    s.onerror = () => {
      lameLoading = null;
      reject(new Error('mp3 編碼器載入失敗（需要網路）'));
    };
    document.head.appendChild(s);
  });
  return lameLoading;
}

/** 截取 [start, start+length 秒]（最多 20 秒），轉成單聲道、頭尾淡入淡出，壓成 mp3（約 96kbps）→ data URL */
export async function makeClip(buffer, start, length = CLIP_SECONDS) {
  const rate = 44100;
  const dur = Math.min(CLIP_SECONDS, length, Math.max(1, buffer.duration - start));
  const off = new OfflineAudioContext(1, Math.ceil(dur * rate), rate);
  const src = off.createBufferSource();
  src.buffer = buffer;
  const g = off.createGain();
  g.gain.setValueAtTime(0, 0);
  g.gain.linearRampToValueAtTime(1, 0.4);
  g.gain.setValueAtTime(1, dur - 0.8);
  g.gain.linearRampToValueAtTime(0, dur);
  src.connect(g).connect(off.destination);
  src.start(0, start, dur);
  const rendered = await off.startRendering();
  const pcm = rendered.getChannelData(0);

  const lame = await loadLame();
  const enc = new lame.Mp3Encoder(1, rate, 96);
  const samples = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) samples[i] = Math.max(-32768, Math.min(32767, pcm[i] * 32767));
  const chunks = [];
  for (let i = 0; i < samples.length; i += 1152) {
    const out = enc.encodeBuffer(samples.subarray(i, i + 1152));
    if (out.length) chunks.push(new Uint8Array(out));
  }
  const end = enc.flush();
  if (end.length) chunks.push(new Uint8Array(end));
  const blob = new Blob(chunks, { type: 'audio/mpeg' });
  const url = await new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.readAsDataURL(blob);
  });
  return { url, seconds: dur, bytes: blob.size };
}
