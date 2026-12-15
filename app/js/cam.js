// 手機當攝影機：手機的影像用 WebRTC 直接傳到電腦（大螢幕），不經過雲端
// Firebase 只用來交換連線資訊（offer / answer），存在 clubs/main/cams/{id}
//
// 電腦：host = await hostSession({ onStream, onState })  → host.url（給手機掃的網址）、host.close()
// 手機：cam = await cameraSession(id, { onState, video })  → cam.switchCamera()、cam.close()

import * as S from './store.js';

const STUN = { urls: 'stun:stun.l.google.com:19302' };
/** 每秒張數：手機鏡頭不支援 60 的話會自動用它能給的最高張數（通常 30） */
const FPS = 60;

/**
 * 連線設定：STUN（同網路／一般家用網路）＋ 社團設定的 TURN 轉送伺服器（不同網路、行動網路）
 * turn = { url, username, credential }
 *   url 是 turn:/turns: 開頭 → 固定帳密（可用逗號分隔多個網址）
 *   url 是 https: 開頭 → 向該網址取得 ICE 伺服器清單（例如 Metered 的 credentials API）
 */
export async function iceServersFrom(turn) {
  const list = [STUN];
  const url = (turn?.url || '').trim();
  if (!url) return list;
  if (/^https:/i.test(url)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`取得轉送伺服器失敗（${res.status}）`);
    const data = await res.json();
    const arr = Array.isArray(data) ? data : data.iceServers || [];
    return list.concat(arr);
  }
  const urls = url.split(/[\s,;]+/).map(normalizeTurnUrl).filter(Boolean);
  if (!urls.length) return list;
  return list.concat([{ urls, username: (turn.username || '').trim(), credential: (turn.credential || '').trim() }]);
}

/**
 * 把使用者貼上的網址整理成瀏覽器接受的格式：
 *   relay1.expressturn.com:3478        → turn:relay1.expressturn.com:3478
 *   turn://relay1.expressturn.com:3478 → turn:relay1.expressturn.com:3478
 *   "turn:xxx"、<turn:xxx>、urls: turn:xxx → 去掉多餘的字
 */
export function normalizeTurnUrl(raw) {
  let u = String(raw || '')
    .trim()
    .replace(/^urls?\s*[:=]\s*/i, '')
    .replace(/^["'<\[(]+|["'>\])]+$/g, '')
    .replace(/\/+$/, '');
  if (!u) return '';
  const m = u.match(/^(turns?|stuns?)\s*:\s*(?:\/\/)?(.*)$/i);
  if (m) return m[2] ? `${m[1].toLowerCase()}:${m[2]}` : '';
  if (/^https:\/\//i.test(u)) return u; // 取得伺服器清單的 API 網址
  if (/^[a-z]+:\/\//i.test(u)) return ''; // http:// 之類不是轉送伺服器
  return `turn:${u}`;
}

/** 逐一檢查瀏覽器接不接受每個網址，不接受的丟掉（避免整個連線建立失敗） */
export function validServers(servers) {
  const ok = (sv) => {
    try {
      new RTCPeerConnection({ iceServers: [sv] }).close();
      return true;
    } catch (err) {
      console.warn('略過不支援的伺服器設定', sv.urls, err.message);
      return false;
    }
  };
  return servers
    .map((sv) => {
      const urls = [].concat(sv.urls || []).filter((u) => ok({ ...sv, urls: u }));
      return urls.length ? { ...sv, urls } : null;
    })
    .filter(Boolean);
}

async function iceConfig() {
  try {
    return { iceServers: validServers(await iceServersFrom(S.turnConfig())) };
  } catch (err) {
    console.warn(err);
    return { iceServers: [STUN] };
  }
}

/** 建立連線物件；萬一設定被瀏覽器拒絕，改用只有 STUN 的設定（同網路仍可連） */
async function newPeer() {
  try {
    return new RTCPeerConnection(await iceConfig());
  } catch (err) {
    console.warn('轉送伺服器設定不被接受，改用基本設定', err);
    return new RTCPeerConnection({ iceServers: [STUN] });
  }
}

/**
 * 測試轉送伺服器：只用 TURN 收集位址，拿到 relay 位址就代表帳密和網址都正確
 * 回傳 true / false
 */
export async function testTurn(turn) {
  const raw = (await iceServersFrom(turn)).filter((s) => s !== STUN);
  const servers = validServers(raw);
  if (!servers.length) throw new Error('網址格式不對，應該像 turn:relay1.expressturn.com:3478');
  const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: 'relay' });
  pc.createDataChannel('t');
  return new Promise((resolve) => {
    let ok = false;
    const finish = () => {
      pc.close();
      resolve(ok);
    };
    pc.onicecandidate = (e) => {
      if (e.candidate && / typ relay/.test(e.candidate.candidate)) {
        ok = true;
        finish();
      }
      if (!e.candidate) finish();
    };
    setTimeout(finish, 8000);
    pc.createOffer().then((o) => pc.setLocalDescription(o));
  });
}

/** 等 ICE 候選位址收集完（同網路通常很快；有 TURN 時多等一下），最多等 5 秒 */
function waitIce(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => pc.iceGatheringState === 'complete' && done();
    pc.addEventListener('icegatheringstatechange', check);
    setTimeout(done, 5000);
  });
}

