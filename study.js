/* =========================================================
   study.js — 기초 문법 · 기초 회화 화면
   (app.js 다음에 읽혀요. app.js 의 $, state, Speech 같은 도우미를 그대로 써요)
   ========================================================= */
'use strict';

const Study = { tab: 'grammar', open: new Set(['desu']), role: new Set(), seqToken: 0 };

/* ---------- 일본어 문장 다루기 ---------- */
// {漢字|よみ} → 후리가나가 달린 한자, ~ 표시는 지워요
function jpHtml(jp) {
  return escapeHtml(jp).replace(/\{([^|}]+)\|([^}]+)\}/g, '<ruby>$1<rt>$2</rt></ruby>').replace(/~/g, '');
}
// 소리 낼 문장: 한자 대신 읽는 법, 띄어쓰기 없이
function jpSpeech(jp) {
  return jp.replace(/\{[^|}]+\|([^}]+)\}/g, '$1').replace(/~/g, '').replace(/\s+/g, '');
}
// 한글 발음: 조사 は~ → 와, へ~ → 에 로 읽어요
function jpPron(jp) {
  const reading = jp.replace(/\{[^|}]+\|([^}]+)\}/g, '$1').replace(/は~/g, 'わ').replace(/へ~/g, 'え');
  return reading.split(/\s+/).map(w => toKoPron(w)).join(' ')
    .replace(/。/g, '. ').replace(/、/g, ', ').replace(/？/g, '? ').replace(/\s+/g, ' ').trim();
}
function sayJp(jp) { Speech.speak(jpSpeech(jp)); }

function openStudy(tab) {
  if (tab) Study.tab = tab;
  go('study');
}

/* ---------- 화면 그리기 ---------- */
renderers.study = function renderStudy() {
  $$('#study-tab button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === Study.tab)));
  $('#study-sub').textContent = Study.tab === 'grammar'
    ? 'JLPT N5에 나오는 기초 문법 13과예요. 예문을 누르면 소리가 나와요.'
    : '자주 쓰는 상황 9가지예요. 말풍선을 누르면 소리가 나와요.';
  const v = $('#view-study');
  v.classList.toggle('show-pron', !!state.settings.studyPron);
  v.classList.toggle('hide-ko', !!state.settings.studyHide);
  $$('#view-study .switch[data-study]').forEach(b => b.setAttribute('aria-checked', String(!!state.settings[b.dataset.study])));
  $('#study-body').innerHTML = Study.tab === 'grammar' ? grammarHtml() : talkHtml();
};

function lessonDone(key) { return isMastered(`gl:${key}`); }

function grammarHtml() {
  const done = GRAMMAR.filter(g => lessonDone(g.key)).length;
  return `<p class="study-progress small">완료한 과 <strong>${done}</strong> / ${GRAMMAR.length}</p>` +
    GRAMMAR.map((g, i) => {
      const open = Study.open.has(g.key);
      return `<section class="card study-card ${open ? 'open' : ''}" data-lesson="${g.key}">
        <button class="study-head" data-toggle="${g.key}" aria-expanded="${open}">
          <span class="study-num" aria-hidden="true">${i + 1}</span>
          <span class="study-title"><strong>${escapeHtml(g.title)}</strong><span class="muted small">${escapeHtml(g.sub)}</span></span>
          ${lessonDone(g.key) ? '<span class="study-done">완료</span>' : ''}
          <svg class="chev" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        ${open ? `<div class="study-inner">
          <p class="study-body">${escapeHtml(g.body)}</p>
          <p class="pattern"><span class="pattern-label">문형</span><span class="kana-font">${escapeHtml(g.pattern)}</span></p>
          <div class="ex-list">${g.examples.map(ex => exHtml(ex)).join('')}</div>
          <div class="quiz-box">
            <p class="quiz-label">확인 문제</p>
            ${g.quiz.map((q, qi) => quizHtml(g.key, q, qi)).join('')}
          </div>
        </div>` : ''}
      </section>`;
    }).join('');
}

function exHtml(ex) {
  return `<button class="ex-row" data-jp="${escapeHtml(ex.jp)}" aria-label="${escapeHtml(jpSpeech(ex.jp))}, ${escapeHtml(ex.ko)}. 소리 듣기">
    <span class="ex-jp-line kana-font">${jpHtml(ex.jp)}</span>
    <span class="ex-pron-line">${escapeHtml(jpPron(ex.jp))}</span>
    <span class="ex-ko-line">${escapeHtml(ex.ko)}</span>
  </button>`;
}

function quizHtml(key, q, qi) {
  const solved = !!state.grammar[`${key}:${qi}`];
  const [before, after] = q.q.split('＿');
  const shown = solved ? `<span class="blank filled">${escapeHtml(q.choices[q.a])}</span>` : '<span class="blank">＿＿</span>';
  return `<div class="quiz-q ${solved ? 'solved' : ''}" data-quiz="${key}:${qi}">
    <p class="quiz-ko">뜻: ${escapeHtml(q.ko)}</p>
    <p class="quiz-jp kana-font">${escapeHtml(before)}${shown}${escapeHtml(after || '')}</p>
    <div class="chips quiz-choices">${q.choices.map((c, ci) =>
      `<button data-choice="${ci}" ${solved ? 'disabled' : ''} class="${solved && ci === q.a ? 'is-right' : ''}">${escapeHtml(c)}</button>`).join('')}</div>
    <p class="quiz-fb small" aria-live="polite">${solved ? '정답이에요 ✓' : ''}</p>
  </div>`;
}

function talkHtml() {
  const done = TALKS.filter(t => isMastered(`tl:${t.key}`)).length;
  return `<p class="study-progress small">연습한 장면 <strong>${done}</strong> / ${TALKS.length}</p>` +
    TALKS.map((t, i) => {
      const role = Study.role.has(t.key);
      return `<section class="card talk-card ${role ? 'role' : ''}" data-talk="${t.key}">
        <div class="talk-head">
          <div><p class="eyebrow">${i + 1}장면</p><h2 class="h2">${escapeHtml(t.title)}</h2><p class="muted small">${escapeHtml(t.desc)}</p></div>
          ${isMastered(`tl:${t.key}`) ? '<span class="study-done">연습함</span>' : ''}
        </div>
        <div class="talk-tools">
          <button class="btn btn-secondary btn-sm" data-play="${t.key}">▶ 전체 듣기</button>
          <button class="btn btn-ghost btn-sm" data-role="${t.key}" aria-pressed="${role}">${role ? '내 대사 보이기' : '역할 연습 (내 대사 가리기)'}</button>
        </div>
        <div class="bubbles">${t.lines.map((l, li) => `
          <button class="bubble side-${l.side}" data-line="${t.key}:${li}" aria-label="${escapeHtml(l.who)}: ${escapeHtml(jpSpeech(l.jp))}, ${escapeHtml(l.ko)}">
            <span class="who">${escapeHtml(l.who)}</span>
            <span class="b-jp kana-font">${jpHtml(l.jp)}</span>
            <span class="b-pron">${escapeHtml(jpPron(l.jp))}</span>
            <span class="b-ko">${escapeHtml(l.ko)}</span>
            ${l.side === 'a' ? '<span class="b-hidden">탭해서 내 대사 보기</span>' : ''}
          </button>`).join('')}</div>
        <button class="btn btn-ghost btn-block btn-sm talk-done" data-done="${t.key}">${isMastered(`tl:${t.key}`) ? '다시 연습했어요 ✓' : '이 장면 연습했어요 ✓'}</button>
      </section>`;
    }).join('');
}

/* ---------- 누르기 ---------- */
$('#study-tab').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  Study.tab = b.dataset.value;
  Study.seqToken++;
  renderers.study();
});
$$('#view-study .switch[data-study]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.study;
  state.settings[k] = !state.settings[k];
  save();
  renderers.study();
}));

