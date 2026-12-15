/* 문법과 회화 — 선택한 한 과 또는 한 장면을 공부해요. */
'use strict';

const Study = { role: new Set(), playing: null };
const studyBody = $('#study-body');

function jpHtml(jp) {
  return escapeHtml(jp).replace(/\{([^|}]+)\|([^}]+)\}/g, '<ruby>$1<rt>$2</rt></ruby>').replace(/~/g, '');
}
// audio/index.js의 문장 키와 같아야 해요.
function jpSpeech(jp) {
  return jp.replace(/\{[^|}]+\|([^}]+)\}/g, '$1').replace(/~/g, '').replace(/\s+/g, '');
}
function jpPron(jp) {
  const reading = jp.replace(/\{[^|}]+\|([^}]+)\}/g, '$1').replace(/は~/g, 'わ').replace(/へ~/g, 'え');
  return reading.split(/\s+/).map(w => toKoPron(w)).join(' ')
    .replace(/。/g, '. ').replace(/、/g, ', ').replace(/？/g, '? ').replace(/\s+/g, ' ').trim();
}

// 목차의 순서가 바뀌어도 저장한 단원으로 돌아올 수 있도록 번호 대신 키를 써요.
function studyCourse(tab = state.prefs.studyTab) {
  const talk = tab === 'talk';
  const list = talk ? TALKS : GRAMMAR;
  const pref = talk ? 'studyTalk' : 'studyGrammar';
  const done = unit => isMastered((talk ? 'tl:' : 'gl:') + unit.key);
  const current = list.find(unit => unit.key === state.prefs[pref]) || list.find(unit => !done(unit)) || list[0];
  return { talk, list, pref, done, current, index: list.indexOf(current) };
}
function rememberStudy(tab, key) {
  const { talk, list, pref, current } = studyCourse(tab);
  state.prefs.studyTab = talk ? 'talk' : 'grammar';
  state.prefs[pref] = list.some(unit => unit.key === key) ? key : current.key;
  save();
}
function openStudy(tab, key) {
  rememberStudy(tab, key);
  go('study');
}

