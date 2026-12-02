/* 하루가나 v8 여행 회화 — 버전별 오프라인 저장.
   배포 시에는 앱 파일을 고칠 때 VERSION도 반드시 바꿔 주세요.
   한 버전의 화면/데이터/코드를 함께 저장하고, 실행 중에는 몰래 교체하지 않아요. */
'use strict';

const VERSION = 'harukana-v8-travel-20261202-6';
const SCOPE = new URL(self.registration.scope);
// Cache Storage는 origin 단위이므로 같은 호스트의 다른 앱과 이름을 나눠요.
const SHELL_PREFIX = `harukana-shell:${encodeURIComponent(SCOPE.pathname)}:`;
const SHELL_CACHE = SHELL_PREFIX + VERSION;
const AUDIO_CACHE = 'harukana-audio'; // v7의 다운로드한 캐릭터 음성 유지
const FONT_CACHE = 'harukana-fonts';
const APP_FILES = [
  './', './index.html', './style.css', './ui.css', './travel.css', './app.js', './ui-enhancements.js',
  './travel-core.js', './kana-data.js', './vocab-data.js',
  './videos-data.js', './lessons-data.js', './audio/index.js',
  './manifest.json', './icons/icon-192.png', './icons/icon-512.png',
  './icons/apple-touch-icon.png', './icons/icon-maskable-512.png',
  './recordings.css', './recordings.js',
];
const APP_URLS = APP_FILES.map(path => new URL(path, SCOPE).href);
const SHELL_PATHS = new Map(APP_URLS.map(url => [new URL(url).pathname, url]));
const INDEX_URL = new URL('./index.html', SCOPE).href;
const AUDIO_PATH = new URL('./audio/', SCOPE).pathname;

function unavailable() {
  return new Response('오프라인 저장본이 없어요. 인터넷에 연결해서 다시 열어 주세요.', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function cacheStatus() {
  const exists = await caches.has(SHELL_CACHE);
  const cache = exists ? await caches.open(SHELL_CACHE) : null;
  const checks = await Promise.all(APP_URLS.map(url => cache ? cache.match(url) : null));
  const missing = APP_FILES.filter((_, i) => !checks[i] || !checks[i].ok);
  return { type: 'TRAVEL_CACHE_STATUS', version: VERSION, ready: missing.length === 0, missing, scope: SCOPE.href };
}

let pendingPreparation = null;
async function prepareCache() {
  const before = await cacheStatus();
  if (before.ready) return { ...before, type: 'TRAVEL_CACHE_PREPARE', error: null };
  const cache = await caches.open(SHELL_CACHE);
  let error = null;
  try {
    // 사용자 요청으로 누락된 버전 전체를 복구해요. 파일 하나씩 섞어 저장하지 않아요.
    // addAll이 실패하면 기존에 남아 있던 파일은 그대로 보존돼요.
    await cache.addAll(APP_URLS.map(url => new Request(url, { cache: 'reload' })));
  } catch (_) {
    error = '파일을 모두 저장하지 못했어요. 인터넷 연결과 저장 공간을 확인하고 다시 시도해 주세요.';
  }
  const after = await cacheStatus();
  if (!after.ready && !error) error = '일부 저장본이 없어요. 오프라인 준비를 다시 눌러 주세요.';
  return { ...after, type: 'TRAVEL_CACHE_PREPARE', error };
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // 이미 완성된 같은 버전은 변경하지 않아요. 버전 번호가 릴리스 경계예요.
    if (!(await cacheStatus()).ready) {
      const cache = await caches.open(SHELL_CACHE);
      try {
        // addAll은 모든 응답이 성공해야 일괄 저장돼요. HTTP 캐시 재사용도 막아요.
        await cache.addAll(APP_URLS.map(url => new Request(url, { cache: 'reload' })));
        if (!(await cacheStatus()).ready) throw new Error('여행 모드 파일 저장 미완료');
      } catch (error) {
        // 이 실패한 새 버전만 제거해요. 이전 앱/음성/폰트 저장본은 유지돼요.
        await caches.delete(SHELL_CACHE);
        throw error;
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(SHELL_PREFIX) && key !== SHELL_CACHE
      && /^harukana-v\d+(?:-travel-[A-Za-z0-9-]+)?$/.test(key.slice(SHELL_PREFIX.length)))
      .map(key => caches.delete(key)));
    // 기존 harukana-v7 등에는 scope 표식이 없어요. 소유 범위를 추측해 삭제하지 않아요.
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const type = event.data && event.data.type;
  if (!['TRAVEL_CACHE_STATUS', 'TRAVEL_CACHE_PREPARE'].includes(type) || !event.ports[0]) return;
  if (type === 'TRAVEL_CACHE_PREPARE' && !pendingPreparation) {
    // 중복 클릭/여러 탭의 준비 요청은 같은 배치를 기다리게 해요.
    pendingPreparation = prepareCache().finally(() => { pendingPreparation = null; });
  }
  const task = type === 'TRAVEL_CACHE_PREPARE' ? pendingPreparation : cacheStatus();
  event.waitUntil(task.then(status => event.ports[0].postMessage(status)).catch(() => {
    event.ports[0].postMessage({ type, version: VERSION, ready: false, missing: APP_FILES.slice(), scope: SCOPE.href,
      error: '오프라인 저장소에 접근할 수 없어요. 저장 공간과 브라우저 설정을 확인해 주세요.' });
  }));
});

async function cachedRuntime(request, cacheName, allowOpaque = false) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    // 부분 응답(206)은 Cache.put이 허용하지 않아요. 재생 응답 자체는 돌려줘요.
    if (response.status === 200 || (allowOpaque && response.type === 'opaque')) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (_) { return unavailable(); }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cachedRuntime(request, FONT_CACHE, true));
    return;
  }
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;

  const canonical = SHELL_PATHS.get(url.pathname);
  if (canonical) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const hit = await cache.match(canonical);
      if (hit) return hit;
      // 설치 완료 뒤 저장소가 지워졌다면 새/옛 파일을 섞어 저장하지 않아요.
      // 현재 연결로는 열 수 있고, 명시적인 오프라인 준비로 전체를 복구할 수 있어요.
      try { return await fetch(request); } catch (_) { return unavailable(); }
    })());
    return;
  }

  if (url.pathname.startsWith(AUDIO_PATH) && /\.mp3$/i.test(url.pathname)) {
    event.respondWith(cachedRuntime(request, AUDIO_CACHE));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(request); } catch (_) {
        const cache = await caches.open(SHELL_CACHE);
        if (!(await cache.match(INDEX_URL))) return unavailable();
        // 앱은 #travel 같은 해시 경로를 사용해요. 깊은 경로에서 상대 경로가
        // 깨지지 않도록 저장된 index.html의 정확한 위치로 돌아가요.
        return Response.redirect(INDEX_URL, 302);
      }
    })());
  }
  // 나머지 API/개인 데이터/타 앱 자원은 가로채거나 캐시에 넣지 않아요.
});
