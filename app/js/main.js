import * as T from './core/tournament.js';
import * as S from './storage.js';
import { FINISHES, FINISH_ORDER, scoreFromBattles, battleWinner } from './core/scoring.js';

const app = document.getElementById('app');
const BYE = T.BYE;

// ---------- 小工具 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const go = (path) => {
  location.hash = '#' + path;
};
const nameOf = (t, id) => {
  if (id === BYE) return '輪空';
  if (id === undefined || id === null) return '待定';
  return t.players.find((p) => p.id === id)?.name ?? '?';
};
const fmtDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
const vibrate = () => navigator.vibrate?.(15);

// ---------- 大頭照 ----------
const AV_COLORS = ['#ff7a1a', '#3d8bff', '#2fc28a', '#ff3d77', '#a46bff', '#ffb020', '#20b8d0', '#e85d3a'];
function avatarHtml(name, src, cls = '', fallbackText) {
  if (src) return `<span class="av ${cls}"><img src="${esc(src)}" alt=""></span>`;
  const text = fallbackText ?? (String(name || '?').trim()[0] || '?');
  let h = 0;
  for (const ch of String(name || fallbackText || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return `<span class="av ${cls}" style="background:${AV_COLORS[h % AV_COLORS.length]}">${esc(text)}</span>`;
}
const playerOf = (t, id) => t.players.find((p) => p.id === id);
function playerAvatar(t, id, cls = '') {
  const p = playerOf(t, id);
  if (!p) return avatarHtml('', null, `${cls} av-empty`, id === BYE ? '–' : '?');
  return avatarHtml(p.name, p.avatar, cls);
}

/** 讀取照片 → 置中裁成正方形、縮成 192px 的 JPEG（約 10KB） */
async function imageToAvatar(file, size = 192) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('無法讀取這張圖片'));
      i.src = url;
    });
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function avatarPicker(name, src, dataAttr, fallbackText) {
  return `<span class="av-pick">
    <label class="av-label" aria-label="上傳或拍攝大頭照">
      ${avatarHtml(name, src, 'av-md', fallbackText)}
      <span class="av-cam" aria-hidden="true">📷</span>
      <input type="file" accept="image/*" hidden ${dataAttr}>
    </label>
    ${src ? `<button type="button" class="av-del" aria-label="移除照片" data-action="removeAvatar" ${dataAttr}>×</button>` : ''}
  </span>`;
}

let handlers = {};
function mount(html, h = {}) {
  app.innerHTML = html;
  handlers = h;
}
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || !app.contains(el)) return;
  const fn = handlers[el.dataset.action];
  if (fn) {
    e.preventDefault();
    fn(el, e);
  }
});
app.addEventListener('input', (e) => handlers['@input']?.(e.target, e));
app.addEventListener('change', (e) => handlers['@change']?.(e.target, e));

function topbar(title, { back, sub } = {}) {
  return `<header class="topbar">
    ${back ? `<a class="back" href="#${back}" aria-label="返回">‹</a>` : '<span class="logo" aria-hidden="true"></span>'}
    <div class="tb-title"><h1>${esc(title)}</h1>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
  </header>`;
}

// ---------- 路由 ----------
let lastPath = null;
function route() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const [path, query] = hash.split('?');
  if (path !== lastPath) window.scrollTo(0, 0);
  lastPath = path;
  const parts = path.split('/').filter(Boolean);
  try {
    if (parts[0] === 'new') return renderCreate(new URLSearchParams(query || ''));
    if (parts[0] === 't' && parts[1]) {
      const t = S.getTournament(parts[1]);
      if (!t) return go('/');
      if (parts[2] === 'm' && parts[3]) return renderMatch(t, parts[3]);
      return renderTournament(t, parts[2] || 'matches');
    }
    renderHome();
  } catch (err) {
    console.error(err);
    mount(`${topbar('發生錯誤', { back: '/' })}<main class="page"><p class="muted">${esc(err.message)}</p></main>`);
  }
}
window.addEventListener('hashchange', route);

// ---------- 首頁 ----------
function tournamentStatus(t) {
  const st = T.getState(t);
  if (st.finished) return { done: true, text: `冠軍：${nameOf(t, st.champion)}` };
  if (t.format === 'swiss') return { done: false, text: `第 ${t.swissRound} / ${t.settings.swissRounds} 輪` };
  return { done: false, text: `已完成 ${st.doneCount} 場` };
}

function renderHome() {
  const list = S.listTournaments();
  const cards = list
    .map((t) => {
      const s = tournamentStatus(t);
      return `<a class="card t-card" href="#/t/${t.id}">
        <div class="t-card-main">
          <div class="t-name">${esc(t.name)}</div>
          <div class="muted small">${T.FORMATS[t.format].name}・${t.players.length} 人・${fmtDate(t.createdAt)}</div>
        </div>
        <span class="chip ${s.done ? 'chip-done' : 'chip-live'}">${esc(s.text)}</span>
      </a>`;
    })
    .join('');
  mount(
    `${topbar('陀螺賽事計分')}
    <main class="page">
      <a class="btn primary block big" href="#/new">＋ 建立新比賽</a>
      <h2 class="section-title">我的比賽</h2>
      ${cards || '<div class="empty">還沒有比賽，按上面的按鈕建立第一場吧！</div>'}
      <div class="home-tools">
        <label class="btn ghost">匯入備份<input type="file" accept="application/json,.json" hidden data-import></label>
      </div>
      <p class="muted small center">資料儲存在這支手機的瀏覽器中，換手機前請先匯出備份。</p>
    </main>`,
    {
      '@change': async (el) => {
        if (!el.matches('[data-import]') || !el.files?.[0]) return;
        try {
          const t = JSON.parse(await el.files[0].text());
          if (!t || !Array.isArray(t.players) || !Array.isArray(t.defs) || !T.FORMATS[t.format]) throw new Error('格式不正確');
          t.results ??= {};
          t.live ??= {};
          if (S.getTournament(t.id) && !confirm(`已經有「${t.name}」，要覆蓋嗎？`)) return;
          S.saveTournament(t);
          go(`/t/${t.id}`);
        } catch (err) {
          alert('匯入失敗：' + err.message);
        }
      },
    },
  );
}