renderers.study = function renderStudy() {
  stopStudyAudio();
  const { talk, list, current, index, pref } = studyCourse();
  // #study 주소로 바로 들어왔을 때도 문제를 맞힌 순간 목차가 다음 과로 넘어가지 않게 해요.
  if (state.prefs[pref] !== current.key) rememberStudy(state.prefs.studyTab, current.key);
  $$('#study-tab button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === (talk ? 'talk' : 'grammar'))));
  $('#study-sub').textContent = talk ? '대화를 듣고 따라 말해 보세요.' : '예문을 듣고 빈칸을 채워 보세요.';
  studyBody.innerHTML = `
    <nav class="study-index" aria-label="${talk ? '회화 장면' : '문법 목차'}"></nav>
    <section class="study-page ${talk ? 'talk-card' : 'study-card'}" data-${talk ? 'talk' : 'lesson'}="${current.key}" aria-labelledby="unit-title">
      <header class="unit-head">
        <h2 id="unit-title" tabindex="-1"><span class="unit-number">${talk ? '장면 ' + (index + 1) : (index + 1) + '과'}</span> ${escapeHtml(current.title)}</h2>
        <p>${escapeHtml(talk ? current.desc : current.sub)}</p>
      </header>
      ${talk ? talkHtml(current) : grammarHtml(current)}
      <div class="unit-turn">
        <button data-turn="-1" ${index === 0 ? 'disabled' : ''}>${studyIcon('back')} 이전 ${talk ? '장면' : '과'}</button>
        <button data-turn="1" ${index === list.length - 1 && talk ? 'disabled' : ''}>
          ${index === list.length - 1 && !talk ? '기초 회화로' : talk ? '다음 장면' : '다음 과'} ${studyIcon('next')}</button>
      </div>
    </section>`;
  renderStudyIndex();
  syncStudyOptions();
  if (talk) syncRole(current.key);
};

function renderStudyIndex() {
  const { talk, list, current, done, index } = studyCourse();
  const count = list.filter(done).length;
  const label = talk ? '연습한 장면' : '완료한 과';
  const number = i => talk ? '장면 ' + (i + 1) : (i + 1) + '과';
  $('.study-index', studyBody).innerHTML = `
    <div class="study-index-top">
      <label class="unit-jump">
        <span aria-hidden="true">${studyIcon('list')} ${talk ? '장면 선택' : '목차'} ${studyIcon('down')}</span>
        <select id="study-picker" aria-label="${talk ? '회화 장면 선택' : '문법 목차'}">
          ${list.map((unit, i) => `<option value="${unit.key}" ${unit === current ? 'selected' : ''}>${number(i)} · ${escapeHtml(unit.title)}${done(unit) ? ' ✓' : ''}</option>`).join('')}
        </select>
      </label>
      <span class="unit-index-label">${talk ? '장면' : '목차'}</span>
      <span class="unit-progress">${talk ? '연습' : '완료'} <strong>${count}</strong> / ${list.length}</span>
    </div>
    <div class="unit-meter" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuenow="${count}" aria-valuemax="${list.length}">
      <div style="width:${100 * count / list.length}%"></div>
    </div>
    <div class="unit-list">
      ${list.map((unit, i) => `<button data-toggle="${unit.key}" ${index === i ? 'aria-current="step"' : ''}>
        <span>${String(i + 1).padStart(2, '0')}</span> ${escapeHtml(unit.title)}
        ${done(unit) ? studyIcon('check') + '<span class="sr-only">완료</span>' : ''}
      </button>`).join('')}
    </div>`;
  const menu = $('.unit-list', studyBody);
  const active = $('[aria-current]', menu);
  menu.scrollTop = active.offsetTop - (menu.clientHeight - active.offsetHeight) / 2;
}

function studyIcon(name) {
  const paths = {
    back: 'm15 6-6 6 6 6', next: 'm9 6 6 6-6 6', down: 'm6 9 6 6 6-6',
    check: 'm4 12 5 5L20 6', list: 'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
    play: 'M7 5v14l11-7z', stop: 'M6 6h12v12H6z',
    sound: 'M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12',
  };
  const fill = name === 'play' || name === 'stop' ? 'currentColor' : 'none';
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

function grammarHtml(g) {
  return `<p class="study-body">${escapeHtml(g.body)}</p>
    <p class="pattern"><span class="pattern-label">문형</span><span class="kana-font">${escapeHtml(g.pattern)}</span></p>
    ${studyLines(g, g.examples)}
    <div class="quiz-box">
      <h3 class="quiz-label">확인 문제</h3>
      ${g.quiz.map((q, i) => quizHtml(g.key, q, i)).join('')}
    </div>`;
}
function talkHtml(t) {
  return `${studyLines(t, t.lines)}
    <button class="talk-done" data-done="${t.key}">${studyIcon('check')} ${isMastered('tl:' + t.key) ? '다시 연습했어요' : '이 장면 연습했어요'}</button>`;
}

function studyLines(unit, lines) {
  const talk = !!unit.lines;
  return `<div class="study-lines">
    <div class="listen-tools">
      ${talk ? `<button data-role="${unit.key}" aria-pressed="false">내 대사 가리기</button>` : `<h3>예문 <span>${lines.length}</span></h3>`}
      <button data-play="${unit.key}">${studyIcon('play')} 전체 듣기</button>
    </div>
    <div class="${talk ? 'bubbles' : 'ex-list'}">${lines.map((line, i) => `
      <button class="${talk ? 'bubble side-' + line.side : 'ex-row'}" data-jp="${escapeHtml(line.jp)}" data-line="${unit.key}:${i}">
        ${talk ? `<span class="who">${escapeHtml(line.who)}</span>` : ''}
        <span class="${talk ? 'b-jp' : 'ex-jp-line'} kana-font" lang="ja">${jpHtml(line.jp)}</span>
        <span class="${talk ? 'b-pron' : 'ex-pron-line'}">${escapeHtml(jpPron(line.jp))}</span>
        <span class="${talk ? 'b-ko' : 'ex-ko-line'}">${escapeHtml(line.ko)}</span>
        <span class="ko-tip">눌러서 뜻 보기</span>
        ${line.side === 'a' ? '<span class="b-hidden">눌러서 내 대사 보기</span>' : ''}
        <span class="listen-icon">${studyIcon('sound')}<span class="sr-only">소리 듣기</span></span>
      </button>`).join('')}</div>
  </div>`;
}

function quizHtml(key, q, i) {
  const solved = !!state.grammar[key + ':' + i];
  const [before, after] = q.q.split('＿');
  const answer = q.q.replace('＿', q.choices[q.a]);
  const blank = solved ? `<span class="blank filled">${escapeHtml(q.choices[q.a])}</span>` : '<span class="blank" lang="ko"><span class="sr-only">빈칸</span></span>';
  return `<div class="quiz-q ${solved ? 'solved' : ''}" data-quiz="${key}:${i}">
    <p class="quiz-ko">${escapeHtml(q.ko)}</p>
    <p class="quiz-jp kana-font" lang="ja">${escapeHtml(before)}${blank}${escapeHtml(after)}</p>
    ${solved ? `
      <p class="ex-pron-line">${escapeHtml(jpPron(answer.replace(/は(?=\s)/g, 'は~')))}</p>
      <button data-replay data-jp="${escapeHtml(answer)}">
        <span class="listen-icon">${studyIcon('sound')}</span> <span class="replay-label">정답 문장 듣기</span>
      </button>` : `
      <div class="quiz-choices" lang="ja">${shuffle(q.choices.map((_, ci) => ci)).map(ci =>
        `<button data-choice="${ci}">${escapeHtml(q.choices[ci])}</button>`).join('')}</div>
      <p class="quiz-fb small" role="status"></p>`}
  </div>`;
}

/* ---------- 누르기 ---------- */
function syncStudyOptions() {
  const view = $('#view-study');
  view.classList.toggle('show-pron', !!state.settings.studyPron);
  view.classList.toggle('hide-ko', !!state.settings.studyHide);
  $$('.switch[data-study]', view).forEach(b => b.setAttribute('aria-checked', String(!!state.settings[b.dataset.study])));
}

function syncRole(key) {
  const role = Study.role.has(key);
  $('.talk-card', studyBody).classList.toggle('role', role);
  const btn = $('[data-role]', studyBody);
  btn.setAttribute('aria-pressed', String(role));
  btn.textContent = role ? '내 대사 보이기' : '내 대사 가리기';
  $$('.side-a', studyBody).forEach(row => row.classList.remove('revealed', 'show-ko'));
}

$('#study-tab').addEventListener('click', e => {
  const tab = e.target.closest('button');
  if (!tab || tab.getAttribute('aria-pressed') === 'true') return;
  rememberStudy(tab.dataset.value);
  renderers.study();
});

$$('#view-study .switch[data-study]').forEach(b => b.addEventListener('click', () => {
  const key = b.dataset.study;
  state.settings[key] = !state.settings[key];
  if (key === 'studyHide') $$('.show-ko', studyBody).forEach(row => row.classList.remove('show-ko'));
  save();
  syncStudyOptions();
}));

function selectUnit(key, tab = state.prefs.studyTab) {
  rememberStudy(tab, key);
  renderers.study();
  const title = $('#unit-title');
  title.focus({ preventScroll: true });
  studyBody.scrollIntoView({ block: 'start' });
}
studyBody.addEventListener('change', e => {
  if (e.target.id === 'study-picker') selectUnit(e.target.value);
});

studyBody.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.toggle) return selectUnit(d.toggle);
  if (d.turn) {
    const { list, index } = studyCourse();
    const next = list[index + Number(d.turn)];
    if (next) selectUnit(next.key);
    else if (d.turn === '1') selectUnit(undefined, 'talk');
    return;
  }
  if (d.choice !== undefined) return answerGrammar(b);
  if (d.play) {
    if (Study.playing?.all) stopStudyAudio();
    else playStudyRows($$('[data-line]', studyBody), true);
  }
  if (d.jp) {
    b.classList.add('revealed', 'show-ko');
    if (Study.playing?.row === b) stopStudyAudio();
    else playStudyRows([b]);
  }
  if (d.role) {
    stopStudyAudio();
    if (Study.role.has(d.role)) Study.role.delete(d.role);
    else Study.role.add(d.role);
    syncRole(d.role);
  }
  if (d.done) {
    stopStudyAudio();
    charStat('tl:' + d.done).m = true;
    markStudied();
    save();
    renderStudyIndex();
    b.innerHTML = studyIcon('check') + ' 다시 연습했어요';
    toast('이 장면을 연습한 것으로 기록했어요');
  }
});

