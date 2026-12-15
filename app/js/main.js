import * as T from './core/tournament.js';
import * as S from './store.js';
import { FINISHES, FINISH_ORDER, scoreFromBattles, battleWinner, isFoul, foulCount, makeFoul, FOUL_LIMIT } from './core/scoring.js';
import { computeCareers, emptyCareer } from './core/career.js';
import { uid } from './core/util.js';
import * as C from './catalog.js';
import { playIntro, STYLES as INTRO_STYLES, DEFAULT_STYLE as INTRO_DEFAULT, styleName as introStyleName } from './intro.js';
import * as BGM from './bgm.js';
import * as CAM from './cam.js';
import { getFlag, setFlag } from './storage.js';
import { drawPodium } from './podium.js';

/** 版本號：用來確認手機是否拿到最新版（每次更新手機攝影相關程式時改一下） */
const APP_VERSION = '2026.12.16-5';


const app = document.getElementById('app');
const BYE = T.BYE;

// ---------- 小工具 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const go = (path) => {
  location.hash = '#' + path;
};
const fmtDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
const vibrate = () => navigator.vibrate?.(15);

let toastTimer;
function toast(msg, ms = 2600) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- 網頁內的對話框（取代瀏覽器的 confirm / prompt：手機或 App 模式常會被擋掉） ----------
const modalRoot = document.createElement('div');
modalRoot.id = 'modal-root';
document.body.appendChild(modalRoot);
let modalHandlers = {};
modalRoot.addEventListener('click', (e) => {
  const el = e.target.closest('[data-maction],[data-action]');
  if (el && modalRoot.contains(el)) {
    e.preventDefault();
    modalHandlers[el.dataset.maction || el.dataset.action]?.(el, e);
  } else if (e.target.classList.contains('modal-back')) {
    modalHandlers.cancel?.();
  }
});
modalRoot.addEventListener('change', (e) => modalHandlers['@change']?.(e.target, e));
modalRoot.addEventListener('input', (e) => modalHandlers['@input']?.(e.target, e));
modalRoot.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input[type="text"]')) {
    e.preventDefault();
    modalHandlers.ok?.();
  } else if (e.key === 'Escape') modalHandlers.cancel?.();
});

function showModal(html, handlers) {
  modalRoot.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  modalHandlers = handlers;
  document.body.classList.add('modal-open');
}
function closeModal() {
  modalRoot.innerHTML = '';
  modalHandlers = {};
  document.body.classList.remove('modal-open');
}

/** 確認視窗：回傳 Promise<boolean> */
function askConfirm(message, { ok = '確定', cancel = '取消', danger = false, title = '' } = {}) {
  return new Promise((resolve) => {
    const done = (v) => {
      closeModal();
      resolve(v);
    };
    showModal(
      `${title ? `<h3 class="modal-title">${esc(title)}</h3>` : ''}
      <p class="modal-msg">${esc(message).replace(/\n/g, '<br>')}</p>
      <div class="modal-btns"><button class="btn" data-maction="cancel">${esc(cancel)}</button>
      <button class="btn ${danger ? 'danger-solid' : 'primary'}" data-maction="ok">${esc(ok)}</button></div>`,
      { ok: () => done(true), cancel: () => done(false) },
    );
  });
}

/** 文字輸入視窗：回傳 Promise<string | null> */
function askText(title, value = '', { ok = '儲存', placeholder = '', maxlength = 30 } = {}) {
  return new Promise((resolve) => {
    showModal(
      `<h3 class="modal-title">${esc(title)}</h3>
      <input type="text" maxlength="${maxlength}" value="${esc(value)}" placeholder="${esc(placeholder)}" data-mtext>
      <div class="modal-btns"><button class="btn" data-maction="cancel">取消</button><button class="btn primary" data-maction="ok">${esc(ok)}</button></div>`,
      {
        ok: () => {
          const v = modalRoot.querySelector('[data-mtext]').value.trim();
          closeModal();
          resolve(v || null);
        },
        cancel: () => {
          closeModal();
          resolve(null);
        },
      },
    );
    const inp = modalRoot.querySelector('[data-mtext]');
    inp.focus();
    inp.select();
  });
}

function download(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.replace(/[\\/:*?"<>|]/g, '_');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- 玩家名字 / 照片（優先使用名冊上的最新資料） ----------
const playerOf = (t, id) => t.players.find((p) => p.id === id);
function pinfo(t, id) {
  const p = playerOf(t, id);
  if (!p) return null;
  const r = p.rosterId ? S.getPlayer(p.rosterId) : null;
  return { name: r?.name ?? p.name, avatar: r ? r.avatar : p.avatar, rosterId: r ? r.id : null };
}
const nameOf = (t, id) => {
  if (id === BYE) return '輪空';
  if (id === undefined || id === null) return '待定';
  return pinfo(t, id)?.name ?? '?';
};

const AV_COLORS = ['#ff7a1a', '#3d8bff', '#2fc28a', '#ff3d77', '#a46bff', '#ffb020', '#20b8d0', '#e85d3a'];
/** 沒有照片時頭像的底色（依名字固定） */
function avColor(name) {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}
function avatarHtml(name, src, cls = '', fallbackText) {
  if (src) return `<span class="av ${cls}"><img src="${esc(src)}" alt=""></span>`;
  const text = fallbackText ?? (String(name || '?').trim()[0] || '?');
  return `<span class="av ${cls}" style="background:${avColor(name || fallbackText)}">${esc(text)}</span>`;
}
function playerAvatar(t, id, cls = '') {
  const p = id && id !== BYE ? pinfo(t, id) : null;
  if (!p) return avatarHtml('', null, `${cls} av-empty`, id === BYE ? '–' : '?');
  return avatarHtml(p.name, p.avatar, cls);
}
/** 名冊玩家的頭像（用名冊 id） */
function playerAvatarById(rid, cls = '') {
  const p = S.getPlayer(rid);
  return p ? avatarHtml(p.name, p.avatar, cls) : avatarHtml('', null, `${cls} av-empty`, '?');
}
const rosterAvatar = (p, cls = '') => avatarHtml(p.name, p.avatar, cls);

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

function avatarPicker(name, src, dataAttr, fallbackText, size = 'av-md') {
  return `<span class="av-pick">
    <label class="av-label" aria-label="上傳或拍攝大頭照">
      ${avatarHtml(name, src, size, fallbackText)}
      <span class="av-cam" aria-hidden="true">📷</span>
      <input type="file" accept="image/*" hidden ${dataAttr}>
    </label>
    ${src ? `<button type="button" class="av-del" aria-label="移除照片" data-action="removeAvatar" ${dataAttr}>×</button>` : ''}
  </span>`;
}

// ---------- 陀螺圖片 ----------
/**
 * 陀螺圓形圖，優先順序：自己拍的照片 → 圖鑑網站的圖片 → 類型顏色圖示
 * （圖鑑網站的圖片載入失敗時，例如離線，會自動換成類型顏色圖示）
 */
function beyImg(entry, cls = '', photoOverride = null) {
  const photo = photoOverride || entry?.photo;
  if (photo) return `<span class="bey-img ${cls}"><img src="${esc(photo)}" alt=""></span>`;
  const type = entry?.type || '';
  const label = C.TYPES[type]?.short || '?';
  const [src, fallback] = C.remoteImages(entry);
  if (src) {
    return `<span class="bey-img bey-remote type-${type || 'none'} ${cls}" data-label="${label}"><img src="${esc(src)}" data-fallback="${esc(fallback)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="beyImgError(this)"></span>`;
  }
  return `<span class="bey-img bey-noimg type-${type || 'none'} ${cls}"><span>${label}</span></span>`;
}
window.beyImgError = (img) => {
  const fb = img.dataset.fallback;
  if (fb) {
    img.dataset.fallback = '';
    img.src = fb;
    return;
  }
  const box = img.parentElement;
  box.classList.remove('bey-remote');
  box.classList.add('bey-noimg');
  box.innerHTML = `<span>${box.dataset.label || '?'}</span>`;
};
function typeTag(entry) {
  if (!entry?.type) return '';
  return `<span class="type-tag type-${entry.type}">${C.TYPES[entry.type].name}</span>${entry.spin === 'left' ? '<span class="type-tag spin-left">左旋</span>' : ''}`;
}

// ---------- 生涯戰績（快取） ----------
let careerCache = null;
function careers() {
  if (!careerCache) careerCache = computeCareers(S.listTournaments());
  return careerCache;
}
const careerOf = (rid) => careers().get(rid) || emptyCareer();

/** 從名冊刪除玩家（會先確認）；回傳是否已刪除 */
async function deletePlayerFlow(p) {
  const c = careerOf(p.id);
  const msg = c.entered
    ? `確定要從名冊刪除「${p.name}」？\n他參加過的 ${c.entered} 場比賽會保留名字，但照片和生涯戰績會移除。`
    : `確定要從名冊刪除「${p.name}」？`;
  if (!(await askConfirm(msg, { ok: '刪除', danger: true }))) return false;
  S.deletePlayer(p.id);
  careerCache = null;
  if (draft) draft.selected = draft.selected.filter((x) => x !== p.id);
  toast(`已刪除「${p.name}」`);
  return true;
}

/**
 * 通用的玩家編輯對話框
 * save(name, avatar)：儲存，失敗時丟出錯誤（會顯示在視窗內）
 * remove()：刪除（回傳 Promise<boolean>），沒給就不顯示刪除按鈕
 * 回傳 'saved' | 'deleted' | null
 */
function playerDialog({ title, name: initName, avatar: initAvatar, note = '', deleteLabel = '刪除', save, remove }) {
  return new Promise((resolve) => {
    let avatar = initAvatar || null;
    const curName = () => modalRoot.querySelector('[data-mname]')?.value ?? initName;
    const finish = (v) => {
      closeModal();
      resolve(v);
    };
    const render = (name) => {
      showModal(
        `<h3 class="modal-title">${esc(title)}</h3>
        ${note ? `<p class="muted small modal-note">${note}</p>` : ''}
        <div class="modal-profile">${avatarPicker(name, avatar, 'data-mavatar', undefined, 'av-xl')}</div>
        <input type="text" maxlength="20" value="${esc(name)}" placeholder="名字" data-mname>
        <p class="error small" data-merr hidden></p>
        <div class="modal-btns"><button class="btn" data-maction="cancel">取消</button><button class="btn primary" data-maction="ok">儲存</button></div>
        ${remove ? `<button class="btn block danger modal-del" data-maction="del">${esc(deleteLabel)}</button>` : ''}`,
        handlers,
      );
    };
    const handlers = {
      '@change': async (el) => {
        if (!el.matches('[data-mavatar]') || !el.files?.[0]) return;
        const name = curName();
        try {
          avatar = await imageToAvatar(el.files[0]);
        } catch (err) {
          toast(err.message);
        }
        render(name);
      },
      removeAvatar: () => {
        const name = curName();
        avatar = null;
        render(name);
      },
      ok: () => {
        try {
          save(curName().trim(), avatar);
          finish('saved');
        } catch (err) {
          const e = modalRoot.querySelector('[data-merr]');
          e.textContent = err.message;
          e.hidden = false;
        }
      },
      cancel: () => finish(null),
      del: async () => {
        closeModal();
        resolve((await remove()) ? 'deleted' : null);
      },
    };
    render(initName);
  });
}

/** 編輯名冊玩家（改名字、換照片、從名冊刪除） */
function editPlayerDialog(p) {
  return playerDialog({
    title: '編輯玩家',
    name: p.name,
    avatar: p.avatar,
    deleteLabel: '從名冊刪除',
    save: (name, avatar) => {
      const next = { ...p, name };
      if (avatar) next.avatar = avatar;
      else delete next.avatar;
      S.savePlayer(next);
      careerCache = null;
    },
    remove: S.isAdmin() ? () => deletePlayerFlow(p) : null,
  });
}

// ---------- 畫面掛載 / 事件 ----------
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
app.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset?.enter) {
    e.preventDefault();
    handlers[e.target.dataset.enter]?.(e.target, e);
  }
});

// ---------- 戰隊（玩家名冊＋社團成員合併成一個入口） ----------
const inClubNow = () => {
  const st = S.status();
  return st.mode === 'cloud' && !!st.me;
};
/** 入口名稱：加入社團時顯示戰隊名稱，否則是「玩家名冊」 */
const teamName = () => (inClubNow() ? S.status().club?.name || '我的戰隊' : '玩家名冊');
/** 戰隊頁上方的分頁：玩家名冊｜成員與邀請（沒加入社團時不顯示） */
function teamTabs(active) {
  if (!inClubNow()) return '';
  return `<nav class="tabs">
    <a href="#/players" class="${active === 'players' ? 'on' : ''}">玩家名冊</a>
    <a href="#/club" class="${active === 'club' ? 'on' : ''}">成員與邀請</a>
  </nav>`;
}

// ---------- 左側選單 ----------
const drawer = document.createElement('div');
drawer.className = 'drawer';
drawer.hidden = true;
document.body.appendChild(drawer);

function drawerHtml() {
  const st = S.status();
  const inClub = st.mode === 'cloud' && st.me;
  const here = '#' + (location.hash.replace(/^#/, '').split('?')[0] || '/');
  const item = (href, icon, label) =>
    `<a class="dr-item ${here === href || (href !== '#/' && here.startsWith(href + '/')) ? 'on' : ''}" href="${href}"><span class="dr-ic">${icon}</span>${label}</a>`;
  let acct = '';
  if (st.configured) {
    acct =
      st.mode === 'cloud'
        ? `<a class="dr-acct" href="#/settings">
            ${st.user?.photo ? `<span class="av av-sm"><img src="${esc(st.user.photo)}" alt="" referrerpolicy="no-referrer"></span>` : avatarHtml(st.user?.name || '?', null, 'av-sm')}
            <span class="dr-acct-main"><b>${esc(st.user?.name || '')}</b>
              <small class="${st.offline ? 'off' : 'on'}">● ${st.offline ? '離線中，連線後自動同步' : '已同步到雲端'}</small></span></a>`
        : `<a class="btn primary block" href="#/settings">☁ 登入 Google 帳號</a>
           <p class="muted tiny">目前是本機模式，資料只存在這台裝置。</p>`;
  }
  return `<div class="dr-backdrop" data-drclose></div>
    <nav class="dr-panel" aria-label="選單">
      <div class="dr-head"><span class="logo" aria-hidden="true"></span><b>陀螺賽事計分</b>
        <button class="dr-x" data-drclose aria-label="關閉選單">✕</button></div>
      ${acct}
      <div class="dr-list">
        ${item('#/', '🏆', '我的比賽')}
        ${S.isAdmin() ? item('#/new', '＋', '建立新比賽') : ''}
        ${S.myPlayerId() ? item('#/me', '🙋', '我的資料與陀螺盒') : ''}
        ${item('#/players', inClub ? TEAM_CLOUD : '👥', esc(teamName())).replace('dr-item ', `dr-item ${here.startsWith('#/club') ? 'on ' : ''}`)}
        ${item('#/beys', '🌀', '陀螺圖鑑')}
        ${item('#/settings', '☁', '同步與備份')}
      </div>
    </nav>`;
}
function openDrawer() {
  drawer.innerHTML = drawerHtml();
  drawer.hidden = false;
  requestAnimationFrame(() => drawer.classList.add('open'));
}
function closeDrawer() {
  if (drawer.hidden) return;
  drawer.classList.remove('open');
  setTimeout(() => (drawer.hidden = true), 200);
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-menu]')) return openDrawer();
  if (e.target.closest('[data-drclose]') || (drawer.contains(e.target) && e.target.closest('a'))) closeDrawer();
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeDrawer());
window.addEventListener('hashchange', closeDrawer);

function topbar(title, { back, sub, right = '' } = {}) {
  // 左邊：選單、返回、標題；右邊不放東西（帳號與同步狀態在選單裡）
  return `<header class="topbar">
    <button class="menu-btn" data-menu aria-label="選單">☰</button>
    ${back ? `<a class="back" href="#${back}" aria-label="返回">‹</a>` : ''}
    <div class="tb-title"><h1>${esc(title)}</h1>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    ${right}
  </header>`;
}

// ---------- 路由 ----------
let lastPath = null;
let currentPath = '/';
function route() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const [path, query] = hash.split('?');
  if (path !== lastPath) window.scrollTo(0, 0);
  lastPath = path;
  currentPath = path;
  const parts = path.split('/').filter(Boolean);
  document.body.classList.toggle('is-live', parts[0] === 't' && parts[2] === 'live');
  try {
    // 邀請連結：#/join/{邀請碼}，先記下來，登入後加入社團
    if (parts[0] === 'join' && parts[1]) {
      try {
        sessionStorage.setItem('pendingInvite', parts[1]);
      } catch {
        /* 忽略 */
      }
      history.replaceState(null, '', '#/');
      return route();
    }
    // 登入 / 載入中
    const st = S.status();
    const pendingInvite = (() => {
      try {
        return sessionStorage.getItem('pendingInvite');
      } catch {
        return null;
      }
    })();
    if (st.configured && !st.authReady && !st.localChosen) return renderLoading('正在確認登入狀態…');
    if (st.configured && !st.user && (!st.localChosen || pendingInvite)) return renderLogin(pendingInvite);
    if (!st.ready) return renderLoading('正在載入社團資料…');
    if (st.mode === 'cloud' && st.needsClub) return renderClubSetup(pendingInvite);
    if (parts[0] === 'cam' && parts[1]) return renderCamPhone(parts[1]);
    // 新成員：先連結自己的玩家資料
    if (st.mode === 'cloud' && !S.isAdmin() && !S.myPlayerId() && parts[0] !== 'settings') return renderOnboard();

    if (parts[0] === 'me') return S.myPlayerId() ? renderPlayer(S.myPlayerId()) : renderRoster();
    if (parts[0] === 'new') return S.isAdmin() ? renderCreate(new URLSearchParams(query || '')) : renderHome();
    if (parts[0] === 'players') return parts[1] ? renderPlayer(parts[1]) : renderRoster();
    if (parts[0] === 'beys') return renderBeys();
    if (parts[0] === 'settings') return renderSettings('sync');
    if (parts[0] === 'club') return renderSettings('club');
    if (parts[0] === 't' && parts[1]) {
      const t = S.getTournament(parts[1]);
      if (!t) return renderMissing();
      if (parts[2] === 'm' && parts[3]) return renderMatch(t, parts[3]);
      if (parts[2] === 'live') return renderLive(t, new URLSearchParams(query || ''));
      if (parts[2] === 'decks') return renderDecks(t);
      return renderTournament(t, parts[2] || 'matches');
    }
    renderHome();
  } catch (err) {
    console.error(err);
    mount(`${topbar('發生錯誤', { back: '/' })}<main class="page"><p class="muted">${esc(err.message)}</p></main>`);
  }
}
window.addEventListener('hashchange', route);
// 讀回上次選的錄影存檔資料夾
CAM.restoreFolder().catch(() => {});

function renderLoading(text) {
  mount(`<main class="page center-screen"><div class="spinner" aria-hidden="true"></div><p class="muted">${esc(text)}</p></main>`);
}

function renderMissing() {
  mount(`${topbar('找不到比賽', { back: '/' })}<main class="page"><div class="empty">這場比賽不存在，可能已被刪除，或還在同步中。</div></main>`);
}

// ---------- 手機的 App 內建瀏覽器（LINE、Facebook、IG…） ----------
// Google 不允許在這些內建瀏覽器登入（會出現 disallowed_useragent 錯誤），要改用 Safari / Chrome 開
const UA = navigator.userAgent || '';
const IN_APP = /\bLine\/|FBAN|FBAV|FB_IAB|Instagram|Messenger|MicroMessenger|Threads/i.test(UA);
// LINE 可以用網址參數直接跳到外部瀏覽器
if (/\bLine\//i.test(UA) && !/[?&]openExternalBrowser=1/.test(location.search)) {
  const u = new URL(location.href);
  u.searchParams.set('openExternalBrowser', '1');
  location.replace(u.toString());
}
function inAppNotice() {
  if (!IN_APP) return '';
  return `<div class="notice inapp-box">⚠️ 你現在是在 App 內建的瀏覽器裡（例如 LINE、Facebook、IG），<b>Google 不允許在這裡登入</b>。
    <br>請點右上角「⋯」選<b>「用瀏覽器開啟」</b>（Safari / Chrome），或複製連結貼到瀏覽器。
    <button class="btn small block" data-action="copyHere" style="margin-top:8px">複製這個網址</button></div>`;
}
async function copyHere() {
  try {
    await navigator.clipboard.writeText(location.href);
    toast('已複製網址，貼到 Safari 或 Chrome 開啟');
  } catch {
    askText('複製這個網址，貼到 Safari 或 Chrome 開啟', location.href);
  }
}

function renderLogin(invite) {
  const st = S.status();
  mount(
    `<main class="page center-screen login">
      <span class="logo big" aria-hidden="true"></span>
      <h1>陀螺賽事計分</h1>
      ${
        invite
          ? '<p class="invite-note">🎉 你收到了社團邀請！<br>用 Google 帳號登入後就能加入。</p>'
          : '<p class="muted">登入後，比賽與玩家名冊會存在雲端，<br>手機和電腦可以即時同步。</p>'
      }
      ${st.error ? `<p class="error">${esc(st.error)}</p>` : ''}
      ${inAppNotice()}
      <button class="btn primary block big" data-action="signin">使用 Google 帳號登入</button>
      ${
        invite
          ? ''
          : `<button class="btn ghost block" data-action="local">先使用本機模式</button>
      <p class="muted small">本機模式的資料只存在這台裝置。</p>`
      }
    </main>`,
    {
      signin: () => S.signIn(),
      copyHere: () => copyHere(),
      local: () => {
        S.chooseLocal();
        route();
      },
    },
  );
}

// ---------- 社團：加入 / 建立 ----------
function renderClubSetup(invite) {
  const st = S.status();
  const who = esc(st.user?.email || st.user?.name || '');
  mount(
    `<main class="page center-screen login">
      <span class="logo big" aria-hidden="true"></span>
      <h1>${invite ? '加入社團' : '還沒有加入社團'}</h1>
      <p class="muted small">目前登入：${who}</p>
      ${st.error ? `<p class="error">${esc(st.error)}</p>` : ''}
      ${
        invite
          ? `<p>按下面的按鈕，用這個帳號加入社團。</p>
             <button class="btn primary block big" data-action="join">加入社團</button>`
          : `<p class="muted">請向社團管理者索取<b>邀請連結</b>，打開連結就能加入。</p>
             <details class="setup-admin"><summary>我是管理者，要建立社團</summary>
               <p class="muted small">建立後你會是管理者，原本的比賽、名冊和陀螺資料會自動搬進社團。</p>
               <input type="text" maxlength="30" placeholder="社團名稱，例如：週末陀螺社" data-clubname>
               <button class="btn primary block" data-action="create">建立社團</button>
             </details>`
      }
      <button class="btn ghost block" data-action="signout">換一個帳號登入</button>
    </main>`,
    {
      join: async (el) => {
        el.disabled = true;
        el.textContent = '加入中…';
        try {
          await S.joinClub(invite);
          try {
            sessionStorage.removeItem('pendingInvite');
          } catch {
            /* 忽略 */
          }
          toast('已加入社團！', 3000);
          go('/');
        } catch (err) {
          toast(err.message, 5000);
          el.disabled = false;
          el.textContent = '加入社團';
        }
      },
      create: async (el) => {
        const name = app.querySelector('[data-clubname]').value.trim() || '陀螺社團';
        el.disabled = true;
        el.textContent = '建立中…（正在搬移資料）';
        try {
          const r = await S.createClub(name);
          toast(`社團已建立${r.moved ? `，已搬移 ${r.moved} 筆資料` : ''}`, 4000);
          go('/club');
        } catch (err) {
          toast(err.message, 6000);
          el.disabled = false;
          el.textContent = '建立社團';
        }
      },
      signout: () => S.signOut(),
    },
  );
}

