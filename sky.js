/* =========================================================
   sky.js — "구름 위" 디자인의 움직이는 효과
     1. 흐르는 구름 (5겹, 반 해상도로 미리 그려 두고 옮겨 찍기만, 1초에 20장)
     2. 커서 잔물결 (마우스·펜이 지나간 자리, 누른 곳)
     3. 빛 반사 (메뉴·버튼·칩 위에서 커서를 따라오는 흰빛)
     4. 렌즈 굴절 (메뉴 막대 가장자리, 크롬 계열 브라우저에서만)
   '동작 줄이기'면 구름 정지·잔물결 끔, '투명도 줄이기'면 굴절 끔 (CSS 와 함께)
   ========================================================= */
'use strict';
(function () {
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const reduceTransparency = matchMedia('(prefers-reduced-transparency: reduce)');
  const isCloud = () => root.dataset.skin === 'cloud';
  const night = () => (typeof isNight === 'function' ? isNight() : matchMedia('(prefers-color-scheme: dark)').matches);
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ========== 1. 흐르는 구름 ========== */
  const sky = document.getElementById('sky');
  const sctx = sky.getContext('2d');
  const SCALE = 0.5;   // 반 해상도: 가볍고, 늘려 보일 때 더 부드러워요
  // 먼 겹 → 가까운 겹. top/height 는 화면 높이 비율, speed 는 화면 픽셀/초
  const LAYERS = [
    { top: 0.60, height: 0.13, size: 0.55, alpha: 0.50, speed: 2.0, count: 9 },
    { top: 0.64, height: 0.15, size: 0.70, alpha: 0.64, speed: 3.5, count: 8 },
    { top: 0.69, height: 0.17, size: 0.85, alpha: 0.78, speed: 5.0, count: 7 },
    { top: 0.75, height: 0.19, size: 1.00, alpha: 0.90, speed: 7.0, count: 6 },
    { top: 0.82, height: 0.20, size: 1.20, alpha: 1.00, speed: 9.0, count: 6 },
  ];
  let W = 0, H = 0, strips = [], backdrop = null, tintLayer = null, rafId = 0, lastDraw = 0, startTime = 0;

  function palette() {
    // 밤 구름은 달빛 받은 어스름한 보라로, 낮보다 어둡게(alphaMul) 그려요
    return night()
      ? { top: '#9692D4', topClear: 'rgba(150,146,212,0)', bottom: '#241E50', tint: 'rgba(200,196,255,0.14)', tintAt: [0.80, 0.16], alphaMul: 0.62 }
      : { top: '#FFFFFF', topClear: 'rgba(255,255,255,0)', bottom: '#C6BCEE', tint: 'rgba(255,196,170,0.42)', tintAt: [0.84, 0.60], alphaMul: 1 };
  }

  // 솜뭉치 하나: 위는 밝고 아래는 그늘진 동그라미
  function puff(c, x, y, r, pal) {
    const g = c.createLinearGradient(0, y - r, 0, y + r);
    g.addColorStop(0, pal.top);
    g.addColorStop(0.55, pal.top);
    g.addColorStop(1, pal.bottom);
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  // 한 겹의 구름 띠를 미리 그려 둬요 (좌우가 이어지게 그려서 끝없이 흘러요)
  function buildStrip(layer, pal) {
    const unit = Math.max(W, H) * 0.075 * layer.size;
    const sw = Math.max(W, 320);
    const sh = Math.ceil(layer.height * H + unit * 2.2);
    const pad = Math.ceil(unit * 1.5);   // 양옆 여유: 흐림 때문에 가장자리가 비치지 않게
    const work = document.createElement('canvas');
    work.width = sw + pad * 2; work.height = sh;
    const c = work.getContext('2d');
    if ('filter' in c) c.filter = 'blur(1.2px)';
    c.translate(pad, 0);
    const base = unit * 1.6;   // 구름 윗선
    const clouds = [];
    for (let i = 0; i < layer.count; i++) clouds.push({ x: (i + rand(0.1, 0.9)) * (sw / layer.count), w: unit * rand(2.2, 3.6) });
    for (const cl of clouds) {
      for (const dx of [-sw, 0, sw]) {     // 양 끝이 이어지게 한 번씩 더
        const n = 7;
        for (let k = 0; k < n; k++) {
          const t = k / (n - 1);
          const r = unit * rand(0.55, 0.95) * (1 - Math.abs(t - 0.5) * 0.7);
          const x = cl.x + dx + (t - 0.5) * cl.w;
          const y = base + unit * 0.35 - r * 0.6 + rand(-unit * 0.08, unit * 0.08);
          puff(c, x, y, r, pal);
        }
      }
    }
    // 구름 바다의 몸통 (아래쪽은 빈틈없이, 윗선은 부드럽게 번져서 네모 경계가 보이지 않게)
    const g = c.createLinearGradient(0, base + unit * 0.1, 0, sh);
    g.addColorStop(0, pal.topClear);
    g.addColorStop(Math.min(0.99, (unit * 0.7) / (sh - base)), pal.top);
    g.addColorStop(1, pal.bottom);
    c.fillStyle = g;
    c.fillRect(-pad, base + unit * 0.1, sw + pad * 2, sh);
    const cv = document.createElement('canvas');
    cv.width = sw; cv.height = sh;
    cv.getContext('2d').drawImage(work, -pad, 0);
    return { canvas: cv, width: sw, y: Math.round(layer.top * H - base), alpha: layer.alpha * pal.alphaMul, speed: layer.speed * SCALE };
  }

  // 위쪽 하늘: 낮엔 새털구름, 밤엔 가만히 떠 있는 별
  function buildBackdrop() {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    if (night()) {
      for (let i = 0; i < Math.round(W * H / 900); i++) {
        const x = rand(0, W), y = rand(0, H * 0.55);
        c.fillStyle = `rgba(255,255,255,${rand(0.35, 0.9).toFixed(2)})`;
        c.beginPath(); c.arc(x, y, rand(0.35, 1.05), 0, Math.PI * 2); c.fill();
      }
    } else {
      if ('filter' in c) c.filter = 'blur(3px)';
      for (let i = 0; i < 5; i++) {
        const x = rand(0.05, 0.9) * W, y = rand(0.08, 0.36) * H;
        c.save();
        c.translate(x, y);
        c.rotate(rand(-0.18, 0.05));
        for (let k = 0; k < 4; k++) {
          c.fillStyle = 'rgba(255,255,255,0.22)';
          c.beginPath();
          c.ellipse(k * W * 0.03, rand(-2, 2), W * rand(0.05, 0.09), rand(1.2, 2.6), 0, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      }
    }
    return cv;
  }

  function build() {
    W = Math.max(1, Math.ceil(innerWidth * SCALE));
    H = Math.max(1, Math.ceil(innerHeight * SCALE));
    sky.width = W; sky.height = H;
    const pal = palette();
    strips = LAYERS.map(l => buildStrip(l, pal));
    backdrop = buildBackdrop();
    // 해(낮)·달(밤) 쪽 구름 가장자리를 물들이는 빛도 미리 그려 둬요
    tintLayer = document.createElement('canvas');
    tintLayer.width = W; tintLayer.height = H;
    const tc = tintLayer.getContext('2d');
    const [tx, ty] = pal.tintAt;
    const tg = tc.createRadialGradient(tx * W, ty * H, 0, tx * W, ty * H, Math.max(W, H) * 0.55);
    tg.addColorStop(0, pal.tint);
    tg.addColorStop(1, 'rgba(0,0,0,0)');
    tc.fillStyle = tg;
    tc.fillRect(0, 0, W, H);
  }

  function draw(now) {
    const t = (now - startTime) / 1000;
    sctx.clearRect(0, 0, W, H);
    sctx.globalAlpha = 1;
    sctx.drawImage(backdrop, 0, 0);
    for (const s of strips) {
      const off = (t * s.speed) % s.width;
      sctx.globalAlpha = s.alpha;
      for (let x = off - s.width; x < W; x += s.width) sctx.drawImage(s.canvas, Math.floor(x), s.y);
    }
    sctx.globalAlpha = 1;
    sctx.globalCompositeOperation = 'source-atop';   // 그려진 구름 위에만 물들임
    sctx.drawImage(tintLayer, 0, 0);
    sctx.globalCompositeOperation = 'source-over';
  }

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    if (now - lastDraw < 50) return;   // 1초에 20장
    lastDraw = now;
    draw(now);
  }
  function stop() { cancelAnimationFrame(rafId); rafId = 0; }
  function start() {
    stop();
    if (!isCloud()) { sctx.clearRect(0, 0, W, H); return; }
    build();
    if (!startTime) startTime = performance.now();
    if (reduceMotion.matches || document.hidden) { draw(performance.now()); return; }   // 동작 줄이기: 멈춘 구름
    rafId = requestAnimationFrame(tick);
  }

  let resizeTimer, lastSize = '';
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      // 휴대폰 주소창이 들어가고 나올 때처럼 조금 바뀐 건 다시 그리지 않아요
      const size = `${Math.round(innerWidth / 40)}x${Math.round(innerHeight / 80)}`;
      if (size !== lastSize) { lastSize = size; start(); }
      buildLensMap();
    }, 200);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (isCloud() && !reduceMotion.matches && !rafId) rafId = requestAnimationFrame(tick);
  });
  reduceMotion.addEventListener('change', start);

  /* ========== 2. 커서 잔물결 ========== */
  const rip = document.getElementById('ripple');
  const rctx = rip.getContext('2d');
  const DPR = Math.min(devicePixelRatio || 1, 1.5);
  let ripples = [], ripRaf = 0, lastPt = null;
  function sizeRipple() {
    rip.width = Math.ceil(innerWidth * DPR);
    rip.height = Math.ceil(innerHeight * DPR);
  }
  const ripplesOn = () => isCloud() && !reduceMotion.matches;
  function addRipple(x, y, maxR, life, strong) {
    if (ripples.length > 40) ripples.shift();
    ripples.push({ x, y, maxR, life, strong, born: performance.now() });
    if (!ripRaf) ripRaf = requestAnimationFrame(drawRipples);
  }
  function drawRipples(now) {
    rctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    rctx.clearRect(0, 0, innerWidth, innerHeight);
    const nightMode = night();
    const baseA = nightMode ? 0.16 : 0.55;
    ripples = ripples.filter(r => now - r.born < r.life);
    for (const r of ripples) {
      const p = Math.min(1, Math.max(0, (now - r.born) / r.life));   // 브라우저 시간 오차로 음수가 되지 않게
      const rad = r.maxR * (1 - Math.pow(1 - p, 3));
      const a = baseA * Math.pow(1 - p, 1.5) * (r.strong ? 1 : 0.75);
      rctx.lineWidth = r.strong ? 2 : 1.5;
      rctx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`;          // 물결 윗면: 흰빛
      rctx.beginPath(); rctx.ellipse(r.x, r.y - 1, rad, rad * 0.92, 0, Math.PI, Math.PI * 2); rctx.stroke();
      rctx.strokeStyle = `rgba(86,74,190,${(a * 0.32).toFixed(3)})`;   // 아랫면: 연보라 그늘
      rctx.beginPath(); rctx.ellipse(r.x, r.y + 1.5, rad, rad * 0.92, 0, 0, Math.PI); rctx.stroke();
    }
    if (ripples.length) ripRaf = requestAnimationFrame(drawRipples);
    else { ripRaf = 0; rctx.clearRect(0, 0, innerWidth, innerHeight); }   // 다 잦아들면 멈춰요
  }
  // passive: 터치 스크롤을 절대 막지 않아요
  addEventListener('pointermove', e => {
    if (!ripplesOn() || e.pointerType === 'touch') { lastPt = null; return; }
    const now = performance.now();
    if (lastPt) {
      const d = Math.hypot(e.clientX - lastPt.x, e.clientY - lastPt.y);
      if (d < 18) return;
      const speed = d / Math.max(16, now - lastPt.t);   // 빨리 움직일수록 큰 물결
      addRipple(e.clientX, e.clientY, Math.min(90, 14 + speed * 38), 900, false);
    }
    lastPt = { x: e.clientX, y: e.clientY, t: now };
  }, { passive: true });
  addEventListener('pointerdown', e => {
    if (ripplesOn()) addRipple(e.clientX, e.clientY, 110, 1100, true);
  }, { passive: true });

  /* ========== 3. 빛 반사 ========== */
  const SPEC = '.btn, .chips button, .chip-scroll button, .segmented button, .tabbar button, .icon-btn, .option, .mode-cards button';
  addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest && e.target.closest(SPEC);
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
    el.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
  }, { passive: true });

  /* ========== 4. 렌즈 굴절 (메뉴 막대) ========== */
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const chromium = /Chrome|Chromium|SamsungBrowser|Edg\//.test(ua) && !/Firefox|FxiOS|CriOS|EdgiOS/.test(ua) && !ios;
  const lensSupported = chromium && window.CSS && CSS.supports('backdrop-filter', 'url(#hk-lens)');
  function buildLensMap() {
    const bar = document.querySelector('.tabbar');
    const img = document.getElementById('hk-lens-map');
    if (!bar || !img || !lensSupported || reduceTransparency.matches) { root.classList.remove('lens-ok'); return; }
    const w = Math.max(1, Math.round(bar.offsetWidth)), h = Math.max(1, Math.round(bar.offsetHeight));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d');
    const data = c.createImageData(w, h);
    const edge = 0.22;   // 가장자리 22% 구간만 휘어요
    const ex = Math.max(1, w * edge), ey = Math.max(1, h * edge);
    for (let y = 0; y < h; y++) {
      const ty = y < ey ? 1 - y / ey : y > h - ey ? -(1 - (h - y) / ey) : 0;
      for (let x = 0; x < w; x++) {
        const tx = x < ex ? 1 - x / ex : x > w - ex ? -(1 - (w - x) / ex) : 0;
        const i = (y * w + x) * 4;
        data.data[i] = 128 + Math.sign(tx) * tx * tx * 127;       // R: 가로로 휘는 정도
        data.data[i + 1] = 128 + Math.sign(ty) * ty * ty * 127;   // G: 세로로 휘는 정도
        data.data[i + 2] = 128;
        data.data[i + 3] = 255;
      }
    }
    c.putImageData(data, 0, 0);
    img.setAttribute('href', cv.toDataURL());
    img.setAttribute('width', w);
    img.setAttribute('height', h);
    root.classList.add('lens-ok');
  }
  reduceTransparency.addEventListener('change', buildLensMap);

  /* ========== 시작 ========== */
  function refresh() {
    start();
    sizeRipple();
    if (!isCloud()) { ripples = []; rctx.clearRect(0, 0, rip.width, rip.height); }
    buildLensMap();
  }
  window.HarukanaSky = { refresh };
  refresh();
  addEventListener('resize', sizeRipple);
})();