// ---------- 建立比賽 ----------
let draft = null;

function newDraft(params) {
  const d = new Date();
  const base = {
    name: `陀螺比賽 ${d.getMonth() + 1}/${d.getDate()}`,
    count: 8,
    names: [],
    avatars: [],
    format: null,
    winPoints: 4,
    finalWinPoints: 4,
    swissRounds: null,
    topCut: 0,
    grandFinalReset: true,
    seeding: 'random',
    pasteOpen: false,
  };
  const from = params.get('from') && S.getTournament(params.get('from'));
  if (from) {
    const ordered = [...from.players].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    Object.assign(base, {
      count: ordered.length,
      names: ordered.map((p) => p.name),
      avatars: ordered.map((p) => p.avatar || null),
      format: from.format,
      ...from.settings,
      swissRounds: null,
    });
  }
  return base;
}

function draftSettings() {
  return {
    winPoints: draft.winPoints,
    finalWinPoints: draft.finalWinPoints,
    swissRounds: draft.swissRounds ?? T.defaultSwissRounds(draft.count),
    topCut: draft.topCut,
    grandFinalReset: draft.grandFinalReset,
    seeding: draft.seeding,
  };
}

function pointChips(field, value) {
  const presets = [4, 7];
  const custom = !presets.includes(value);
  return `<div class="chips">
    ${presets.map((p) => `<button type="button" class="chip-btn ${value === p ? 'on' : ''}" data-action="set" data-field="${field}" data-value="${p}">${p} 分</button>`).join('')}
    <label class="chip-btn custom ${custom ? 'on' : ''}">自訂
      <input type="number" inputmode="numeric" min="1" max="99" value="${custom ? value : ''}" placeholder="?" data-custom="${field}">
    </label>
  </div>`;
}