$('#study-body').addEventListener('click', e => {
  const t = e.target;
  const tog = t.closest('[data-toggle]');
  if (tog) {
    const k = tog.dataset.toggle;
    if (Study.open.has(k)) Study.open.delete(k); else Study.open.add(k);
    renderers.study();
    return;
  }
  const ex = t.closest('.ex-row');
  if (ex) { sayJp(ex.dataset.jp); ex.classList.add('show-ko'); return; }

  const choice = t.closest('[data-choice]');
  if (choice) { answerGrammar(choice); return; }

  const play = t.closest('[data-play]');
  if (play) { playTalk(play.dataset.play); return; }
  const role = t.closest('[data-role]');
  if (role) {
    const k = role.dataset.role;
    if (Study.role.has(k)) Study.role.delete(k); else Study.role.add(k);
    renderers.study();
    return;
  }
  const bubble = t.closest('[data-line]');
  if (bubble) {
    const [k, li] = bubble.dataset.line.split(':');
    bubble.classList.add('revealed', 'show-ko');
    sayJp(TALKS.find(x => x.key === k).lines[+li].jp);
    return;
  }
  const done = t.closest('[data-done]');
  if (done) {
    const c = charStat(`tl:${done.dataset.done}`);
    c.m = true;
    markStudied(); save();
    toast('잘했어요! 이 장면을 연습한 것으로 기록했어요');
    renderers.study();
  }
});

function answerGrammar(btn) {
  const qBox = btn.closest('[data-quiz]');
  const [key, qi] = qBox.dataset.quiz.split(':');
  const g = GRAMMAR.find(x => x.key === key);
  const q = g.quiz[+qi];
  const pick = +btn.dataset.choice;
  const ok = pick === q.a;
  const reached = recordAnswer(`g:${key}:${qi}`, ok);   // 오늘의 목표에 들어가요
  Sfx.play(ok);
  if (!ok) buzz();
  const fb = $('.quiz-fb', qBox);
  if (ok) {
    state.grammar[`${key}:${qi}`] = true;
    const allDone = g.quiz.every((_, i) => state.grammar[`${key}:${i}`]);
    if (allDone) charStat(`gl:${key}`).m = true;
    save();
    Speech.speak(jpSpeech(q.q.replace('＿', q.choices[q.a])), state.settings.sfx ? 280 : 0);
    if (allDone) toast(`${GRAMMAR.indexOf(g) + 1}과 완료! 🎉`);
    renderers.study();
  } else {
    btn.classList.add('is-wrong');
    btn.disabled = true;
    fb.textContent = `아쉬워요. "${q.choices[pick]}"는 아니에요. 다시 골라 보세요`;
  }
  if (reached) celebrate();
}

// 회화 전체 듣기: 한 줄씩 차례로 (말 길이에 맞춰 기다려요)
async function playTalk(key) {
  const token = ++Study.seqToken;
  const talk = TALKS.find(x => x.key === key);
  const card = $(`[data-talk="${key}"]`);
  for (let i = 0; i < talk.lines.length; i++) {
    if (token !== Study.seqToken || currentView !== 'study') return;
    const line = talk.lines[i];
    const b = $(`[data-line="${key}:${i}"]`, card);
    $$('.bubble.playing', card).forEach(x => x.classList.remove('playing'));
    if (b) { b.classList.add('playing'); b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    const text = jpSpeech(line.jp);
    Speech.speak(text);
    await new Promise(r => setTimeout(r, (700 + text.length * 190) / (state.settings.rate / 0.85)));
  }
  if (token === Study.seqToken) $$('.bubble.playing', card).forEach(x => x.classList.remove('playing'));
}
