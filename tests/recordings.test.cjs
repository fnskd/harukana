'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../recordings.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

function target() {
  const handlers = new Map();
  return {
    addEventListener(type, callback) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(callback);
    },
    fire(type, event = {}) { for (const callback of handlers.get(type) || []) callback(event); },
  };
}
function fixture({ nativeBridge } = {}) {
  const events = [];
  const audio = Object.assign(target(), {
    dataset: {}, paused: true, ended: false, error: null, currentTime: 0, readyState: 0,
    pause() { events.push('recording:pause'); this.paused = true; this.fire('pause'); },
    play() { throw new Error('Automatic play is forbidden'); },
    load() {
      events.push('recording:load:' + (this.src || 'empty'));
      this.paused = true;
      this.error = null;
      this.ended = false;
      this.readyState = 0;
      this.currentTime = 0;
    },
    removeAttribute(name) { delete this[name]; },
  });
  const home = { hidden: false }, status = { textContent: 'initial' };
  const filename = { textContent: 'no file', set innerHTML(_) { throw new Error('Use textContent for filenames'); } };
  const picker = Object.assign(target(), {
    files: [], value: '', click() { events.push('picker:click'); },
  });
  const choose = target();
  const document = Object.assign(target(), {
    hidden: false,
    getElementById(id) { return ({
      'recording-audio': audio, 'view-home': home, 'recording-status': status,
      'recording-file': picker, 'recording-choose': choose, 'recording-filename': filename,
    })[id]; },
  });
  const window = target();
  const calls = [], expected = { token: 'original return' };
  const original = function (...args) {
    events.push('learning:call');
    calls.push({ receiver: this, args });
    if (args[0] === 'throw') throw expected;
    return expected;
  };
  const Speech = { supported: true, pendingTimer: 7, speak: original, tts: original };
  const Player = { pendingTimer: 11, generation: 4, play: original,
    el: { pause() { events.push('learning:pause:' + Player.generation); } } };
  const observers = [];
  class MutationObserver {
    constructor(callback) { observers.push(callback); }
    observe() {}
  }
  const cleared = [];
  const created = [], revoked = [];
  const URL = {
    createObjectURL(file) {
      if (file.unreadable) throw new Error('Cannot create object URL');
      created.push(file);
      return 'blob:recording-' + created.length;
    },
    revokeObjectURL(url) { revoked.push(url); events.push('revoke:' + url); },
  };
  const context = vm.createContext({ audio, home, status, document, window, Speech, Player, MutationObserver, URL,
    ANDROID: nativeBridge,
    clearTimeout(id) { cleared.push(id); },
    speechSynthesis: { cancel() { events.push('speech:cancel'); } },
    localStorage: new Proxy({}, { get() { throw new Error('Must not access learning storage'); } }),
    indexedDB: new Proxy({}, { get() { throw new Error('Must not persist selected files'); } }),
    fetch() { throw new Error('Must not upload selected files'); },
  });
  vm.runInContext(code, context);
  function select(file = { name: 'my-audio.mp3', type: 'audio/mpeg', size: 1200 }) {
    picker.files = file ? [file] : [];
    picker.value = file ? 'selected' : '';
    picker.fire('change');
  }
  return { audio, home, status, filename, picker, choose, document, window, Speech, Player, context,
    calls, expected, cleared, events, observers, created, revoked, select };
}

test('initialization has no media source, autoplay, file storage or network use', () => {
  const h = fixture();
  const audioTag = html.match(/<audio\b[^>]*\bid="recording-audio"[^>]*>/)[0];
  assert.doesNotMatch(audioTag, /\s(?:src|autoplay)(?:\s|=|>)/i);
  assert.match(audioTag, /preload="none"/);
  assert.equal(h.audio.src, undefined);
  assert.equal(h.audio.paused, true);
  assert.equal(h.audio.currentTime, 0);
  assert.deepEqual(h.events, []);
  assert.deepEqual(h.cleared, []);
  assert.deepEqual(h.created, []);
});

