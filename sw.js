/* =========================================================
   sw.js — 서비스 워커 (인터넷 없이도 앱이 열리게 해 줘요)
   ---------------------------------------------------------
   처음 열 때 앱 파일을 휴대폰에 저장(캐시)해 두고,
   다음부터는 저장해 둔 파일로 바로 열어요.
   ★ 앱 파일을 고쳤다면 아래 VERSION 숫자를 올려 주세요.
     그래야 휴대폰이 새 파일을 다시 받아요.
   ========================================================= */
const VERSION = 'harukana-v9.0';
const AUDIO_CACHE = 'harukana-audio';   // 캐릭터 목소리 파일 (버전이 바뀌어도 지우지 않아요)
const FONT_CACHE = 'harukana-fonts';
const APP_FILES = [
  './',
  './index.html',
  './style.css',
  './journey.css',
  './study.css',
  './app.js',
  './study.js',
  './sky.js',
  './kana-data.js',
  './vocab-data.js',
  './videos-data.js',
  './lessons-data.js',
  './grammar-data.js',
  './audio/index.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

// 설치: 앱 파일을 저장해 둬요
self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

// 새 버전이 켜지면 옛날 저장본을 지워요
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => /^harukana-v\d/.test(k) && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 소리 파일은 전체(200)만 저장해요. 일부(206)는 Cache Storage에 넣을 수 없어요.
// 휴대폰에서 필요한 구간을 요청하면 저장한 파일에서 잘라서 돌려줘요.
async function audioResponse(req) {
  let cache, response;
  try {
    cache = await caches.open(AUDIO_CACHE);
    response = await cache.match(req.url);
  } catch (e) { /* 저장 공간을 쓸 수 없어도 온라인 재생은 가능해요. */ }
  const range = req.headers.get('Range');
  if (!response) {
    try {
      response = await fetch(req.url); // Range 헤더 없이 전체 파일 받기
    } catch (e) {
      return new Response('', { status: 504 });
    }
    if (response.status !== 200) return response;
    // 설정에서 미리 받는 파일은 app.js가 직접 저장해요.
    if (cache && (range || req.destination === 'audio')) {
      try { await cache.put(req.url, response.clone()); } catch (e) { /* 저장 실패 시에도 재생 */ }
    }
  }
  if (!range) return response;
  const part = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (!part || (!part[1] && !part[2])) return response;
  const data = await response.blob();
  const start = part[1] ? Number(part[1]) : Math.max(0, data.size - Number(part[2]));
  const end = part[1] && part[2] ? Math.min(Number(part[2]), data.size - 1) : data.size - 1;
  if (start > end) return new Response(null, {
    status: 416, headers: { 'Content-Range': `bytes */${data.size}` },
  });
  return new Response(data.slice(start, end + 1), {
    status: 206,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Type': data.type || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${data.size}`,
      'Content-Length': String(end - start + 1),
    },
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 글꼴(구글 폰트): 한 번 받으면 저장해 두고 계속 써요
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com' ||
      (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/pretendard'))) {
    event.respondWith(
      caches.open(FONT_CACHE).then(async cache => {
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
          return res;
        } catch (e) {
          return new Response('', { status: 504 });   // 오프라인: 기본 글꼴로 보여요
        }
      })
    );
    return;
  }

  // 캐릭터 목소리 파일: 한 번 들으면 저장해 두고 다음부터는 바로 재생해요
  if (url.origin === self.location.origin && url.pathname.includes('/audio/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(audioResponse(req));
    return;
  }

  // 앱 파일: 저장본을 먼저 보여주고, 뒤에서 몰래 새 파일로 바꿔 둬요
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(VERSION).then(async cache => {
        const hit = await cache.match(req, { ignoreSearch: true });
        const network = fetch(req).then(res => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        }).catch(() => null);
        if (hit) { event.waitUntil(network); return hit; }
        const res = await network;
        return res || (req.mode === 'navigate' ? cache.match('./index.html') : new Response('', { status: 504 }));
      })
    );
  }
});