function answerGrammar(btn) {
  if (btn.disabled) return;
  stopStudyAudio();
  const box = btn.closest('[data-quiz]');
  const [key, qi] = box.dataset.quiz.split(':');
  const g = GRAMMAR.find(x => x.key === key);
  const q = g.quiz[+qi];
  const pick = +btn.dataset.choice;
  const ok = pick === q.a;
  const reached = recordAnswer('g:' + key + ':' + qi, ok);
  Sfx.play(ok);
  if (ok) {
    state.grammar[box.dataset.quiz] = true;
    const allDone = g.quiz.every((_, i) => state.grammar[key + ':' + i]);
    if (allDone) charStat('gl:' + key).m = true;
    save();
    renderStudyIndex();
    box.outerHTML = quizHtml(key, q, +qi);
    const replay = $('[data-quiz="' + key + ':' + qi + '"] [data-replay]', studyBody);
    replay.focus({ preventScroll: true });
    playStudyRows([replay], false, state.settings.sfx ? 280 : 0);
    toast(allDone ? (GRAMMAR.indexOf(g) + 1) + '과를 마쳤어요!' : '정답이에요!');
  } else {
    buzz();
    btn.classList.add('is-wrong');
    btn.disabled = true;
    $('.quiz-fb', box).textContent = '‘' + q.choices[pick] + '’는 아니에요. 다시 골라 보세요.';
    $('[data-choice]:not(:disabled)', box).focus({ preventScroll: true });
  }
  if (reached) celebrate();
}