test('the picker creates a local URL, renders the filename as text and never autoplays', () => {
  const h = fixture();
  h.choose.fire('click');
  assert.deepEqual(h.events, ['picker:click']);
  const file = { name: '<img src=x onerror=alert(1)>.mp3', type: 'audio/mpeg', size: 1200 };
  h.select(file);
  assert.deepEqual(h.created, [file]);
  assert.equal(h.audio.src, 'blob:recording-1');
  assert.equal(h.filename.textContent, file.name);
  assert.equal(h.picker.value, '', 'the same file can be selected again');
  assert.equal(h.audio.paused, true);
  assert.equal(h.audio.preload, 'metadata');
  assert.match(h.status.textContent, /확인하고 있어요/);
  h.audio.readyState = 1;
  h.audio.fire('loadedmetadata');
  assert.match(h.status.textContent, /준비됐어요/);
});

test('replacing a file pauses playback, detaches the old source and revokes its URL', () => {
  const h = fixture();
  h.select();
  h.audio.paused = false;
  h.events.length = 0;
  h.select({ name: 'second.WAV', type: '', size: 2000 });
  assert.deepEqual(h.revoked, ['blob:recording-1']);
  assert.equal(h.audio.src, 'blob:recording-2');
  assert.equal(h.filename.textContent, 'second.WAV');
  assert.equal(h.audio.paused, true);
  assert.deepEqual(h.events, ['recording:pause', 'recording:load:blob:recording-2', 'revoke:blob:recording-1']);
});

test('cancellation, invalid files and local URL failures preserve the previous selection', () => {
  const h = fixture();
  h.select();
  const previousStatus = h.status.textContent;
  h.select(null);
  assert.equal(h.status.textContent, previousStatus);
  for (const [file, message] of [
    [{ name: 'empty.mp3', type: 'audio/mpeg', size: 0 }, /비어 있는 파일/],
    [{ name: 'report.txt', type: 'text/plain', size: 10 }, /음성 파일을 선택/],
    [{ name: 'pretend.mp3', type: 'text/plain', size: 10 }, /음성 파일을 선택/],
    [{ name: 'unknown.bin', type: '', size: 10 }, /음성 파일을 선택/],
    [{ name: 'unreadable.mp3', type: 'audio/mpeg', size: 10, unreadable: true }, /열지 못했어요/],
  ]) {
    h.select(file);
    assert.match(h.status.textContent, message);
    assert.equal(h.audio.src, 'blob:recording-1');
    assert.equal(h.filename.textContent, 'my-audio.mp3');
  }
  assert.equal(h.created.length, 1);
  assert.deepEqual(h.revoked, []);
});

test('native decode errors clear and revoke an unusable file and remain visible after pause', () => {
  const h = fixture();
  h.select();
  h.audio.error = { code: 4 };
  h.audio.fire('error');
  const errorText = h.status.textContent;
  assert.match(errorText, /재생하지 못했어요/);
  assert.equal(h.audio.src, undefined);
  assert.deepEqual(h.revoked, ['blob:recording-1']);
  h.audio.fire('pause');
  h.audio.fire('loadedmetadata');
  assert.equal(h.status.textContent, errorText);
  h.select();
  assert.equal(h.audio.src, 'blob:recording-2');
});

test('all adapted learning entry points pause the recording and preserve receiver, arguments, returns and errors', () => {
  const h = fixture();
  for (const [owner, name] of [[h.Speech, 'speak'], [h.Speech, 'tts'], [h.Player, 'play']]) {
    h.events.length = 0;
    h.audio.paused = false;
    const receiver = { test: name }, options = { rate: .8 };
    assert.equal(owner[name].call(receiver, '日本語', 45, options), h.expected);
    assert.deepEqual(h.events, ['recording:pause', 'learning:call']);
    const call = h.calls.at(-1);
    assert.equal(call.receiver, receiver);
    assert.deepEqual(call.args, ['日本語', 45, options]);
    assert.throws(() => owner[name]('throw'), error => error === h.expected);
  }
});

