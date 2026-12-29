// 앱 파일은 이 기기에 받아 둔 것으로 바로 열고(인터넷을 기다리지 않음), 새 파일은 뒤에서 받아 다음에 씀. 가족 자료는 Firestore 가 따로 맡음
// ★ 앱 파일(js·css·html)을 고쳐 올릴 때마다 VERSION 숫자를 올리세요. 올려야 가족 휴대폰이 바로 새 화면으로 바뀝니다.
const VERSION = 'family-v22';
const SHELL = ['./', 'style.css', 'travel.css', 'app.js', 'family.js', 'travel-config.js', 'vendor/firebase-13.4.0.js', 'settle.js', 'dash.js', 'drive.js', 'travel.js', 'books.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const base = new URL('./', location.href);
const inApp = new Set(SHELL.map(p => new URL(p, base).pathname));

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(p => new Request(p, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// 서버에서 다시 확인해 받아 둠(바뀐 게 없으면 내용은 안 내려받음)
const refresh = path => fetch(path, { cache: 'no-cache', credentials: 'same-origin' }).then(async r => { if (r.ok) await (await caches.open(VERSION)).put(path, r.clone()); return r; });

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(base.pathname)) return;
  const path = url.pathname === base.pathname + 'index.html' ? base.pathname : url.pathname;
  if (!inApp.has(path)) return; // 시험 화면(preview)·엑셀 읽기 도구 등은 그대로 인터넷에서
  const hit = caches.open(VERSION).then(c => c.match(path));
  e.respondWith(hit.then(r => r || refresh(path)));
  if (!path.includes('/vendor/')) e.waitUntil(hit.then(r => r && new Promise(ok => setTimeout(ok, 3000)).then(() => refresh(path))).catch(() => { })); // 화면이 다 뜬 뒤 확인
});