function renderCreate(params) {
  if (!draft || params.get('fresh') !== null || params.get('from')) {
    draft = newDraft(params);
    if (params.toString()) history.replaceState(null, '', '#/new');
  }
  const n = draft.count;
  while (draft.names.length < n) draft.names.push('');
  const rec = T.recommendFormat(n);
  const format = draft.format && n >= T.FORMATS[draft.format].minPlayers ? draft.format : rec;
  draft.format = format;
  const s = T.normalizeSettings(format, n, draftSettings());
  draft.topCut = s.topCut;

  const nameInputs = Array.from({ length: n }, (_, i) => `<div class="name-row">${avatarPicker(draft.names[i], draft.avatars[i], `data-avatar="${i}"`, String(i + 1))}
      <input type="text" maxlength="20" enterkeyhint="next" placeholder="玩家 ${i + 1}" value="${esc(draft.names[i])}" data-name="${i}"></div>`).join('');

  const formatCards = Object.values(T.FORMATS)
    .map((f) => {
      const disabled = n < f.minPlayers;
      const est = T.estimateMatches(f.key, n, { ...draftSettings(), topCut: f.key === format ? s.topCut : 0 });
      const estText = est.max && est.max !== est.min ? `約 ${est.min}–${est.max} 場` : `約 ${est.min} 場`;
      return `<button type="button" class="fmt ${f.key === format ? 'on' : ''}" ${disabled ? 'disabled' : ''} data-action="format" data-value="${f.key}">
        <div class="fmt-head"><b>${f.name}</b>${f.key === rec ? '<span class="badge">推薦</span>' : ''}<span class="muted small fmt-est">${disabled ? `需 ${f.minPlayers} 人以上` : estText}</span></div>
        <div class="small muted">${f.desc}</div>
      </button>`;
    })
    .join('');

  const hasFinal = format === 'single' || format === 'double' || s.topCut > 0;
  const finalLabel = format === 'double' ? '總決賽分數' : '冠軍戰分數';

  let extra = '';
  if (format === 'swiss') {
    extra += `<div class="field"><label>瑞士制輪數 <span class="muted small">（建議 ${T.defaultSwissRounds(n)} 輪）</span></label>
      <div class="stepper"><button type="button" data-action="rounds" data-d="-1">−</button><output>${s.swissRounds}</output><button type="button" data-action="rounds" data-d="1">＋</button></div></div>`;
  }
  if (T.isLeague(format)) {
    const opts = [
      [0, '不接'],
      [2, '前 2 名冠軍戰'],
      [4, '前 4 名淘汰賽'],
    ].filter(([v]) => v < n);
    extra += `<div class="field"><label>打完後接淘汰賽決冠軍</label><div class="chips">
      ${opts.map(([v, l]) => `<button type="button" class="chip-btn ${s.topCut === v ? 'on' : ''}" data-action="set" data-field="topCut" data-value="${v}">${l}</button>`).join('')}
      </div></div>`;
  }
  if (hasFinal) {
    extra += `<div class="field"><label>${finalLabel} <span class="muted small">（先到幾分獲勝）</span></label>${pointChips('finalWinPoints', s.finalWinPoints)}</div>`;
  }
  if (format === 'double') {
    extra += `<div class="field"><label class="switch-row"><span>總決賽重打（Bracket Reset）<br><span class="muted small">敗部冠軍贏了總決賽時，兩人都只輸一場，再打一場決定冠軍</span></span>
      <input type="checkbox" class="switch" ${s.grandFinalReset ? 'checked' : ''} data-toggle="grandFinalReset"></label></div>`;
  }

  mount(
    `${topbar('建立新比賽', { back: '/' })}
    <main class="page create">
      <section class="card">
        <div class="field"><label>比賽名稱</label><input type="text" maxlength="30" value="${esc(draft.name)}" data-field-text="name"></div>
      </section>

      <section class="card">
        <div class="field-head">
          <label>玩家人數</label>
          <div class="stepper"><button type="button" data-action="count" data-d="-1" ${n <= T.MIN_PLAYERS ? 'disabled' : ''}>−</button><output>${n}</output><button type="button" data-action="count" data-d="1" ${n >= T.MAX_PLAYERS ? 'disabled' : ''}>＋</button></div>
        </div>
        <div class="names">${nameInputs}</div>
        <button type="button" class="link-btn" data-action="togglePaste">${draft.pasteOpen ? '收起' : '一次貼上整份名單'}</button>
        ${
          draft.pasteOpen
            ? `<div class="paste"><textarea rows="5" placeholder="每行一個名字（或用逗號分隔），最多 ${T.MAX_PLAYERS} 人" data-paste></textarea>
          <button type="button" class="btn small" data-action="applyPaste">套用名單</button></div>`
            : ''
        }
      </section>

      <section class="card">
        <label class="label">賽制</label>
        <div class="fmts">${formatCards}</div>
      </section>

      <section class="card">
        <label class="label">比賽設定</label>
        <div class="field"><label>${hasFinal ? '一般場次分數' : '勝利分數'} <span class="muted small">（先到幾分獲勝）</span></label>${pointChips('winPoints', s.winPoints)}</div>
        ${extra}
        <div class="field"><label>對戰順序 / 種子</label><div class="chips">
          <button type="button" class="chip-btn ${s.seeding === 'random' ? 'on' : ''}" data-action="set" data-field="seeding" data-value="random">隨機抽籤</button>
          <button type="button" class="chip-btn ${s.seeding === 'order' ? 'on' : ''}" data-action="set" data-field="seeding" data-value="order">照名單順序</button>
        </div>
        <p class="muted small">${s.seeding === 'order' ? '名單第 1 位為 1 號種子，淘汰賽中高種子較晚相遇。' : '開始時隨機決定對戰順序。'}</p></div>
      </section>

      <p class="error" data-error hidden></p>
      <button type="button" class="btn primary block big" data-action="start">開始比賽</button>
    </main>`,
    {
      '@input': (el) => {
        if (el.dataset.name !== undefined) draft.names[Number(el.dataset.name)] = el.value;
        else if (el.dataset.fieldText) draft[el.dataset.fieldText] = el.value;
      },
      '@change': async (el) => {
        if (el.dataset.avatar !== undefined && el.files?.[0]) {
          try {
            draft.avatars[Number(el.dataset.avatar)] = await imageToAvatar(el.files[0]);
          } catch (err) {
            alert(err.message);
          }
          renderCreate(new URLSearchParams());
        } else if (el.dataset.custom) {
          const v = parseInt(el.value, 10);
          if (v >= 1 && v <= 99) {
            draft[el.dataset.custom] = v;
            if (el.dataset.custom === 'winPoints' && !hasFinal) draft.finalWinPoints = v;
          }
          renderCreate(new URLSearchParams());
        } else if (el.dataset.toggle) {
          draft[el.dataset.toggle] = el.checked;
        }
      },
      count: (el) => {
        draft.count = Math.min(T.MAX_PLAYERS, Math.max(T.MIN_PLAYERS, n + Number(el.dataset.d)));
        draft.swissRounds = null;
        renderCreate(new URLSearchParams());
      },
      rounds: (el) => {
        draft.swissRounds = Math.min(T.maxSwissRounds(n), Math.max(1, s.swissRounds + Number(el.dataset.d)));
        renderCreate(new URLSearchParams());
      },
      format: (el) => {
        draft.format = el.dataset.value;
        renderCreate(new URLSearchParams());
      },
      set: (el) => {
        const f = el.dataset.field;
        const v = el.dataset.value;
        draft[f] = f === 'seeding' ? v : Number(v);
        // 一般分數調整時，冠軍戰分數若原本相同就一起跟著變
        if (f === 'winPoints' && draft.finalWinPoints === s.winPoints) draft.finalWinPoints = Number(v);
        renderCreate(new URLSearchParams());
      },
      removeAvatar: (el) => {
        draft.avatars[Number(el.dataset.avatar)] = null;
        renderCreate(new URLSearchParams());
      },
      togglePaste: () => {
        draft.pasteOpen = !draft.pasteOpen;
        renderCreate(new URLSearchParams());
      },
      applyPaste: () => {
        const txt = app.querySelector('[data-paste]').value;
        const list = txt
          .split(/[\n,，、]+/)
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, T.MAX_PLAYERS);
        if (list.length < T.MIN_PLAYERS) return alert(`至少需要 ${T.MIN_PLAYERS} 個名字`);
        draft.names = list;
        draft.count = list.length;
        draft.swissRounds = null;
        draft.pasteOpen = false;
        renderCreate(new URLSearchParams());
      },
      start: () => {
        const names = draft.names.slice(0, n).map((x, i) => x.trim() || `玩家${i + 1}`);
        const dup = names.find((x, i) => names.indexOf(x) !== i);
        const errEl = app.querySelector('[data-error]');
        if (dup) {
          errEl.textContent = `名字「${dup}」重複了，請改成不同的名字。`;
          errEl.hidden = false;
          errEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        try {
          const t = T.createTournament({ name: draft.name, playerNames: names, playerAvatars: draft.avatars.slice(0, n), format, settings: draftSettings() });
          S.saveTournament(t);
          draft = null;
          go(`/t/${t.id}`);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        }
      },
    },
  );
}

