'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../travel-core.js');

const integrated = path.join(__dirname, '../vocab-data.js');
const dataPath = fs.existsSync(integrated) && fs.readFileSync(integrated, 'utf8').includes('const TRAVEL_PHRASES')
  ? integrated : path.join(__dirname, '../travel-data-snippet.js');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(dataPath, 'utf8') + '\nglobalThis.data = { phrases: TRAVEL_PHRASES, cats: TRAVEL_CATS };', ctx);
const { phrases, cats } = JSON.parse(JSON.stringify(ctx.data));
const ids = phrases.map(p => p.id);
const now = Date.parse('2026-12-02T03:00:00Z');
const day = '2026-12-02';

function memoryStorage(raw = null) {
  const original = JSON.stringify({ settings: { theme: 'dark', rate: 0.6 }, chars: { 'w:私': { c: 21, w: 2, box: 4 } }, stars: { 'w:私': true }, totals: { n: 23, ok: 21 } });
  const data = new Map([['harukana:v1', original]]);
  if (raw !== null) data.set(Core.STORAGE_KEY, raw);
  const calls = [];
  return { data, calls, original, failRead: false, failWrite: false,
    getItem(key) { calls.push(['get', key]); if (this.failRead) throw new Error('SecurityError'); return data.get(key) ?? null; },
    setItem(key, value) { calls.push(['set', key]); if (this.failWrite) throw new Error('QuotaExceededError'); data.set(key, value); },
  };
}

test('travel corpus has 100 complete unique entries, exactly 20 per category', () => {
  assert.equal(phrases.length, 100);
  assert.deepEqual(Object.keys(cats), ['airport', 'transport', 'hotel', 'restaurant', 'shopping']);
  for (const cat of Object.keys(cats)) {
    assert.equal(phrases.filter(p => p.cat === cat).length, 20);
    for (let n = 1; n <= 20; n++) assert.ok(ids.includes(`t:${cat}-${String(n).padStart(2, '0')}`));
  }
  for (const field of ['id', 'word', 'meaning']) assert.equal(new Set(phrases.map(p => p[field])).size, 100);
  for (const p of phrases) {
    for (const field of ['word', 'reading', 'meaning', 'ko']) assert.ok(p[field].trim(), `${p.id}:${field}`);
    assert.doesNotMatch(p.reading, /[一-龯가-힣]/u, p.id);
    assert.match(p.ko, /[가-힣]/u, p.id);
  }
});

test('JST day changes exactly at 15:00 UTC, independent of host timezone', () => {
  assert.equal(Core.dayKey(Date.parse('2026-12-23T14:59:59.999Z')), '2026-12-23');
  assert.equal(Core.dayKey(new Date('2026-12-23T15:00:00.000Z')), '2026-12-24');
  assert.equal(Core.dayKey(Date.parse('2026-12-31T15:00:00Z')), '2027-01-01');
});