/** 低延遲：接收端不要囤畫面（Chrome 的 jitterBufferTarget／舊版 playoutDelayHint） */
function lowLatencyReceiver(pc) {
  for (const r of pc.getReceivers()) {
    try {
      if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0;
      if ('playoutDelayHint' in r) r.playoutDelayHint = 0;
    } catch {
      // 不支援就算了
    }
  }
}

/** 低延遲：傳送端網路變差時降畫質、不要降張數（降張數畫面會卡、延遲累積）；60 fps 需要較高頻寬 */
async function lowLatencySender(pc) {
  for (const sender of pc.getSenders()) {
    if (sender.track?.kind !== 'video') continue;
    sender.track.contentHint = 'motion';
    try {
      const p = sender.getParameters();
      p.degradationPreference = 'maintain-framerate';
      p.encodings = p.encodings?.length ? p.encodings : [{}];
      p.encodings[0].maxBitrate = 4_000_000;
      p.encodings[0].maxFramerate = FPS;
      await sender.setParameters(p);
    } catch {
      // 舊瀏覽器不支援 setParameters 的這些欄位
    }
  }
}

/** 連線品質：直連或經由轉送伺服器、來回延遲、畫面張數與解析度 */
export async function connStats(pc) {
  if (!pc || pc.connectionState !== 'connected') return null;
  const stats = await pc.getStats();
  let pair = null;
  let inbound = null;
  stats.forEach((r) => {
    if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId);
    if (!pair && r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r;
    if (r.type === 'inbound-rtp' && r.kind === 'video') inbound = r;
  });
  const local = pair && stats.get(pair.localCandidateId);
  const remote = pair && stats.get(pair.remoteCandidateId);
  const relay = local?.candidateType === 'relay' || remote?.candidateType === 'relay';
  return {
    relay,
    rtt: pair?.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : null,
    fps: inbound?.framesPerSecond ?? null,
    width: inbound?.frameWidth ?? null,
    height: inbound?.frameHeight ?? null,
  };
}

const stateText = (s) =>
  ({
    new: '準備中',
    connecting: '連線中…',
    connected: '已連線',
    disconnected: '連線中斷，嘗試重新連線…',
    failed: '連線失敗',
    closed: '已關閉',
  })[s] || s;

// ---------- 電腦端 ----------
export async function hostSession({ onStream, onState, onCommand }) {
  const id = `cam-${Math.random().toString(36).slice(2, 10)}`;
  let pc = null;
  let handledOffer = null;
  let handledCmd = null;
  let closed = false;
  await S.camWrite(id, { status: 'waiting', createdAt: Date.now() }, false);
  onState?.('waiting', '等待手機掃描…');

  const unwatch = S.camWatch(id, async (doc) => {
    if (closed || !doc) return;
    // 手機按了開始／停止錄影
    if (doc.recCmd && doc.recCmd.n !== handledCmd) {
      handledCmd = doc.recCmd.n;
      onCommand?.(doc.recCmd.action);
    }
    if (!doc.offer || doc.offer === handledOffer) return;
    handledOffer = doc.offer;
    // 手機（重新）連線：建立新的連線
    pc?.close();
    pc = await newPeer();
    pc.ontrack = (e) => {
      lowLatencyReceiver(pc);
      onStream?.(e.streams[0]);
    };
    pc.onconnectionstatechange = () => onState?.(pc.connectionState, stateText(pc.connectionState));
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: doc.offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await waitIce(pc);
      await S.camWrite(id, { answer: pc.localDescription.sdp, status: 'answered' });
      onState?.('connecting', '連線中…');
    } catch (err) {
      onState?.('failed', `連線失敗：${err.message}`);
    }
  });

  return {
    id,
    url: `${location.origin}${location.pathname}#/cam/${id}`,
    /** 把錄影狀態告訴手機（手機上顯示 REC 計時） */
    /** 目前連線品質（沒連上回傳 null） */
    stats: () => connStats(pc),
    setRec(on, startedAt = null) {
      if (!closed) S.camWrite(id, { rec: { on: !!on, startedAt } }).catch(() => {});
    },
    close() {
      closed = true;
      unwatch?.();
      pc?.close();
      S.camDelete(id);
    },
  };
}