// ---------- 比賽頁 ----------
function settingsLine(t) {
  const s = t.settings;
  const parts = [T.FORMATS[t.format].name, `${t.players.length} 人`, `先到 ${s.winPoints} 分`];
  if ((t.format !== 'swiss' && t.format !== 'roundrobin') || s.topCut) {
    if (s.finalWinPoints !== s.winPoints) parts.push(`決賽 ${s.finalWinPoints} 分`);
  }
  return parts.join('・');
}

const hint = (html) => `<div class="hint"><span class="hint-i" aria-hidden="true">i</span><div>${html}</div></div>`;

/** 對戰頁上方：依賽制說明「看起來奇怪但其實正常」的情況 */
function formatHints(t, st) {
  const out = [];
  const hasBye = st.main.some((m) => m.status === 'bye');
  if (t.format === 'roundrobin') {
    out.push('所有輪次一開始就排好了，<b>可以不照輪次順序打</b>，哪一場先打都可以。');
    if (hasBye) out.push('人數是單數，每輪會有一人<b>輪空</b>，輪空算一勝、不計得失分。');
  } else if (t.format === 'swiss') {
    out.push('每輪打完才會依戰績排出下一輪，<b>戰績相近的人互打、不會重複遇到同一個對手</b>。');
    if (hasBye) out.push('人數是單數，每輪由排名最後、還沒輪空過的人<b>輪空</b>，輪空算一勝、不計得失分。');
  } else if (t.format === 'single') {
    if (hasBye) out.push(`人數不是 2、4、8 人，對戰表會用輪空補位：<b>前幾號種子第一輪輪空直接晉級</b>（輪空場次不顯示）。`);
  } else if (t.format === 'double') {
    out.push('輸兩場才淘汰：勝部輸一場會<b>掉到敗部</b>繼續打，敗部再輸才淘汰。');
    if (hasBye) {
      out.push('人數少時對戰表會用輪空補位，所以<b>敗部可能再遇到之前交手過的對手</b>，這是雙敗的正常情況。');
      out.push('整輪都是輪空的輪次會自動略過，所以<b>輪次編號可能跳號</b>（例如從敗部第 2 輪開始）。');
    } else {
      out.push('人數少時，<b>敗部可能再遇到之前交手過的對手</b>，這是雙敗的正常情況。');
    }
  }
  if (T.isLeague(t.format) && t.settings.topCut) {
    out.push(`全部打完後，積分前 ${t.settings.topCut} 名進入${t.settings.topCut === 2 ? '冠軍戰' : '淘汰賽'}決定冠軍。`);
  }
  if (!out.length) return '';
  return `<details class="hints" ${st.doneCount === 0 ? 'open' : ''}><summary>賽制說明</summary>${out.map(hint).join('')}</details>`;
}

/** 各組（輪次）底下的補充說明 */
function groupHint(t, g, st) {
  if (g.key.includes('|GF|')) {
    const gf = st.matches.find((m) => m.id === 'GF');
    const reset = st.matches.find((m) => m.id === 'GF2');
    if (!reset) return hint('這場就是冠軍戰（已關閉總決賽重打）：<b>勝部冠軍輸了也直接拿亞軍</b>。');
    if (reset.status === 'void') return hint('勝部冠軍贏下總決賽，<b>直接奪冠，不需要重打</b>。');
    if (gf.status === 'done') return hint('敗部冠軍贏了！兩人現在都只輸一場，所以要<b>再打一場重打</b>決定冠軍。');
    return hint('勝部冠軍（還沒輸過）對上敗部冠軍（輸過一場）。<b>勝部冠軍贏就直接奪冠；敗部冠軍贏則要再打一場重打</b>。');
  }
  return '';
}

