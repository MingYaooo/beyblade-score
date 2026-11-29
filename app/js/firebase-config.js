// Firebase 設定（Firebase 主控台：專案設定 → 一般 → 你的應用程式 → 網頁應用程式）
// 這些值本來就會公開在網頁上，不是密碼；資料安全由 Firestore 規則保護（見 firestore.rules）。
// 設成 null 時，網站以「本機模式」運作（資料只存在這台裝置）。

export const firebaseConfig = {
  apiKey: 'AIzaSyCKzujdmcBP0bhY7dOMjcHmBM-BP8kfL_I',
  authDomain: 'beyblade-score.firebaseapp.com',
  projectId: 'beyblade-score',
  storageBucket: 'beyblade-score.firebasestorage.app',
  messagingSenderId: '200381717319',
  appId: '1:200381717319:web:ba8efe90511d63f8964a62',
};