test('calendar validation and day arithmetic handle leap years and month boundaries', () => {
  assert.equal(Core.validDay('2024-02-29'), true);
  for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-01', '2026-12-32', '2026-2-01', '', null, []]) assert.equal(Core.validDay(bad), false);
  assert.equal(Core.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(Core.addDays('2024-02-29', 1), '2024-03-01');
  assert.equal(Core.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(Core.addDays('2027-01-01', -1), '2026-12-31');
  assert.throws(() => Core.addDays('2026-02-30', 1));
  assert.throws(() => Core.addDays('2026-12-02', 1.5));
});

test('trip countdown and travel window match December 24 to 27 inclusive', () => {
  assert.equal(Core.tripLabel('2026-12-02'), '출발 D-22');
  assert.equal(Core.tripLabel('2026-12-23'), '출발 D-1');
  for (const d of ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']) assert.equal(Core.tripLabel(d), '오사카 여행 중');
  assert.equal(Core.tripLabel('2026-12-28'), '여행 후에도 하루 10분');
});

test('new travel storage never reads or writes the original harukana:v1 key', () => {
  const storage = memoryStorage();
  const store = Core.createStore(storage, phrases);
  assert.equal(storage.calls.length, 1);
  assert.equal(store.save(), true);
  Core.grade(store.state, ids[0], true, now);
  store.save();
  assert.equal(storage.data.get('harukana:v1'), storage.original);
  assert.ok(storage.calls.every(([, key]) => key === Core.STORAGE_KEY));
  const reloaded = Core.createStore(storage, phrases);
  assert.equal(reloaded.state.records[ids[0]].correct, 1);
});

test('valid travel state preserves settings, stars, records, and day progress across reload', () => {
  const saved = Core.emptyState();
  Core.grade(saved, ids[3], true, now);
  saved.days[day].seconds = 129.5;
  saved.stars[ids[3]] = true;
  saved.prefs = { cat: 'hotel', onlyStars: true, quizMode: 'reverse' };
  const store = Core.createStore(memoryStorage(JSON.stringify(saved)), phrases);
  assert.deepEqual(store.state, saved);
});

test('normalization bounds malformed numeric values and excludes unknown IDs and invalid dates', () => {
  const state = Core.emptyState();
  state.records[ids[0]] = { correct: -4, wrong: 2.9, attempts: 999, box: 300, due: '2026-02-30', lastSeen: Infinity, promoted: 'bad' };
  state.records['t:airport-99'] = { correct: 99 };
  state.stars[ids[0]] = true;
  state.stars['t:airport-99'] = true;
  state.days[day] = { seconds: 900, attempts: 2, correct: 99 };
  state.days['2026-02-30'] = { seconds: 500, attempts: 1, correct: 1 };
  state.prefs = { cat: 'unknown', onlyStars: 'yes', quizMode: 'typo' };
  const normal = Core.normalize(state, phrases);
  assert.deepEqual(normal.records[ids[0]], { correct: 0, wrong: 2, attempts: 2, box: 5, due: null, lastSeen: 0, promoted: null });
  assert.equal(normal.records['t:airport-99'], undefined);
  assert.deepEqual(normal.stars, { [ids[0]]: true });
  assert.deepEqual(normal.days[day], { seconds: 600, attempts: 2, correct: 2 });
  assert.equal(normal.days['2026-02-30'], undefined);
  assert.deepEqual(normal.prefs, { cat: 'all', onlyStars: false, quizMode: 'meaning' });
});

test('malformed JSON, future schema, and non-object stored data are protected from overwrite', () => {
  for (const raw of ['{broken', '{"version":2,"records":{"important":"keep"}}', 'null', '[]']) {
    const storage = memoryStorage(raw), warnings = [];
    const store = Core.createStore(storage, phrases, message => warnings.push(message));
    assert.equal(store.writable, false, raw);
    Core.grade(store.state, ids[0], true, now);
    assert.equal(store.save(), false);
    assert.equal(storage.data.get(Core.STORAGE_KEY), raw);
    assert.ok(warnings.length > 0);
  }
});

test('structurally corrupt same-version state is protected rather than normalized over the raw record', () => {
  for (const field of ['records', 'stars', 'days', 'prefs']) for (const invalid of ['corrupt', []]) {
    const data = Core.emptyState(); data[field] = invalid;
    const raw = JSON.stringify(data), storage = memoryStorage(raw);
    const store = Core.createStore(storage, phrases);
    assert.equal(store.writable, false, field + ':' + JSON.stringify(invalid));
    assert.equal(store.save(), false);
    assert.equal(storage.data.get(Core.STORAGE_KEY), raw);
  }
});

test('blocked localStorage still allows memory-only study with an explicit warning', () => {
  const storage = memoryStorage(); storage.failRead = true;
  const store = Core.createStore(storage, phrases);
  assert.equal(store.writable, false);
  assert.ok(store.warning);
  Core.grade(store.state, ids[0], true, now);
  assert.equal(store.state.records[ids[0]].correct, 1);
  assert.equal(store.save(), false);
  assert.equal(storage.data.has(Core.STORAGE_KEY), false);
});

test('quota failure preserves existing bytes and current in-memory answers', () => {
  const storage = memoryStorage(JSON.stringify(Core.emptyState()));
  const store = Core.createStore(storage, phrases), before = storage.data.get(Core.STORAGE_KEY);
  Core.grade(store.state, ids[0], false, now);
  storage.failWrite = true;
  assert.equal(store.save(), false);
  assert.equal(storage.data.get(Core.STORAGE_KEY), before);
  assert.equal(store.state.records[ids[0]].wrong, 1);
  assert.ok(store.warning);
  storage.failWrite = false;
  assert.equal(store.save(), true);
  assert.equal(JSON.parse(storage.data.get(Core.STORAGE_KEY)).records[ids[0]].wrong, 1);
  assert.equal(store.warning, '');
});

test('grading records correct/wrong totals and promotes at most once per JST day', () => {
  const state = Core.emptyState();
  for (let n = 0; n < 3; n++) Core.grade(state, ids[0], true, now + n * 1000);
  assert.equal(state.records[ids[0]].box, 1);
  assert.equal(state.records[ids[0]].due, '2026-12-03');
  Core.grade(state, ids[0], true, now + 86400000);
  assert.equal(state.records[ids[0]].box, 2);
  assert.equal(state.records[ids[0]].due, '2026-12-06');
  assert.deepEqual(state.days[day], { seconds: 0, attempts: 3, correct: 3 });
  assert.equal(state.days['2026-12-03'].correct, 1);
});

test('an incorrect answer resets the interval and remains due today; relearning does not skip stages', () => {
  const state = Core.emptyState();
  for (let n = 0; n < 4; n++) Core.grade(state, ids[0], true, now + n * 86400000);
  assert.equal(state.records[ids[0]].box, 4);
  Core.grade(state, ids[0], false, now + 3 * 86400000 + 1000);
  assert.equal(state.records[ids[0]].box, 0);
  assert.equal(state.records[ids[0]].due, '2026-12-05');
  Core.grade(state, ids[0], true, now + 3 * 86400000 + 2000);
  Core.grade(state, ids[0], true, now + 3 * 86400000 + 3000);
  assert.equal(state.records[ids[0]].box, 1);
  assert.equal(state.records[ids[0]].attempts, 7);
  assert.equal(state.records[ids[0]].wrong, 1);
});

test('grading rejects legacy IDs without touching existing state', () => {
  const state = Core.emptyState(), before = JSON.stringify(state);
  assert.throws(() => Core.grade(state, 'w:私', true, now));
  assert.equal(JSON.stringify(state), before);
});

test('review queue prioritizes due and incorrect cards ahead of new or future-due cards', () => {
  const state = Core.emptyState();
  Core.grade(state, 't:hotel-01', false, now);
  Core.grade(state, 't:shopping-01', true, now - 2 * 86400000);
  Core.grade(state, 't:airport-01', true, now);
  const queue = Core.reviewQueue(phrases, state, day, 100);
  assert.equal(queue.length, 100);
  assert.equal(new Set(queue).size, 100);
  assert.deepEqual(new Set(queue.slice(0, 2)), new Set(['t:hotel-01', 't:shopping-01']));
  assert.equal(queue.at(-1), 't:airport-01');
});

test('new daily review balances all five categories and is deterministic for the same day', () => {
  const state = Core.emptyState();
  const first = Core.reviewQueue(phrases, state, day, 10);
  assert.deepEqual(Core.reviewQueue(phrases, state, day, 10), first);
  assert.equal(new Set(first).size, 10);
  for (const cat of Object.keys(cats)) assert.equal(first.filter(id => id.startsWith('t:' + cat + '-')).length, 2);
  assert.deepEqual(Core.reviewQueue([], state, day, 10), []);
});

test('all 100 phrases produce unambiguous four-option questions in each of three modes', () => {
  for (const mode of ['meaning', 'reverse', 'listen']) for (const p of phrases) {
    const q = Core.question(phrases, p, mode, () => 0.37);
    assert.equal(q.mode, mode);
    assert.equal(q.answerId, p.id);
    assert.equal(q.options.length, 4);
    assert.equal(q.options.filter(o => o.id === p.id).length, 1);
    assert.equal(new Set(q.options.map(o => o.label)).size, 4);
    assert.equal(new Set(q.options.map(o => o.id)).size, 4);
    assert.equal(q.options.find(o => o.id === p.id).label, mode === 'reverse' ? p.word : p.meaning);
    assert.ok(q.options.every(o => phrases.find(x => x.id === o.id).cat === p.cat));
  }
});

test('question generation filters duplicate labels and fails clearly when four choices are impossible', () => {
  const answer = phrases[0];
  const duplicate = { ...answer, id: 't:airport-98' };
  const q = Core.question([answer, duplicate, ...phrases.slice(1, 4)], answer, 'meaning', () => 0.5);
  assert.equal(new Set(q.options.map(o => o.label)).size, 4);
  assert.throws(() => Core.question([answer, duplicate, phrases[1]], answer, 'meaning'));
  assert.throws(() => Core.question(phrases, answer, 'invalid'));
});

test('active time credits short elapsed intervals but skips long suspension gaps and backward clocks', () => {
  const state = Core.emptyState();
  assert.equal(Core.addStudyTime(state, now, now + 1000), 1);
  assert.equal(Core.addStudyTime(state, now + 1000, now + 6000), 5);
  assert.equal(Core.addStudyTime(state, now + 6000, now + 11001), 0);
  assert.equal(Core.addStudyTime(state, now, now - 1), 0);
  assert.equal(Core.addStudyTime(state, NaN, now), 0);
  assert.equal(Core.addStudyTime(state, now, Infinity), 0);
  assert.equal(Core.addStudyTime(state, now, now), 0);
  assert.equal(state.days[day].seconds, 6);
});

test('study intervals crossing JST midnight split between the two actual dates', () => {
  const state = Core.emptyState();
  const from = Date.parse('2026-12-23T14:59:58Z');
  assert.equal(Core.addStudyTime(state, from, from + 4000), 4);
  assert.equal(state.days['2026-12-23'].seconds, 2);
  assert.equal(state.days['2026-12-24'].seconds, 2);
});

test('daily study goal caps at 600 seconds and does not consume the following day allowance', () => {
  const state = Core.emptyState();
  Core.today(state, '2026-12-23').seconds = 599;
  const from = Date.parse('2026-12-23T14:59:58Z');
  assert.equal(Core.addStudyTime(state, from, from + 4000), 3);
  assert.equal(state.days['2026-12-23'].seconds, 600);
  assert.equal(state.days['2026-12-24'].seconds, 2);
  assert.equal(Core.summary(state, phrases, '2026-12-23').done, true);
  assert.equal(Core.summary(state, phrases, '2026-12-24').done, false);
});

test('summary separates studied, due, stars, answer accuracy, and active seconds', () => {
  const state = Core.emptyState();
  Core.grade(state, ids[0], true, now);
  Core.grade(state, ids[1], false, now);
  Core.grade(state, ids[1], false, now + 1000);
  state.stars[ids[1]] = true;
  Core.addStudyTime(state, now, now + 3000);
  assert.deepEqual(Core.summary(state, phrases, day), { seconds: 3, attempts: 3, correct: 1, learned: 2, due: 1, starred: 1, done: false });
});

test('travel backup export/import round-trip preserves progress without touching the original app', () => {
  const first = Core.createStore(memoryStorage(), phrases);
  Core.grade(first.state, ids[2], true, now);
  first.state.prefs.quizMode = 'listen'; first.state.stars[ids[2]] = true;
  Core.addStudyTime(first.state, now, now + 2345);
  const text = first.exportBackup();
  assert.equal(JSON.parse(text).app, 'harukana-travel');
  const targetStorage = memoryStorage(), second = Core.createStore(targetStorage, phrases);
  second.importBackup(text);
  assert.deepEqual(second.state, first.state);
  assert.equal(targetStorage.data.get('harukana:v1'), targetStorage.original);
});

test('invalid or future backup does not alter in-memory state or persisted data', () => {
  const storage = memoryStorage(), store = Core.createStore(storage, phrases);
  Core.grade(store.state, ids[1], false, now); store.save();
  const beforeState = JSON.stringify(store.state), beforeRaw = storage.data.get(Core.STORAGE_KEY);
  for (const bad of ['{broken', '{}', '{"app":"harukana","version":2,"state":{}}', '{"app":"harukana-travel","version":2,"state":{"version":2}}']) {
    assert.throws(() => store.importBackup(bad));
    assert.equal(JSON.stringify(store.state), beforeState);
    assert.equal(storage.data.get(Core.STORAGE_KEY), beforeRaw);
  }
});

test('structurally corrupt same-version backup is rejected atomically', () => {
  const storage = memoryStorage(), store = Core.createStore(storage, phrases);
  Core.grade(store.state, ids[1], true, now); store.save();
  const beforeState = JSON.stringify(store.state), beforeRaw = storage.data.get(Core.STORAGE_KEY);
  for (const field of ['records', 'stars', 'days', 'prefs']) {
    const broken = Core.emptyState(); broken[field] = 'broken';
    assert.throws(() => store.importBackup(JSON.stringify({ app: 'harukana-travel', version: 1, state: broken })), field);
    assert.equal(JSON.stringify(store.state), beforeState);
    assert.equal(storage.data.get(Core.STORAGE_KEY), beforeRaw);
  }
});

test('import quota error keeps both previous live state and stored bytes intact', () => {
  const storage = memoryStorage(), store = Core.createStore(storage, phrases);
  Core.grade(store.state, ids[0], false, now); store.save();
  const beforeState = JSON.stringify(store.state), beforeRaw = storage.data.get(Core.STORAGE_KEY);
  const incoming = Core.emptyState(); Core.grade(incoming, ids[1], true, now);
  storage.failWrite = true;
  assert.throws(() => store.importBackup(JSON.stringify({ app: 'harukana-travel', version: 1, state: incoming })));
  assert.equal(JSON.stringify(store.state), beforeState);
  assert.equal(storage.data.get(Core.STORAGE_KEY), beforeRaw);
});

test('protected damaged storage cannot be bypassed by importing a valid backup', () => {
  const raw = '{damaged', storage = memoryStorage(raw), store = Core.createStore(storage, phrases);
  const valid = JSON.stringify({ app: 'harukana-travel', version: 1, state: Core.emptyState() });
  assert.throws(() => store.importBackup(valid));
  assert.equal(storage.data.get(Core.STORAGE_KEY), raw);
});