function matchCard(t, m, metBefore = 0) {
  const clickable = m.status === 'ready' || m.status === 'done';
  const r = m.result;
  const live = m.live ? scoreFromBattles(m.live.battles) : null;
  const sc1 = r ? r.score1 : live ? live[0] : '';
  const sc2 = r ? r.score2 : live ? live[1] : '';
  const w1 = m.status === 'done' && m.winner === m.p1;
  const w2 = m.status === 'done' && m.winner === m.p2;
  let meta = '';
  if (m.status === 'ready') meta = live ? `<span class="tag tag-live">進行中</span>` : `<span class="tag tag-ready">點擊開始記分</span>`;
  else if (m.status === 'done') meta = `<span class="tag tag-done">已完成</span>`;
  else if (m.status === 'bye') meta = `<span class="tag">輪空・算一勝（不計得失分）</span>`;
  else meta = `<span class="tag">等待前一場結果</span>`;
  if (metBefore > 0 && m.status !== 'bye') meta += `<span class="tag tag-again" title="這兩人之前已經交手過">再次交手${metBefore > 1 ? `（第 ${metBefore + 1} 次）` : ''}</span>`;
  const tagName = clickable ? 'a' : 'div';
  const href = clickable ? `href="#/t/${t.id}/m/${m.id}"` : '';
  const pRow = (id, sc, win) => `<div class="m-row ${win ? 'win' : ''} ${id === undefined || id === BYE ? 'tbd' : ''}">${playerAvatar(t, id, 'av-sm')}<span class="m-name">${esc(nameOf(t, id))}</span><span class="m-score">${sc}</span></div>`;
  return `<${tagName} class="match st-${m.status}" ${href}>
    ${pRow(m.p1, sc1, w1)}${pRow(m.p2, sc2, w2)}
    <div class="m-meta"><span class="m-tags">${meta}</span>${m.target !== t.settings.winPoints ? `<span class="muted small">先到 ${m.target} 分</span>` : ''}</div>
  </${tagName}>`;
}

