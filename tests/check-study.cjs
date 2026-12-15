// 별도 패키지를 설치하지 않고 node tests/check-study.cjs로 실행합니다.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(base, file), 'utf8');
const { GRAMMAR, TALKS, AUDIO_PACK } = vm.runInNewContext(
  read('grammar-data.js') + '\n' + read('audio/index.js') + '\n({GRAMMAR, TALKS, AUDIO_PACK})'
);
assert.equal(AUDIO_PACK.credit, 'VOICEVOX:冥鳴ひまり');
assert.equal(GRAMMAR.length, 13);
assert.equal(TALKS.length, 9);
const examples = GRAMMAR.flatMap(g => g.examples.map(e => e.jp));
const answers = GRAMMAR.flatMap(g => g.quiz.map(q => q.q.replace('＿', q.choices[q.a])));
const lines = TALKS.flatMap(t => t.lines.map(l => l.jp));
assert.deepEqual([examples.length, answers.length, lines.length], [44, 15, 47]);
const sentences = new Map();
for (const source of [...examples, ...answers, ...lines]) {
  const key = source.replace(/\{[^|}]+\|([^}]+)\}/g, '$1').replace(/[~\s]/g, '');
  const file = AUDIO_PACK.texts[key];
  assert.match(file || '', /^s\/[0-9a-f]+\.mp3$/, source);
  sentences.set(key, file);
}
assert.equal(sentences.size, 104);
assert.equal(new Set(sentences.values()).size, sentences.size);
assert.equal(fs.readdirSync(path.join(base, 'audio/s')).length, sentences.size);
const files = new Set([...Object.values(AUDIO_PACK.ids), ...Object.values(AUDIO_PACK.texts)]);
let bytes = 0;
for (const file of files) {
  const size = fs.statSync(path.join(base, 'audio', file)).size;
  assert.ok(size > 0, file);
  bytes += size;
}
assert.equal(bytes, AUDIO_PACK.bytes);
const worker = read('sw.js');
for (const file of ['audio/index.js', 'study.js', 'study.css', 'journey.css', 'grammar-data.js']) {
  assert.ok(worker.includes("'./" + file + "'"), file + ' 캐시 누락');
  assert.ok(read('index.html').includes('"' + file + '"'), file + ' 링크 누락');
}
console.log('문법 예문 %d개, 정답 %d개, 회화 %d개, 문장 MP3 %d개, 전체 %d개 (%d바이트)',
  examples.length, answers.length, lines.length, sentences.size, files.size, bytes);
