'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Run the real v7 Player and travel stopAudio functions with deterministic media/timers.
// Browser/OS voice quality is outside this unit test; it targets a reproduced stale-audio race.
const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const playerStart = app.indexOf('const Player = {');
const playerEnd = app.indexOf('\nconst Speech = {', playerStart);
const stopStart = app.indexOf('  function stopAudio() {');
const stopEnd = app.indexOf('  function speakPhrase(', stopStart);
assert.ok(playerStart >= 0 && playerEnd > playerStart && stopStart >= 0 && stopEnd > stopStart);
const playerSource = app.slice(playerStart, playerEnd);
const stopSource = app.slice(stopStart, stopEnd);

function harness({ rejectOnPause = true, nativeBridge } = {}) {
  const timers = new Map(), voices = [], plays = [], media = [];
  let serial = 0;
  function namedError(name) { const error = new Error(name); error.name = name; return error; }
  class FakeAudio {
    constructor() { media.push(this); this.pending = null; }
    pause() {
      if (rejectOnPause && this.pending) {
        this.pending.reject(namedError('AbortError')); this.pending = null;
      }
    }
    play() {
      plays.push(this.src);
      return new Promise((resolve, reject) => { this.pending = { resolve, reject }; });
    }
    fail(name) { const pending = this.pending; this.pending = null; pending.reject(namedError(name)); }
  }
  const context = vm.createContext({
    ANDROID: nativeBridge,
    state: { settings: { rate: 0.85 } }, Audio: FakeAudio,
    Speech: { supported: true, pendingTimer: null, tts: (text, delay) => voices.push({ text, delay }) },
    speechSynthesis: { cancel() {} },
    setTimeout(fn) { const id = ++serial; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(playerSource + '\nlet lastVoiceToken = 0;\n' + stopSource + '\nglobalThis.api = { Player, stopAudio, Speech };', context);
  return { ...context.api, timers, voices, plays, media,
    runTimers() { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); },
    flush: () => new Promise(resolve => setImmediate(resolve)),
  };
}

test('intentional stop of an unresolved old MP3 never speaks old fallback after the new travel phrase', async () => {
  const h = harness();
  h.Player.play('old.mp3', 0, 'OLD');
  h.stopAudio();
  h.Speech.tts('NEW', 0);
  await h.flush();
  assert.deepEqual(h.voices, [{ text: 'NEW', delay: 0 }]);
});

test('a late non-abort failure from a stopped generation cannot replace the current speech', async () => {
  const h = harness({ rejectOnPause: false });
  h.Player.play('old.mp3', 0, 'OLD');
  h.stopAudio();
  h.Speech.tts('NEW', 0);
  h.media[0].fail('NotSupportedError');
  await h.flush();
  assert.deepEqual(h.voices, [{ text: 'NEW', delay: 0 }]);
});

test('travel stop cancels both queued player and TTS delays, including an already dequeued stale callback', async () => {
  const h = harness();
  h.Player.play('old.mp3', 280, 'OLD');
  const staleCallback = h.timers.get(h.Player.pendingTimer);
  h.Speech.pendingTimer = 999;
  h.timers.set(999, () => h.Speech.tts('OLD TTS', 0));
  h.stopAudio();
  assert.equal(h.timers.size, 0);
  assert.equal(h.Player.pendingTimer, null);
  assert.equal(h.Speech.pendingTimer, null);
  staleCallback();
  h.runTimers();
  await h.flush();
  assert.deepEqual(h.plays, []);
  assert.deepEqual(h.voices, []);
});

test('a newer player request supersedes the previous delay and only plays the latest file', async () => {
  const h = harness();
  h.Player.play('old.mp3', 280, 'OLD');
  const staleCallback = h.timers.get(h.Player.pendingTimer);
  h.Player.play('new.mp3', 150, 'NEW');
  staleCallback();
  h.runTimers();
  await h.flush();
  assert.deepEqual(h.plays, ['new.mp3']);
  assert.deepEqual(h.voices, []);
});

test('a genuine current playback failure still falls back to TTS while an AbortError does not', async () => {
  const failed = harness();
  failed.Player.play('missing.mp3', 0, 'CURRENT');
  failed.media[0].fail('NotSupportedError');
  await failed.flush();
  assert.deepEqual(failed.voices, [{ text: 'CURRENT', delay: 0 }]);
  const aborted = harness();
  aborted.Player.play('interrupted.mp3', 0, 'CURRENT');
  aborted.media[0].fail('AbortError');
  await aborted.flush();
  assert.deepEqual(aborted.voices, []);
});

test('starting bundled audio and stopping travel speech also stop native Android TTS', () => {
  const calls = [];
  const nativeBridge = { stopSpeech() { calls.push(this); } };
  const h = harness({ nativeBridge });
  h.Player.play('lesson.mp3', 100, 'LESSON');
  assert.equal(calls.length, 0, 'queuing a delay should not stop the current audio early');
  h.runTimers();
  assert.deepEqual(calls, [nativeBridge]);
  h.stopAudio();
  assert.deepEqual(calls, [nativeBridge, nativeBridge]);
  assert.equal(h.Player.pendingTimer, null);
});

test('old Android bridges and a shutting-down native engine cannot break audio cleanup', () => {
  for (const nativeBridge of [{ speak() {} }, { stopSpeech() { throw new Error('engine gone'); } }]) {
    const h = harness({ nativeBridge });
    assert.doesNotThrow(() => h.Player.play('lesson.mp3', 0, 'LESSON'));
    h.Speech.pendingTimer = 999;
    h.timers.set(999, () => h.Speech.tts('STALE', 0));
    assert.doesNotThrow(() => h.stopAudio());
    h.runTimers();
    assert.deepEqual(h.voices, []);
    assert.equal(h.Speech.pendingTimer, null);
  }
});