function groupMatches(t, list) {
  const groups = [];
  const byKey = new Map();
  for (const m of list) {
    if (m.status === 'void') continue;
    // 淘汰賽的輪空只是對戰樹補位，不顯示以免畫面雜亂
    // （有一邊已確定是輪空、還在等另一邊的場次，之後也一定是輪空，一併隱藏）
    if ((m.status === 'bye' || m.p1 === BYE || m.p2 === BYE) && m.kind !== 'swiss' && m.kind !== 'roundrobin') continue;
    const key = `${m.stage}|${m.bracket || ''}|${m.round}`;
    if (!byKey.has(key)) {
      const g = { key, title: T.matchLabel(m), matches: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    byKey.get(key).matches.push(m);
  }
  return groups;
}

function renderMatchesTab(t, st) {
  let banner = '';
  if (st.finished) {
    banner = `<div class="banner champ"><div class="champ-av">${playerAvatar(t, st.champion, 'av-xl')}<span class="trophy" aria-hidden="true">🏆</span></div><div><div class="small">冠軍</div><div class="champ-name">${esc(nameOf(t, st.champion))}</div></div></div>`;
  } else if (st.action?.type === 'nextRound') {
    banner = `<div class="banner"><div>第 ${t.swissRound} 輪已全部完成</div><button class="btn primary" data-action="nextRound">產生第 ${st.action.round} 輪配對</button></div>`;
  } else if (st.action?.type === 'startPlayoff') {
    const top = st.standings.slice(0, st.action.count).map((r) => esc(r.name)).join('、');
    banner = `<div class="banner"><div>${T.FORMATS[t.format].name}已結束，前 ${st.action.count} 名：${top}</div><button class="btn primary" data-action="playoff">進入${st.action.count === 2 ? '冠軍戰' : '淘汰賽'}</button></div>`;
  } else if (t.format === 'swiss') {
    banner = `<div class="progress muted small">第 ${t.swissRound} / ${t.settings.swissRounds} 輪・本輪還有 ${st.readyCount} 場</div>`;
  } else {
    banner = `<div class="progress muted small">已完成 ${st.doneCount} 場・可進行 ${st.readyCount} 場</div>`;
  }

  let groups;
  if (T.isLeague(t.format)) {
    const mainGroups = groupMatches(t, st.main);
    if (t.format === 'swiss') mainGroups.reverse();
    groups = [...groupMatches(t, st.playoff), ...mainGroups];
  } else {
    groups = groupMatches(t, st.main);
  }

  // 之前是否已交手過（依比賽順序計算）
  const order = new Map(st.matches.map((m, i) => [m.id, i]));
  const pairKey = (m) => [m.p1, m.p2].sort().join('|');
  const metBefore = (m) => {
    if (!m.p1 || !m.p2 || m.p1 === BYE || m.p2 === BYE) return 0;
    const k = pairKey(m);
    return st.matches.filter((x) => x.id !== m.id && x.status === 'done' && order.get(x.id) < order.get(m.id) && pairKey(x) === k).length;
  };

  // 積分循環：已打完的輪次預設收合
  const html = groups
    .map((g) => {
      const allDone = g.matches.every((m) => m.status === 'done' || m.status === 'bye');
      const collapsed = t.format === 'roundrobin' && allDone && !st.finished && g.key.startsWith('main');
      const body = g.matches.map((m) => matchCard(t, m, metBefore(m))).join('');
      return `<details class="group" ${collapsed ? '' : 'open'}><summary><span>${esc(g.title)}</span>${allDone ? '<span class="tag tag-done">完成</span>' : ''}</summary>${groupHint(t, g, st)}<div class="match-list">${body}</div></details>`;
    })
    .join('');
  return banner + formatHints(t, st) + html;
}

function rankBadge(place) {
  const cls = place === 1 ? 'gold' : place === 2 ? 'silver' : place === 3 ? 'bronze' : '';
  return `<span class="rank ${cls}">${place}</span>`;
}

function renderRankingTab(t, st) {
  let html = '';
  if (st.ranking) {
    html += `<h2 class="section-title">最終名次</h2><ol class="final-rank">${st.ranking
      .map((r) => `<li>${rankBadge(r.place)}${playerAvatar(t, r.id, 'av-md')}<span class="fr-name">${esc(nameOf(t, r.id))}</span></li>`)
      .join('')}</ol>`;
    if (t.format === 'single') html += hint('淘汰賽<b>同一輪被淘汰的人名次並列</b>：例如準決賽輸的兩人並列第 3，所以不會有第 4 名。');
    else if (t.format === 'double') html += hint('依<b>被淘汰的輪次</b>排名：越晚被淘汰名次越前，同一輪被淘汰的人名次並列。');
    else if (t.settings.topCut) {
      const n = t.settings.topCut;
      html += hint(`前 ${n} 名依<b>${n === 2 ? '冠軍戰' : '淘汰賽'}結果</b>排名${n === 4 ? '（準決賽輸的兩人並列第 3）' : ''}，第 ${n + 1} 名之後依積分表。<br>下面的積分表是預賽成績，所以順序可能和最終名次不同，這是正常的。`);
    }
  }

  if (st.standings) {
    const swiss = t.format === 'swiss';
    html += `<h2 class="section-title">${st.ranking && t.settings.topCut ? `${T.FORMATS[t.format].name}積分表` : '積分表'}</h2>
      <div class="table-wrap"><table class="standings"><thead><tr>
        <th>#</th><th class="l">玩家</th><th>勝-敗</th>${swiss ? '<th>Buchholz</th>' : ''}<th>得分</th><th>失分</th><th>淨勝</th>
      </tr></thead><tbody>
      ${st.standings
        .map(
          (r) => `<tr><td>${r.rank}</td><td class="l"><span class="tn">${playerAvatar(t, r.id, 'av-xs')}${esc(r.name)}</span>${r.byes ? ' <span class="muted small">(輪空)</span>' : ''}</td><td>${r.wins}-${r.losses}</td>${swiss ? `<td>${r.buchholz}</td>` : ''}<td>${r.pf}</td><td>${r.pa}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`,
        )
        .join('')}
      </tbody></table></div>
      <p class="muted small">排名依序比較：${swiss ? '勝場 → Buchholz（所有對手的勝場加總）→ 淨勝分 → 直接對戰' : '勝場 → 淨勝分 → 總得分 → 直接對戰'}。輪空算一勝，不計得失分。</p>`;
  } else {
    if (!st.ranking) {
      html += hint(t.format === 'double' ? '比賽還在進行中。輸兩場才會淘汰，所以輸過一場的人仍在「晉級中」。' : '比賽還在進行中，全部打完後會顯示最終名次。');
      const alive = st.liveElim.filter((r) => !r.eliminated);
      const out = st.liveElim.filter((r) => r.eliminated);
      html += `<h2 class="section-title">晉級中（${alive.length}）</h2><div class="pill-list">${alive.map((r) => `<span class="pill">${playerAvatar(t, r.id, 'av-xs')}${esc(nameOf(t, r.id))}</span>`).join('')}</div>`;
      if (out.length) html += `<h2 class="section-title">已淘汰</h2><ol class="final-rank">${out.map((r) => `<li>${rankBadge(r.place)}${playerAvatar(t, r.id, 'av-md')}<span class="fr-name">${esc(nameOf(t, r.id))}</span></li>`).join('')}</ol>`;
    }
    const rows = [...st.stats.values()].sort((a, b) => b.wins - a.wins || b.pf - b.pa - (a.pf - a.pa));
    html += `<h2 class="section-title">對戰數據</h2><div class="table-wrap"><table class="standings"><thead><tr><th class="l">玩家</th><th>勝-敗</th><th>得分</th><th>失分</th><th>淨勝</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td class="l"><span class="tn">${playerAvatar(t, r.id, 'av-xs')}${esc(r.name)}</span></td><td>${r.wins}-${r.losses}</td><td>${r.pf}</td><td>${r.pa}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  return html;
}

function renderInfoTab(t) {
  const s = t.settings;
  const rows = [
    ['賽制', T.FORMATS[t.format].name],
    ['人數', `${t.players.length} 人`],
    ['勝利分數', `先到 ${s.winPoints} 分`],
  ];
  if (t.format === 'swiss') rows.push(['輪數', `${s.swissRounds} 輪`]);
  if (T.isLeague(t.format)) rows.push(['決賽', s.topCut ? `前 ${s.topCut} 名淘汰賽` : '不接']);
  if (t.format !== 'swiss' && t.format !== 'roundrobin' || s.topCut) rows.push([t.format === 'double' ? '總決賽分數' : '冠軍戰分數', `先到 ${s.finalWinPoints} 分`]);
  if (t.format === 'double') rows.push(['總決賽重打', s.grandFinalReset ? '開啟' : '關閉']);
  rows.push(['對戰順序', s.seeding === 'random' ? '隨機抽籤' : '照名單順序']);
  rows.push(['建立日期', fmtDate(t.createdAt)]);

  const seeds = [...t.players].sort((a, b) => a.seed - b.seed);
  return `<section class="card"><dl class="info">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>
    <section class="card"><label class="label">玩家 / 種子順序</label>
      <p class="muted small" style="margin-top:-4px">點頭像可以拍照或換照片</p>
      <ol class="player-list">${seeds.map((p) => `<li><span class="seed-no">${p.seed}</span>${avatarPicker(p.name, p.avatar, `data-pavatar="${p.id}"`)}<span class="fr-name">${esc(p.name)}</span></li>`).join('')}</ol></section>
    <section class="card"><label class="label">計分規則（Beyblade X）</label>
      <table class="rules">${FINISH_ORDER.map((k) => `<tr><td><span class="fin fin-${k}">${FINISHES[k].name}</span></td><td>${FINISHES[k].zh}</td><td>${FINISHES[k].points} 分</td></tr>`).join('')}</table>
      <p class="muted small">兩顆陀螺同時結束算平手，該局重打不計分。</p>
    </section>
    <div class="stack">
      <button class="btn block" data-action="rename">修改比賽名稱</button>
      <a class="btn block" href="#/new?from=${t.id}">用同一批玩家再開一場</a>
      <button class="btn block" data-action="export">匯出備份（JSON）</button>
      <button class="btn block danger" data-action="delete">刪除這場比賽</button>
    </div>`;
}

function renderTournament(t, tab) {
  const st = T.getState(t);
  const tabs = [
    ['matches', '對戰'],
    ['ranking', '排名'],
    ['info', '資訊'],
  ];
  let body;
  if (tab === 'ranking') body = renderRankingTab(t, st);
  else if (tab === 'info') body = renderInfoTab(t);
  else body = renderMatchesTab(t, st);

  mount(
    `${topbar(t.name, { back: '/', sub: settingsLine(t) })}
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/t/${t.id}/${k}" class="${(tab === k || (k === 'matches' && !['ranking', 'info'].includes(tab))) ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <main class="page">${body}</main>`,
    {
      '@change': async (el) => {
        if (!el.dataset.pavatar || !el.files?.[0]) return;
        try {
          playerOf(t, el.dataset.pavatar).avatar = await imageToAvatar(el.files[0]);
          S.saveTournament(t);
        } catch (err) {
          alert(err.message);
        }
        route();
      },
      removeAvatar: (el) => {
        delete playerOf(t, el.dataset.pavatar).avatar;
        S.saveTournament(t);
        route();
      },
      nextRound: () => {
        T.nextRound(t);
        S.saveTournament(t);
        route();
      },
      playoff: () => {
        T.startPlayoff(t);
        S.saveTournament(t);
        route();
      },
      rename: () => {
        const nm = prompt('比賽名稱', t.name);
        if (nm && nm.trim()) {
          t.name = nm.trim().slice(0, 30);
          S.saveTournament(t);
          route();
        }
      },
      export: () => {
        const blob = new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${t.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
      delete: () => {
        if (!confirm(`確定要刪除「${t.name}」？刪除後無法復原。`)) return;
        S.deleteTournament(t.id);
        go('/');
      },
    },
  );
}

// ---------- 記分頁 ----------
const matchMode = {};

function renderMatch(t, mid) {
  const st = T.getState(t);
  const m = st.matches.find((x) => x.id === mid);
  if (!m || (m.status !== 'ready' && m.status !== 'done')) return go(`/t/${t.id}`);

  const r = m.result;
  const mode = matchMode[`${t.id}/${mid}`] || (r && r.mode === 'quick' ? 'quick' : 'battle');
  const battles = r ? (r.mode === 'battle' ? r.battles : []) : m.live?.battles || [];
  const [s1, s2] = r && mode === 'quick' ? [r.score1, r.score2] : r && r.mode === 'quick' ? [r.score1, r.score2] : scoreFromBattles(battles);
  const target = m.target;
  const n1 = nameOf(t, m.p1);
  const n2 = nameOf(t, m.p2);
  const back = `/t/${t.id}`;

  const save = () => {
    S.saveTournament(t);
    route();
  };
  const confirmAffect = (mutate) => {
    const { lost, playoffCancelled } = T.previewChange(t, mid, mutate);
    if (playoffCancelled) return confirm('修改後積分前幾名會改變，已排好的決賽名單會取消，需要重新按「進入淘汰賽」。確定嗎？');
    return lost === 0 || confirm(`這會改變晉級結果，後續已記錄的 ${lost} 場比賽將被清除。確定嗎？`);
  };

  let body = '';
  if (mode === 'battle') {
    if (r && r.mode === 'quick') {
      body = `<div class="notice">這場是用「直接輸入比分」記錄的（${r.score1} : ${r.score2}）。<br>如需逐局重記，請先清除比分。</div>
        <button class="btn block danger" data-action="clear">清除比分</button>`;
    } else if (r) {
      body = `<div class="winner-banner">🏆 ${esc(nameOf(t, r.winner))} 獲勝　${r.score1} : ${r.score2}</div>
        <div class="row2"><button class="btn" data-action="undo">↶ 復原上一局</button><a class="btn primary" href="#${back}">返回對戰表</a></div>`;
    } else {
      const col = (side) => `<div class="fin-col">${FINISH_ORDER.map((k) => `<button class="fin-btn fin-${k}" data-action="finish" data-side="${side}" data-type="${k}"><b>${FINISHES[k].name}</b><span>${FINISHES[k].zh} +${FINISHES[k].points}</span></button>`).join('')}</div>`;
      body = `<p class="muted small center">每局結束後，點<b>獲勝方</b>的終結方式</p>
        <div class="fin-grid">${col(1)}${col(2)}</div>
        <div class="row2"><button class="btn" data-action="draw">平手・重打</button><button class="btn" data-action="undo" ${battles.length ? '' : 'disabled'}>↶ 復原</button></div>`;
    }
    if (battles.length) {
      body += `<h3 class="section-title">對戰紀錄</h3><ol class="log">${battles
        .map((b, i) =>
          b.side === 0
            ? `<li><span class="muted">第 ${i + 1} 局</span><span>平手（重打）</span></li>`
            : `<li><span class="muted">第 ${i + 1} 局</span><span>${esc(b.side === 1 ? n1 : n2)}</span><span class="fin fin-${b.type}">${FINISHES[b.type].name} +${FINISHES[b.type].points}</span></li>`,
        )
        .reverse()
        .join('')}</ol>`;
    }
  } else {
    const q1 = r ? r.score1 : s1;
    const q2 = r ? r.score2 : s2;
    const stepper = (side, v) => `<div class="q-side"><div class="q-name">${esc(side === 1 ? n1 : n2)}</div>
      <div class="stepper big"><button type="button" data-action="q" data-side="${side}" data-d="-1">−</button><input type="number" inputmode="numeric" min="0" max="99" value="${v}" data-q="${side}"><button type="button" data-action="q" data-side="${side}" data-d="1">＋</button></div></div>`;
    body = `<div class="q-grid">${stepper(1, q1)}${stepper(2, q2)}</div>
      <p class="error" data-error hidden></p>
      <button class="btn primary block big" data-action="saveQuick">儲存比分</button>
      ${r ? '<button class="btn block danger" data-action="clear">清除比分</button>' : ''}`;
  }

  if (T.isLocked(t, mid)) {
    body = `<div class="notice">決賽階段已經開始記分，預賽結果已鎖定，不能再修改。<br>（避免決賽名單和積分排名對不上）</div>
      <a class="btn block" href="#${back}">返回對戰表</a>`;
  }

  const lead1 = s1 > s2;
  const lead2 = s2 > s1;
  mount(
    `${topbar(T.matchLabel(m), { back, sub: t.name })}
    <main class="page match-page">
      <div class="scoreboard">
        <div class="sb-side ${lead1 ? 'lead' : ''} ${r && r.winner === m.p1 ? 'winner' : ''}">${playerAvatar(t, m.p1, 'av-lg')}<div class="sb-name">${esc(n1)}</div><div class="sb-score">${s1}</div></div>
        <div class="sb-mid"><span>先到</span><b>${target}</b><span>分</span></div>
        <div class="sb-side ${lead2 ? 'lead' : ''} ${r && r.winner === m.p2 ? 'winner' : ''}">${playerAvatar(t, m.p2, 'av-lg')}<div class="sb-name">${esc(n2)}</div><div class="sb-score">${s2}</div></div>
      </div>
      <div class="seg">
        <button class="${mode === 'battle' ? 'on' : ''}" data-action="mode" data-value="battle">逐局記分</button>
        <button class="${mode === 'quick' ? 'on' : ''}" data-action="mode" data-value="quick">直接輸入比分</button>
      </div>
      ${body}
    </main>`,
    {
      mode: (el) => {
        matchMode[`${t.id}/${mid}`] = el.dataset.value;
        route();
      },
      finish: (el) => {
        vibrate();
        const next = [...battles, { side: Number(el.dataset.side), type: el.dataset.type }];
        const w = battleWinner(next, target);
        if (w) {
          const [a, b] = scoreFromBattles(next);
          T.recordResult(t, mid, { score1: a, score2: b, mode: 'battle', battles: next });
        } else T.setLive(t, mid, next);
        save();
      },
      draw: () => {
        vibrate();
        T.setLive(t, mid, [...battles, { side: 0 }]);
        save();
      },
      undo: () => {
        if (r) {
          if (!confirmAffect((c) => T.clearResult(c, mid))) return;
          T.clearResult(t, mid);
          T.setLive(t, mid, battles.slice(0, -1));
        } else T.setLive(t, mid, battles.slice(0, -1));
        save();
      },
      clear: () => {
        if (!confirm('確定要清除這場的比分？')) return;
        if (!confirmAffect((c) => T.clearResult(c, mid))) return;
        T.clearResult(t, mid);
        delete matchMode[`${t.id}/${mid}`];
        save();
      },
      q: (el) => {
        const inp = app.querySelector(`[data-q="${el.dataset.side}"]`);
        inp.value = Math.max(0, Math.min(99, (parseInt(inp.value, 10) || 0) + Number(el.dataset.d)));
      },
      saveQuick: () => {
        const a = parseInt(app.querySelector('[data-q="1"]').value, 10);
        const b = parseInt(app.querySelector('[data-q="2"]').value, 10);
        const errEl = app.querySelector('[data-error]');
        const showErr = (msg) => {
          errEl.textContent = msg;
          errEl.hidden = false;
        };
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return showErr('請輸入 0 以上的整數');
        if (a === b) return showErr('比分不能相同，必須分出勝負');
        if (Math.max(a, b) < target && !confirm(`勝方還沒有到 ${target} 分，確定要這樣儲存嗎？`)) return;
        const res = { score1: a, score2: b, mode: 'quick' };
        if (!confirmAffect((c) => T.recordResult(c, mid, res))) return;
        T.recordResult(t, mid, res);
        S.saveTournament(t);
        go(back);
      },
    },
  );
}

// ---------- 啟動 ----------
route();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