/** 新成員：連結名冊上的自己，或建立新的玩家資料 */
function renderOnboard() {
  const st = S.status();
  const unclaimed = S.listPlayers().filter((p) => !p.ownerUid);
  const cards = unclaimed
    .map((p) => `<button type="button" class="pick" data-action="claim" data-id="${p.id}">${rosterAvatar(p, 'av-md')}<span class="pick-name">${esc(p.name)}</span></button>`)
    .join('');
  const ap = addPlayerHandlers(renderOnboard, null, 'ob');
  mount(
    `${topbar(`歡迎加入${st.club?.name ? `「${st.club.name}」` : '社團'}`, { sub: '先設定你的玩家資料' })}
    <main class="page">
      ${
        unclaimed.length
          ? `<section class="card"><label class="label">你是名冊上的哪一位？</label>
          <p class="muted small">點選你自己，你過去的比賽戰績都會保留。</p>
          <div class="pick-grid">${cards}</div></section>`
          : ''
      }
      <section class="card"><label class="label">${unclaimed.length ? '都不是？建立新的玩家資料' : '建立你的玩家資料'}</label>
        <div class="add-row">
          ${avatarPicker(newPlayerDraft.name, newPlayerDraft.avatar, 'data-ob-avatar', '+')}
          <input type="text" maxlength="20" placeholder="你的名字" value="${esc(newPlayerDraft.name || st.user?.name || '')}" data-ob-name data-enter="createMe">
          <button type="button" class="btn primary small" data-action="createMe">建立</button>
        </div>
      </section>
      <p class="muted small center">之後可以在「我的資料」修改名字、照片和陀螺盒。</p>
    </main>`,
    {
      '@input': (el) => ap.input(el),
      '@change': (el) => ap.change(el),
      removeAvatar: (el) => ap.removeAvatar(el),
      claim: async (el) => {
        const p = S.getPlayer(el.dataset.id);
        if (!(await askConfirm(`確定你就是「${p.name}」嗎？`, { ok: '是我' }))) return;
        try {
          await S.claimPlayer(p.id);
          toast(`你好，${p.name}！`);
          go('/me');
        } catch (err) {
          toast(err.message, 5000);
        }
      },
      createMe: async () => {
        const name = (app.querySelector('[data-ob-name]')?.value || '').trim();
        if (!name) return toast('請輸入名字');
        try {
          await S.createMyPlayer({ name, avatar: newPlayerDraft.avatar });
          newPlayerDraft = { name: '', avatar: null, temp: false };
          toast(`你好，${name}！`);
          go('/me');
        } catch (err) {
          toast(err.message, 5000);
        }
      },
    },
  );
}

// ---------- 首頁 ----------
function tournamentStatus(t) {
  const st = T.getState(t);
  if (st.finished) return { done: true, text: '已結束', top3: topThreeLine(t, st) };
  if (t.format === 'swiss') return { done: false, text: `第 ${t.swissRound} / ${t.settings.swissRounds} 輪` };
  return { done: false, text: `已完成 ${st.doneCount} 場` };
}

function renderHome() {
  const st = S.status();
  const list = S.listTournaments();
  const cards = list
    .map((t) => {
      const s = tournamentStatus(t);
      const avs = t.players
        .slice(0, 6)
        .map((p) => playerAvatar(t, p.id, 'av-xs'))
        .join('');
      return `<a class="card t-card" href="#/t/${t.id}">
        <div class="t-card-main">
          <div class="t-name">${esc(t.name)}</div>
          <div class="muted small">${T.FORMATS[t.format].name}・${t.players.length} 人・${fmtDate(t.createdAt)}</div>
          ${s.top3 ? `<div class="top3-line">${s.top3}</div>` : `<div class="av-stack">${avs}${t.players.length > 6 ? `<span class="muted small">+${t.players.length - 6}</span>` : ''}</div>`}
        </div>
        <span class="chip ${s.done ? 'chip-done' : 'chip-live'}">${esc(s.text)}</span>
      </a>`;
    })
    .join('');
  const note =
    st.mode === 'cloud'
      ? `${esc(st.club?.name || '社團')}・${S.isAdmin() ? '管理者' : '成員'}・${esc(st.user.email || st.user.name || '')}`
      : st.configured
        ? '目前是本機模式，資料只存在這台裝置。到「同步與備份」可以登入雲端。'
        : '資料儲存在這台裝置的瀏覽器中，換裝置前請先匯出備份。';
  // 首頁方塊數量（電腦上 4 個以下排一列，5～6 個排 3 欄）
  // 首頁：上面兩個大區塊（建立比賽、我的陀螺盒），下面三個小方塊
  const big = [
    S.isAdmin() ? '<a class="tile primary big" href="#/new?fresh"><span class="tile-ic">＋</span>建立比賽</a>' : '',
    S.myPlayerId() ? `<a class="tile big" href="#/me"><span class="tile-ic">${playerAvatarById(S.myPlayerId(), 'av-lg')}</span>我的陀螺盒</a>` : '',
  ].filter(Boolean);
  mount(
    `${topbar('陀螺賽事計分')}
    <main class="page">
      ${big.length ? `<div class="home-big" style="--cols:${big.length}">${big.join('')}</div>` : ''}
      <div class="home-small">
        <a class="tile" href="#/players"><span class="tile-ic">${inClubNow() ? TEAM_CLOUD : '👥'}</span>${esc(teamName())}</a>
        <a class="tile" href="#/beys"><span class="tile-ic">🌀</span>陀螺圖鑑</a>
        <a class="tile" href="#/settings"><span class="tile-ic">☁</span>同步與備份</a>
      </div>
      <h2 class="section-title">最近的比賽</h2>
      ${cards || `<div class="empty">還沒有比賽${S.isAdmin() ? '，按上面的「建立比賽」開始第一場吧！' : '。'}</div>`}
      <p class="muted small center">${note}</p>
    </main>`,
  );
}

// ---------- 玩家名冊 ----------
let newPlayerDraft = { name: '', avatar: null, temp: false };

/** allowTemp：顯示「臨時（不存入名冊）」勾選框（建立比賽頁用） */
function addPlayerForm(prefix = 'np', { allowTemp = false } = {}) {
  const temp = allowTemp && newPlayerDraft.temp;
  return `<div class="add-row">
    ${avatarPicker(newPlayerDraft.name, newPlayerDraft.avatar, `data-${prefix}-avatar`, '+')}
    <input type="text" maxlength="20" placeholder="${temp ? '臨時玩家名字' : '新玩家名字'}" value="${esc(newPlayerDraft.name)}" data-${prefix}-name data-enter="addPlayer" enterkeyhint="done">
    <button type="button" class="btn primary small" data-action="addPlayer">新增</button>
  </div>
  ${
    allowTemp
      ? `<label class="temp-check"><input type="checkbox" ${temp ? 'checked' : ''} data-${prefix}-temp>
      <span>臨時玩家（只參加這場，不存入名冊）</span></label>`
      : ''
  }`;
}

/**
 * 新增玩家表單的共用事件
 * onAdded(player)：新增到名冊後呼叫
 * onAddTemp({ name, avatar })：勾選「臨時」時改呼叫這個（失敗時丟出錯誤）
 */
function addPlayerHandlers(rerender, onAdded, prefix = 'np', { onAddTemp } = {}) {
  return {
    input: (el) => {
      if (el.matches(`[data-${prefix}-name]`)) newPlayerDraft.name = el.value;
    },
    toggleTemp: (el) => {
      if (!el.matches(`[data-${prefix}-temp]`)) return false;
      newPlayerDraft.temp = el.checked;
      rerender();
      return true;
    },
    change: async (el) => {
      if (!el.matches(`[data-${prefix}-avatar]`) || !el.files?.[0]) return false;
      try {
        newPlayerDraft.avatar = await imageToAvatar(el.files[0]);
      } catch (err) {
        toast(err.message);
      }
      rerender();
      return true;
    },
    removeAvatar: (el) => {
      if (!el.matches(`[data-${prefix}-avatar]`)) return false;
      newPlayerDraft.avatar = null;
      rerender();
      return true;
    },
    add: () => {
      const name = (app.querySelector(`[data-${prefix}-name]`)?.value || '').trim();
      if (!name) return toast('請輸入名字');
      if (newPlayerDraft.temp && onAddTemp) {
        try {
          onAddTemp({ name, avatar: newPlayerDraft.avatar || null });
          newPlayerDraft = { name: '', avatar: null, temp: true };
          rerender();
          toast(`已加入臨時玩家「${name}」`);
          app.querySelector(`[data-${prefix}-name]`)?.focus();
        } catch (err) {
          toast(err.message);
        }
        return;
      }
      try {
        const p = S.savePlayer({ id: uid(), name, avatar: newPlayerDraft.avatar || undefined });
        newPlayerDraft = { name: '', avatar: null, temp: false };
        careerCache = null;
        onAdded?.(p);
        rerender();
        toast(`已新增「${p.name}」`);
        app.querySelector(`[data-${prefix}-name]`)?.focus();
      } catch (err) {
        toast(err.message);
      }
    },
  };
}

/** 首頁戰隊方塊的圖示：紅色雲朵（白框、內有漩渦線） */
const TEAM_CLOUD = `<svg class="team-cloud" viewBox="0 0 66 42" aria-hidden="true">
  <defs><linearGradient id="tcGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a5a"/><stop offset="0.5" stop-color="#d0141e"/><stop offset="1" stop-color="#860711"/></linearGradient></defs>
  <path d="M11 36C3 36 2 25 10 23C8 13 20 8 27 14C30 4 46 3 48 13C56 10 64 17 60 25C66 29 62 38 53 37C46 39 40 38 36 36C30 39 18 39 11 36Z" fill="url(#tcGrad)" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/>
  <g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">
    <path d="M10 31C7 30 7 26 10 25.5C13 25 14.5 28 12.5 29.5"/>
    <path d="M27 17C31 11 41 10 44 16C46 21 40 23 38.5 20"/>
    <path d="M53 33C58 33 60 28 56.5 26C54 25 52 27.5 54 29"/>
  </g>
  <path d="M16 18C19 14 24 13 27 15" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="0.35"/>
</svg>`;

function renderRoster() {
  const players = S.listPlayers();
  const rows = players
    .map((p) => {
      const c = careerOf(p.id);
      const mine = S.myPlayerId() === p.id;
      const linked = S.status().mode === 'cloud' && p.ownerUid;
      return `<a class="card p-row ${mine ? 'is-me' : ''}" href="#/players/${p.id}">
        ${rosterAvatar(p, 'av-md')}
        <div class="p-main"><div class="p-name">${esc(p.name)}${mine ? ' <span class="tag-me">我</span>' : ''}${linked && !mine ? ' <span class="tag-member" title="已連結社團成員帳號">成員</span>' : ''}</div>
          <div class="muted small">${c.entered ? `${c.entered} 場比賽・${c.wins} 勝 ${c.losses} 敗` : '還沒有比賽紀錄'}</div></div>
        ${c.titles ? `<span class="chip chip-done">🏆 × ${c.titles}</span>` : ''}
        ${S.canEditPlayer(p) ? `<button type="button" class="row-edit" data-action="edit" data-id="${p.id}" aria-label="編輯 ${esc(p.name)}">✎</button>` : ''}
      </a>`;
    })
    .join('');
  const ap = addPlayerHandlers(renderRoster);
  mount(
    `${topbar(teamName(), { back: '/', sub: `${players.length} 位玩家` })}${teamTabs('players')}
    <main class="page">
      ${
        S.isAdmin()
          ? `<section class="card"><label class="label">新增玩家</label>${addPlayerForm()}
        <p class="muted small">點頭像可以拍照或選照片。有帳號的成員可以用邀請連結加入，自己管理資料。</p></section>`
          : ''
      }
      ${rows || '<div class="empty">名冊還是空的，先新增幾位玩家吧！</div>'}
    </main>`,
    {
      '@input': (el) => ap.input(el),
      '@change': (el) => ap.change(el),
      removeAvatar: (el) => ap.removeAvatar(el),
      addPlayer: () => ap.add(),
      edit: async (el) => {
        const p = S.getPlayer(el.dataset.id);
        if (p && (await editPlayerDialog(p))) renderRoster();
      },
    },
  );
}

function renderPlayer(id) {
  const p = S.getPlayer(id);
  if (!p) {
    mount(`${topbar('找不到玩家', { back: '/players' })}<main class="page"><div class="empty">這位玩家不存在或已被刪除。</div></main>`);
    return;
  }
  const c = careerOf(id);
  const played = c.wins + c.losses;
  const rate = played ? Math.round((c.wins / played) * 100) : null;
  const stat = (label, value, sub = '') => `<div class="stat"><div class="stat-v">${value}</div><div class="stat-l">${label}</div>${sub ? `<div class="muted small">${sub}</div>` : ''}</div>`;
  const finRows = FINISH_ORDER.map((k) => {
    const mine = c.finishes[k];
    const theirs = c.conceded[k];
    const max = Math.max(1, ...FINISH_ORDER.map((x) => Math.max(c.finishes[x], c.conceded[x])));
    return `<div class="fin-row"><span class="fin fin-${k}">${FINISHES[k].name}</span>
      <div class="fin-bars"><div class="bar mine" style="width:${(mine / max) * 100}%"></div><div class="bar theirs" style="width:${(theirs / max) * 100}%"></div></div>
      <span class="fin-num"><b>${mine}</b> / <span class="muted">${theirs}</span></span></div>`;
  }).join('');
  const history = c.history
    .map(
      (h) => `<a class="card h-row" href="#/t/${h.tournamentId}">
      ${h.place ? rankBadge(h.place) : '<span class="rank">–</span>'}
      <div class="p-main"><div class="p-name">${esc(h.name)}</div><div class="muted small">${fmtDate(h.createdAt)}・${esc(h.format)}・${h.players} 人</div></div>
      <span class="muted small">${h.finished ? '' : '進行中・'}${h.wins} 勝 ${h.losses} 敗</span></a>`,
    )
    .join('');

  const editable = S.canEditPlayer(p);
  const isMe = S.myPlayerId() === p.id;
  const box = S.getBox(p.id) || { id: p.id, beys: [], public: true };
  const boxVisible = S.canSeeBox(p.id);
  const boxBeys = box.beys || [];
  const member = S.status().mode === 'cloud' ? S.memberOfPlayer(p.id) : null;

  mount(
    `${topbar(p.name, { back: '/players', sub: isMe ? '我的資料' : '玩家資料' })}
    <main class="page">
      <section class="card profile">
        ${editable ? avatarPicker(p.name, p.avatar, 'data-pavatar', undefined, 'av-xxl') : rosterAvatar(p, 'av-xxl')}
        ${
          editable
            ? `<div class="profile-name">
          <input type="text" maxlength="20" value="${esc(p.name)}" data-pname data-enter="rename">
          <button class="btn small" data-action="rename">儲存名字</button>
        </div>
        <div class="profile-name">
          <input type="text" maxlength="24" value="${esc(p.slogan || '')}" placeholder="個人口號，例如：全力出擊！" data-pslogan data-enter="saveSlogan">
          <button class="btn small" data-action="saveSlogan">儲存口號</button>
        </div>`
            : `<div class="profile-show"><b>${esc(p.name)}</b>${p.slogan ? `<div class="slogan">「${esc(p.slogan)}」</div>` : ''}</div>`
        }
        ${member ? `<div class="muted small">${member.role === 'admin' ? '社團管理者' : '社團成員'}${isMe ? '（這是你）' : ''}</div>` : ''}
      </section>
      ${
        isMe
          ? introShowSection(p) + bgmSection(p) + introStyleSection(p)
          : introShowSection(p, editable) + (editable && introEditOpen.has(p.id) ? bgmSection(p) + introStyleSection(p) : '')
      }
      <h2 class="section-title">${isMe ? '我的陀螺盒' : '陀螺盒'} ${boxVisible ? `<span class="muted small">（${boxBeys.length} 顆）</span>` : ''}</h2>
      ${
        boxVisible
          ? `<section class="card">
        ${
          editable
            ? `<label class="switch-row box-public"><span>公開給社團成員看<br><span class="muted small">${box.public !== false ? '其他成員看得到你的陀螺盒' : '只有你和管理者看得到'}</span></span>
          <input type="checkbox" class="switch" ${box.public !== false ? 'checked' : ''} data-boxpublic></label>`
            : ''
        }
        <div class="my-beys">
        ${boxBeys
          .map((own, i) => {
            const e = C.getBeyEntry(own.ref);
            return `<button type="button" class="bey-chip" ${editable ? `data-action="ownBey" data-i="${i}"` : ''}>${beyImg(e, 'bey-md', own.photo)}<span class="bey-chip-name">${esc(e ? e.name : '已刪除')}</span>${e?.code ? `<span class="muted tiny">${esc(e.code)}</span>` : ''}</button>`;
          })
          .join('')}
        ${editable ? '<button type="button" class="bey-chip add" data-action="addBey"><span class="bey-img bey-md bey-add">＋</span><span class="bey-chip-name">新增陀螺</span></button>' : ''}
        ${!editable && !boxBeys.length ? '<div class="empty small">還沒有登記陀螺</div>' : ''}
      </div></section>`
          : '<section class="card"><div class="empty small">🔒 這位玩家的陀螺盒沒有公開</div></section>'
      }
      <h2 class="section-title">生涯戰績</h2>
      <div class="stat-grid">
        ${stat('參加比賽', c.entered)}
        ${stat('冠軍', c.titles)}
        ${stat('前三名', c.podiums)}
        ${stat('最佳名次', c.bestPlace ? `第 ${c.bestPlace} 名` : '–')}
        ${stat('對戰勝敗', `${c.wins}-${c.losses}`, rate === null ? '' : `勝率 ${rate}%`)}
        ${stat('得分 / 失分', `${c.pf} / ${c.pa}`)}
      </div>
      <h2 class="section-title">終結方式 <span class="muted small">（打出 / 被打，只計逐局記分的比賽）</span></h2>
      <section class="card">${finRows}</section>
      <h2 class="section-title">參賽紀錄</h2>
      ${history || '<div class="empty">還沒有比賽紀錄</div>'}
      ${S.isAdmin() ? '<div class="stack"><button class="btn block danger" data-action="delete">從名冊刪除</button></div>' : ''}
    </main>`,
    {
      '@change': async (el) => {
        if (el.matches('[data-bgmfile]') && el.files?.[0]) {
          const file = el.files[0];
          const slot = Number(el.dataset.slot) || 1;
          el.value = '';
          try {
            const clip = await bgmTrimDialog(file);
            if (!clip) return;
            await S.saveBgm(S.bgmSlotId(p.id, slot), clip, p.id);
            S.savePlayer({ ...p, bgm: { kind: 'custom', slot } });
            toast(`出場音樂已存到第 ${slot} 格，並設為目前使用`);
          } catch (err) {
            closeModal();
            toast(`音樂處理失敗：${err?.message || err}`, 6000);
          }
          route();
          return;
        }
        if (el.matches('[data-boxpublic]')) {
          S.saveBox({ ...box, public: el.checked });
          toast(el.checked ? '陀螺盒已公開' : '陀螺盒已設為不公開');
          route();
          return;
        }
        if (!editable || !el.matches('[data-pavatar]') || !el.files?.[0]) return;
        try {
          S.savePlayer({ ...p, avatar: await imageToAvatar(el.files[0]) });
        } catch (err) {
          toast(err.message);
        }
        route();
      },
      removeAvatar: () => {
        const { avatar, ...rest } = p;
        S.savePlayer(rest);
        route();
      },
      rename: () => {
        const name = app.querySelector('[data-pname]').value.trim();
        if (!name || name === p.name) return;
        try {
          S.savePlayer({ ...p, name });
          toast('名字已更新');
          app.querySelector('[data-pname]').blur();
          route();
        } catch (err) {
          toast(err.message);
        }
      },
      introPick: (el) => {
        S.savePlayer({ ...p, introStyle: el.dataset.id });
        toast(`出場動畫：${introStyleName(el.dataset.id)}`);
        route();
      },
      introPreview: (el) => previewIntro(p, el.dataset.id),
      introEdit: () => {
        if (introEditOpen.has(p.id)) introEditOpen.delete(p.id);
        else introEditOpen.add(p.id);
        route();
      },
      bgmPick: (el) => {
        BGM.stopPreview();
        S.savePlayer({ ...p, bgm: { kind: 'preset', id: el.dataset.id } });
        toast(`出場 BGM：${BGM.presetName(el.dataset.id)}`);
        route();
      },
      bgmUseCustom: (el) => {
        const slot = Number(el.dataset.slot) || 1;
        S.savePlayer({ ...p, bgm: { kind: 'custom', slot } });
        toast(`出場 BGM：自訂第 ${slot} 首`);
        route();
      },
      bgmPreview: (el) => {
        BGM.preview({ kind: 'preset', id: el.dataset.id }, 8);
        toast('試聽 8 秒…');
      },
      bgmPreviewCustom: async (el) => {
        const clip = await S.loadBgm(S.bgmSlotId(p.id, Number(el.dataset.slot) || 1));
        if (!clip?.url) return toast('還沒有上傳自訂音樂');
        BGM.preview({ kind: 'custom', url: clip.url }, 10);
        toast('試聽 10 秒…');
      },
      bgmStop: () => BGM.stopPreview(),
      bgmDelete: async (el) => {
        const slot = Number(el.dataset.slot) || 1;
        if (!(await askConfirm(`刪除第 ${slot} 首自訂音樂？`, { ok: '刪除', danger: true }))) return;
        S.deleteBgm(S.bgmSlotId(p.id, slot));
        if (p.bgm?.kind === 'custom' && (p.bgm.slot || 1) === slot) S.savePlayer({ ...p, bgm: null });
        route();
      },
      saveSlogan: () => {
        const slogan = app.querySelector('[data-pslogan]').value.trim();
        S.savePlayer({ ...p, slogan });
        toast(slogan ? '口號已更新' : '已清除口號');
        app.querySelector('[data-pslogan]').blur();
        route();
      },
      delete: async () => {
        if (await deletePlayerFlow(p)) go('/players');
      },
      addBey: async () => {
        const cur = boxBeys.map((b) => b.ref);
        const next = await beyPicker(`${p.name} 的陀螺盒`, cur);
        if (!next) return;
        const old = new Map(boxBeys.map((b) => [b.ref, b]));
        S.saveBox({ ...box, beys: next.map((ref) => old.get(ref) || { ref }) });
        route();
      },
      ownBey: async (el) => {
        const i = Number(el.dataset.i);
        const own = boxBeys[i];
        const res = await ownedBeyDialog(C.getBeyEntry(own.ref), own);
        if (!res) return;
        const beys = [...boxBeys];
        if (res.action === 'remove') beys.splice(i, 1);
        else {
          const nb = { ref: own.ref };
          if (res.photo) nb.photo = res.photo;
          beys[i] = nb;
        }
        S.saveBox({ ...box, beys });
        route();
      },
    },
  );
}

// ---------- 陀螺圖鑑 ----------
const beyFilter = { q: '', series: 'all' };
const SERIES_TABS = [
  ['all', '全部'],
  ['BX', 'BX'],
  ['UX', 'UX'],
  ['CX', 'CX'],
  ['other', '其他'],
  ['custom', '自訂'],
];

