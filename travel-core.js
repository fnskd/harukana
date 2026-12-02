/* 하루가나 여행 복습: UI와 분리된 저장/출제/간격 복습 로직. 외부 의존성 없음. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TravelCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const STORAGE_KEY = 'harukana:travel:v1';
  const GOAL_SECONDS = 600;
  const TRIP = Object.freeze({ start: '2026-12-24', end: '2026-12-27', timezone: 'Asia/Tokyo' });
  const INTERVALS = Object.freeze([0, 1, 3, 7, 14, 30]);
  const DAY_MS = 86400000;
  const JST_MS = 9 * 3600000;
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const bounded = (v, max = 100000000) => Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0;
  const integer = (v, max) => Math.floor(bounded(v, max));
  const dayKey = (when = Date.now()) => new Date(Number(when instanceof Date ? when.getTime() : when) + JST_MS).toISOString().slice(0, 10);
  function validDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00.000Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  function addDays(day, n) {
    if (!validDay(day) || !Number.isInteger(n)) throw new TypeError('Invalid review date');
    return new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
  }
  function tripLabel(day) {
    if (day < TRIP.start) return `출발 D-${Math.round((Date.parse(TRIP.start) - Date.parse(day)) / DAY_MS)}`;
    if (day <= TRIP.end) return '오사카 여행 중';
    return '여행 후에도 하루 10분';
  }
  function emptyState() {
    return { version: 1, records: {}, stars: {}, days: {}, prefs: { cat: 'all', onlyStars: false, quizMode: 'meaning' } };
  }
  function validStateShape(value) {
    return object(value) && value.version === 1 &&
      ['records', 'stars', 'days', 'prefs'].every(key => object(value[key])) &&
      Object.values(value.records).every(object) && Object.values(value.days).every(object) &&
      Object.values(value.stars).every(star => typeof star === 'boolean');
  }
  function normalize(saved, phrases) {
    const state = emptyState();
    if (!object(saved)) return state;
    for (const p of phrases) {
      if (object(saved.records) && own(saved.records, p.id) && object(saved.records[p.id])) {
        const r = saved.records[p.id];
        const correct = integer(r.correct), wrong = integer(r.wrong);
        state.records[p.id] = { correct, wrong, attempts: correct + wrong,
          box: integer(r.box, 5), due: validDay(r.due) ? r.due : null,
          lastSeen: bounded(r.lastSeen, 8640000000000000),
          promoted: validDay(r.promoted) ? r.promoted : null };
      }
      if (object(saved.stars) && own(saved.stars, p.id) && saved.stars[p.id] === true) state.stars[p.id] = true;
    }
    if (object(saved.days)) for (const [day, record] of Object.entries(saved.days)) {
      if (!validDay(day) || !object(record)) continue;
      const attempts = integer(record.attempts);
      state.days[day] = { seconds: bounded(record.seconds, GOAL_SECONDS), attempts,
        correct: Math.min(attempts, integer(record.correct)) };
    }
    if (object(saved.prefs)) {
      const cats = new Set(['all', ...phrases.map(p => p.cat)]);
      if (cats.has(saved.prefs.cat)) state.prefs.cat = saved.prefs.cat;
      state.prefs.onlyStars = saved.prefs.onlyStars === true;
      if (['meaning', 'listen', 'reverse'].includes(saved.prefs.quizMode)) state.prefs.quizMode = saved.prefs.quizMode;
    }
    return state;
  }
  /* 손상/미래버전 저장은 덮어쓰지 않으며, localStorage 차단 시 메모리 학습을 허용. */
  function createStore(storage, phrases, onWarning = () => {}) {
    let state = emptyState(), writable = true, warning = '';
    function warn(message) { warning = message; onWarning(message); }
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (!validStateShape(parsed)) throw new Error('unsupported');
        state = normalize(parsed, phrases);
      }
    } catch (_) {
      writable = false;
      warn('여행 기록을 읽을 수 없어 이번 학습은 임시로 진행해요. 저장된 원본은 덮어쓰지 않아요.');
    }
    return {
      get state() { return state; },
      get warning() { return warning; },
      get writable() { return writable; },
      save() {
        if (!writable) return false;
        try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); warning = ''; return true; }
        catch (_) { warn('저장 공간을 사용할 수 없어 여행 기록이 임시 상태예요. 여행 기록을 파일로 저장해 주세요.'); return false; }
      },
      importBackup(text) {
        const data = JSON.parse(text);
        if (!object(data) || data.app !== 'harukana-travel' || data.version !== 1 || !validStateShape(data.state)) {
          throw new Error('여행 회화 기록 파일이 아니에요.');
        }
        if (!writable) throw new Error('기존 여행 기록을 보호하고 있어 덮어쓸 수 없어요.');
        const next = normalize(data.state, phrases);
        // 저장 성공 뒤에만 화면의 상태를 교체해요.
        storage.setItem(STORAGE_KEY, JSON.stringify(next));
        state = next;
        warning = '';
      },
      exportBackup() { return JSON.stringify({ app: 'harukana-travel', version: 1, exportedAt: new Date().toISOString(), state }, null, 2); },
    };
  }
  function today(state, day) {
    if (!validDay(day)) throw new TypeError('Invalid day');
    if (!own(state.days, day)) state.days[day] = { seconds: 0, attempts: 0, correct: 0 };
    return state.days[day];
  }
  function grade(state, id, correct, when = Date.now()) {
    if (!/^t:(airport|transport|hotel|restaurant|shopping)-\d{2}$/.test(id)) throw new TypeError('Invalid travel ID');
    const day = dayKey(when);
    const record = state.records[id] || { attempts: 0, correct: 0, wrong: 0, box: 0, due: day, lastSeen: 0, promoted: null };
    record.attempts++;
    if (correct) {
      record.correct++;
      // 같은 날 반복해서 맞혀도 장기 복습 단계를 여러 번 건너뛰지 않아요.
      record.box = Math.max(1, Math.min(5, record.box + (record.promoted === day ? 0 : 1)));
      record.promoted = day;
    } else { record.wrong++; record.box = 0; }
    record.due = addDays(day, INTERVALS[record.box]);
    record.lastSeen = Number(when instanceof Date ? when.getTime() : when);
    state.records[id] = record;
    const d = today(state, day);
    d.attempts++;
    if (correct) d.correct++;
    return record;
  }
  const hash = value => [...value].reduce((v, c) => (Math.imul(v, 31) + c.charCodeAt(0)) >>> 0, 7);
  function reviewQueue(phrases, state, day, limit = 10) {
    const ranks = [[], [], []];
    for (const p of phrases) {
      const r = state.records[p.id];
      const rank = !r || !r.attempts ? 1 : !r.due || r.due <= day ? 0 : 2;
      ranks[rank].push(p);
    }
    const result = [], cats = [...new Set(phrases.map(p => p.cat))];
    for (const group of ranks) {
      group.sort((a, b) => {
        const ar = state.records[a.id], br = state.records[b.id];
        return (ar?.due || day).localeCompare(br?.due || day) ||
          (ar?.lastSeen || 0) - (br?.lastSeen || 0) || hash(day + a.id) - hash(day + b.id);
      });
      const buckets = cats.map(cat => group.filter(p => p.cat === cat));
      while (buckets.some(b => b.length)) {
        for (const bucket of buckets) {
          if (bucket.length) result.push(bucket.shift().id);
          if (result.length >= limit) return result;
        }
      }
    }
    return result;
  }
  function shuffled(items, random = Math.random) {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.max(0, Math.min(0.99999999, random())) * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
  function question(phrases, answer, mode = 'meaning', random = Math.random) {
    if (!['meaning', 'listen', 'reverse'].includes(mode)) throw new TypeError('Invalid quiz mode');
    const label = p => mode === 'reverse' ? p.word : p.meaning;
    const others = shuffled(phrases.filter(p => p.id !== answer.id), random);
    others.sort((a, b) => Number(b.cat === answer.cat) - Number(a.cat === answer.cat));
    const labels = new Set([label(answer)]), options = [{ id: answer.id, label: label(answer) }];
    for (const p of others) {
      if (!labels.has(label(p))) { labels.add(label(p)); options.push({ id: p.id, label: label(p) }); }
      if (options.length === 4) break;
    }
    if (options.length < 4) throw new Error('퀴즈 보기 네 개를 만들 수 없어요.');
    return { answerId: answer.id, mode, options: shuffled(options, random) };
  }
  /* 브라우저는 화면이 활성일 때 검증된 짧은 시간 구간만 전달합니다. 자정은 JST로 나눠요. */
  function addStudyTime(state, from, to) {
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 5000) return 0;
    let cursor = from, credited = 0;
    while (cursor < to) {
      const day = dayKey(cursor);
      const midnight = Date.parse(addDays(day, 1) + 'T00:00:00+09:00');
      const end = Math.min(to, midnight), d = today(state, day);
      const delta = Math.min((end - cursor) / 1000, GOAL_SECONDS - d.seconds);
      d.seconds += delta; credited += delta; cursor = end;
    }
    return credited;
  }
  function summary(state, phrases, day) {
    const d = state.days[day] || { seconds: 0, attempts: 0, correct: 0 };
    return { ...d, learned: phrases.filter(p => state.records[p.id]?.attempts > 0).length,
      due: phrases.filter(p => { const r = state.records[p.id]; return r?.attempts > 0 && (!r.due || r.due <= day); }).length,
      starred: phrases.filter(p => state.stars[p.id]).length,
      done: d.seconds >= GOAL_SECONDS };
  }
  return Object.freeze({ STORAGE_KEY, GOAL_SECONDS, TRIP, INTERVALS, dayKey, validDay, addDays, tripLabel,
    emptyState, normalize, createStore, today, grade, reviewQueue, shuffled, question, addStudyTime, summary });
});
