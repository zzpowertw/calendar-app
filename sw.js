// 小葉子日曆 Service Worker：讓 App 可以離線開啟、啟動更快
// 每次更新程式碼時，把 VERSION 加一，手機上的舊快取就會被換掉。
const VERSION = 'v1.4.1';
const SHELL_CACHE = 'leafcal-shell-' + VERSION;
const FONT_CACHE = 'leafcal-fonts';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/config.js',
  './js/app.js',
  './js/auth.js',
  './js/api.js',
  './js/store.js',
  './js/dates.js',
  './js/categories.js',
  './js/demo.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' 跳過瀏覽器的 HTTP 快取（GitHub Pages 會快取 10 分鐘），確保拿到最新檔案
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('leafcal-shell-') && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google 字型：先用快取
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // 只處理自己網站的檔案；Google 日曆 API、登入一律直接走網路
  if (url.origin !== self.location.origin) return;
  // PR 預覽版（/preview/pr-N/）不經過正式版的快取
  if (url.pathname.includes('/preview/')) return;

  // 自己網站的檔案：網路優先（有網路就拿最新版），離線時才用快取
  event.respondWith(
    fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req.mode === 'navigate' ? './index.html' : req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
  );
});
