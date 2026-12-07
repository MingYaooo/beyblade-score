# Firebase 設定步驟（約 10 分鐘，免費、不需信用卡）

設定完成後，比賽、玩家名冊和照片會存在你的 Firebase 雲端，用同一個 Google 帳號登入的手機和電腦會即時同步。

## 1. 建立專案
1. 打開 <https://console.firebase.google.com/>，用你的 Google 帳號登入
2. 按「建立專案」（或「新增專案」）
3. 專案名稱輸入例如 `beyblade-score`，按繼續
4. 「Google Analytics」可以**關閉**（用不到），按「建立專案」

## 2. 開啟 Google 登入
1. 左側選單「建構（Build）」→「Authentication」→「開始使用」
2. 「登入方式（Sign-in method）」分頁 → 選「Google」→ 打開「啟用」
3. 「專案的公開名稱」可填「陀螺賽事計分」，「專案支援電子郵件」選你的信箱 → 儲存
4. 同一頁上方的「設定（Settings）」分頁 →「授權網域（Authorized domains）」→「新增網域」，加入：
   - `mingyaooo.github.io`
   （`localhost` 預設已經在清單裡，本機測試可以直接用）

## 3. 建立資料庫
1. 左側選單「建構」→「Firestore Database」→「建立資料庫」
2. 位置選 **`asia-east1`（台灣）**，建立後無法更改
3. 選「以正式版模式啟動（production mode）」→ 建立
4. 建立好之後，上方「規則（Rules）」分頁，把內容整個換成專案裡 [`firestore.rules`](firestore.rules) 的內容，按「發布」。

（規則的意思：只有社團成員看得到社團資料；比賽只有管理者能改；成員只能改自己的玩家資料和陀螺盒；不公開的陀螺盒只有本人和管理者看得到。）

## 4. 取得網頁設定碼
1. 左上角齒輪 ⚙ →「專案設定」
2. 「一般」分頁往下捲到「你的應用程式」→ 按網頁圖示 `</>`
3. 應用程式暱稱填 `beyblade-score`，**不用**勾選 Firebase Hosting → 「註冊應用程式」
4. 畫面會出現一段程式碼，複製其中 `const firebaseConfig = { ... }` 這段（包含 apiKey、authDomain、projectId 等）
5. 把這段貼給 Claude，或自己貼到 `app/js/firebase-config.js`

> 設定碼裡的 apiKey 本來就會出現在網頁上，不是密碼；資料安全是由第 3 步的規則保護。

## 免費額度（Spark 方案）
- Firestore：每天 5 萬次讀取、2 萬次寫入、1 GB 儲存空間
- Google 登入：免費
- 私人賽的用量遠低於這些額度
