// 웹 주소로 연 PDF 편집기를 인터넷 없이도 다시 열리게 한다(file://에서는 쓰지 않는다).
// vendor/ 파일은 크므로 한 번 받은 것을 계속 쓴다. vendor/를 바꾸면 아래 이름의 숫자를 올린다.
const CACHE = 'pdfedit-1';
const FILES = [
  './', 'app.js', 'style.css', 'changelog.js', 'manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'icons/512.png',
  'vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js', 'vendor/pdfjs/pdfjs-data.js',
  'vendor/pdf-lib/pdf-lib.min.js', 'vendor/fontkit/fontkit.umd.min.js', 'vendor/font/font-kr.js',
  'vendor/mupdf/mupdf-wasm-data.js', 'vendor/mupdf/mupdf.js',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('pdfedit-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
    return;
  }
  // 나머지는 인터넷이 되면 늘 새것을 받고, 안 되면 받아 둔 것을 쓴다.
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))); }
    return r;
  }).catch(() => caches.match(key)));
});
