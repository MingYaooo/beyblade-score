// Firebase 設定
// 在 Firebase 主控台：專案設定 → 一般 → 你的應用程式 → 網頁應用程式 → SDK 設定與配置 → 「設定」
// 把 firebaseConfig 的內容貼到下面（這些值本來就會公開在網頁上，安全性由 Firestore 規則保護）。
// 保持 null 時，網站以「本機模式」運作（資料只存在這台裝置）。

export const firebaseConfig = null;

/* 範例：
export const firebaseConfig = {
  apiKey: 'AIza...',
  authDomain: 'your-project.firebaseapp.com',
  projectId: 'your-project',
  storageBucket: 'your-project.appspot.com',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abcdef',
};
*/