/* ---------- 예문·대화·정답 재생 ---------- */
function setLinePlaying(row, active) {
  row.classList.toggle('playing', active);
  const replay = $('.replay-label', row);
  const icon = $('.listen-icon', row);
  $('svg', icon).outerHTML = studyIcon(active ? 'stop' : 'sound');
  if (replay) replay.textContent = active ? '정답 문장 정지' : '정답 문장 듣기';
  else $('.sr-only', icon).textContent = active ? '재생 정지' : '소리 듣기';
}

function stopStudyAudio() {
  const playing = Study.playing;
  if (!playing) return;
  Study.playing = null;
  Speech.stop();
  if (playing.row) setLinePlaying(playing.row, false);
  if (playing.all) $('[data-play]', studyBody).innerHTML = studyIcon('play') + ' 전체 듣기';
}

async function playStudyRows(rows, all = false, delay = 0) {
  stopStudyAudio();
  const playing = { all, row: null };
  Study.playing = playing;
  try {
    for (const [i, row] of rows.entries()) {
      playing.row = row;
      setLinePlaying(row, true);
      if (all) {
        $('[data-play]', studyBody).innerHTML = studyIcon('stop') + ' 정지 ' + (i + 1) + ' / ' + rows.length;
        row.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
      // 예상 시간 대신 재생이 실제로 끝나길 기다려요. 중간에 다른 줄을 눌렀다면 이전 재생은 더 진행하지 않아요.
      const completed = await Speech.speak(jpSpeech(row.dataset.jp), i ? 250 : delay);
      if (Study.playing !== playing || !completed) break;
      setLinePlaying(row, false);
      playing.row = null;
    }
  } finally {
    if (Study.playing === playing) stopStudyAudio();
  }
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') stopStudyAudio(); });
