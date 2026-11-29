# 陀螺賽事計分（Beyblade X）

手機優先的私人賽賽程與計分工具，支援 2–10 人。登入 Google 帳號後，手機和電腦即時同步。

## 功能

- **玩家名冊**：事先建立玩家（名字、大頭照），開比賽時直接勾選；每位玩家有生涯戰績（參賽、冠軍、勝敗、得失分、各種終結方式次數、參賽紀錄）
- **四種賽制**：
  - **瑞士制**：戰績相近者互打、不重複對手；排名比勝場 → Buchholz → 淨勝分 → 直接對戰。可接前 2 / 前 4 名淘汰賽
  - **單敗淘汰**：輸一場淘汰，高種子拿輪空
  - **雙敗淘汰**：勝部 / 敗部，總決賽可開啟重打（Bracket Reset）
  - **積分循環**：全員互打一場；排名比勝場 → 淨勝分 → 總得分 → 直接對戰。可接前 2 / 前 4 名淘汰賽
- **勝利分數可自訂**（預設先到 4 分，冠軍戰可另設 7 分等）
- **兩種記分方式**：逐局記分（Spin +1、Over +2、Burst +2、Xtreme +3，平手重打、可復原）、直接輸入比分
- **雲端同步（Firebase）**：Google 登入，每個帳號只看得到自己的資料；斷線時照常記分，恢復連線自動同步
- **大螢幕模式**：電腦 / 投影用，即時顯示目前對戰、逐局比分與排名
- 修改前面比賽的結果時，自動清除受影響的後續比賽（會先詢問）；決賽開打後鎖定預賽
- 完整備份匯出 / 匯入（含名冊與照片）
- 可加到手機主畫面，離線也能開啟

## 雲端同步設定

照 [FIREBASE.md](FIREBASE.md) 的步驟建立 Firebase 專案，把設定碼貼到 `app/js/firebase-config.js`。
沒有設定時，網站以「本機模式」運作（資料只存在該裝置）。

## 本機預覽

需要 Node.js 18 以上：

```bash
npm start     # 開啟 http://localhost:5173
npm test      # 執行賽制邏輯測試
```

## 部署到 GitHub Pages

1. repo 設為 Public（免費帳號的 GitHub Pages 需要公開 repo）
2. **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**
3. 之後每次 push 到 `main`，會自動跑測試並部署：`https://mingyaooo.github.io/beyblade-score/`
4. 記得把 `mingyaooo.github.io` 加入 Firebase Authentication 的「授權網域」

## 專案結構

```
app/                    網站本體（部署這個資料夾）
  index.html
  css/style.css
  js/main.js            畫面與操作
  js/store.js           資料介面（本機 / 雲端切換）
  js/storage.js         本機 localStorage
  js/cloud.js           Firebase 登入與 Firestore 同步
  js/firebase-config.js Firebase 設定碼
  js/core/              賽制邏輯（不依賴畫面，有測試）
    tournament.js       建立比賽、推算對戰、記錄結果、排名
    swiss.js            瑞士制配對（含往後看，避免被迫重複對戰）
    bracket.js          單敗 / 雙敗對戰樹
    roundrobin.js       循環賽排程
    standings.js        積分與名次
    scoring.js          Beyblade X 計分
    career.js           玩家生涯戰績
    roster.js           名冊連結與資料合併
tests/                  node:test 測試（含 6 人大量模擬）
firestore.rules         Firestore 安全規則
.github/workflows/      自動測試與部署
```

## 規則參考

- 計分與勝利條件：TAKARA TOMY BEYBLADE X 官方規則、WBO Beyblade X 規則（先到 4 分；決賽常用 7 分）
- 瑞士制配對與 Buchholz：FIDE 瑞士制規則
- 雙敗淘汰與 Bracket Reset：一般雙敗淘汰慣例
