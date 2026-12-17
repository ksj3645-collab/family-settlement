// 오프라인 지원: 앱 화면은 캐시 우선, 정산 자료는 네트워크 우선(실패 시 마지막 자료)
const VERSION = 'family-v18';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'crypto.js', 'extract.js', 'manifest.webmanifest', 'travel.js', 'travel.css', 'travel-config.js', 'family.js', 'books.js', 'dash.js', 'drive.js', 'settle.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/data.enc.json')) {
    e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put('data.enc.json', cp)); }
      return r;
    }).catch(() => caches.match('data.enc.json')));
    return;
  }
  // 앱 파일: 네트워크 우선으로 새 버전 반영, 오프라인이면 캐시
  // cache:'no-cache' — 브라우저가 10분간 예전 파일을 그대로 쓰지 않도록 매번 서버에 확인
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {
    if (r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
