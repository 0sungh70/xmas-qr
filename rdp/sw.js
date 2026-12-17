/* 지역 유통 발주·정산 — Service Worker (오프라인 실행 + 설치 요건)
   v1.1.8 : 캐시 이름 갱신(원클릭 초대 링크 #sync=… 배포) + 설치 즉시 skipWaiting / 활성화 시 이전 캐시 삭제·clients.claim()
            + 화면(HTML)은 네트워크 우선(network-first)으로 받아 항상 최신본을 먼저 띄웁니다. */
const CACHE = 'rdp-shell-v1.1.8';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

function isHTML(req){
  try{
    if(req.mode === 'navigate') return true;
    const acc = req.headers.get('accept') || '';
    return acc.indexOf('text/html') >= 0;
  }catch(e){ return false; }
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                 // 공용 장부 push(POST)는 그대로 통과
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;       // Apps Script(동기화)는 캐시하지 않음

  // 화면(HTML)은 네트워크 우선 — 온라인일 때 옛 캐시 화면이 먼저 뜨는 일을 막습니다.
  if (isHTML(req)) {
    e.respondWith(
      fetch(req, { cache: 'no-store' }).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html').then((hit) => hit || caches.match('./')))
    );
    return;
  }

  // 그 밖의 정적 자산은 캐시 우선 + 뒤에서 조용히 갱신
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) {
        fetch(req).then((res) => {
          if (res && res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
        }).catch(() => {});
        return hit;
      }
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