function beyPhotoPicker(entry, photo, removable = !!photo) {
  return `<span class="av-pick">
    <label class="av-label" aria-label="拍照或上傳陀螺照片">
      ${beyImg(entry, 'bey-xl', photo)}
      <span class="av-cam" aria-hidden="true">📷</span>
      <input type="file" accept="image/*" hidden data-mavatar>
    </label>
    ${removable ? '<button type="button" class="av-del" aria-label="移除照片" data-maction="removeAvatar">×</button>' : ''}
  </span>`;
}

/** 圖鑑陀螺的視窗：內建陀螺可以加照片；自訂陀螺可以改名、選類型、刪除 */
function beyDialog(entry, { isNew = false } = {}) {
  return new Promise((resolve) => {
    const custom = isNew || entry.custom;
    let photo = entry?.photo || null;
    let type = entry?.type || '';
    const curName = () => modalRoot.querySelector('[data-mname]')?.value ?? entry?.name ?? '';
    const finish = (v) => {
      closeModal();
      resolve(v);
    };
    const render = (name) => {
      const view = { ...(entry || {}), type };
      showModal(
        `<h3 class="modal-title">${isNew ? '新增陀螺' : esc(entry.name)}</h3>
        ${
          custom
            ? '<p class="muted small modal-note">清單裡沒有的陀螺（例如新品），可以自己新增。</p>'
            : `<div class="bey-meta"><b>${esc(entry.code)}</b>${typeTag(entry)}</div>
               <div class="muted small center">${esc([entry.ja, entry.en].filter(Boolean).join('・'))}</div>`
        }
        <div class="modal-profile">${beyPhotoPicker(view, photo)}</div>
        <p class="muted small center">${custom ? '點圖片可以拍照或上傳照片。' : '目前顯示圖鑑網站的圖片。也可以點圖片換成自己拍的照片。'}</p>
        ${
          custom
            ? `<input type="text" maxlength="30" value="${esc(name)}" placeholder="名稱，例如 UX-99 新陀螺" data-mname>
               <div class="chips type-chips">${Object.entries(C.TYPES)
                 .map(([k, v]) => `<button type="button" class="chip-btn ${type === k ? 'on' : ''}" data-maction="setType" data-type="${k}">${v.name}</button>`)
                 .join('')}</div>`
            : ''
        }
        <p class="error small" data-merr hidden></p>
        <div class="modal-btns"><button class="btn" data-maction="cancel">取消</button><button class="btn primary" data-maction="ok">儲存</button></div>
        ${!custom ? `<a class="link-btn center" href="${esc(C.sourceLink(entry))}" target="_blank" rel="noopener">在「${C.SOURCE_NAME}」查看 ↗</a>` : ''}
        ${custom && !isNew ? '<button class="btn block danger modal-del" data-maction="del">刪除這顆陀螺</button>' : ''}`,
        handlers,
      );
    };
    const handlers = {
      '@change': async (el) => {
        if (!el.matches('[data-mavatar]') || !el.files?.[0]) return;
        const name = curName();
        try {
          photo = await imageToAvatar(el.files[0], 240);
        } catch (err) {
          toast(err.message);
        }
        render(name);
      },
      removeAvatar: () => {
        const name = curName();
        photo = null;
        render(name);
      },
      setType: (el) => {
        const name = curName();
        type = type === el.dataset.type ? '' : el.dataset.type;
        render(name);
      },
      ok: () => {
        if (custom) {
          const name = curName().trim();
          if (!name) {
            const e = modalRoot.querySelector('[data-merr]');
            e.textContent = '請輸入名稱';
            e.hidden = false;
            return;
          }
          const b = { id: isNew ? `c-${uid()}` : entry.id, name, custom: true };
          if (type) b.type = type;
          if (photo) b.photo = photo;
          S.saveBey(b);
          finish(b.id);
        } else {
          if (photo) S.saveBey({ id: entry.id, photo });
          else if (S.getBey(entry.id)) S.deleteBey(entry.id);
          finish(entry.id);
        }
      },
      cancel: () => finish(null),
      del: async () => {
        closeModal();
        if (await askConfirm(`確定要刪除「${entry.name}」？已經選了這顆陀螺的玩家會顯示「已刪除」。`, { ok: '刪除', danger: true })) {
          S.deleteBey(entry.id);
          resolve('deleted');
        } else resolve(null);
      },
    };
    render(entry?.name || '');
  });
}

function beyCards(list) {
  if (!list.length) return '<div class="empty small">找不到符合的陀螺</div>';
  return list
    .map(
      (e) => `<button type="button" class="bey-card" data-action="beyOpen" data-id="${e.id}">
      ${beyImg(e, 'bey-lg')}<span class="bey-code">${esc(e.code || (e.custom ? '自訂' : ''))}</span><span class="bey-name">${esc(e.name)}</span>
    </button>`,
    )
    .join('');
}

function renderBeys() {
  const info = C.builtinInfo();
  const refreshList = () => {
    const el = app.querySelector('[data-beylist]');
    if (!el) return;
    const list = C.searchCatalog(beyFilter.q, { series: beyFilter.series });
    el.innerHTML = beyCards(list);
    const cnt = app.querySelector('[data-beycount]');
    if (cnt) cnt.textContent = `${list.length} 顆`;
  };
  mount(
    `${topbar('陀螺圖鑑', { back: '/', sub: `內建 ${info.count} 顆，可自己加照片` })}
    <main class="page">
      <input type="search" class="bey-search" placeholder="搜尋型號或名稱，例如 UX-15、蒼龍、Dran" value="${esc(beyFilter.q)}" data-beyq>
      <div class="chips series-chips">${SERIES_TABS.map(([k, l]) => `<button type="button" class="chip-btn ${beyFilter.series === k ? 'on' : ''}" data-action="series" data-v="${k}">${l}</button>`).join('')}
        <span class="muted small bey-count" data-beycount></span></div>
      <div class="bey-grid" data-beylist></div>
      <button class="btn block add-custom" data-action="addCustom">＋ 新增清單裡沒有的陀螺</button>
    </main>`,
    {
      '@input': (el) => {
        if (!el.matches('[data-beyq]')) return;
        beyFilter.q = el.value;
        refreshList();
      },
      series: (el) => {
        beyFilter.series = el.dataset.v;
        app.querySelectorAll('.series-chips .chip-btn').forEach((b) => b.classList.toggle('on', b.dataset.v === beyFilter.series));
        refreshList();
      },
      beyOpen: async (el) => {
        const e = C.getBeyEntry(el.dataset.id);
        if (e && (await beyDialog(e))) refreshList();
      },
      addCustom: async () => {
        if (await beyDialog(null, { isNew: true })) {
          beyFilter.series = 'custom';
          renderBeys();
        }
      },
    },
  );
  refreshList();
}

/** 挑選陀螺的視窗（玩家的「我的陀螺」用）；selected：已選的 id 陣列，回傳新的陣列或 null */
function beyPicker(title, selected) {
  return new Promise((resolve) => {
    const chosen = new Set(selected);
    let q = '';
    const results = () => {
      const list = C.searchCatalog(q);
      if (!list.length) return '<div class="empty small">找不到，可以到「陀螺圖鑑」新增</div>';
      return list
        .map(
          (e) => `<button type="button" class="pick-row ${chosen.has(e.id) ? 'on' : ''}" data-maction="pick" data-id="${e.id}">
          ${beyImg(e, 'bey-sm')}<span class="pick-row-main"><b>${esc(e.name)}</b><span class="muted small">${esc(e.code)} ${e.type ? C.TYPES[e.type].name : ''}</span></span>
          <span class="pick-check">${chosen.has(e.id) ? '✓' : '＋'}</span></button>`,
        )
        .join('');
    };
    const refresh = () => {
      const el = modalRoot.querySelector('[data-pickres]');
      if (el) el.innerHTML = results();
      const c = modalRoot.querySelector('[data-pickcount]');
      if (c) c.textContent = `已選 ${chosen.size} 顆`;
    };
    showModal(
      `<h3 class="modal-title">${esc(title)}</h3>
      <input type="search" placeholder="搜尋型號或名稱，例如 UX-15、蒼龍" data-pickq>
      <div class="pick-results" data-pickres>${results()}</div>
      <div class="modal-btns"><span class="muted small pick-count" data-pickcount>已選 ${chosen.size} 顆</span><button class="btn primary" data-maction="ok">完成</button></div>`,
      {
        '@input': (el) => {
          if (!el.matches('[data-pickq]')) return;
          q = el.value;
          refresh();
        },
        pick: (el) => {
          const id = el.dataset.id;
          if (chosen.has(id)) chosen.delete(id);
          else chosen.add(id);
          refresh();
        },
        ok: () => {
          closeModal();
          // 保留原本順序，新選的接在後面
          resolve([...selected.filter((id) => chosen.has(id)), ...[...chosen].filter((id) => !selected.includes(id))]);
        },
        cancel: () => {
          closeModal();
          resolve(null);
        },
      },
    );
  });
}

/** 玩家擁有的某顆陀螺：可換成自己拍的照片、或移除 */
function ownedBeyDialog(entry, own) {
  return new Promise((resolve) => {
    let photo = own.photo || null;
    const name = entry ? entry.name : '（已刪除的陀螺）';
    const render = () =>
      showModal(
        `<h3 class="modal-title">${esc(name)}</h3>
        ${entry ? `<div class="bey-meta"><b>${esc(entry.code)}</b>${typeTag(entry)}</div>` : ''}
        <div class="modal-profile">${beyPhotoPicker(entry || {}, photo || entry?.photo || null, !!photo)}</div>
        <p class="muted small center">${photo ? '目前使用<b>自己的照片</b>（只有這位玩家的這顆會顯示）。' : '目前使用圖鑑照片。點圖片可以換成這位玩家自己的照片，例如特殊塗裝。'}</p>
        <div class="modal-btns"><button class="btn" data-maction="cancel">取消</button><button class="btn primary" data-maction="ok">儲存</button></div>
        <button class="btn block danger modal-del" data-maction="del">從我的陀螺移除</button>`,
        handlers,
      );
    const handlers = {
      '@change': async (el) => {
        if (!el.matches('[data-mavatar]') || !el.files?.[0]) return;
        try {
          photo = await imageToAvatar(el.files[0], 240);
        } catch (err) {
          toast(err.message);
        }
        render();
      },
      removeAvatar: () => {
        photo = null;
        render();
      },
      ok: () => {
        closeModal();
        resolve({ action: 'save', photo });
      },
      cancel: () => {
        closeModal();
        resolve(null);
      },
      del: () => {
        closeModal();
        resolve({ action: 'remove' });
      },
    };
    render();
  });
}

// ---------- 出場 BGM ----------
const fmtSec = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;

function bgmSection(p) {
  const cur = p.bgm || null;
  const isCustom = cur?.kind === 'custom';
  const presets = BGM.PRESETS.map(
    (b) => `<div class="bgm-opt ${cur?.kind === 'preset' && cur.id === b.id ? 'on' : ''}">
      <button type="button" class="bgm-pick" data-action="bgmPick" data-id="${b.id}"><span class="bgm-radio"></span><span><b>${b.name}</b><small>${b.desc}</small></span></button>
      <button type="button" class="bgm-play" data-action="bgmPreview" data-id="${b.id}" title="試聽">▶</button>
    </div>`,
  ).join('');
  const curSlot = isCustom ? cur.slot || 1 : 0;
  // 自訂曲（5 格）的名稱要另外讀
  setTimeout(async () => {
    const slots = await S.loadBgmSlots(p.id);
    const el = app.querySelector('[data-bgmcustom]');
    if (!el) return;
    el.innerHTML = slots
      .map(({ slot, clip }) =>
        clip?.url
          ? `<div class="bgm-opt ${curSlot === slot ? 'on' : ''}">
          <button type="button" class="bgm-pick" data-action="bgmUseCustom" data-slot="${slot}"><span class="bgm-radio"></span><span><b>自訂 ${slot}：${esc(clip.name || '我的音樂')}</b><small>從 ${fmtSec(clip.start || 0)} 開始的 ${Math.round(clip.seconds || BGM.CLIP_SECONDS)} 秒</small></span></button>
          <button type="button" class="bgm-play" data-action="bgmPreviewCustom" data-slot="${slot}" title="試聽">▶</button>
          <button type="button" class="bgm-play" data-action="bgmDelete" data-slot="${slot}" title="刪除">🗑</button></div>`
          : `<div class="bgm-opt bgm-empty">
          <span class="bgm-pick muted"><span class="bgm-radio"></span><span><b>自訂 ${slot}：空</b><small>可以上傳一首自己的音樂</small></span></span>
          <label class="btn small">⬆ 上傳${BGM_FILE_INPUT(`data-bgmfile data-slot="${slot}"`)}</label></div>`,
      )
      .join('');
  }, 0);
  return `<h2 class="section-title">出場 BGM <span class="muted small">（大螢幕播出場介紹時，輪到你會播選中的這首）</span></h2>
    <section class="card bgm-card">
      <div class="bgm-list">${presets}</div>
      <label class="label bgm-sub">我的音樂（最多 ${S.BGM_SLOTS} 首）</label>
      <div class="bgm-list" data-bgmcustom><div class="muted small bgm-none">讀取中…</div></div>
      <div class="row2 bgm-actions">
        <button type="button" class="btn" data-action="bgmStop">■ 停止試聽</button>
      </div>
      <p class="muted tiny">⏱ 每首自訂音樂<b>最多 ${BGM.CLIP_SECONDS} 秒</b>：上傳後可以在波形上自己選要播哪一段、要幾秒（影片檔也可以，會只取聲音）。每位選手出場約 ${BGM.INTRO_SECONDS_PER_PLAYER} 秒。點選要用哪一首，沒選的話會播預設曲。</p>
    </section>`;
}

/** 音樂上傳欄位（也收影片檔，只取聲音） */
const BGM_FILE_INPUT = (attrs) => `<input type="file" accept="audio/*,video/mp4,.mp3,.m4a,.aac,.wav,.mp4" hidden ${attrs}>`;

/** 上傳音樂後：看波形選段落（起點＋長度，最多 20 秒）、試聽、截取；回傳 { url, name, start, seconds } 或 null */
async function bgmTrimDialog(file) {
  showModal(`<h3 class="modal-title">讀取音樂中…</h3><div class="spinner" style="margin:10px auto"></div>`, { cancel: () => {} });
  let buffer;
  try {
    buffer = await BGM.decodeFile(file);
  } catch (err) {
    closeModal();
    toast(err.message, 5000);
    return null;
  }
  const total = buffer.duration;
  const maxLen = Math.min(BGM.CLIP_SECONDS, Math.floor(total));
  const name = file.name.replace(/\.[^.]+$/, '').replace(/[，,]?\s*從\s*\d+\s*秒開始/, '').slice(0, 40);
  const peaks = BGM.waveform(buffer, 300);
  return new Promise((resolve) => {
    let len = maxLen;
    // 檔名寫「從15秒開始」就從那裡開始；不然預設 30 秒（很多歌 30 秒左右進副歌）
    const hint = file.name.match(/從\s*(\d+)\s*秒/);
    let start = Math.min(hint ? Number(hint[1]) : 30, Math.max(0, total - len));
    const clampStart = () => (start = Math.max(0, Math.min(start, total - len)));
    const finish = (v) => {
      BGM.stopBuffer();
      closeModal();
      resolve(v);
    };
    const draw = () => {
      const cv = modalRoot.querySelector('[data-wave]');
      if (!cv) return;
      const w = (cv.width = cv.clientWidth * devicePixelRatio);
      const h = (cv.height = 72 * devicePixelRatio);
      const g = cv.getContext('2d');
      g.clearRect(0, 0, w, h);
      const x0 = (start / total) * w;
      const x1 = ((start + len) / total) * w;
      g.fillStyle = 'rgba(255,122,26,0.18)';
      g.fillRect(x0, 0, x1 - x0, h);
      const bw = w / peaks.length;
      peaks.forEach((v, i) => {
        const x = i * bw;
        const bh = Math.max(2, v * (h - 8));
        g.fillStyle = x >= x0 && x <= x1 ? '#ffb020' : 'rgba(160,175,210,0.45)';
        g.fillRect(x, (h - bh) / 2, Math.max(1, bw - 1), bh);
      });
      g.fillStyle = '#ff7a1a';
      g.fillRect(x0, 0, 2 * devicePixelRatio, h);
      g.fillRect(x1 - 2 * devicePixelRatio, 0, 2 * devicePixelRatio, h);
    };
    const label = () => {
      modalRoot.querySelector('[data-bgmlabel]').innerHTML = `從 <b>${fmtSec(start)}</b> 到 <b>${fmtSec(start + len)}</b>，共 <b>${len}</b> 秒`;
      modalRoot.querySelector('[data-lenlabel]').textContent = `${len} 秒`;
      const tip = modalRoot.querySelector('[data-lentip]');
      tip.textContent = len < BGM.INTRO_SECONDS_PER_PLAYER ? `每位選手出場約 ${BGM.INTRO_SECONDS_PER_PLAYER} 秒，比這短的話音樂會重複播放。` : '';
      draw();
    };
    const setFromX = (clientX) => {
      const cv = modalRoot.querySelector('[data-wave]');
      const r = cv.getBoundingClientRect();
      // 點的位置當作段落中間
      start = ((clientX - r.left) / r.width) * total - len / 2;
      clampStart();
      label();
    };
    showModal(
      `<h3 class="modal-title">選擇要播放的段落</h3>
      <div class="muted small">${esc(name)}・全長 ${fmtSec(total)}・<b>最多 ${BGM.CLIP_SECONDS} 秒</b></div>
      <p class="muted small modal-note">在波形上<b>點或拖動</b>選位置，橘色就是要播的段落。波形高的地方通常是副歌、比較熱鬧。</p>
      <canvas class="bgm-wave" data-wave></canvas>
      <div class="bgm-trim-label" data-bgmlabel></div>
      <div class="bgm-len"><span>長度</span><input type="range" min="${Math.min(BGM.MIN_CLIP_SECONDS, maxLen)}" max="${maxLen}" step="1" value="${len}" data-bgmlen><b data-lenlabel></b></div>
      <div class="muted tiny center" data-lentip></div>
      <div class="row2"><button class="btn" data-maction="play">▶ 試聽這段</button><button class="btn" data-maction="stop">■ 停止</button></div>
      <p class="error small" data-merr hidden></p>
      <div class="modal-btns"><button class="btn" data-maction="cancel">取消</button><button class="btn primary" data-maction="ok">儲存這 ${len} 秒</button></div>`,
      {
        '@input': (el) => {
          if (!el.matches('[data-bgmlen]')) return;
          len = Number(el.value);
          clampStart();
          label();
          modalRoot.querySelector('[data-maction="ok"]').textContent = `儲存這 ${len} 秒`;
        },
        play: () => BGM.previewBuffer(buffer, start, len),
        stop: () => BGM.stopBuffer(),
        cancel: () => finish(null),
        ok: async (el) => {
          BGM.stopBuffer();
          el.disabled = true;
          el.textContent = '處理中…';
          try {
            const clip = await BGM.makeClip(buffer, start, len);
            if (clip.url.length > 900_000) throw new Error('音樂檔太大，請選短一點的段落');
            finish({ url: clip.url, name, start, seconds: clip.seconds });
          } catch (err) {
            const e = modalRoot.querySelector('[data-merr]');
            e.textContent = err.message;
            e.hidden = false;
            el.disabled = false;
            el.textContent = `儲存這 ${len} 秒`;
          }
        },
      },
    );
    // 波形：點擊或拖動選位置（滑鼠、手指都可以）
    const cv = modalRoot.querySelector('[data-wave]');
    let dragging = false;
    cv.addEventListener('pointerdown', (e) => {
      dragging = true;
      cv.setPointerCapture(e.pointerId);
      setFromX(e.clientX);
    });
    cv.addEventListener('pointermove', (e) => dragging && setFromX(e.clientX));
    cv.addEventListener('pointerup', () => {
      dragging = false;
      BGM.previewBuffer(buffer, start, len);
    });
    label();
  });
}

// ---------- 牌組 ----------
/** 這位比賽玩家的牌組（看得到才回傳）：[{ ref, photo, entry }] */
function deckOf(t, pid) {
  const d = S.getDeck(t.id, pid);
  if (!d || !d.beys?.length) return null;
  return d.beys.map((b) => ({ ...b, entry: C.getBeyEntry(b.ref) }));
}
/** 牌組的 3 個小圖；now = 目前輪到第幾顆 */
function deckSlotsHtml(deck, { size = 'bey-sm', now = -1 } = {}) {
  return `<div class="deck-slots">${[0, 1, 2]
    .map((i) => {
      const b = deck?.[i];
      const cls = `deck-slot ${b ? '' : 'slot-empty'} ${i === now ? 'now' : ''}`;
      return `<span class="${cls} ${b ? 'mask-slot' : ''}" data-no="${i + 1}" title="${b && !liveMask ? esc(b.entry?.name || '') : ''}">${b ? beyImg(b.entry, size, b.photo) : `<span class="bey-img ${size}"></span>`}<span class="slot-no">${i + 1}</span></span>`;
    })
    .join('')}</div>`;
}
/** 我在這場比賽中的 pid（會員連結的名冊玩家） */
function myPids(t) {
  const rid = S.myPlayerId();
  return rid ? t.players.filter((p) => p.rosterId === rid).map((p) => p.id) : [];
}
/** 選牌組時可以選的陀螺：玩家的陀螺盒；沒有陀螺盒就從圖鑑選 */
function deckOptions(t, pid) {
  const tp = playerOf(t, pid);
  const box = tp?.rosterId ? S.getBox(tp.rosterId) : null;
  return box?.beys?.length ? box.beys : null;
}

/** 選牌組視窗：選 3 顆（不代表出場順序）；回傳 [{ ref, photo? }] 或 null */
function deckPicker(title, options, current = []) {
  return new Promise((resolve) => {
    let chosen = current.map((b) => ({ ...b }));
    let q = '';
    const fromCatalog = !options;
    const pool = () => (fromCatalog ? C.searchCatalog(q).map((e) => ({ ref: e.id })) : options);
    const slots = () =>
      [0, 1, 2]
        .map((i) => {
          const b = chosen[i];
          const e = b && C.getBeyEntry(b.ref);
          return `<div class="deck-pick-slot ${b ? 'filled' : ''}"><b>第 ${i + 1} 顆</b>${b ? beyImg(e, 'bey-md', b.photo) : '<span class="bey-img bey-md bey-add">?</span>'}<span>${b ? esc(e?.name || '已刪除') : '尚未選擇'}</span></div>`;
        })
        .join('');
    const list = () => {
      const items = pool();
      if (!items.length) return `<div class="empty small">${fromCatalog ? '找不到符合的陀螺' : '陀螺盒是空的'}</div>`;
      return items
        .map((b) => {
          const e = C.getBeyEntry(b.ref);
          const idx = chosen.findIndex((x) => x.ref === b.ref);
          return `<button type="button" class="pick-row ${idx >= 0 ? 'on' : ''}" data-maction="pick" data-ref="${esc(b.ref)}">
            ${beyImg(e, 'bey-sm', b.photo)}<span class="pick-row-main"><b>${esc(e?.name || '已刪除')}</b><span class="muted small">${esc(e?.code || '')} ${e?.type ? C.TYPES[e.type].name : ''}</span></span>
            <span class="pick-check">${idx >= 0 ? '✓' : '＋'}</span></button>`;
        })
        .join('');
    };
    const refresh = () => {
      modalRoot.querySelector('[data-dslots]').innerHTML = slots();
      modalRoot.querySelector('[data-dlist]').innerHTML = list();
    };
    showModal(
      `<h3 class="modal-title">${esc(title)}</h3>
      <p class="muted small modal-note">選 3 顆帶上場的陀螺，每局要用哪一顆在比賽時再決定。再點一次可以取消。</p>
      <div class="deck-pick-slots" data-dslots>${slots()}</div>
      ${fromCatalog ? '<input type="search" placeholder="搜尋型號或名稱" data-dq>' : ''}
      <div class="pick-results" data-dlist>${list()}</div>
      <div class="modal-btns"><button class="btn" data-maction="clear">清空</button><button class="btn primary" data-maction="ok">完成</button></div>`,
      {
        '@input': (el) => {
          if (!el.matches('[data-dq]')) return;
          q = el.value;
          refresh();
        },
        pick: (el) => {
          const ref = el.dataset.ref;
          const idx = chosen.findIndex((x) => x.ref === ref);
          if (idx >= 0) chosen.splice(idx, 1);
          else if (chosen.length >= 3) return toast('已經選滿 3 顆，先點掉一顆再換');
          else chosen.push(options?.find((b) => b.ref === ref) || { ref });
          refresh();
        },
        clear: () => {
          chosen = [];
          refresh();
        },
        ok: () => {
          closeModal();
          resolve(chosen.map(({ ref, photo }) => (photo ? { ref, photo } : { ref })));
        },
        cancel: () => {
          closeModal();
          resolve(null);
        },
      },
    );
  });
}