test('recording play clears queued lesson audio and invalidates stale MP3 callbacks before pausing', () => {
  const h = fixture();
  h.select();
  h.events.length = 0;
  h.audio.paused = false;
  h.audio.fire('play');
  assert.deepEqual(h.cleared, [7, 11]);
  assert.equal(h.Speech.pendingTimer, null);
  assert.equal(h.Player.pendingTimer, null);
  assert.equal(h.Player.generation, 5);
  assert.deepEqual(h.events, ['speech:cancel', 'learning:pause:5']);
  assert.equal(h.audio.paused, false);
  assert.match(h.status.textContent, /불러오는 중/);
  h.audio.fire('playing');
  assert.match(h.status.textContent, /듣고 있어요/);
});

test('playing a selected recording stops the new APK native voice without calling it on file selection', () => {
  const calls = [];
  const nativeBridge = { stopSpeech() { calls.push(this); } };
  const h = fixture({ nativeBridge });
  h.select();
  assert.equal(calls.length, 0);
  h.audio.paused = false;
  h.audio.fire('play');
  assert.deepEqual(calls, [nativeBridge]);
  assert.equal(h.audio.paused, false);
  assert.equal(h.Player.pendingTimer, null);
  assert.equal(h.Speech.pendingTimer, null);
});

test('local recording playback stays compatible with old and unavailable Android stop bridges', () => {
  for (const nativeBridge of [{ speak() {} }, { stopSpeech() { throw new Error('engine gone'); } }]) {
    const h = fixture({ nativeBridge });
    h.select();
    h.audio.paused = false;
    assert.doesNotThrow(() => h.audio.fire('play'));
    assert.equal(h.audio.paused, false);
    assert.equal(h.Player.pendingTimer, null);
    assert.equal(h.Speech.pendingTimer, null);
    assert.match(h.status.textContent, /불러오는 중/);
  }
});

test('route, hidden page and cached pagehide pause playback without erasing position or resuming it', () => {
  const h = fixture();
  h.select();
  h.audio.currentTime = 41.25;
  h.audio.paused = false;
  h.window.fire('hashchange');
  assert.equal(h.audio.paused, false);
  h.home.hidden = true;
  h.observers[0]();
  assert.equal(h.audio.paused, true);
  h.home.hidden = false;
  h.observers[0]();
  assert.equal(h.audio.paused, true);
  h.audio.paused = false;
  h.document.hidden = true;
  h.document.fire('visibilitychange');
  assert.equal(h.audio.paused, true);
  h.document.hidden = false;
  h.audio.paused = false;
  h.window.fire('pagehide', { persisted: true });
  assert.equal(h.audio.paused, true);
  assert.equal(h.audio.currentTime, 41.25);
  assert.equal(h.audio.src, 'blob:recording-1');
  assert.deepEqual(h.revoked, []);
});

test('leaving the page releases the selected local file', () => {
  const h = fixture();
  h.select();
  h.audio.paused = false;
  h.window.fire('pagehide', { persisted: false });
  assert.equal(h.audio.paused, true);
  assert.equal(h.audio.src, undefined);
  assert.deepEqual(h.revoked, ['blob:recording-1']);
  assert.match(h.status.textContent, /다시 선택/);
});

test('unsourced and hidden playback attempts stop, and duplicate scripts do not duplicate adapters', () => {
  const h = fixture();
  h.audio.paused = false;
  h.audio.fire('play');
  assert.equal(h.audio.paused, true);
  assert.deepEqual(h.cleared, []);
  h.select();
  h.home.hidden = true;
  h.audio.paused = false;
  h.audio.fire('play');
  assert.equal(h.audio.paused, true);
  assert.deepEqual(h.cleared, []);
  const wrapped = h.Speech.speak;
  vm.runInContext(code, h.context);
  assert.equal(h.Speech.speak, wrapped, 'a duplicate script should not install duplicate wrappers');
});