// ---------- 手機端 ----------
export async function cameraSession(id, { onState, video, onRec }) {
  let facing = 'environment';
  let stream = null;
  let pc = null;
  let answered = null;
  let closed = false;

  async function getStream() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: FPS, max: FPS } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
    if (video) {
      video.srcObject = stream;
      video.muted = true;
      await video.play().catch(() => {});
    }
    return stream;
  }

  async function connect() {
    pc?.close();
    answered = null;
    pc = await newPeer();
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    await lowLatencySender(pc);
    pc.onconnectionstatechange = () => onState?.(pc.connectionState, stateText(pc.connectionState));
    await pc.setLocalDescription(await pc.createOffer());
    await waitIce(pc);
    await S.camWrite(id, { offer: pc.localDescription.sdp, answer: null, status: 'offered', camAt: Date.now() });
    onState?.('connecting', '等待電腦回應…');
  }

  await getStream();
  await connect();
  const unwatch = S.camWatch(id, async (doc) => {
    if (closed) return;
    if (!doc) return onState?.('closed', '電腦已關閉攝影機畫面');
    onRec?.(doc.rec || { on: false });
    if (doc.answer && doc.answer !== answered && pc.signalingState === 'have-local-offer') {
      answered = doc.answer;
      try {
        await pc.setRemoteDescription({ type: 'answer', sdp: doc.answer });
      } catch (err) {
        onState?.('failed', `連線失敗：${err.message}`);
      }
    }
  });

  return {
    get stream() {
      return stream;
    },
    async switchCamera() {
      facing = facing === 'environment' ? 'user' : 'environment';
      await getStream();
      // 換掉傳送中的影像 / 聲音軌，不用重新連線
      for (const sender of pc.getSenders()) {
        const t = stream.getTracks().find((x) => x.kind === sender.track?.kind);
        if (t) await sender.replaceTrack(t);
      }
      await lowLatencySender(pc);
    },
    /** 請電腦開始 / 停止錄影（影片存在電腦） */
    sendRec(action) {
      return S.camWrite(id, { recCmd: { action, n: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` } });
    },
    async reconnect() {
      await getStream();
      await connect();
    },
    close() {
      closed = true;
      unwatch?.();
      pc?.close();
      stream?.getTracks().forEach((t) => t.stop());
    },
  };
}

// ---------- 錄影：影像＋轉播比分條，合成在畫布上再錄 ----------
/**
 * rec = startRecording(stream, getOverlay)
 * getOverlay() 回傳 { title, n1, n2, s1, s2, b1, b2, round, event, target }（每一格重新讀，比分會即時更新）
 * await rec.stop() → { blob, ext }
 */
export function startRecording(stream, getOverlay, getView) {
  const v = document.createElement('video');
  v.srcObject = stream;
  v.muted = true;
  v.playsInline = true;
  v.play().catch(() => {});
  const W = 1280;
  const H = 720;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');

  const draw = () => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    // 影像置中；rot = 旋轉角度（0/90/180/270），fill = 填滿畫面（裁掉多的部分）
    const { rot = 0, fill = false } = getView?.() || {};
    const side = rot % 180 !== 0;
    const vw = (side ? v.videoHeight : v.videoWidth) || 16;
    const vh = (side ? v.videoWidth : v.videoHeight) || 9;
    const sc = fill ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh);
    if (v.readyState >= 2) {
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate((rot * Math.PI) / 180);
      const dw = (side ? vh : vw) * sc;
      const dh = (side ? vw : vh) * sc;
      g.drawImage(v, -dw / 2, -dh / 2, dw, dh);
      g.restore();
    }
    drawOverlay(g, W, H, getOverlay?.() || {});
  };
  const timer = setInterval(draw, 1000 / FPS);

  const out = cv.captureStream(FPS);
  stream.getAudioTracks().forEach((t) => out.addTrack(t));
  const types = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mimeType = types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(out, { mimeType, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(1000);
  const startedAt = Date.now();

  return {
    startedAt,
    stop() {
      return new Promise((resolve) => {
        rec.onstop = () => {
          clearInterval(timer);
          v.srcObject = null;
          const type = rec.mimeType || 'video/webm';
          resolve({ blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm' });
        };
        rec.stop();
      });
    },
  };
}

function drawOverlay(g, W, H, o) {
  if (!o.n1) return;
  const barH = 92;
  const y = H - barH - 24;
  g.save();
  // 底條
  const grad = g.createLinearGradient(0, y, 0, y + barH);
  grad.addColorStop(0, 'rgba(10,14,30,0.88)');
  grad.addColorStop(1, 'rgba(4,6,14,0.92)');
  g.fillStyle = grad;
  roundRect(g, 40, y, W - 80, barH, 18);
  g.fill();
  g.strokeStyle = 'rgba(255,176,32,0.8)';
  g.lineWidth = 3;
  g.stroke();
  // 中間比分
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffb020';
  g.font = '900 54px system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  g.fillText(`${o.s1 ?? 0}  :  ${o.s2 ?? 0}`, W / 2, y + barH / 2 + 2);
  g.font = '700 18px system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  g.fillStyle = '#aab4d0';
  g.fillText(`${o.round || ''}${o.target ? `・先到 ${o.target} 分` : ''}`, W / 2, y + 14);
  // 兩邊名字與陀螺
  const side = (x, align, name, bey) => {
    g.textAlign = align;
    g.fillStyle = '#fff';
    g.font = '800 34px system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    g.fillText(name || '', x, y + 34);
    g.fillStyle = '#ffd27a';
    g.font = '700 20px system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    g.fillText(bey ? `🌀 ${bey}` : '', x, y + 68);
  };
  side(80, 'left', o.n1, o.b1);
  side(W - 80, 'right', o.n2, o.b2);
  // 上方：比賽名稱與最新一局
  g.textAlign = 'left';
  g.font = '700 22px system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillText(o.title || '', 44, 40);
  if (o.event) {
    g.textAlign = 'center';
    g.font = '800 26px system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    const tw = g.measureText(o.event).width + 40;
    g.fillStyle = 'rgba(255,61,119,0.9)';
    roundRect(g, W / 2 - tw / 2, y - 52, tw, 40, 20);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(o.event, W / 2, y - 31);
  }
  // 錄影中紅點
  g.fillStyle = '#ff3b3b';
  g.beginPath();
  g.arc(W - 60, 36, 9, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ---------- 存檔 ----------
// 選過的資料夾記在這台電腦（IndexedDB），下次打開網頁不用再選；
// 瀏覽器規定重新打開網頁後要再同意一次權限，所以在按「📹 手機攝影」時順便請求（Chrome 可以勾「每次造訪都允許」）
let dirHandle = null;
const IDB = 'beyblade-cam';
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(IDB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}

/** Chrome / Edge：選一個資料夾，之後每段影片自動存進去 */
export async function chooseFolder() {
  if (!window.showDirectoryPicker) throw new Error('這個瀏覽器不能指定資料夾，影片會存到「下載」資料夾');
  dirHandle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'beyblade-videos', startIn: 'desktop' });
  idb('readwrite', (st) => st.put(dirHandle, 'videoDir')).catch(() => {});
  return dirHandle.name;
}
export const folderName = () => dirHandle?.name || '';

/** 網頁打開時：讀回上次選的資料夾 */
export async function restoreFolder() {
  if (!window.showDirectoryPicker || dirHandle) return folderName();
  try {
    dirHandle = (await idb('readonly', (st) => st.get('videoDir'))) || null;
  } catch {
    dirHandle = null;
  }
  return folderName();
}

/** 確認還有寫入資料夾的權限；沒有的話請求（要在使用者點按鈕時呼叫才會跳出詢問） */
export async function ensureFolderPermission() {
  if (!dirHandle?.queryPermission) return false;
  try {
    if ((await dirHandle.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
    return (await dirHandle.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

export async function saveVideo(blob, filename) {
  const safe = filename.replace(/[\\/:*?"<>|]/g, '_');
  const ok = dirHandle && (await dirHandle.queryPermission?.({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted';
  if (ok) {
    try {
      const fh = await dirHandle.getFileHandle(safe, { create: true });
      const w = await fh.createWritable();
      await w.write(blob);
      await w.close();
      return `已存到資料夾「${dirHandle.name}」：${safe}`;
    } catch {
      /* 失敗就改用下載 */
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = safe;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return `已下載：${safe}`;
}