async function editDeckFlow(t, pid) {
  if (!S.canEditDeck(t, pid)) return toast('牌組已公開，不能再修改');
  const cur = S.getDeck(t.id, pid)?.beys || [];
  const options = deckOptions(t, pid);
  if (!options && !S.isAdmin()) {
    if (await askConfirm('你的陀螺盒還是空的，要先去新增陀螺嗎？', { ok: '去陀螺盒' })) go('/me');
    return;
  }
  const res = await deckPicker(`${nameOf(t, pid)} 的牌組`, options, cur);
  if (!res) return;
  if (res.length) S.saveDeck(t, pid, res);
  else S.clearDeck(t, pid);
  toast(res.length ? `牌組已儲存（${res.length} 顆）` : '已清空牌組');
  route();
}

// ---------- 上位圖 ----------
/** 這場比賽某位選手的勝敗 */
function recordIn(st, pid) {
  let w = 0;
  let l = 0;
  for (const m of st.matches) {
    if (m.status !== 'done' || m.p1 === BYE || m.p2 === BYE || (m.p1 !== pid && m.p2 !== pid)) continue;
    if (m.winner === pid) w++;
    else l++;
  }
  return `${w} 勝 ${l} 敗`;
}

/** 產生前三名的海報，顯示預覽＋下載／分享 */
async function showPodium(t) {
  const st = T.getState(t);
  if (!st.ranking) return toast('比賽結束後才能產生上位圖');
  showModal(`<h3 class="modal-title">產生上位圖中…</h3><div class="spinner" style="margin:10px auto"></div>`, { cancel: closeModal });
  const person = (pid) => {
    const info = pinfo(t, pid);
    const rp = info?.rosterId ? S.getPlayer(info.rosterId) : null;
    // 只放已公開的牌組（海報會分享出去）
    const deck = S.getDeck(t.id, pid)?.revealed ? deckOf(t, pid) || [] : [];
    return {
      name: info?.name || '?',
      slogan: rp?.slogan || '',
      record: recordIn(st, pid),
      avatar: info?.avatar || null,
      color: avColor(info?.name),
      beys: deck.map((b) => ({ name: b.entry?.name || '?', type: b.entry?.type || '', photo: b.photo || b.entry?.photo || null })),
    };
  };
  const slots = [1, 2, 3].map((place) => st.ranking.filter((r) => r.place === place).map((r) => person(r.id)));
  let blob;
  try {
    const cv = await drawPodium({ title: t.name, sub: `${fmtDate(t.createdAt || Date.now())}・${settingsLine(t)}`, team: inClubNow() ? teamName() : '', slots });
    blob = await new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('無法產生圖片'))), 'image/png'));
  } catch (err) {
    closeModal();
    return toast(`上位圖產生失敗：${err?.message || err}`, 5000);
  }
  const url = URL.createObjectURL(blob);
  const fileName = `${t.name}-上位圖.png`.replace(/[\\/:*?"<>|]/g, '_');
  const file = new File([blob], fileName, { type: 'image/png' });
  const canShare = !!navigator.canShare?.({ files: [file] });
  const done = () => {
    closeModal();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  showModal(
    `<h3 class="modal-title">🏅 上位圖</h3>
    <img class="podium-img" src="${url}" alt="前三名頒獎海報">
    <p class="muted tiny">手機也可以長按圖片儲存。陀螺盒沒放自己照片的陀螺，會用屬性顏色代替圖片。</p>
    <div class="modal-btns">
      <button class="btn" data-maction="cancel">關閉</button>
      ${canShare ? '<button class="btn" data-maction="share">分享</button>' : ''}
      <button class="btn primary" data-maction="save">下載圖片</button>
    </div>`,
    {
      save: () => {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      },
      share: async () => {
        try {
          await navigator.share({ files: [file], title: `${t.name} 上位圖` });
        } catch (err) {
          if (err?.name !== 'AbortError') toast('分享失敗，請改用「下載圖片」', 4000);
        }
      },
      cancel: done,
    },
  );
}

/** 比賽頁上方：出賽牌組（每位玩家一列） */
/** 開啟大螢幕（記分、出場介紹、攝影機） */
const liveBtn = (t) =>
  `<a class="btn block live-btn" href="#/t/${t.id}/live">📺 開啟大螢幕<small>記分・出場介紹・手機攝影機</small></a>`;

function deckPanel(t, st) {
  const decks = S.decksOf(t.id);
  if (st.finished && !decks.length) return liveBtn(t);
  const mine = new Set(myPids(t));
  const seeds = [...t.players].sort((a, b) => a.seed - b.seed);
  const rows = seeds
    .map((p) => {
      const d = S.getDeck(t.id, p.id);
      const deck = deckOf(t, p.id);
      let status;
      if (d?.revealed) status = '<span class="deck-status open">已公開</span>';
      else if (deck) status = '<span class="deck-status">未公開</span>';
      else if (S.isAdmin() || mine.has(p.id)) status = '<span class="deck-status none">還沒選</span>';
      else status = '<span class="deck-status">🔒 未公開</span>';
      const edit = S.canEditDeck(t, p.id) ? `<button class="btn small" data-action="myDeck" data-pid="${p.id}">${deck ? '修改' : '選擇'}</button>` : '';
      return `<li class="${mine.has(p.id) ? 'is-me' : ''}">
        ${playerAvatar(t, p.id, 'av-sm')}<span class="dp-name">${esc(nameOf(t, p.id))}${mine.has(p.id) ? ' <span class="tag-me">我</span>' : ''}</span>
        ${deck ? deckSlotsHtml(deck) : '<span class="dp-empty">－</span>'}
        ${status}${edit}
      </li>`;
    })
    .join('');
  const hidden = decks.filter((d) => !d.revealed && d.beys?.length).length;
  return `<section class="deck-panel ${liveMask ? 'mask-beys' : ''}">
    <div class="dp-head"><b>🌀 出賽牌組</b><span class="muted small">每人帶 3 顆，每局用哪一顆在記分時點選</span>
      <button type="button" class="btn small dp-mask ${liveMask ? 'on' : ''}" data-action="toggleMask" title="投影時把陀螺遮起來">🙈 遮住陀螺${liveMask ? ' ✓' : ''}</button></div>
    <ul class="dp-list">${rows}</ul>
    <div class="dp-foot muted small">
      <span>對手看不到「未公開」的牌組；開始記分或播出場介紹時自動公開。${S.isAdmin() ? '到下面的 📺 大螢幕，在對戰卡片按「▶ 出場介紹」播動畫。' : ''}</span>
      ${S.isAdmin() && hidden ? `<button class="btn small" data-action="revealAll">全部公開</button>` : ''}
    </div>
    ${liveBtn(t)}
  </section>`;
}

function renderDecks(t) {
  const seeds = [...t.players].sort((a, b) => a.seed - b.seed);
  const rows = seeds
    .map((p) => {
      const d = S.getDeck(t.id, p.id);
      const deck = deckOf(t, p.id);
      const visible = !!deck;
      const status = d?.revealed ? '<span class="deck-status open">已公開</span>' : visible ? '<span class="deck-status">未公開</span>' : '<span class="deck-status">未選 / 未公開</span>';
      return `<li>${playerAvatar(t, p.id, 'av-md')}<div class="p-main"><b>${esc(nameOf(t, p.id))}</b><div>${status}</div></div>
        ${visible ? deckSlotsHtml(deck) : '<span class="muted small">🔒</span>'}
        ${S.canEditDeck(t, p.id) ? `<button class="btn small" data-action="edit" data-pid="${p.id}">${visible ? '修改' : '選擇'}</button>` : ''}</li>`;
    })
    .join('');
  const hidden = S.decksOf(t.id).filter((d) => !d.revealed).length;
  mount(
    `${topbar('牌組', { back: `/t/${t.id}`, sub: t.name })}
    <main class="page">
      ${hint('每人帶 3 顆陀螺，每局用哪一顆在記分時點選。<b>公開前對手看不到</b>；在大螢幕播「出場介紹」或開始記分時，那兩位的牌組會自動公開。')}
      <ul class="deck-list">${rows}</ul>
      ${S.isAdmin() && hidden ? `<div class="stack"><button class="btn block" data-action="revealAll">公開全部牌組（${hidden}）</button></div>` : ''}
    </main>`,
    {
      edit: (el) => editDeckFlow(t, el.dataset.pid),
      revealAll: async () => {
        if (!(await askConfirm('公開這場比賽所有人的牌組？公開後成員就不能再修改。', { ok: '公開' }))) return;
        S.revealDecks(t);
        toast('已公開全部牌組');
        route();
      },
    },
  );
}

/** 玩家的出場 BGM 來源：自訂曲 → 選的預設曲 → 依位置給預設曲 */
async function bgmSourceOf(rp, fallback) {
  const pref = rp?.bgm;
  if (pref?.kind === 'custom') {
    const clip = await S.loadBgm(S.bgmSlotId(rp.id, pref.slot || 1)).catch(() => null);
    if (clip?.url) return { kind: 'custom', url: clip.url };
  }
  if (pref?.kind === 'preset' && pref.id) return { kind: 'preset', id: pref.id };
  return { kind: 'preset', id: fallback };
}

/** 兩位名冊玩家過去的交手勝場：[a 贏的場數, b 贏的場數] */
function headToHead(ra, rb) {
  let a = 0;
  let b = 0;
  for (const t of S.listTournaments()) {
    const pa = t.players.find((p) => p.rosterId === ra)?.id;
    const pb = t.players.find((p) => p.rosterId === rb)?.id;
    if (!pa || !pb) continue;
    for (const m of T.getState(t).matches) {
      if (m.status !== 'done' || !((m.p1 === pa && m.p2 === pb) || (m.p1 === pb && m.p2 === pa))) continue;
      if (m.result.winner === pa) a++;
      else b++;
    }
  }
  return [a, b];
}

/** 對戰曲目：從社團上傳的曲子每場隨機挑一首（一首都沒有才用內建「開戰」） */
async function randomBattleBgm() {
  const tracks = (await S.loadBattleTracks().catch(() => [])).filter((x) => x.clip?.url);
  const pool = tracks.length ? tracks.map((x) => ({ kind: 'custom', url: x.clip.url })) : [{ kind: 'preset', id: 'battle' }];
  return pool[Math.floor(Math.random() * pool.length)];
}

/** 對戰曲目卡片：大家都能試聽，管理者能上傳／刪除 */
function battleTracksCard() {
  const admin = S.isAdmin();
  setTimeout(async () => {
    const tracks = await S.loadBattleTracks();
    const el = app.querySelector('[data-battletracks]');
    if (!el) return;
    const none = !tracks.some((x) => x.clip?.url);
    el.innerHTML = `${none ? '<div class="muted small bgm-none">還沒有上傳對戰曲目，目前會播內建的開戰曲</div>' : ''}
      ${tracks
        .map(({ n, clip }) =>
          clip?.url
            ? `<div class="bgm-opt"><span class="bgm-pick"><span>🎵</span><span><b>對戰曲 ${n}：${esc(clip.name || '音樂')}</b><small>從 ${fmtSec(clip.start || 0)} 開始的 ${Math.round(clip.seconds || BGM.CLIP_SECONDS)} 秒</small></span></span>
          <button type="button" class="bgm-play" data-action="battlePlay" data-n="${n}" title="試聽">▶</button>
          ${admin ? `<button type="button" class="bgm-play" data-action="battleDelete" data-n="${n}" title="刪除">🗑</button>` : ''}</div>`
            : admin
              ? `<div class="bgm-opt bgm-empty"><span class="bgm-pick muted"><span>＋</span><span><b>對戰曲 ${n}：空</b><small>可以上傳一首</small></span></span>
          <label class="btn small">⬆ 上傳${BGM_FILE_INPUT(`data-battlefile data-n="${n}"`)}</label></div>`
              : '',
        )
        .join('')}`;
  }, 0);
  return `<section class="card bgm-card"><label class="label">對戰曲目</label>
    <p class="muted small">出場介紹最後的 VS 開戰畫面，每場會從這些曲子<b>隨機挑一首</b>播。${admin ? `管理者可以上傳最多 ${S.BATTLE_SLOTS} 首（影片檔也可以，只取聲音），每首最多 ${BGM.CLIP_SECONDS} 秒。` : ''}</p>
    <div class="bgm-list" data-battletracks><div class="muted small bgm-none">讀取中…</div></div>
    <div class="row2 bgm-actions"><button type="button" class="btn" data-action="bgmStop">■ 停止試聽</button></div>
  </section>`;
}

/** 對戰曲目卡片的動作（放進頁面的 handlers） */
const battleTrackHandlers = () => ({
  battlePlay: async (el) => {
    const n = Number(el.dataset.n);
    const clip = await S.loadBgm(S.battleTrackId(n));
    if (clip?.url) BGM.preview({ kind: 'custom', url: clip.url }, 10);
  },
  battleDelete: async (el) => {
    const n = Number(el.dataset.n);
    if (!(await askConfirm(`刪除對戰曲 ${n}？`, { ok: '刪除', danger: true }))) return;
    BGM.stopPreview();
    S.deleteBgm(S.battleTrackId(n));
    route();
  },
});

/** 對戰曲目上傳（在頁面的 @change 裡呼叫；處理了回傳 true） */
async function onBattleFile(el) {
  if (!el.matches('[data-battlefile]') || !el.files?.[0]) return false;
  const file = el.files[0];
  const n = Number(el.dataset.n) || 1;
  el.value = '';
  try {
    const clip = await bgmTrimDialog(file);
    if (clip) {
      await S.saveBgm(S.battleTrackId(n), clip, null);
      toast(`已存成對戰曲 ${n}`);
    }
  } catch (err) {
    closeModal();
    toast(`音樂處理失敗：${err?.message || err}`, 6000);
  }
  route();
  return true;
}

/** 別人的資料頁：唯讀的出場設定，可以試聽／預覽 */
/** 管理者在別人頁面上展開了「修改出場設定」的玩家 */
const introEditOpen = new Set();

function introShowSection(p, canEdit = false) {
  const b = p.bgm;
  const style = p.introStyle || INTRO_DEFAULT;
  const custom = b?.kind === 'custom';
  const slot = custom ? b.slot || 1 : 0;
  const preset = b?.kind === 'preset' && b.id ? b.id : null;
  if (custom) {
    setTimeout(async () => {
      const clip = await S.loadBgm(S.bgmSlotId(p.id, slot)).catch(() => null);
      const el = app.querySelector('[data-bgmshowname]');
      if (el) el.textContent = clip?.url ? `自訂：${clip.name || '音樂'}` : '自訂音樂（已刪除，會改播預設曲）';
    }, 0);
  }
  const editBtn = canEdit
    ? `<button type="button" class="btn small" data-action="introEdit">${introEditOpen.has(p.id) ? '收起修改' : '✎ 修改'}</button>`
    : '';
  return `<h2 class="section-title section-row">出場設定 ${editBtn}</h2>
    <section class="card bgm-card">
      <div class="bgm-list">
        <div class="bgm-opt"><span class="bgm-pick"><span>🎵</span><span><b data-bgmshowname>${esc(custom ? '自訂音樂' : preset ? BGM.presetName(preset) : '沒有選（依出場位置自動配曲）')}</b><small>出場 BGM</small></span></span></div>
        <div class="bgm-opt"><span class="bgm-pick"><span>🎬</span><span><b>${esc(introStyleName(style))}${p.introStyle ? '' : '（預設）'}</b><small>出場動畫</small></span></span></div>
      </div>
      <button type="button" class="btn primary block bgm-actions" data-action="introPreview" data-id="${style}">▶ 預覽出場</button>
    </section>`;
}

/** 出場動畫預覽：自己 vs 示範對手（陀螺盒沒公開的話用示範陀螺代替） */
async function previewIntro(p, style) {
  const box = S.canSeeBox(p.id) ? S.getBox(p.id)?.beys || [] : [];
  const mine = box.slice(0, 3).map((b) => {
    const e = C.getBeyEntry(b.ref);
    return { name: e?.name || '?', code: e?.code || '', type: e?.type || '', imgHtml: beyImg(e, 'bey-img-intro', b.photo) };
  });
  const sample = C.listCatalog().slice(0, 3).map((e) => ({ name: e.name, code: e.code || '', type: e.type || '', imgHtml: beyImg(e, 'bey-img-intro') }));
  const deck = mine.length ? mine : C.listCatalog().slice(3, 6).map((e) => ({ name: e.name, code: e.code || '', type: e.type || '', imgHtml: beyImg(e, 'bey-img-intro') }));
  const me = {
    name: p.name,
    avatarHtml: rosterAvatar(p, 'av'),
    slogan: p.slogan || '',
    style,
    stats: careerOf(p.id),
    deck,
    bgm: await bgmSourceOf(p, 'hot'),
  };
  const rival = { name: '示範對手', avatarHtml: avatarHtml('對', null, 'av'), slogan: '', style, stats: null, deck: sample, bgm: { kind: 'preset', id: 'edm' } };
  BGM.stopPreview();
  playIntro({ players: [me, rival], h2h: [0, 0], battleBgm: await randomBattleBgm() });
}

/** 個人資料頁：出場動畫風格（跟 BGM 一樣自己選，可預覽） */
function introStyleSection(p) {
  const cur = p.introStyle || INTRO_DEFAULT;
  const opts = INTRO_STYLES.map(
    (st) => `<div class="bgm-opt ${cur === st.id ? 'on' : ''}">
      <button type="button" class="bgm-pick" data-action="introPick" data-id="${st.id}"><span class="bgm-radio"></span><span><b>${st.name}</b><small>${st.desc}</small></span></button>
      <button type="button" class="bgm-play" data-action="introPreview" data-id="${st.id}" title="預覽">▶</button>
    </div>`,
  ).join('');
  return `<h2 class="section-title">出場動畫 <span class="muted small">（大螢幕播出場介紹時，輪到你會用這個風格）</span></h2>
    <section class="card bgm-card">
      <div class="bgm-list">${opts}</div>
      <p class="muted tiny">按 ▶ 用你自己的大頭照和陀螺預覽。最後的 VS 開戰畫面會用 X SIDE 選手選的風格。</p>
    </section>`;
}

/** 播放某場對戰的出場介紹（並公開這兩位的牌組） */
async function startIntro(t, m) {
  const pack = (pid) => {
    const info = pinfo(t, pid);
    const rp = info?.rosterId ? S.getPlayer(info.rosterId) : null;
    const deck = deckOf(t, pid) || [];
    return {
      name: info?.name || '?',
      avatarHtml: playerAvatar(t, pid, 'av'),
      slogan: rp?.slogan || '',
      style: rp?.introStyle || INTRO_DEFAULT,
      stats: rp ? careerOf(rp.id) : null,
      deck: deck.map((b) => ({ name: b.entry?.name || '?', code: b.entry?.code || '', type: b.entry?.type || '', imgHtml: beyImg(b.entry, 'bey-img-intro', b.photo) })),
    };
  };
  if (S.isAdmin()) S.revealDecks(t, [m.p1, m.p2]);
  // X SIDE 先出場（換邊時對調）
  const order = isSwapped(t, m) ? [m.p2, m.p1] : [m.p1, m.p2];
  const players = order.map(pack);
  const rids = order.map((pid) => pinfo(t, pid)?.rosterId);
  const h2h = rids[0] && rids[1] ? headToHead(rids[0], rids[1]) : null;
  const rps = order.map((pid) => {
    const rid = pinfo(t, pid)?.rosterId;
    return rid ? S.getPlayer(rid) : null;
  });
  const [b1, b2, battleBgm] = await Promise.all([bgmSourceOf(rps[0], 'hot'), bgmSourceOf(rps[1], 'edm'), randomBattleBgm()]);
  players[0].bgm = b1;
  players[1].bgm = b2;
  playIntro({
    players,
    h2h,
    battleBgm,
    onClose: () => {
      if (S.isAdmin() && document.body.classList.contains('is-live')) liveScoring = m.id;
      route();
    },
  });
}

// ---------- 建立比賽 ----------
let draft = null;

function newDraft(params) {
  const d = new Date();
  const base = {
    name: `陀螺比賽 ${d.getMonth() + 1}/${d.getDate()}`,
    selected: [],
    format: null,
    winPoints: 4,
    finalWinPoints: 4,
    swissRounds: null,
    topCut: 0,
    grandFinalReset: true,
    seeding: 'random',
    pasteOpen: false,
    temps: [], // 臨時玩家：{ id: 'tmp-…', name, avatar }，不存入名冊
  };
  const from = params.get('from') && S.getTournament(params.get('from'));
  if (from) {
    const ordered = [...from.players].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    // 名冊上的玩家沿用名冊；沒連到名冊的（臨時玩家）照樣帶過來當臨時玩家
    const selected = [];
    for (const p of ordered) {
      if (p.rosterId && S.getPlayer(p.rosterId)) selected.push(p.rosterId);
      else {
        const tmp = { id: `tmp-${uid()}`, name: p.name };
        if (p.avatar) tmp.avatar = p.avatar;
        base.temps.push(tmp);
        selected.push(tmp.id);
      }
    }
    Object.assign(base, {
      selected,
      format: from.format,
      formatChosen: true,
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
    swissRounds: draft.swissRounds ?? T.defaultSwissRounds(Math.max(2, draft.selected.length)),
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
    newPlayerDraft = { name: '', avatar: null, temp: false };
    if (params.toString()) history.replaceState(null, '', '#/new');
  }
  draft.temps ??= [];
  const tempOf = (id) => draft.temps.find((x) => x.id === id);
  const lookup = (id) => S.getPlayer(id) || tempOf(id);
  // 名冊中已被刪除的玩家從選取中移除
  draft.selected = draft.selected.filter((id) => lookup(id));
  const n = draft.selected.length;
  const rec = T.recommendFormat(Math.max(2, n));
  // 還沒手動選過賽制時，跟著人數推薦走
  const format = draft.formatChosen && draft.format ? draft.format : rec;
  draft.format = format;
  const s = T.normalizeSettings(format, Math.max(2, n), draftSettings());
  draft.topCut = s.topCut;

  const roster = S.listPlayers();
  const editing = !!draft.editMode;
  // 臨時玩家排在最前面，方便看到
  const pickGrid = [...draft.temps, ...roster]
    .map((p) => {
      const idx = draft.selected.indexOf(p.id);
      const temp = !!tempOf(p.id);
      return `<button type="button" class="pick ${idx >= 0 ? 'on' : ''} ${editing ? 'editing' : ''} ${temp ? 'temp' : ''}" data-action="${editing ? 'editPick' : 'toggle'}" data-id="${p.id}">
        ${rosterAvatar(p, 'av-md')}<span class="pick-name">${esc(p.name)}</span>
        ${temp ? '<span class="pick-temp">臨時</span>' : ''}
        ${editing ? '<span class="pick-edit">✎</span>' : idx >= 0 ? `<span class="pick-no">${idx + 1}</span>` : ''}
      </button>`;
    })
    .join('');
  const hasPicks = roster.length || draft.temps.length;

  const formatCards = Object.values(T.FORMATS)
    .map((f) => {
      const disabled = n > 0 && n < f.minPlayers;
      const est = T.estimateMatches(f.key, Math.max(2, n), { ...draftSettings(), topCut: f.key === format ? s.topCut : 0 });
      const estText = n < 2 ? '' : est.max && est.max !== est.min ? `約 ${est.min}–${est.max} 場` : `約 ${est.min} 場`;
      return `<button type="button" class="fmt ${f.key === format ? 'on' : ''}" ${disabled ? 'disabled' : ''} data-action="format" data-value="${f.key}">
        <div class="fmt-head"><b>${f.name}</b>${n >= 2 && f.key === rec ? '<span class="badge">推薦</span>' : ''}<span class="muted small fmt-est">${disabled ? `需 ${f.minPlayers} 人以上` : estText}</span></div>
        <div class="small muted">${f.desc}</div>
      </button>`;
    })
    .join('');

  const hasFinal = format === 'single' || format === 'double' || s.topCut > 0;
  const finalLabel = format === 'double' ? '總決賽分數' : '冠軍戰分數';

  let extra = '';
  if (format === 'swiss') {
    extra += `<div class="field"><label>瑞士制輪數 <span class="muted small">（建議 ${T.defaultSwissRounds(Math.max(2, n))} 輪）</span></label>
      <div class="stepper"><button type="button" data-action="rounds" data-d="-1">−</button><output>${s.swissRounds}</output><button type="button" data-action="rounds" data-d="1">＋</button></div></div>`;
  }
  if (T.isLeague(format)) {
    const opts = [
      [0, '不接'],
      [2, '前 2 名冠軍戰'],
      [4, '前 4 名淘汰賽'],
    ].filter(([v]) => v === 0 || v < n);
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

  const rerender = () => renderCreate(new URLSearchParams());
  /** 臨時玩家的名字不能和名冊或其他臨時玩家重複 */
  const checkTempName = (name, selfId = null) => {
    if (!name) throw new Error('請輸入名字');
    if (S.findPlayerByName(name)) throw new Error(`名冊裡已經有「${name}」，請直接點選他`);
    if (draft.temps.some((x) => x.id !== selfId && x.name === name)) throw new Error(`已經有臨時玩家「${name}」了`);
  };
  const ap = addPlayerHandlers(
    rerender,
    (p) => {
      if (draft.selected.length < T.MAX_PLAYERS) draft.selected.push(p.id);
    },
    'np',
    {
      onAddTemp: ({ name, avatar }) => {
        checkTempName(name);
        const tmp = { id: `tmp-${uid()}`, name };
        if (avatar) tmp.avatar = avatar;
        draft.temps.push(tmp);
        if (draft.selected.length < T.MAX_PLAYERS) draft.selected.push(tmp.id);
      },
    },
  );
  const removeTemp = (id) => {
    draft.temps = draft.temps.filter((x) => x.id !== id);
    draft.selected = draft.selected.filter((x) => x !== id);
  };

  mount(
    `${topbar('建立新比賽', { back: '/' })}
    <main class="page create">
      <section class="card">
        <div class="field"><label>比賽名稱</label><input type="text" maxlength="30" value="${esc(draft.name)}" data-field-text="name"></div>
      </section>

      <section class="card">
        <div class="field-head">
          <label>參賽玩家 <span class="sel-count ${n > T.MAX_PLAYERS ? 'over' : ''}">${n} / ${T.MAX_PLAYERS}</span></label>
          <span class="head-links">
            ${n && !editing ? '<button type="button" class="link-btn" data-action="clearSel">清除選取</button>' : ''}
            ${hasPicks ? `<button type="button" class="link-btn ${editing ? 'on' : ''}" data-action="toggleEdit">${editing ? '✓ 完成' : '✎ 編輯名單'}</button>` : ''}
          </span>
        </div>
        <p class="muted small">${
          editing
            ? '<b class="edit-note">編輯模式</b>：點玩家可以修改名字、換照片或刪除。'
            : `點選要參加的玩家，數字是名單順序${s.seeding === 'order' ? '（＝種子順序）' : ''}；再點一次取消選取。`
        }</p>
        ${hasPicks ? `<div class="pick-grid">${pickGrid}</div>` : '<div class="empty small">名冊還是空的，用下面的欄位新增玩家。</div>'}
        <div class="add-block">${addPlayerForm('np', { allowTemp: true })}</div>
        <button type="button" class="link-btn" data-action="togglePaste">${draft.pasteOpen ? '收起' : '一次貼上多個名字'}</button>
        ${
          draft.pasteOpen
            ? `<div class="paste"><textarea rows="4" placeholder="每行一個名字（或用逗號分隔）。${newPlayerDraft.temp ? '名冊裡沒有的人會加成臨時玩家。' : '名冊裡沒有的人會自動新增到名冊。'}" data-paste></textarea>
          <button type="button" class="btn small" data-action="applyPaste">加入並選取</button></div>`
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
          <button type="button" class="chip-btn ${s.seeding === 'order' ? 'on' : ''}" data-action="set" data-field="seeding" data-value="order">照選取順序</button>
        </div>
        <p class="muted small">${s.seeding === 'order' ? '第 1 個選的人是 1 號種子，淘汰賽中高種子較晚相遇。' : '開始時隨機決定對戰順序。'}</p></div>
      </section>

      <p class="error" data-error hidden></p>
      <button type="button" class="btn primary block big" data-action="start" ${n < 2 ? 'disabled' : ''}>${n < 2 ? '請至少選 2 位玩家' : `開始比賽（${n} 人）`}</button>
    </main>`,
    {
      '@input': (el) => {
        if (el.dataset.fieldText) draft[el.dataset.fieldText] = el.value;
        else ap.input(el);
      },
      '@change': async (el) => {
        if (ap.toggleTemp(el)) return;
        if (await ap.change(el)) return;
        if (el.dataset.custom) {
          const v = parseInt(el.value, 10);
          if (v >= 1 && v <= 99) {
            draft[el.dataset.custom] = v;
            if (el.dataset.custom === 'winPoints' && !hasFinal) draft.finalWinPoints = v;
          }
          rerender();
        } else if (el.dataset.toggle) {
          draft[el.dataset.toggle] = el.checked;
        }
      },
      removeAvatar: (el) => ap.removeAvatar(el),
      addPlayer: () => ap.add(),
      toggle: (el) => {
        const id = el.dataset.id;
        const i = draft.selected.indexOf(id);
        if (i >= 0) draft.selected.splice(i, 1);
        else if (draft.selected.length >= T.MAX_PLAYERS) return toast(`最多 ${T.MAX_PLAYERS} 人`);
        else draft.selected.push(id);
        draft.swissRounds = null;
        rerender();
      },
      clearSel: () => {
        draft.selected = [];
        rerender();
      },
      toggleEdit: () => {
        draft.editMode = !draft.editMode;
        rerender();
      },
      editPick: async (el) => {
        const id = el.dataset.id;
        const tmp = tempOf(id);
        if (tmp) {
          const res = await playerDialog({
            title: '編輯臨時玩家',
            note: '臨時玩家只參加這場比賽，不會存入名冊。',
            name: tmp.name,
            avatar: tmp.avatar,
            deleteLabel: '移除這位臨時玩家',
            save: (name, avatar) => {
              checkTempName(name, tmp.id);
              tmp.name = name;
              if (avatar) tmp.avatar = avatar;
              else delete tmp.avatar;
            },
            remove: async () => {
              removeTemp(tmp.id);
              return true;
            },
          });
          if (res) rerender();
          return;
        }
        const p = S.getPlayer(id);
        if (p && (await editPlayerDialog(p))) rerender();
      },
      rounds: (el) => {
        draft.swissRounds = Math.min(T.maxSwissRounds(Math.max(2, n)), Math.max(1, s.swissRounds + Number(el.dataset.d)));
        rerender();
      },
      format: (el) => {
        draft.format = el.dataset.value;
        draft.formatChosen = true;
        rerender();
      },
      set: (el) => {
        const f = el.dataset.field;
        const v = el.dataset.value;
        draft[f] = f === 'seeding' ? v : Number(v);
        // 一般分數調整時，冠軍戰分數若原本相同就一起跟著變
        if (f === 'winPoints' && draft.finalWinPoints === s.winPoints) draft.finalWinPoints = Number(v);
        rerender();
      },
      togglePaste: () => {
        draft.pasteOpen = !draft.pasteOpen;
        rerender();
      },
      applyPaste: () => {
        const names = [
          ...new Set(
            app
              .querySelector('[data-paste]')
              .value.split(/[\n,，、]+/)
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ];
        let added = 0;
        const asTemp = newPlayerDraft.temp;
        for (const name of names) {
          let p = S.findPlayerByName(name) || draft.temps.find((x) => x.name === name);
          if (!p) {
            if (asTemp) {
              p = { id: `tmp-${uid()}`, name };
              draft.temps.push(p);
            } else p = S.savePlayer({ id: uid(), name });
            added++;
          }
          if (!draft.selected.includes(p.id) && draft.selected.length < T.MAX_PLAYERS) draft.selected.push(p.id);
        }
        careerCache = null;
        draft.pasteOpen = false;
        draft.swissRounds = null;
        toast(added ? (asTemp ? `加入 ${added} 位臨時玩家` : `新增 ${added} 位玩家到名冊`) : '已選取');
        rerender();
      },
      start: () => {
        const errEl = app.querySelector('[data-error]');
        const players = draft.selected.map((id) => lookup(id)).filter(Boolean);
        const names = players.map((p) => p.name.trim());
        const dup = names.find((x, i) => names.indexOf(x) !== i);
        if (dup) {
          errEl.textContent = `名字「${dup}」重複了，請先修改。`;
          errEl.hidden = false;
          return;
        }
        try {
          const t = T.createTournament({
            name: draft.name,
            playerNames: names,
            playerRosterIds: players.map((p) => (tempOf(p.id) ? null : p.id)),
            playerAvatars: players.map((p) => (tempOf(p.id) ? p.avatar || null : null)),
            format,
            settings: draftSettings(),
          });
          players.forEach((p, i) => {
            if (tempOf(p.id)) t.players[i].temp = true;
          });
          S.saveTournament(t);
          careerCache = null;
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
  const clickable = (m.status === 'ready' || m.status === 'done') && S.isAdmin();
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

function metBeforeFn(st) {
  const order = new Map(st.matches.map((m, i) => [m.id, i]));
  const pairKey = (m) => [m.p1, m.p2].sort().join('|');
  return (m) => {
    if (!m.p1 || !m.p2 || m.p1 === BYE || m.p2 === BYE) return 0;
    const k = pairKey(m);
    return st.matches.filter((x) => x.id !== m.id && x.status === 'done' && order.get(x.id) < order.get(m.id) && pairKey(x) === k).length;
  };
}

const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };
const PLACE_NAME = { 1: '冠軍', 2: '亞軍', 3: '季軍' };

/** 比賽結束：頒獎台（亞軍、冠軍、季軍）＋ 第 4 名之後的完整名次 */
function podiumBlock(t, st) {
  const r = st.ranking || [];
  const at = (place) => r.filter((x) => x.place === place);
  const slot = (place) => {
    const list = at(place);
    if (!list.length) return '';
    return `<div class="pod pod-${place}">
      <div class="pod-people">${list
        .map((x) => `<div class="pod-p">${playerAvatar(t, x.id, place === 1 ? 'av-pod1' : 'av-pod')}<div class="pod-name">${esc(nameOf(t, x.id))}</div></div>`)
        .join('')}</div>
      <div class="pod-base"><span class="pod-medal">${MEDAL[place]}</span>${PLACE_NAME[place]}${list.length > 1 ? '・並列' : ''}</div>
    </div>`;
  };
  const rest = r.filter((x) => x.place > 3);
  return `<section class="result-card">
    <h2 class="result-title">🏆 比賽結果</h2>
    <div class="podium">${slot(2)}${slot(1)}${slot(3)}</div>
    ${
      rest.length
        ? `<ol class="rest-rank">${rest.map((x) => `<li>${rankBadge(x.place)}${playerAvatar(t, x.id, 'av-sm')}<span>${esc(nameOf(t, x.id))}</span></li>`).join('')}</ol>`
        : ''
    }
    <a class="link-btn result-more" href="#/t/${t.id}/ranking">查看積分與對戰數據 ›</a>
  </section>`;
}

/** 首頁卡片用：前三名一行文字 */
function topThreeLine(t, st) {
  const r = st.ranking || [];
  return [1, 2, 3]
    .map((pl) => {
      const names = r.filter((x) => x.place === pl).map((x) => esc(nameOf(t, x.id)));
      return names.length ? `<span class="t3">${MEDAL[pl]} ${names.join('、')}</span>` : '';
    })
    .join('');
}

function renderMatchesTab(t, st) {
  let banner = '';
  if (st.finished) {
    banner = podiumBlock(t, st);
  } else if (st.action?.type === 'nextRound') {
    banner = `<div class="banner"><div>第 ${t.swissRound} 輪已全部完成</div>${S.isAdmin() ? `<button class="btn primary" data-action="nextRound">產生第 ${st.action.round} 輪配對</button>` : '<div class="muted small">等待管理者產生下一輪配對</div>'}</div>`;
  } else if (st.action?.type === 'startPlayoff') {
    const top = st.standings
      .slice(0, st.action.count)
      .map((r) => esc(nameOf(t, r.id)))
      .join('、');
    banner = `<div class="banner"><div>${T.FORMATS[t.format].name}已結束，前 ${st.action.count} 名：${top}</div>${S.isAdmin() ? `<button class="btn primary" data-action="playoff">進入${st.action.count === 2 ? '冠軍戰' : '淘汰賽'}</button>` : '<div class="muted small">等待管理者開始決賽</div>'}</div>`;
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

  const metBefore = metBeforeFn(st);
  // 積分循環：已打完的輪次預設收合
  const html = groups
    .map((g) => {
      const allDone = g.matches.every((m) => m.status === 'done' || m.status === 'bye');
      const collapsed = t.format === 'roundrobin' && allDone && !st.finished && g.key.startsWith('main');
      const body = g.matches.map((m) => matchCard(t, m, metBefore(m))).join('');
      return `<details class="group" ${collapsed ? '' : 'open'}><summary><span>${esc(g.title)}</span>${allDone ? '<span class="tag tag-done">完成</span>' : ''}</summary>${groupHint(t, g, st)}<div class="match-list">${body}</div></details>`;
    })
    .join('');
  return banner + deckPanel(t, st) + formatHints(t, st) + html;
}

function rankBadge(place) {
  const cls = place === 1 ? 'gold' : place === 2 ? 'silver' : place === 3 ? 'bronze' : '';
  return `<span class="rank ${cls}">${place}</span>`;
}

function standingsTable(t, st, { compact = false } = {}) {
  const swiss = t.format === 'swiss';
  return `<div class="table-wrap"><table class="standings"><thead><tr>
      <th>#</th><th class="l">玩家</th><th>勝-敗</th>${swiss ? '<th>Buchholz</th>' : ''}${compact ? '' : '<th>得分</th><th>失分</th>'}<th>淨勝</th>
    </tr></thead><tbody>
    ${st.standings
      .map(
        (r) =>
          `<tr><td>${r.rank}</td><td class="l"><span class="tn">${playerAvatar(t, r.id, compact ? 'av-sm' : 'av-xs')}${esc(nameOf(t, r.id))}</span>${r.byes && !compact ? ' <span class="muted small">(輪空)</span>' : ''}</td><td>${r.wins}-${r.losses}</td>${swiss ? `<td>${r.buchholz}</td>` : ''}${compact ? '' : `<td>${r.pf}</td><td>${r.pa}</td>`}<td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`,
      )
      .join('')}
    </tbody></table></div>`;
}

function renderRankingTab(t, st) {
  let html = '';
  if (st.ranking) {
    html += `<h2 class="section-title">最終名次</h2><ol class="final-rank">${st.ranking
      .map((r) => `<li>${rankBadge(r.place)}${playerAvatar(t, r.id, 'av-md')}<span class="fr-name">${esc(nameOf(t, r.id))}</span></li>`)
      .join('')}</ol>
      <button type="button" class="btn primary block podium-btn" data-action="podium">🏅 產生上位圖<small>前三名的頒獎海報，可以下載或分享</small></button>`;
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
      ${standingsTable(t, st)}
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
      ${rows.map((r) => `<tr><td class="l"><span class="tn">${playerAvatar(t, r.id, 'av-xs')}${esc(nameOf(t, r.id))}</span></td><td>${r.wins}-${r.losses}</td><td>${r.pf}</td><td>${r.pa}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}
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
  if ((t.format !== 'swiss' && t.format !== 'roundrobin') || s.topCut) rows.push([t.format === 'double' ? '總決賽分數' : '冠軍戰分數', `先到 ${s.finalWinPoints} 分`]);
  if (t.format === 'double') rows.push(['總決賽重打', s.grandFinalReset ? '開啟' : '關閉']);
  rows.push(['對戰順序', s.seeding === 'random' ? '隨機抽籤' : '照選取順序']);
  rows.push(['建立日期', fmtDate(t.createdAt)]);

  const seeds = [...t.players].sort((a, b) => a.seed - b.seed);
  return `<section class="card"><dl class="info">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>
    <section class="card"><label class="label">玩家 / 種子順序</label>
      <p class="muted small" style="margin-top:-4px">點名字可以看玩家的生涯戰績；點頭像可以換照片</p>
      <ol class="player-list">${seeds
        .map((p) => {
          const info = pinfo(t, p.id);
          const nm = info.rosterId ? `<a class="fr-name link" href="#/players/${info.rosterId}">${esc(info.name)}</a>` : `<span class="fr-name">${esc(info.name)}</span>`;
          const extra = info.rosterId
            ? ''
            : `<span class="tag-temp">${p.temp ? '臨時' : '不在名冊'}</span><button type="button" class="btn small join-btn" data-action="joinRoster" data-pid="${p.id}">加入名冊</button>`;
          const rp = info.rosterId ? S.getPlayer(info.rosterId) : null;
          const canPic = rp ? S.canEditPlayer(rp) : S.isAdmin();
          return `<li><span class="seed-no">${p.seed}</span>${canPic ? avatarPicker(info.name, info.avatar, `data-pavatar="${p.id}"`) : avatarHtml(info.name, info.avatar, 'av-md')}${nm}${S.isAdmin() ? extra : info.rosterId ? '' : `<span class="tag-temp">${p.temp ? '臨時' : '不在名冊'}</span>`}</li>`;
        })
        .join('')}</ol></section>
    <section class="card"><label class="label">計分規則（Beyblade X）</label>
      <table class="rules">${FINISH_ORDER.map((k) => `<tr><td><span class="fin fin-${k}">${FINISHES[k].name}</span></td><td>${FINISHES[k].zh}</td><td>${FINISHES[k].points} 分</td></tr>`).join('')}</table>
      <p class="muted small">兩顆陀螺同時結束算平手，該局重打不計分。</p>
    </section>
    <div class="stack">
      <a class="btn block" href="#/t/${t.id}/live">📺 大螢幕模式</a>
      ${
        S.isAdmin()
          ? `<button class="btn block" data-action="rename">修改比賽名稱</button>
      <a class="btn block" href="#/new?from=${t.id}">用同一批玩家再開一場</a>
      <button class="btn block" data-action="export">匯出這場比賽（JSON）</button>
      <button class="btn block danger" data-action="delete">刪除這場比賽</button>`
          : ''
      }
    </div>`;
}

/** 換照片：連到名冊的玩家改名冊照片（所有比賽同步），否則只改這場比賽 */
async function changeTournamentAvatar(t, pid, file) {
  const p = playerOf(t, pid);
  const avatar = file ? await imageToAvatar(file) : null;
  const r = p.rosterId && S.getPlayer(p.rosterId);
  if (r) {
    const next = { ...r };
    if (avatar) next.avatar = avatar;
    else delete next.avatar;
    S.savePlayer(next);
  } else {
    if (avatar) p.avatar = avatar;
    else delete p.avatar;
    S.saveTournament(t);
  }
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

  const save = () => {
    S.saveTournament(t);
    careerCache = null;
    route();
  };
  mount(
    `${topbar(t.name, { back: '/', sub: settingsLine(t) })}
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/t/${t.id}/${k}" class="${tab === k || (k === 'matches' && !['ranking', 'info'].includes(tab)) ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <main class="page">${body}</main>`,
    {
      '@change': async (el) => {
        if (!el.dataset.pavatar || !el.files?.[0]) return;
        try {
          await changeTournamentAvatar(t, el.dataset.pavatar, el.files[0]);
        } catch (err) {
          toast(err.message);
        }
        route();
      },
      removeAvatar: async (el) => {
        await changeTournamentAvatar(t, el.dataset.pavatar, null);
        route();
      },
      joinRoster: async (el) => {
        const p = playerOf(t, el.dataset.pid);
        const same = S.findPlayerByName(p.name);
        let rid;
        if (same) {
          if (!(await askConfirm(`名冊裡已經有「${same.name}」。要把這場比賽的「${p.name}」連結到他嗎？\n這場的戰績會算進他的生涯戰績。`, { ok: '連結' }))) return;
          rid = same.id;
          if (p.avatar && !same.avatar) S.savePlayer({ ...same, avatar: p.avatar });
        } else {
          if (!(await askConfirm(`把「${p.name}」加入玩家名冊？\n這場的戰績會算進他的生涯戰績，之後的比賽也可以直接選他。`, { ok: '加入' }))) return;
          const np = { id: uid(), name: p.name };
          if (p.avatar) np.avatar = p.avatar;
          rid = S.savePlayer(np).id;
        }
        p.rosterId = rid;
        delete p.temp;
        delete p.avatar; // 之後照片以名冊為準
        save();
        toast(`「${p.name}」已加入名冊`);
      },
      myDeck: (el) => editDeckFlow(t, el.dataset.pid),
      podium: () => showPodium(t),
      toggleMask: () => {
        liveMask = !liveMask;
        setFlag('liveMask', liveMask ? '1' : null);
        route();
      },
      revealAll: async () => {
        if (!(await askConfirm('公開這場比賽所有人的牌組？公開後成員就不能再修改。', { ok: '公開' }))) return;
        S.revealDecks(t);
        toast('已公開全部牌組');
        route();
      },
      nextRound: () => {
        T.nextRound(t);
        save();
      },
      playoff: () => {
        T.startPlayoff(t);
        save();
      },
      rename: async () => {
        const nm = await askText('修改比賽名稱', t.name);
        if (nm && nm.trim()) {
          t.name = nm.trim().slice(0, 30);
          save();
        }
      },
      export: () => download(`${t.name}.json`, t),
      delete: async () => {
        if (!(await askConfirm(`確定要刪除「${t.name}」？刪除後無法復原。`, { ok: '刪除', danger: true }))) return;
        S.deleteTournament(t.id);
        careerCache = null;
        go('/');
      },
    },
  );
}

// ---------- 記分頁 ----------
const matchMode = {};
/** 每場比賽這局選的陀螺：{ s1, s2, n }（n = 選的時候已經打了幾局） */
const roundSel = {};
/**
 * 這一輪已經用過的陀螺（同一輪 3 顆不重複；3 顆都打完還沒分勝負才開始新的一輪）
 * 回傳 { used1: Set, used2: Set, drawPair: { b1, b2 } | null }
 */
function roundUsage(battles, deck1, deck2) {
  const decided = battles.filter((b) => b.side !== 0);
  const size1 = deck1?.length || 3;
  const size2 = deck2?.length || 3;
  const used = (key, size) => {
    const start = Math.floor(decided.length / size) * size;
    return new Set(decided.slice(start).map((b) => b[key]).filter(Boolean));
  };
  const last = battles[battles.length - 1];
  // 平手：同一組陀螺重打
  // 平手、失誤都還在同一局：預設同一組陀螺（只有真的平手才顯示「平手重打」提示）
  const drawPair = last && last.side === 0 ? { b1: last.b1, b2: last.b2, foul: isFoul(last) } : null;
  return { used1: used('b1', size1), used2: used('b2', size2), drawPair };
}
/** 這局雙方用牌組的第幾顆：剛點選過就用點選的；平手重打用同一組；否則選這一輪還沒用過的第一顆 */
function roundSelOf(tid, mid, battles, deck1, deck2) {
  const key = `${tid}/${mid}`;
  const { used1, used2, drawPair } = roundUsage(battles, deck1, deck2);
  const cur = roundSel[key];
  if (cur && cur.n === battles.length) return cur;
  const pick = (deck, used, drawRef) => {
    if (!deck) return 0;
    if (drawRef) {
      const i = deck.findIndex((x) => x.ref === drawRef);
      if (i >= 0) return i;
    }
    const i = deck.findIndex((x) => !used.has(x.ref));
    return i >= 0 ? i : 0;
  };
  const sel = { s1: pick(deck1, used1, drawPair?.b1), s2: pick(deck2, used2, drawPair?.b2), n: battles.length };
  roundSel[key] = sel;
  return sel;
}

function renderMatch(t, mid) {
  const st = T.getState(t);
  const m = st.matches.find((x) => x.id === mid);
  if (!S.isAdmin() || !m || (m.status !== 'ready' && m.status !== 'done')) return go(`/t/${t.id}`);

  const r = m.result;
  const mode = matchMode[`${t.id}/${mid}`] || (r && r.mode === 'quick' ? 'quick' : 'battle');
  const battles = r ? (r.mode === 'battle' ? r.battles : []) : m.live?.battles || [];
  const [s1, s2] = r && r.mode === 'quick' ? [r.score1, r.score2] : scoreFromBattles(battles);
  const target = m.target;
  const deck1 = deckOf(t, m.p1);
  const deck2 = deckOf(t, m.p2);
  const n1 = nameOf(t, m.p1);
  const n2 = nameOf(t, m.p2);
  const back = `/t/${t.id}`;

  const save = () => {
    S.saveTournament(t);
    careerCache = null;
    route();
  };
  const confirmAffect = async (mutate) => {
    const { lost, playoffCancelled } = T.previewChange(t, mid, mutate);
    if (playoffCancelled) return askConfirm('修改後積分前幾名會改變，已排好的決賽名單會取消，需要重新按「進入淘汰賽」。確定嗎？');
    return lost === 0 || askConfirm(`這會改變晉級結果，後續已記錄的 ${lost} 場比賽將被清除。確定嗎？`, { danger: true });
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
      const col = (side) =>
        `<div class="fin-col">${FINISH_ORDER.map((k) => `<button class="fin-btn fin-${k}" data-action="finish" data-side="${side}" data-type="${k}"><b>${FINISHES[k].name}</b><span>${FINISHES[k].zh} +${FINISHES[k].points}</span></button>`).join('')}</div>`;
      const sel = roundSelOf(t.id, mid, battles, deck1, deck2);
      const usage = roundUsage(battles, deck1, deck2);
      const pickSide = (side, deck, idx, name) => {
        const used = side === 1 ? usage.used1 : usage.used2;
        const pid = side === 1 ? m.p1 : m.p2;
        const swapBtn = `<button type="button" class="btn small rp-swapdeck" data-action="swapDeck" data-pid="${pid}">${deck ? '↻ 換陀螺' : '選牌組'}</button>`;
        if (!deck) return `<div class="rp-side"><div class="rp-name">${esc(name)}</div><div class="muted small">（未選牌組）</div>${swapBtn}</div>`;
        return `<div class="rp-side"><div class="rp-name">${esc(name)}</div>
          <div class="rp-beys">${deck
            .map((b, i) => {
              const done = used.has(b.ref) && i !== idx;
              return `<button type="button" class="rp-bey ${i === idx ? 'on' : ''} ${done ? 'used' : ''}" data-action="pickBey" data-side="${side}" data-i="${i}" title="${esc(b.entry?.name || '')}${done ? '（這一輪用過）' : ''}">${beyImg(b.entry, 'bey-md', b.photo)}</button>`;
            })
            .join('')}</div>
          <div class="rp-sel">${esc(deck[idx]?.entry?.name || '')}</div>${swapBtn}</div>`;
      };
      const roundBeys =
        deck1 || deck2
          ? `<div class="round-pick">
          <div class="rp-head">第 ${battles.filter((x) => x.side !== 0).length + 1} 局：點選雙方這局上場的陀螺${usage.drawPair && !usage.drawPair.foul ? '（平手重打，預設同一組）' : ''}<br><span class="tiny">這一輪用過的會變暗（還是可以選）；「↻ 換陀螺」可以換牌組裡的陀螺</span></div>
          <div class="rp-sides">${pickSide(1, deck1, sel.s1, n1)}<div class="rp-vs">VS</div>${pickSide(2, deck2, sel.s2, n2)}</div>
        </div>`
          : '';
      body = `${roundBeys}<p class="muted small center">每局結束後，點<b>獲勝方</b>的終結方式</p>
        <div class="fin-grid">${col(1)}${col(2)}</div>
        <div class="row2"><button class="btn" data-action="draw">平手・重打</button><button class="btn" data-action="undo" ${battles.length ? '' : 'disabled'}>↶ 復原</button></div>`;
    }
    if (battles.length) {
      const logBeys = (i) => {
        const find = (deck, ref) => (ref ? deck?.find((x) => x.ref === ref) || { ref } : null);
        const x1 = find(deck1, battles[i].b1);
        const x2 = find(deck2, battles[i].b2);
        if (!x1 && !x2) return '';
        const img = (x) => (x ? beyImg(x.entry || C.getBeyEntry(x.ref), 'bey-sm', x.photo) : '');
        return `<span class="log-beys">${img(x1)}${img(x2)}</span>`;
      };
      body += `<h3 class="section-title">對戰紀錄</h3><ol class="log">${battles
        .map((b, i) => {
          // 平手不算一局：平手那筆顯示成「第 N 局 平手」，重打後才是真正的第 N 局
          const no = battles.slice(0, i).filter((x) => x.side !== 0).length + 1;
          if (isFoul(b))
            return `<li class="log-foul"><span class="muted">第 ${no} 局</span><span>⚠ ${esc(b.foul === 1 ? n1 : n2)} 失誤</span>${logBeys(i)}${b.pen ? `<span class="fin fin-foul">${esc(b.foul === 1 ? n2 : n1)} +1</span>` : ''}</li>`;
          return b.side === 0
            ? `<li><span class="muted">第 ${no} 局</span><span>平手（重打）</span>${logBeys(i)}</li>`
            : `<li><span class="muted">第 ${no} 局</span><span>${esc(b.side === 1 ? n1 : n2)}</span>${logBeys(i)}<span class="fin fin-${b.type}">${FINISHES[b.type].name} +${FINISHES[b.type].points}</span></li>`;
        })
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

  const locked = T.isLocked(t, mid);
  if (locked) {
    body = `<div class="notice">決賽階段已經開始記分，預賽結果已鎖定，不能再修改。<br>（避免決賽名單和積分排名對不上）</div>
      <a class="btn block" href="#${back}">返回對戰表</a>`;
  }

  const lead1 = s1 > s2;
  const lead2 = s2 > s1;
  const canFoul = mode === 'battle' && !r && !locked && m.status === 'ready';
  foulWatch(t, m, battles);
  mount(
    `${topbar(T.matchLabel(m), { back, sub: t.name })}
    <main class="page match-page">
      <div class="scoreboard">
        <div class="sb-side ${lead1 ? 'lead' : ''} ${r && r.winner === m.p1 ? 'winner' : ''}">${playerAvatar(t, m.p1, 'av-lg')}<div class="sb-name">${esc(n1)}</div><div class="sb-score">${s1}</div>${canFoul ? foulBtn(battles, 1, 'foul') : ''}</div>
        <div class="sb-mid"><span>先到</span><b>${target}</b><span>分</span></div>
        <div class="sb-side ${lead2 ? 'lead' : ''} ${r && r.winner === m.p2 ? 'winner' : ''}">${playerAvatar(t, m.p2, 'av-lg')}<div class="sb-name">${esc(n2)}</div><div class="sb-score">${s2}</div>${canFoul ? foulBtn(battles, 2, 'foul') : ''}</div>
      </div>
      ${
        locked
          ? ''
          : `<div class="seg">
        <button class="${mode === 'battle' ? 'on' : ''}" data-action="mode" data-value="battle">逐局記分</button>
        <button class="${mode === 'quick' ? 'on' : ''}" data-action="mode" data-value="quick">直接輸入比分</button>
      </div>`
      }
      ${body}
    </main>`,
    {
      mode: (el) => {
        matchMode[`${t.id}/${mid}`] = el.dataset.value;
        route();
      },
      foul: (el) => recordFoul(t, mid, Number(el.dataset.side)),
      swapDeck: (el) => swapDeckFlow(t, mid, el.dataset.pid),
      pickBey: (el) => {
        const cur = roundSelOf(t.id, mid, battles, deck1, deck2);
        roundSel[`${t.id}/${mid}`] = { ...cur, [`s${el.dataset.side}`]: Number(el.dataset.i), n: battles.length };
        route();
      },
      finish: (el) => {
        vibrate();
        const sel = roundSelOf(t.id, mid, battles, deck1, deck2);
        const nb = { side: Number(el.dataset.side), type: el.dataset.type };
        if (deck1?.[sel.s1]) nb.b1 = deck1[sel.s1].ref;
        if (deck2?.[sel.s2]) nb.b2 = deck2[sel.s2].ref;
        const next = [...battles, nb];
        if (!battles.length) S.revealDecks(t, [m.p1, m.p2]);
        const w = battleWinner(next, target);
        if (w) {
          const [a, b] = scoreFromBattles(next);
          T.recordResult(t, mid, { score1: a, score2: b, mode: 'battle', battles: next });
        } else T.setLive(t, mid, next);
        save();
      },
      draw: () => {
        vibrate();
        const sel = roundSelOf(t.id, mid, battles, deck1, deck2);
        const nb = { side: 0 };
        if (deck1?.[sel.s1]) nb.b1 = deck1[sel.s1].ref;
        if (deck2?.[sel.s2]) nb.b2 = deck2[sel.s2].ref;
        if (!battles.length) S.revealDecks(t, [m.p1, m.p2]);
        T.setLive(t, mid, [...battles, nb]);
        save();
      },
      undo: async () => {
        if (r) {
          if (!(await confirmAffect((c) => T.clearResult(c, mid)))) return;
          T.clearResult(t, mid);
          T.setLive(t, mid, battles.slice(0, -1));
        } else T.setLive(t, mid, battles.slice(0, -1));
        save();
      },
      clear: async () => {
        if (!(await askConfirm('確定要清除這場的比分？', { ok: '清除', danger: true }))) return;
        if (!(await confirmAffect((c) => T.clearResult(c, mid)))) return;
        T.clearResult(t, mid);
        delete matchMode[`${t.id}/${mid}`];
        save();
      },
      q: (el) => {
        const inp = app.querySelector(`[data-q="${el.dataset.side}"]`);
        inp.value = Math.max(0, Math.min(99, (parseInt(inp.value, 10) || 0) + Number(el.dataset.d)));
      },
      saveQuick: async () => {
        const a = parseInt(app.querySelector('[data-q="1"]').value, 10);
        const b = parseInt(app.querySelector('[data-q="2"]').value, 10);
        const errEl = app.querySelector('[data-error]');
        const showErr = (msg) => {
          errEl.textContent = msg;
          errEl.hidden = false;
        };
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return showErr('請輸入 0 以上的整數');
        if (a === b) return showErr('比分不能相同，必須分出勝負');
        if (Math.max(a, b) < target && !(await askConfirm(`勝方還沒有到 ${target} 分，確定要這樣儲存嗎？`))) return;
        const res = { score1: a, score2: b, mode: 'quick' };
        if (!(await confirmAffect((c) => T.recordResult(c, mid, res)))) return;
        T.recordResult(t, mid, res);
        S.saveTournament(t);
        careerCache = null;
        go(back);
      },
    },
  );
}

// ---------- 大螢幕模式 ----------
let wakeLock = null;
async function keepAwake(on) {
  wantAwake = on;
  try {
    if (on && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    /* 不支援就算了 */
  }
}

// 手機切到背景再回來時，螢幕常亮會被系統取消：回來時重新要求（攝影機頁、大螢幕）
let wantAwake = false;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (wantAwake && !wakeLock) keepAwake(true);
  // 手機攝影：切回來時，如果相機被系統停掉或連線斷了，自動重新連線
  const sess = camPhone?.session;
  if (sess) {
    const ended = sess.stream?.getTracks().some((x) => x.readyState === 'ended');
    if (ended || !camPhone.connected) sess.reconnect().catch(() => {});
  }
});

function lastEvent(t, m) {
  const battles = m.result?.battles?.length ? m.result.battles : m.live?.battles || [];
  const b = battles[battles.length - 1];
  if (!b) return '';
  if (isFoul(b)) return `<span class="ev ev-foul">⚠ ${esc(nameOf(t, b.foul === 1 ? m.p1 : m.p2))} 失誤${b.pen ? `・${esc(nameOf(t, b.foul === 1 ? m.p2 : m.p1))} +1` : ''}</span>`;
  if (b.side === 0) return '<span class="ev">平手・重打</span>';
  const who = nameOf(t, b.side === 1 ? m.p1 : m.p2);
  return `<span class="ev">${esc(who)} <span class="fin fin-${b.type}">${FINISHES[b.type].name} +${FINISHES[b.type].points}</span></span>`;
}

/** 這場對戰兩位選手是否交換了 X Side／B Side（預設：先列的選手在左邊 X Side） */
const isSwapped = (t, m) => !!t.sides?.[m.id];

function liveMatchCard(t, m, hot) {
  const r = m.result;
  const [s1, s2] = r ? [r.score1, r.score2] : m.live ? scoreFromBattles(m.live.battles) : [0, 0];
  // 大螢幕大家都看得到：只顯示已公開的牌組
  const battles = r?.battles?.length ? r.battles : m.live?.battles || [];
  const lastB = battles[battles.length - 1];
  const deckRow = (id) => {
    if (!S.getDeck(t.id, id)?.revealed) return '';
    const deck = deckOf(t, id);
    if (!deck) return '';
    const usedRef = lastB ? (id === m.p1 ? lastB.b1 : lastB.b2) : null;
    return `<div class="lv-deck">${deck.map((b, i) => `<span class="mask-slot ${!r && b.ref === usedRef ? 'now' : ''}" data-no="${i + 1}">${beyImg(b.entry, '', b.photo)}</span>`).join('')}</div>`;
  };
  const fouls = (id) => (!r && m.status === 'ready' ? foulBtn(battles, id === m.p1 ? 1 : 2, S.isAdmin() ? 'lvFoul' : null, m.id) : '');
  const side = (id, sc, win, tag) => `<div class="lv-side ${win ? 'win' : ''}"><div class="lv-sidetag ${tag[0].toLowerCase()}">${tag}</div>${playerAvatar(t, id, 'av-live')}<div class="lv-name">${esc(nameOf(t, id))}</div><div class="lv-score">${sc}</div>${fouls(id)}${deckRow(id)}</div>`;
  const sw = isSwapped(t, m);
  const left = sw ? side(m.p2, s2, r && r.winner === m.p2, 'X SIDE') : side(m.p1, s1, r && r.winner === m.p1, 'X SIDE');
  const right = sw ? side(m.p1, s1, r && r.winner === m.p1, 'B SIDE') : side(m.p2, s2, r && r.winner === m.p2, 'B SIDE');
  const status = r ? `<span class="tag tag-done">${esc(nameOf(t, r.winner))} 獲勝</span>` : m.live ? '<span class="tag tag-live">● 進行中</span>' : '<span class="tag">等待開始</span>';
  return `<div class="lv-card ${hot ? 'hot' : ''} ${r ? 'done' : ''} ${S.isAdmin() && m.status === 'ready' && liveScoring === m.id ? 'scoring' : ''}">
    <div class="lv-top"><span>${esc(T.matchLabel(m))}</span><span class="muted">先到 ${m.target} 分</span></div>
    <div class="lv-vs">${left}<div class="lv-mid">${
      S.isAdmin() && m.status === 'ready' ? `<button class="lv-swap" data-action="lvSwap" data-mid="${m.id}" title="兩位選手交換 X Side／B Side">⇄ 換邊</button>` : ''
    }VS${
      S.isAdmin() && S.status().mode === 'cloud' && m.status === 'ready'
        ? `<button class="lv-cam-btn ${camStream ? 'on' : ''}" data-action="camOpen" title="手機攝影機">📹<small>${camStream ? '攝影機' : '手機攝影'}</small></button>`
        : ''
    }</div>${right}</div>
    <div class="lv-foot">${status}${lastEvent(t, m)}${
      S.isAdmin() && m.status === 'ready'
        ? `<span class="lv-actions"><button class="lv-intro ghost" data-action="lvToggle" data-mid="${m.id}">${liveScoring === m.id ? '收起記分' : '✎ 記分'}</button><button class="lv-intro" data-action="intro" data-mid="${m.id}">▶ 出場介紹</button></span>`
        : ''
    }</div>
    ${S.isAdmin() && m.status === 'ready' && liveScoring === m.id ? liveScorePanel(t, m, battles) : ''}
  </div>`;
}

/** 大螢幕上的記分面板（管理者）：每邊選這局的陀螺＋四種終結方式；中間平手、復原 */
let liveScoring = null;
function liveScorePanel(t, m, battles) {
  const deck1 = deckOf(t, m.p1);
  const deck2 = deckOf(t, m.p2);
  const sel = roundSelOf(t.id, m.id, battles, deck1, deck2);
  const usage = roundUsage(battles, deck1, deck2);
  const sideHtml = (side, deck, idx, used) => `<div class="lsp-side">
      ${
        deck
          ? `<div class="lsp-beys">${deck
              .map((b, i) => {
                const done = used.has(b.ref) && i !== idx;
                return `<button type="button" class="rp-bey mask-slot ${i === idx ? 'on' : ''} ${done ? 'used' : ''}" data-no="${i + 1}" data-action="lvPick" data-mid="${m.id}" data-side="${side}" data-i="${i}" title="${liveMask ? `第 ${i + 1} 顆` : esc(b.entry?.name || '')}">${beyImg(b.entry, 'bey-md', b.photo)}</button>`;
              })
              .join('')}</div>`
          : ''
      }
      <button type="button" class="btn small rp-swapdeck" data-action="lvSwapDeck" data-mid="${m.id}" data-pid="${side === 1 ? m.p1 : m.p2}">${deck ? '↻ 換陀螺' : '選牌組'}</button>
      <div class="lsp-fins">${FINISH_ORDER.map((k) => `<button class="fin-btn fin-${k}" data-action="lvFinish" data-mid="${m.id}" data-side="${side}" data-type="${k}"><b>${FINISHES[k].name}</b><span>${FINISHES[k].zh} +${FINISHES[k].points}</span></button>`).join('')}</div>
    </div>`;
  const sw = isSwapped(t, m);
  const sideA = sideHtml(1, deck1, sel.s1, usage.used1);
  const sideB = sideHtml(2, deck2, sel.s2, usage.used2);
  return `<div class="lv-score-panel">
    ${sw ? sideB : sideA}
    <div class="lsp-mid">
      <div class="muted small">第 ${battles.filter((x) => x.side !== 0).length + 1} 局<br>點<b>獲勝方</b>的終結方式</div>
      <button class="btn" data-action="lvDraw" data-mid="${m.id}">平手・重打</button>
      <button class="btn" data-action="lvUndo" data-mid="${m.id}" ${battles.length ? '' : 'disabled'}>↶ 復原</button>
    </div>
    ${sw ? sideA : sideB}
  </div>`;
}

// ---------- 手機攝影機（電腦端） ----------
let camHost = null; // 等待 / 連線中的工作階段
let camStream = null; // 收到的手機影像
let camVideo = null; // 一直留著的 <video>，重畫畫面時搬到新位置
let camRec = null; // 錄影中
let camRecTimer = null;
let camOverlay = {};
let camStateText = '';
let liveSideHidden = getFlag('liveSideHidden') === '1'; // 大螢幕右邊的排名是否收起
let liveMask = getFlag('liveMask') === '1'; // 大螢幕把陀螺遮起來（預設不遮）
let camTid = null; // 大螢幕目前顯示的比賽（手機遙控錄影時用來命名檔案）
// 攝影機畫面的顯示方式（記在這台電腦）：rot = 旋轉角度，fill = 填滿畫面
let camView = (() => {
  try {
    return { rot: 0, fill: false, size: 100, ...JSON.parse(localStorage.getItem('camView') || '{}') };
  } catch {
    return { rot: 0, fill: false, size: 100 };
  }
})();
function setCamView(v) {
  camView = { ...camView, ...v };
  try {
    localStorage.setItem('camView', JSON.stringify(camView));
  } catch {
    /* 忽略 */
  }
  applyCamView();
}
// 拉攝影機大小滑桿：即時改大小（不重畫整頁）
app.addEventListener('input', (e) => {
  if (e.target.matches?.('[data-camsize]')) setCamView({ size: Number(e.target.value) || 100 });
});
function applyCamView() {
  const wrap = app.querySelector('.lv-cam-wrap');
  if (wrap) wrap.style.setProperty('--cam-size', `${camView.size || 100}%`);
  if (!camVideo) return;
  camVideo.dataset.rot = String(camView.rot);
  camVideo.classList.toggle('fill', camView.fill);
}

function attachCamVideo() {
  const slot = app.querySelector('[data-camslot]');
  if (!slot || !camStream) return;
  if (!camVideo) {
    camVideo = document.createElement('video');
    camVideo.playsInline = true;
    camVideo.autoplay = true;
    camVideo.muted = true; // 電視上不播現場聲音（避免回音）；錄影會錄進去
    camVideo.className = 'lv-cam-video';
  }
  if (camVideo.srcObject !== camStream) camVideo.srcObject = camStream;
  slot.prepend(camVideo);
  applyCamView();
  camVideo.play().catch(() => {});
  updateRecTime();
}

function camBlock() {
  const o = camOverlay || {};
  return `<section class="lv-cam-wrap" style="--cam-size:${camView.size || 100}%">
    <div class="lv-cam" data-camslot>
      ${camRec ? '<span class="lv-rec">● REC <b data-rectime>00:00</b></span>' : ''}
      ${o.n1 ? `<div class="lv-cam-bar"><span>${esc(o.n1)}</span><b>${o.s1 ?? 0} : ${o.s2 ?? 0}</b><span>${esc(o.n2)}</span></div>` : ''}
    </div>
    <div class="lv-cam-ctl">
      <button class="btn ${camRec ? 'danger-solid' : 'primary'}" data-action="camRec">${camRec ? '⏹ 停止並存檔' : '⏺ 開始錄影'}</button>
      ${window.showDirectoryPicker ? `<button class="btn" data-action="camFolder">📁 ${CAM.folderName() ? `存到：${esc(CAM.folderName())}` : '選擇存檔資料夾'}</button>` : '<span class="muted small">影片會存到「下載」資料夾</span>'}
      <label class="cam-size" title="調整攝影機畫面大小">大小 <input type="range" min="30" max="100" step="5" value="${camView.size || 100}" data-camsize></label>
      <button class="btn" data-action="camRotate" title="手機拿直的或橫放時，把畫面轉正">↻ 旋轉</button>
      <button class="btn" data-action="camFill">${camView.fill ? '⤡ 顯示完整畫面' : '⤢ 填滿畫面'}</button>
      <span class="muted small" data-camstatus>${esc(camStateText)}</span>
      <button class="btn" data-action="camClose">✕ 中斷攝影機</button>
    </div>
  </section>`;
}

function updateRecTime() {
  clearInterval(camRecTimer);
  if (!camRec) return;
  const tick = () => {
    const el = app.querySelector('[data-rectime]');
    if (!el) return;
    const sec = Math.floor((Date.now() - camRec.startedAt) / 1000);
    el.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  };
  tick();
  camRecTimer = setInterval(tick, 1000);
}

/** 錄影疊加的比分條資料：記分中的那場 → 目前對戰 → 最近結束的一場 */
function overlayOf(t, st) {
  const actAt = (m) => Math.max(m.live?.at || 0, m.result?.at || 0);
  const m =
    st.matches.find((x) => x.id === liveScoring) ||
    st.matches.filter((x) => x.status === 'ready').sort((a, b) => actAt(b) - actAt(a))[0] ||
    st.matches.filter((x) => x.status === 'done').sort((a, b) => actAt(b) - actAt(a))[0];
  if (!m) return { title: t.name };
  const battles = m.result?.battles?.length ? m.result.battles : m.live?.battles || [];
  const [s1, s2] = m.result ? [m.result.score1, m.result.score2] : scoreFromBattles(battles);
  const deck1 = S.getDeck(t.id, m.p1)?.revealed ? deckOf(t, m.p1) : null;
  const deck2 = S.getDeck(t.id, m.p2)?.revealed ? deckOf(t, m.p2) : null;
  const sel = m.status === 'ready' ? roundSelOf(t.id, m.id, battles, deck1, deck2) : null;
  const last = battles[battles.length - 1];
  const n1 = nameOf(t, m.p1);
  const n2 = nameOf(t, m.p2);
  const event = last
    ? isFoul(last)
      ? `${last.foul === 1 ? n1 : n2} 失誤${last.pen ? `・${last.foul === 1 ? n2 : n1} +1` : ''}`
      : last.side === 0
        ? '平手・重打'
        : `${last.side === 1 ? n1 : n2} ${FINISHES[last.type].name} +${FINISHES[last.type].points}`
    : '';
  const decided = battles.filter((x) => x.side !== 0).length;
  const b1 = sel && deck1 ? deck1[sel.s1]?.entry?.name : '';
  const b2 = sel && deck2 ? deck2[sel.s2]?.entry?.name : '';
  // 比分條：左邊 X Side、右邊 B Side（換邊時跟著換）
  const sw = isSwapped(t, m);
  return {
    title: t.name,
    matchLabel: T.matchLabel(m),
    n1: sw ? n2 : n1,
    n2: sw ? n1 : n2,
    s1: sw ? s2 : s1,
    s2: sw ? s1 : s2,
    target: m.target,
    round: m.result ? `${T.matchLabel(m)}・比賽結束` : `${T.matchLabel(m)}・第 ${decided + 1} 局`,
    b1: sw ? b2 : b1,
    b2: sw ? b1 : b2,
    event,
    eventAt: m.result?.at || m.live?.at || 0,
  };
}

function camModalHtml(url) {
  return `<h3 class="modal-title">📹 連接手機攝影機</h3>
    <p class="muted small modal-note">用手機掃描 QR Code（手機要登入社團帳號），允許使用相機後，畫面就會出現在大螢幕上。<b>手機和電腦連同一個 Wi-Fi</b> 最順。</p>
    <div class="qr cam-qr" data-camqr></div>
    <input type="text" readonly value="${esc(url)}">
    <p class="center" data-camstatus>${esc(camStateText || '等待手機掃描…')}</p>
    <div class="modal-btns"><button class="btn" data-maction="cancel">取消</button><button class="btn primary" data-maction="ok">好</button></div>`;
}

async function openCamHost() {
  // 按這顆按鈕時順便確認存檔資料夾的權限（手機按結束錄影時電腦沒有人點，沒辦法再跳出詢問）
  CAM.ensureFolderPermission();
  try {
    if (!camHost) {
      camStateText = '等待手機掃描…';
      camHost = await CAM.hostSession({
        onStream: (stream) => {
          camStream = stream;
          startCamStats();
          if (document.querySelector('[data-camqr]')) closeModal();
          toast('📹 攝影機已連線', 3000);
          route();
        },
        // 手機按了開始／停止錄影
        onCommand: (action) => {
          if (!camStream) return;
          if ((action === 'start' && !camRec) || (action === 'stop' && camRec)) {
            toggleRecording(S.getTournament(camTid) || { name: '比賽' });
          } else camHost?.setRec(!!camRec, camRec?.startedAt);
        },
        onState: (state, text) => {
          camStateText = text;
          const el = document.querySelector('[data-camstatus]');
          if (el) el.textContent = text;
          if (state === 'failed') toast(`攝影機${text}。請確認手機和電腦在同一個 Wi-Fi，再請手機按「重新連線」。`, 6000);
        },
      });
    }
  } catch (err) {
    camHost = null;
    return toast(err.message, 5000);
  }
  if (camStream) return toast('攝影機已經連線；要換手機請先按「中斷攝影機」');
  showModal(camModalHtml(camHost.url), { ok: closeModal, cancel: closeModal });
  drawQr(modalRoot, '[data-camqr]', camHost.url);
}

/** 攝影機狀態列：每 2 秒顯示連線方式、延遲、畫面張數 */
let camStatsTimer = null;
function startCamStats() {
  clearInterval(camStatsTimer);
  camStatsTimer = setInterval(async () => {
    if (!camHost || !camStream) return clearInterval(camStatsTimer);
    const q = await camHost.stats?.().catch(() => null);
    if (!q) return;
    const parts = ['已連線', q.relay ? '經轉送伺服器（較慢）' : '直連'];
    if (q.rtt != null) parts.push(`延遲 ${q.rtt} ms`);
    if (q.fps != null) parts.push(`${Math.round(q.fps)} fps`);
    if (q.width) parts.push(`${q.width}×${q.height}`);
    camStateText = parts.join('・');
    const el = document.querySelector('[data-camstatus]');
    if (el) {
      el.textContent = camStateText;
      el.classList.toggle('cam-slow', !!q.relay || (q.rtt ?? 0) > 150);
    }
  }, 2000);
}

function closeCamHost() {
  clearInterval(camStatsTimer);
  camHost?.close();
  camHost = null;
  camStream?.getTracks().forEach((x) => x.stop());
  camStream = null;
  if (camVideo) camVideo.srcObject = null;
  camStateText = '';
}

async function toggleRecording(t) {
  if (!camStream) return;
  if (!camRec) {
    CAM.ensureFolderPermission();
    try {
      camRec = CAM.startRecording(camStream, () => {
        const o = camOverlay || {};
        // 最新一局的終結方式只在 5 秒內顯示
        return { ...o, event: o.event && Date.now() - (o.eventAt || 0) < 5000 ? o.event : '' };
      }, () => camView);
      toast('⏺ 開始錄影');
    } catch (err) {
      camRec = null;
      toast(`無法錄影：${err.message}`, 5000);
    }
    camHost?.setRec(!!camRec, camRec?.startedAt);
    route();
    return;
  }
  const rec = camRec;
  camRec = null;
  clearInterval(camRecTimer);
  camHost?.setRec(false);
  route();
  const { blob, ext } = await rec.stop();
  const o = camOverlay || {};
  const d = new Date(rec.startedAt);
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const name = [t.name, o.matchLabel, o.n1 && o.n2 ? `${o.n1}vs${o.n2}` : '', stamp].filter(Boolean).join('_');
  const msg = await CAM.saveVideo(blob, `${name}.${ext}`);
  toast(`💾 ${msg}（${Math.round(blob.size / 1024 / 1024)} MB）`, 6000);
}

// ---------- 手機攝影機（手機端） ----------
let camPhone = null;
/** 手機上的錄影按鈕與 REC 計時（狀態由電腦回傳） */
let phoneRecTimer = null;
function showPhoneRec() {
  const btn = app.querySelector('[data-camrecbtn]');
  const badge = app.querySelector('[data-camrec]');
  if (!btn || !camPhone) return;
  const on = !!camPhone.rec?.on;
  btn.disabled = !camPhone.connected;
  btn.textContent = on ? '⏹ 停止錄影' : '⏺ 開始錄影';
  btn.classList.toggle('primary', !on);
  btn.classList.toggle('danger-solid', on);
  badge.hidden = !on;
  clearInterval(phoneRecTimer);
  if (on && camPhone.rec.startedAt) {
    const tick = () => {
      const el = app.querySelector('[data-camrectime]');
      if (!el) return clearInterval(phoneRecTimer);
      const sec = Math.max(0, Math.floor((Date.now() - camPhone.rec.startedAt) / 1000));
      el.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    };
    tick();
    phoneRecTimer = setInterval(tick, 1000);
  }
}

function renderCamPhone(id) {
  mount(
    `<div class="cam-phone">
      <video class="cam-video" data-camvideo playsinline muted autoplay></video>
      <div class="cam-top"><span class="cam-dot"></span><span data-camstate>啟動相機中…</span></div>
      <div class="cam-rec" data-camrec hidden>● REC <b data-camrectime>00:00</b></div>
      <button class="btn primary block cam-recbtn" data-action="rec" data-camrecbtn disabled>⏺ 開始錄影</button>
      <div class="cam-bar">
        <button class="btn" data-action="flip">🔄 切換鏡頭</button>
        <button class="btn" data-action="retry">重新連線</button>
        <button class="btn danger" data-action="stop">結束</button>
      </div>
      <p class="cam-tip">請保持這個畫面開著、螢幕不要關閉。建議接電源、用腳架固定。</p>
      <p class="muted tiny center">版本 ${APP_VERSION}</p>
    </div>`,
    {
      flip: async () => {
        try {
          await camPhone?.session?.switchCamera();
        } catch (err) {
          toast(err.message, 4000);
        }
      },
      rec: async (el) => {
        const on = camPhone?.rec?.on;
        el.disabled = true;
        el.textContent = on ? '停止中…' : '開始中…';
        try {
          await camPhone?.session?.sendRec(on ? 'stop' : 'start');
        } catch (err) {
          toast(err.message, 4000);
        }
        // 等電腦回傳狀態；5 秒沒反應就恢復按鈕
        setTimeout(() => showPhoneRec(), 5000);
      },
      retry: async () => {
        try {
          await camPhone?.session?.reconnect();
        } catch (err) {
          toast(err.message, 4000);
        }
      },
      stop: () => {
        camPhone?.session?.close();
        camPhone = null;
        keepAwake(false);
        go('/');
      },
    },
  );
  const video = app.querySelector('[data-camvideo]');
  const setState = (state, text) => {
    const el = app.querySelector('[data-camstate]');
    if (el) el.textContent = text;
    app.querySelector('.cam-phone')?.setAttribute('data-state', state);
  };
  keepAwake(true);
  if (camPhone?.id === id && camPhone.session) {
    video.srcObject = camPhone.session.stream;
    video.play().catch(() => {});
    showPhoneRec();
    return;
  }
  camPhone?.session?.close();
  camPhone = { id, session: null, rec: { on: false }, connected: false };
  const onState = (state, text) => {
    if (camPhone) camPhone.connected = state === 'connected';
    setState(state, text);
    showPhoneRec();
  };
  const onRec = (rec) => {
    if (!camPhone) return;
    camPhone.rec = rec;
    showPhoneRec();
  };
  CAM.cameraSession(id, { video, onState, onRec })
    .then((session) => {
      if (camPhone?.id === id) camPhone.session = session;
      else session.close();
    })
    .catch((err) => {
      const msg = err?.name === 'NotAllowedError' ? '沒有相機權限：請在瀏覽器設定允許這個網站使用相機和麥克風' : err.message;
      setState('failed', msg);
    });
}

/** 大螢幕記一局：side 0 = 平手 */
function liveRecord(t, mid, side, type) {
  const st = T.getState(t);
  const m = st.matches.find((x) => x.id === mid);
  if (!m || m.status !== 'ready') return;
  vibrate();
  const battles = m.live?.battles || [];
  const deck1 = deckOf(t, m.p1);
  const deck2 = deckOf(t, m.p2);
  const sel = roundSelOf(t.id, mid, battles, deck1, deck2);
  const nb = side ? { side, type } : { side: 0 };
  if (deck1?.[sel.s1]) nb.b1 = deck1[sel.s1].ref;
  if (deck2?.[sel.s2]) nb.b2 = deck2[sel.s2].ref;
  if (!battles.length) S.revealDecks(t, [m.p1, m.p2]);
  const next = [...battles, nb];
  if (side && battleWinner(next, m.target)) {
    const [a, b] = scoreFromBattles(next);
    T.recordResult(t, mid, { score1: a, score2: b, mode: 'battle', battles: next });
    liveScoring = null;
  } else T.setLive(t, mid, next);
  S.saveTournament(t);
  careerCache = null;
  route();
}

/** 記一次失誤（比賽頁和大螢幕共用）；同一局滿 2 次對手 +1 分 */
function recordFoul(t, mid, side) {
  const st = T.getState(t);
  const m = st.matches.find((x) => x.id === mid);
  if (!m || m.status !== 'ready' || (side !== 1 && side !== 2)) return;
  vibrate();
  const battles = m.live?.battles || [];
  const deck1 = deckOf(t, m.p1);
  const deck2 = deckOf(t, m.p2);
  const sel = roundSelOf(t.id, mid, battles, deck1, deck2);
  const nb = makeFoul(battles, side);
  if (deck1?.[sel.s1]) nb.b1 = deck1[sel.s1].ref;
  if (deck2?.[sel.s2]) nb.b2 = deck2[sel.s2].ref;
  if (!battles.length) S.revealDecks(t, [m.p1, m.p2]);
  const next = [...battles, nb];
  if (nb.pen && battleWinner(next, m.target)) {
    const [a, b] = scoreFromBattles(next);
    T.recordResult(t, mid, { score1: a, score2: b, mode: 'battle', battles: next });
    liveScoring = null;
  } else T.setLive(t, mid, next);
  S.saveTournament(t);
  careerCache = null;
  route();
}

/** 比賽中換牌組的陀螺（管理者）；換完這局的選擇重新計算 */
async function swapDeckFlow(t, mid, pid) {
  await editDeckFlow(t, pid);
  delete roundSel[`${t.id}/${mid}`];
  route();
}

/** 計分板上的失誤按鈕＋燈號（action 為 null 時只顯示燈號） */
function foulBtn(battles, side, action, mid = '') {
  const n = foulCount(battles, side);
  const dots = Array.from({ length: FOUL_LIMIT }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
  if (!action) return n ? `<div class="foul-btn view"><span class="foul-dots">${dots}</span>失誤</div>` : '';
  return `<button type="button" class="foul-btn ${n ? 'warn' : ''}" data-action="${action}" data-side="${side}" ${mid ? `data-mid="${mid}"` : ''} title="同一局失誤 ${FOUL_LIMIT} 次，對手 +1 分">⚠ 失誤 <span class="foul-dots">${dots}</span></button>`;
}

/** 看到新的失誤紀錄就跳警告（記錄的裝置和大螢幕都會跳） */
const foulSeen = new Map();
function foulWatch(t, m, battles) {
  const key = `${t.id}/${m.id}`;
  const prev = foulSeen.get(key);
  foulSeen.set(key, battles.length);
  if (prev === undefined || battles.length <= prev) return;
  const last = battles[battles.length - 1];
  if (!isFoul(last)) return;
  const who = nameOf(t, last.foul === 1 ? m.p1 : m.p2);
  const opp = nameOf(t, last.foul === 1 ? m.p2 : m.p1);
  showFoulAlert(who, last.pen ? opp : null, last.pen ? FOUL_LIMIT : foulCount(battles, last.foul));
}

let foulTimer = null;
function showFoulAlert(who, penTo, count) {
  document.querySelector('.foul-alert')?.remove();
  clearTimeout(foulTimer);
  const el = document.createElement('div');
  el.className = `foul-alert ${penTo ? 'pen' : ''}`;
  el.innerHTML = `<div class="fa-tape top"></div>
    <div class="fa-box">
      <div class="fa-icon">⚠</div>
      <div class="fa-title">${penTo ? 'PENALTY!' : 'FOUL!'}</div>
      <div class="fa-who">${esc(who)} 失誤 <b>${count} / ${FOUL_LIMIT}</b></div>
      ${penTo ? `<div class="fa-pen">${esc(penTo)} ＋1 分！</div>` : '<div class="fa-sub">再失誤一次，對手得 1 分</div>'}
    </div>
    <div class="fa-tape bottom"></div>`;
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
  foulTimer = setTimeout(() => el.remove(), penTo ? 3200 : 2400);
  foulSound(!!penTo);
}

/** 警報聲：嗚～嗚～警笛，罰分時再加一聲低沉的蜂鳴 */
let foulAudio = null;
function foulSound(pen) {
  try {
    foulAudio ??= new (window.AudioContext || window.webkitAudioContext)();
    const a = foulAudio;
    if (a.state === 'suspended') a.resume();
    const t0 = a.currentTime + 0.02;
    const out = a.createGain();
    out.gain.value = 0.22;
    out.connect(a.destination);
    const reps = pen ? 3 : 2;
    for (let i = 0; i < reps; i++) {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = 'square';
      const s = t0 + i * 0.42;
      o.frequency.setValueAtTime(880, s);
      o.frequency.linearRampToValueAtTime(1320, s + 0.18);
      o.frequency.linearRampToValueAtTime(880, s + 0.36);
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(1, s + 0.02);
      g.gain.setValueAtTime(1, s + 0.33);
      g.gain.linearRampToValueAtTime(0, s + 0.38);
      o.connect(g).connect(out);
      o.start(s);
      o.stop(s + 0.4);
    }
    if (pen) {
      const s = t0 + reps * 0.42;
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(110, s);
      g.gain.setValueAtTime(1.2, s);
      g.gain.exponentialRampToValueAtTime(0.01, s + 0.9);
      o.connect(g).connect(out);
      o.start(s);
      o.stop(s + 0.92);
    }
  } catch {
    // 不支援音效就算了
  }
}

let introPlayed = '';
function renderLive(t, params = new URLSearchParams()) {
  const st = T.getState(t);
  keepAwake(true);
  const actAt = (m) => Math.max(m.live?.at || 0, m.result?.at || 0);
  const ready = st.matches.filter((m) => m.status === 'ready').sort((a, b) => actAt(b) - actAt(a));
  const recent = st.matches
    .filter((m) => m.status === 'done')
    .sort((a, b) => actAt(b) - actAt(a))
    .slice(0, 6);
  const hotId = [...ready, ...recent].sort((a, b) => actAt(b) - actAt(a))[0]?.id;
  const justDone = recent.filter((m) => Date.now() - actAt(m) < 60_000 && !ready.length);

  let main = '';
  if (st.finished) main += `<div class="lv-champ">${playerAvatar(t, st.champion, 'av-champ')}<div><div class="lv-champ-l">🏆 冠軍</div><div class="lv-champ-n">${esc(nameOf(t, st.champion))}</div></div></div>`;
  else if (st.action?.type === 'nextRound') main += `<div class="lv-wait">第 ${t.swissRound} 輪結束，等待產生第 ${st.action.round} 輪配對…</div>`;
  else if (st.action?.type === 'startPlayoff') main += `<div class="lv-wait">預賽結束！前 ${st.action.count} 名即將進入${st.action.count === 2 ? '冠軍戰' : '淘汰賽'}</div>`;

  const showNow = ready.length ? ready : justDone;
  for (const m of showNow) foulWatch(t, m, m.result?.battles?.length ? m.result.battles : m.live?.battles || []);
  if (showNow.length) main += `<h2 class="lv-h">${ready.length ? '目前對戰' : '剛剛結束'}</h2><div class="lv-grid">${showNow.map((m) => liveMatchCard(t, m, m.id === hotId)).join('')}</div>`;
  const others = recent.filter((m) => !showNow.includes(m));
  if (others.length)
    main += `<h2 class="lv-h">最近結果</h2><div class="lv-recent">${others
      .map(
        (m) =>
          `<div class="lv-res"><span class="lv-res-n ${m.winner === m.p1 ? 'w' : ''}">${playerAvatar(t, m.p1, 'av-sm')}${esc(nameOf(t, m.p1))}</span><b>${m.result.score1} : ${m.result.score2}</b><span class="lv-res-n r ${m.winner === m.p2 ? 'w' : ''}">${esc(nameOf(t, m.p2))}${playerAvatar(t, m.p2, 'av-sm')}</span></div>`,
      )
      .join('')}</div>`;

  let side = '';
  if (st.ranking) {
    side = `<h2 class="lv-h">最終名次</h2><ol class="lv-rank">${st.ranking.map((r) => `<li>${rankBadge(r.place)}${playerAvatar(t, r.id, 'av-sm')}<span>${esc(nameOf(t, r.id))}</span></li>`).join('')}</ol>`;
  } else if (st.standings) {
    side = `<h2 class="lv-h">${st.playoff.length ? '預賽積分' : '目前排名'}</h2>${standingsTable(t, st, { compact: true })}`;
  } else {
    const alive = st.liveElim.filter((r) => !r.eliminated);
    const out = st.liveElim.filter((r) => r.eliminated);
    side = `<h2 class="lv-h">晉級中</h2><div class="lv-alive">${alive.map((r) => `<span class="pill">${playerAvatar(t, r.id, 'av-sm')}${esc(nameOf(t, r.id))}</span>`).join('')}</div>`;
    if (out.length) side += `<h2 class="lv-h">已淘汰</h2><ol class="lv-rank">${out.map((r) => `<li>${rankBadge(r.place)}${playerAvatar(t, r.id, 'av-sm')}<span>${esc(nameOf(t, r.id))}</span></li>`).join('')}</ol>`;
  }

  const stt = S.status();
  const syncText = stt.mode === 'cloud' ? (stt.offline ? '○ 離線中' : '● 即時同步中') : '本機模式（不會即時同步）';
  const stage = st.finished ? '比賽結束' : t.format === 'swiss' ? `第 ${t.swissRound} / ${t.settings.swissRounds} 輪` : `已完成 ${st.doneCount} 場`;
  mount(
    `<div class="live ${liveMask ? 'mask-beys' : ''}">
      <header class="live-head">
        <a class="live-exit" href="#/t/${t.id}" title="離開大螢幕模式">‹</a>
        <div class="live-title"><h1>${esc(t.name)}</h1><small>${esc(settingsLine(t))}・${esc(stage)}</small></div>
        <span class="live-sync ${stt.mode === 'cloud' && !stt.offline ? 'on' : ''}">${syncText}</span>
        <button class="live-fs live-side-btn ${liveMask ? 'on' : ''}" data-action="toggleMask" title="把陀螺遮起來，避免投影時被看到">🙈 遮住陀螺${liveMask ? ' ✓' : ''}</button>
        <button class="live-fs live-side-btn ${liveSideHidden ? '' : 'on'}" data-action="toggleSide" title="顯示／隱藏右邊的排名">📊 排名${liveSideHidden ? '' : ' ✓'}</button>
        ${document.fullscreenEnabled ? '<button class="live-fs" data-action="fullscreen" title="全螢幕">⛶</button>' : ''}
      </header>
      <div class="live-body ${liveSideHidden ? 'no-side' : ''}">
        <section class="live-main">${camStream ? camBlock() : ''}${main || '<div class="lv-wait">等待比賽開始…</div>'}</section>
        <aside class="live-side">${side}</aside>
      </div>
    </div>`,
    {
      toggleMask: () => {
        liveMask = !liveMask;
        setFlag('liveMask', liveMask ? '1' : null);
        route();
      },
      lvFoul: (el) => recordFoul(t, el.dataset.mid, Number(el.dataset.side)),
      lvSwapDeck: (el) => swapDeckFlow(t, el.dataset.mid, el.dataset.pid),
      toggleSide: () => {
        liveSideHidden = !liveSideHidden;
        setFlag('liveSideHidden', liveSideHidden ? '1' : null);
        route();
      },
      fullscreen: () => {
        if (document.fullscreenElement) document.exitFullscreen?.();
        else document.documentElement.requestFullscreen?.().catch(() => {});
      },
      intro: (el) => {
        const m = st.matches.find((x) => x.id === el.dataset.mid);
        if (m) startIntro(t, m);
      },
      camOpen: () => openCamHost(),
      camRec: () => toggleRecording(t),
      camFolder: async () => {
        try {
          const name = await CAM.chooseFolder();
          toast(`影片會自動存到「${name}」`);
          route();
        } catch (err) {
          if (err?.name !== 'AbortError') toast(err.message, 5000);
        }
      },
      camRotate: () => setCamView({ rot: (camView.rot + 90) % 360 }),
      camFill: (el) => {
        setCamView({ fill: !camView.fill });
        el.textContent = camView.fill ? '⤡ 顯示完整畫面' : '⤢ 填滿畫面';
      },
      camClose: async () => {
        if (camRec && !(await askConfirm('正在錄影，確定要中斷攝影機？錄到一半的影片會先存檔。', { ok: '中斷' }))) return;
        if (camRec) await toggleRecording(t);
        closeCamHost();
        route();
      },
      lvSwap: (el) => {
        const mid = el.dataset.mid;
        t.sides = { ...(t.sides || {}), [mid]: !t.sides?.[mid] };
        if (!t.sides[mid]) delete t.sides[mid];
        S.saveTournament(t);
        route();
      },
      lvToggle: (el) => {
        liveScoring = liveScoring === el.dataset.mid ? null : el.dataset.mid;
        route();
      },
      lvPick: (el) => {
        const m = st.matches.find((x) => x.id === el.dataset.mid);
        const battles = m.live?.battles || [];
        const cur = roundSelOf(t.id, m.id, battles, deckOf(t, m.p1), deckOf(t, m.p2));
        roundSel[`${t.id}/${m.id}`] = { ...cur, [`s${el.dataset.side}`]: Number(el.dataset.i), n: battles.length };
        route();
      },
      lvFinish: (el) => liveRecord(t, el.dataset.mid, Number(el.dataset.side), el.dataset.type),
      lvDraw: (el) => liveRecord(t, el.dataset.mid, 0),
      lvUndo: (el) => {
        const m = st.matches.find((x) => x.id === el.dataset.mid);
        const battles = m.live?.battles || [];
        if (!battles.length) return;
        T.setLive(t, m.id, battles.slice(0, -1));
        S.saveTournament(t);
        careerCache = null;
        route();
      },
    },
  );
  camOverlay = overlayOf(t, st);
  camTid = t.id;
  attachCamVideo();
  // 從比賽頁帶 ?intro=場次 進來：直接播放
  const want = params.get('intro');
  if (want && introPlayed !== `${t.id}/${want}`) {
    introPlayed = `${t.id}/${want}`;
    const m = st.matches.find((x) => x.id === want && x.status === 'ready');
    history.replaceState(null, '', `#/t/${t.id}/live`);
    if (m) startIntro(t, m);
  }
}

// ---------- 同步與備份 ----------
/** 設定頁：手機攝影機的轉送伺服器（讓手機和電腦在不同網路也能連線） */
function turnCard() {
  const t = S.turnConfig() || {};
  return `<section class="card"><label class="label">手機攝影機：不同網路連線</label>
    <p class="muted small">手機和電腦在<b>同一個 Wi-Fi</b> 時不用設定。要讓手機用行動網路（4G/5G）也能連，需要填一組「轉送伺服器（TURN）」帳號，影像會經由它轉傳。</p>
    <p class="muted small">免費申請：<a class="link" href="https://www.expressturn.com/" target="_blank" rel="noopener">ExpressTURN</a>（每月 1TB 免費）。登入後在後台可以看到伺服器網址、帳號、密碼，照著填進來。</p>
    <div class="stack">
      <input type="text" data-turn="url" placeholder="伺服器網址，例如 turn:relay1.expressturn.com:3478" value="${esc(t.url || '')}" autocomplete="off">
      <input type="text" data-turn="username" placeholder="帳號（Username）" value="${esc(t.username || '')}" autocomplete="off">
      <input type="password" data-turn="credential" placeholder="密碼（Password / Credential）" value="${esc(t.credential || '')}" autocomplete="new-password">
      <div class="row2"><button class="btn" data-action="testTurn">測試</button><button class="btn primary" data-action="saveTurn">儲存</button></div>
      <p class="muted small" data-turn-result>${t.url ? '● 已設定，手機可以用不同網路連線' : '○ 尚未設定：只能在同一個網路下連線'}</p>
      <p class="muted tiny">帳密只存在社團資料裡，只有社團成員讀得到。網址清空後按儲存，就會取消設定。</p>
    </div>
  </section>`;
}
const readTurnForm = () => {
  const v = (k) => document.querySelector(`[data-turn="${k}"]`)?.value.trim() || '';
  // 網址自動整理成 turn:主機:埠 的格式（少了 turn: 或多了引號都沒關係）
  const url = v('url').split(/[\s,;]+/).map(CAM.normalizeTurnUrl).filter(Boolean).join(', ');
  const el = document.querySelector('[data-turn="url"]');
  if (el && url) el.value = url;
  return { url, username: v('username'), credential: v('credential') };
};

function renderSettings(page = 'sync') {
  const st = S.status();
  let cloudCard;
  if (!st.configured) {
    cloudCard = `<p>目前是<b>本機模式</b>：資料只存在這台裝置。</p>
      <p class="muted small">要讓手機和電腦同步，需要先設定 Firebase（見專案中的 FIREBASE.md）。</p>`;
  } else if (st.user) {
    cloudCard = `<div class="acct">${st.user.photo ? `<span class="av av-md"><img src="${esc(st.user.photo)}" alt="" referrerpolicy="no-referrer"></span>` : avatarHtml(st.user.name, null, 'av-md')}
        <div><b>${esc(st.user.name || '')}</b><div class="muted small">${esc(st.user.email || '')}</div></div></div>
      <p class="sync-line ${st.offline ? 'off' : 'on'}">${st.offline ? '○ 目前離線：資料先存在這台裝置，恢復連線後自動同步' : '● 已連線：資料即時同步到雲端'}</p>
      <p class="muted small">在電腦上用同一個 Google 帳號登入，就能看到一樣的比賽與名冊。比賽頁的「📺 開啟大螢幕」可以進入大螢幕模式。</p>
      <button class="btn block" data-action="signout">登出</button>`;
  } else {
    cloudCard = `<p>目前是<b>本機模式</b>：資料只存在這台裝置。</p>
      <p class="muted small">登入 Google 帳號後，資料會上傳到雲端，手機和電腦即時同步。</p>
      ${inAppNotice()}
      <button class="btn primary block" data-action="signin">使用 Google 帳號登入</button>`;
  }
  const pending = S.pendingLocalUpload();
  const inClub = st.mode === 'cloud' && st.me;
  const admin = S.isAdmin();
  let clubCard = '';
  if (inClub) {
    const players = S.listPlayers();
    const memberRows = S.listMembers()
      .map((m) => {
        const self = m.uid === S.myUid();
        const ownerName = (p) => {
          if (!p.ownerUid || p.ownerUid === m.uid) return '';
          const o = S.listMembers().find((x) => x.uid === p.ownerUid);
          return `（目前是 ${o?.name || '其他成員'}）`;
        };
        const opts = [`<option value="">（未連結玩家）</option>`]
          .concat(players.map((p) => `<option value="${p.id}" ${p.id === m.playerId ? 'selected' : ''}>${esc(p.name)}${esc(ownerName(p))}</option>`))
          .join('');
        const linked = m.playerId ? S.getPlayer(m.playerId) : null;
        return `<li class="member-row">
          ${m.photo ? `<span class="av av-md"><img src="${esc(m.photo)}" alt="" referrerpolicy="no-referrer"></span>` : avatarHtml(m.name, null, 'av-md')}
          <div class="p-main"><div class="p-name">${esc(m.name || m.email || '成員')}${self ? ' <span class="tag-me">我</span>' : ''} <span class="tag-role ${m.role}">${m.role === 'admin' ? '管理者' : '成員'}</span></div>
            <div class="muted small">${esc(m.email || '')}</div>
            ${
              admin
                ? `<select class="member-link" data-link="${m.uid}" aria-label="連結到名冊玩家">${opts}</select>`
                : `<div class="muted small">${linked ? `玩家：${esc(linked.name)}` : '尚未連結玩家'}</div>`
            }
          </div>
          ${
            admin && !self
              ? `<div class="member-actions"><button class="btn small" data-action="toggleRole" data-uid="${m.uid}">${m.role === 'admin' ? '改為成員' : '設為管理者'}</button>
                 <button class="btn small danger" data-action="kick" data-uid="${m.uid}">移出</button></div>`
              : ''
          }
        </li>`;
      })
      .join('');
    clubCard = `<section class="card">
      ${
        admin
          ? `<label class="label">邀請朋友加入</label><p class="muted small">把邀請連結傳給朋友，或讓他用手機掃 QR Code。對方用 Google 帳號登入後就會加入社團。</p>
        <div class="invite-box">
          <div class="qr" data-qr></div>
          <input type="text" readonly value="${esc(S.inviteLink())}" data-invite>
          <div class="row2"><button class="btn" data-action="copyInvite">複製連結</button><button class="btn" data-action="shareInvite">分享</button></div>
          <div class="row2"><button class="btn small" data-action="renameClub">修改社團名稱</button><button class="btn small" data-action="newInvite">重新產生連結</button></div>
          <p class="muted tiny">重新產生後，舊的邀請連結就不能再用來加入（已加入的人不受影響）。</p>
        </div>`
          : `<label class="label">我的身分</label><p class="muted small">你是社團成員：可以管理自己的資料和陀螺盒，查看所有比賽。比賽和比分由管理者記錄。</p>`
      }
    </section>
    <section class="card"><label class="label">成員（${S.listMembers().length}）</label>
      <ul class="member-list">${memberRows}</ul>
      ${admin ? '' : '<button class="btn block danger" data-action="leave">離開社團</button>'}
    </section>`;
  }
  // 社團頁：邀請、成員、攝影機連線；同步與備份頁：帳號、上傳、備份、清除
  if (page === 'club' && !inClub) return go('/settings');
  const isClub = page === 'club';
  const errBox = st.error ? `<div class="notice error-box">${esc(st.error)}</div>` : '';
  const body = isClub
    ? `${errBox}${clubCard}${battleTracksCard()}${admin ? turnCard() : ''}`
    : `${errBox}
      <section class="card"><label class="label">帳號</label>${cloudCard}</section>
      ${inClub ? '' : battleTracksCard()}
      ${
        pending
          ? `<section class="card"><label class="label">這台裝置的本機資料</label>
        <p>還有 ${pending.tournaments} 場比賽、${pending.players} 位玩家尚未上傳到雲端。</p>
        <button class="btn primary block" data-action="upload">上傳到雲端</button></section>`
          : ''
      }
      ${
        admin
          ? `<section class="card"><label class="label">完整備份</label>
        <p class="muted small">把所有比賽、玩家名冊、陀螺盒和照片存成一個檔案。匯入時同名玩家會自動合併。</p>
        <div class="stack">
          <button class="btn block" data-action="export">匯出完整備份</button>
          <label class="btn block">匯入備份檔<input type="file" accept="application/json,.json" hidden data-import></label>
        </div>
      </section>
      <section class="card"><label class="label">清除資料</label>
        <p class="muted small">清除測試用的資料。${st.mode === 'cloud' ? '會從社團雲端刪除，所有成員都會一起看不到。' : ''}刪除後無法復原，建議先匯出備份。</p>
        <div class="stack">
          <button class="btn block danger" data-action="clearT">刪除所有比賽（保留玩家名冊）</button>
          <button class="btn block danger" data-action="clearAll">刪除所有比賽和玩家名冊</button>
        </div>
      </section>`
          : ''
      }
      <p class="muted tiny center">陀螺資料來源：<a class="link" href="${C.SOURCE_URL}" target="_blank" rel="noopener">${C.SOURCE_NAME}</a>（經站長同意）</p>`;
  mount(
    `${topbar(isClub ? teamName() : '同步與備份', { back: '/', sub: isClub ? `${S.listMembers().length} 位成員` : '' })}${isClub ? teamTabs('club') : ''}
    <main class="page">${body}</main>`,
    {
      saveTurn: async () => {
        const turn = readTurnForm();
        try {
          await S.saveTurn(turn.url ? turn : null);
          toast(turn.url ? '已儲存轉送伺服器' : '已清除轉送伺服器');
        } catch (err) {
          toast('儲存失敗：' + err.message);
        }
      },
      testTurn: async () => {
        const turn = readTurnForm();
        if (!turn.url) return toast('請先填寫伺服器網址');
        const out = document.querySelector('[data-turn-result]');
        out.textContent = '測試中…（最多 8 秒）';
        out.className = 'muted small';
        try {
          const ok = await CAM.testTurn(turn);
          out.textContent = ok ? '✅ 可以使用：不同網路也能連線' : '❌ 連不上：請檢查網址、帳號和密碼';
          out.className = `small ${ok ? 'ok-text' : 'err-text'}`;
        } catch (err) {
          out.textContent = '❌ ' + err.message;
          out.className = 'small err-text';
        }
      },
      signin: () => S.signIn(),
      copyHere: () => copyHere(),
      signout: async () => {
        if (!(await askConfirm('確定要登出？登出後這台裝置會切換成本機模式。', { ok: '登出' }))) return;
        await S.signOut();
      },
      upload: async () => {
        try {
          const r = await S.uploadLocalToCloud();
          careerCache = null;
          toast(`已上傳 ${r.tournaments} 場比賽、${r.players} 位玩家`);
          route();
        } catch (err) {
          toast('上傳失敗：' + err.message);
        }
      },
      clearT: async () => {
        const n = S.listTournaments().length;
        if (!n) return toast('目前沒有比賽');
        if (!(await askConfirm(`確定要刪除全部 ${n} 場比賽？玩家名冊會保留，但生涯戰績會歸零。`, { ok: '刪除', danger: true }))) return;
        if (!(await askConfirm('再次確認：刪除後無法復原，確定刪除？', { ok: '確定刪除', danger: true }))) return;
        await S.clearAll(['tournaments']);
        careerCache = null;
        toast(`已刪除 ${n} 場比賽`);
        route();
      },
      clearAll: async () => {
        const n = S.listTournaments().length;
        const m = S.listPlayers().length;
        if (!n && !m) return toast('目前沒有資料');
        if (!(await askConfirm(`確定要刪除全部 ${n} 場比賽和 ${m} 位玩家（含照片）？`, { ok: '刪除', danger: true }))) return;
        if (!(await askConfirm('再次確認：刪除後無法復原，確定刪除？', { ok: '確定刪除', danger: true }))) return;
        await S.clearAll(['tournaments', 'players']);
        careerCache = null;
        toast('已清除所有資料');
        route();
      },
      export: () => {
        const d = new Date();
        download(`陀螺計分備份-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`, S.exportAll());
      },
      ...battleTrackHandlers(),
      bgmStop: () => BGM.stopPreview(),
      '@change': async (el) => {
        if (await onBattleFile(el)) return;
        if (el.matches('[data-link]')) {
          const target = el.value ? S.getPlayer(el.value) : null;
          if (target?.ownerUid && target.ownerUid !== el.dataset.link) {
            const o = S.listMembers().find((x) => x.uid === target.ownerUid);
            if (!(await askConfirm(`「${target.name}」目前連結到 ${o?.name || '其他成員'}。改連給這位成員後，${o?.name || '原本的成員'} 會變成未連結。確定嗎？`))) {
              route();
              return;
            }
          }
          try {
            await S.linkMember(el.dataset.link, el.value || null);
            toast(el.value ? `已連結到「${S.getPlayer(el.value)?.name}」` : '已取消連結');
          } catch (err) {
            toast(err.message, 5000);
          }
          return;
        }
        if (!el.matches('[data-import]') || !el.files?.[0]) return;
        try {
          const r = await S.importData(JSON.parse(await el.files[0].text()));
          careerCache = null;
          toast(r.tournaments || r.players || !r.beys ? `已匯入 ${r.tournaments} 場比賽、${r.players} 位玩家${r.beys ? `、${r.beys} 張陀螺圖片` : ''}` : `已匯入 ${r.beys} 張陀螺圖片`, 4000);
          route();
        } catch (err) {
          toast('匯入失敗：' + err.message, 5000);
        }
      },
      copyInvite: async () => {
        const link = S.inviteLink();
        try {
          await navigator.clipboard.writeText(link);
          toast('已複製邀請連結');
        } catch {
          const inp = app.querySelector('[data-invite]');
          inp.select();
          toast('請長按連結複製');
        }
      },
      shareInvite: async () => {
        const link = S.inviteLink();
        if (navigator.share) {
          try {
            await navigator.share({ title: `加入「${st.club?.name || '陀螺社團'}」`, text: '用這個連結加入陀螺社團，登入 Google 帳號就能加入：', url: link });
          } catch {
            /* 使用者取消 */
          }
        } else handlers.copyInvite();
      },
      renameClub: async () => {
        const name = await askText('社團名稱', st.club?.name || '');
        if (!name) return;
        await S.renameClub(name);
        toast('社團名稱已更新');
      },
      newInvite: async () => {
        if (!(await askConfirm('重新產生邀請連結？舊的連結就不能再用來加入了。', { ok: '重新產生' }))) return;
        await S.regenerateInvite();
        toast('已產生新的邀請連結');
      },
      toggleRole: async (el) => {
        const m = S.listMembers().find((x) => x.uid === el.dataset.uid);
        const next = m.role === 'admin' ? 'member' : 'admin';
        const msg = next === 'admin' ? `把「${m.name}」設為管理者？管理者可以建立比賽、記分、管理所有資料。` : `把「${m.name}」改為一般成員？`;
        if (!(await askConfirm(msg))) return;
        await S.setMemberRole(m.uid, next);
      },
      kick: async (el) => {
        const m = S.listMembers().find((x) => x.uid === el.dataset.uid);
        if (!(await askConfirm(`把「${m.name}」移出社團？他的玩家資料和戰績會保留在名冊。`, { ok: '移出', danger: true }))) return;
        await S.removeMember(m.uid);
        toast('已移出社團');
      },
      leave: async () => {
        if (!(await askConfirm('確定要離開社團？你的玩家資料和戰績會保留在社團名冊。', { ok: '離開', danger: true }))) return;
        await S.leaveClub();
        go('/');
      },
    },
  );
  if (isClub && admin) drawInviteQr();
}

/** QR Code（第一次用到時才載入產生 QR 的小程式庫）：畫在 root 裡的 selector 元素 */
let qrLib = null;
function drawQr(root, selector, text) {
  const box = root.querySelector(selector);
  if (!box || !text) return;
  qrLib ??= new Promise((resolve, reject) => {
    if (window.qrcode) return resolve(window.qrcode);
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
    sc.onload = () => resolve(window.qrcode);
    sc.onerror = () => {
      qrLib = null;
      reject(new Error('QR Code 載入失敗'));
    };
    document.head.appendChild(sc);
  });
  qrLib
    .then((qrcode) => {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const el = root.querySelector(selector);
      if (el) el.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
    })
    .catch(() => {
      const el = root.querySelector(selector);
      if (el) el.innerHTML = '<div class="muted small">（離線時無法顯示 QR Code，請用連結）</div>';
    });
}
function drawInviteQr() {
  drawQr(app, '[data-qr]', S.inviteLink());
}

// ---------- 資料變動時重新繪製 ----------
let autoUploading = false;
let lastError = null;
S.onChange(({ remote }) => {
  careerCache = null;
  const st = S.status();
  if (st.error && st.error !== lastError) toast(st.error, 5000);
  lastError = st.error;

  // 第一次登入雲端：自動上傳這台裝置的本機資料
  if (st.ready && st.mode === 'cloud' && !autoUploading && S.pendingLocalUpload()) {
    autoUploading = true;
    S.uploadLocalToCloud()
      .then((r) => toast(`已把這台裝置的 ${r.tournaments} 場比賽、${r.players} 位玩家上傳到雲端`, 4000))
      .catch((e) => toast('上傳本機資料失敗：' + e.message, 5000))
      .finally(() => {
        autoUploading = false;
      });
  }

  // 正在輸入時不重畫，避免打字被打斷
  // 攝影機頁一旦開始拍攝就不重畫（避免影像中斷）；還沒顯示前要照常重畫
  const editing = currentPath === '/new' || (currentPath.startsWith('/cam/') && !!camPhone) || (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName));
  if (editing && st.ready) return;
  // 手機選檔案時網頁會切到背景，回來時若剛好重畫，選好的檔案會接不到：選檔期間先不重畫
  if (filePicking()) {
    renderAfterPick = true;
    return;
  }
  void remote;
  route();
});
window.addEventListener('online', route);

// ---------- 選檔案期間暫停重畫（手機上傳音樂 / 照片沒反應的問題） ----------
let filePickAt = 0;
let renderAfterPick = false;
const filePicking = () => filePickAt && Date.now() - filePickAt < 120000;
document.addEventListener(
  'click',
  (e) => {
    if (e.target?.matches?.('input[type=file]')) filePickAt = Date.now();
  },
  true,
);
const filePicked = () => {
  filePickAt = 0;
  if (renderAfterPick) {
    renderAfterPick = false;
    // 等這次的 change 處理完（例如打開裁剪視窗）再補畫
    setTimeout(() => !document.querySelector('.modal-back') && route(), 300);
  }
};
document.addEventListener('change', (e) => e.target?.matches?.('input[type=file]') && filePicked(), true);
document.addEventListener('cancel', (e) => e.target?.matches?.('input[type=file]') && filePicked(), true);
window.addEventListener('offline', route);
window.addEventListener('hashchange', () => {
  if (!location.hash.includes('/live')) keepAwake(false);
});

// ---------- 啟動 ----------
renderLoading('載入中…');
S.init();
C.loadBuiltin().then(() => {
  if (S.status().ready) route();
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
