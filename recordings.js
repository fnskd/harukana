/* Play a file selected on this device without replacing Japanese learning audio.
   Files stay in this page: no upload, persistent storage or automatic playback. */
(() => {
  'use strict';
  const audio = document.getElementById('recording-audio');
  const home = document.getElementById('view-home');
  const status = document.getElementById('recording-status');
  const picker = document.getElementById('recording-file');
  const choose = document.getElementById('recording-choose');
  const filename = document.getElementById('recording-filename');
  if (!audio || !home || !status || !picker || !choose || !filename || audio.dataset.recordingBound === 'true') return;
  audio.dataset.recordingBound = 'true';
  let objectUrl = null;

  function pauseRecording() {
    if (!audio.paused) audio.pause();
  }
  function stopIfInactive() {
    if (home.hidden || document.hidden) pauseRecording();
  }
  function releaseFile() {
    pauseRecording();
    const previous = objectUrl;
    objectUrl = null;
    audio.removeAttribute('src');
    audio.load();
    if (previous) URL.revokeObjectURL(previous);
  }
  choose.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    const file = picker.files && picker.files[0];
    // Allow picking the same file again after a playback error.
    picker.value = '';
    if (!file) return;
    if (!Number.isFinite(file.size) || file.size <= 0) {
      status.textContent = '비어 있는 파일이에요. 다른 음성 파일을 선택해 주세요.';
      return;
    }
    const mime = (file.type || '').toLowerCase();
    const knownExtension = /\.(mp3|m4a|aac|wav|ogg|opus|flac|webm)$/i.test(file.name);
    if (!mime.startsWith('audio/') && !((!mime || mime === 'application/octet-stream') && knownExtension)) {
      status.textContent = '음성 파일을 선택해 주세요. MP3, M4A, WAV 등의 파일을 사용할 수 있어요.';
      return;
    }
    let nextUrl;
    try { nextUrl = URL.createObjectURL(file); }
    catch (_) {
      status.textContent = '이 파일을 열지 못했어요. 다른 음성 파일을 선택해 주세요.';
      return;
    }
    pauseRecording();
    const previous = objectUrl;
    objectUrl = nextUrl;
    filename.textContent = file.name || '선택한 음성 파일';
    status.textContent = '선택한 음성 파일을 확인하고 있어요.';
    audio.preload = 'metadata';
    audio.src = nextUrl;
    audio.load();
    if (previous) URL.revokeObjectURL(previous);
  });
  function stopLearningAudio() {
    if (typeof Speech !== 'undefined') {
      if (Speech.pendingTimer) { clearTimeout(Speech.pendingTimer); Speech.pendingTimer = null; }
      if (Speech.supported && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    }
    if (typeof Player !== 'undefined') {
      if (Player.pendingTimer) { clearTimeout(Player.pendingTimer); Player.pendingTimer = null; }
      // Invalidate a pending old MP3 failure before pausing, so it cannot start TTS.
      Player.generation = (Player.generation || 0) + 1;
      if (Player.el) Player.el.pause();
    }
    // New APKs can also stop native TTS; older v7 bridges remain compatible.
    try {
      if (typeof ANDROID !== 'undefined' && ANDROID && typeof ANDROID.stopSpeech === 'function') ANDROID.stopSpeech();
    } catch (_) { /* A native engine shutting down must not break local playback. */ }
  }
  function pauseBefore(owner, name) {
    if (!owner || typeof owner[name] !== 'function') return;
    const original = owner[name];
    owner[name] = function (...args) {
      pauseRecording();
      return Reflect.apply(original, this, args);
    };
  }
  // Adapt only app-owned entry points. Preserve receiver, arguments and return value.
  if (typeof Speech !== 'undefined') {
    pauseBefore(Speech, 'speak');
    pauseBefore(Speech, 'tts');
  }
  if (typeof Player !== 'undefined') pauseBefore(Player, 'play');

  audio.addEventListener('loadedmetadata', () => {
    if (objectUrl && audio.readyState >= 1 && audio.paused && !audio.error) {
      status.textContent = '준비됐어요. 재생 버튼을 눌러 들어 보세요.';
    }
  });
  audio.addEventListener('play', () => {
    if (!objectUrl || home.hidden || document.hidden) { pauseRecording(); return; }
    stopLearningAudio();
    status.textContent = '음성을 불러오는 중이에요.';
  });
  audio.addEventListener('playing', () => {
    if (objectUrl && !audio.paused) status.textContent = '선택한 음성을 듣고 있어요.';
  });
  audio.addEventListener('pause', () => {
    if (objectUrl && !audio.error) status.textContent = audio.ended ? '끝까지 들었어요. 다시 재생할 수 있어요.' : '잠깐 멈췄어요. 같은 위치에서 이어 들을 수 있어요.';
  });
  audio.addEventListener('ended', () => {
    if (objectUrl) status.textContent = '끝까지 들었어요. 다시 재생할 수 있어요.';
  });
  audio.addEventListener('error', () => {
    // MIME and extension checks are only a first filter; the browser verifies decoding.
    if (!objectUrl || !audio.error) return;
    releaseFile();
    status.textContent = '이 음성을 재생하지 못했어요. 파일이 손상되었거나 지원하지 않는 형식일 수 있어요. 다른 파일을 선택해 주세요.';
  });
  window.addEventListener('hashchange', stopIfInactive);
  window.addEventListener('pagehide', event => {
    pauseRecording();
    // A back/forward-cache entry is still this open page; keep its paused source.
    if (!event.persisted && objectUrl) {
      releaseFile();
      filename.textContent = '아직 선택한 파일이 없어요';
      status.textContent = '기기에서 음성 파일을 다시 선택해 주세요.';
    }
  });
  document.addEventListener('visibilitychange', stopIfInactive);
  new MutationObserver(stopIfInactive).observe(home, { attributes: true, attributeFilter: ['hidden'] });
})();
