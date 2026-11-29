# 陀螺賽事計分（Beyblade X）

手機優先的私人賽賽程與計分工具，支援 2–10 人。純前端網頁，資料存在手機瀏覽器，不需要伺服器。

## 功能

- 設定人數、填寫玩家名字（可一次貼上整份名單）
- 四種賽制：
  - **瑞士制**：戰績相近者互打、不重複對手；排名比勝場 → Buchholz → 淨勝分 → 直接對戰。可接前 2 / 前 4 名淘汰賽
  - **單敗淘汰**：輸一場淘汰，高種子拿輪空
  - **雙敗淘汰**：勝部 / 敗部，總決賽可開啟重打（Bracket Reset）
  - **積分循環**：全員互打一場；排名比勝場 → 淨勝分 → 總得分 → 直接對戰。可接前 2 / 前 4 名淘汰賽
- 勝利分數可自訂（預設先到 4 分，冠軍戰可另設 7、9 分等）
- 兩種記分方式：
  - **逐局記分**：Spin +1、Over +2、Burst +2、Xtreme +3，平手重打、可復原
  - **直接輸入比分**
- 修改前面比賽的結果時，會自動清除受影響的後續比賽（會先詢問）
- 匯出 / 匯入 JSON 備份、用同一批玩家再開一場
- 可加到手機主畫面，離線也能開啟

## 本機預覽

需要 Node.js 18 以上：

```bash
npm start     # 開啟 http://localhost:5173
npm test      # 執行賽制邏輯測試
```

## 部署到 GitHub Pages

1. 在 GitHub 建立一個新的 repository（例如 `beyblade-score`）
2. 在此資料夾執行：
   ```bash
   git init
   git add .
   git commit -m "init"
   git branch -M main
   git remote add origin https://github.com/<你的帳號>/beyblade-score.git
   git push -u origin main
   ```
3. 到 GitHub repo 的 **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**
4. 之後每次 push 到 `main`，會自動跑測試並部署。網址：`https://<你的帳號>.github.io/beyblade-score/`

## 專案結構

```
app/                  網站本體（部署這個資料夾）
  index.html
  css/style.css
  js/main.js          畫面與操作
  js/storage.js       localStorage 儲存
  js/core/            賽制邏輯（不依賴畫面，有測試）
    tournament.js     建立比賽、推算對戰、記錄結果、排名
    swiss.js          瑞士制配對
    bracket.js        單敗 / 雙敗對戰樹
    roundrobin.js     循環賽排程
    standings.js      積分與名次
    scoring.js        Beyblade X 計分
tests/                node:test 測試
.github/workflows/    自動測試與部署
```

## 規則參考

- 計分與勝利條件：TAKARA TOMY BEYBLADE X 官方規則、WBO Beyblade X 規則（先到 4 分；決賽常用 7 分）
- 瑞士制配對與 Buchholz：FIDE 瑞士制規則
- 雙敗淘汰與 Bracket Reset：一般雙敗淘汰慣例
