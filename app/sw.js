// 網路優先：有網路就拿最新版，沒網路才用快取（讓比賽現場收訊不好也能開）
// Firebase 程式庫（www.gstatic.com）也一併快取，離線時仍能開啟並使用本機暫存資料
const CACHE = 'beyblade-score-v3';
const CDN = 'https://www.gstatic.com';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const firebaseLib = url.origin === CDN && url.pathname.startsWith('/firebasejs/');
  if (!sameOrigin && !firebaseLib) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || (sameOrigin ? caches.match('./index.html') : Response.error()))),
  );
});
