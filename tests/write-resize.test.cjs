'use strict';
// Exercise the actual Write.resize method against rotation / split-view changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const writeBlock = source.slice(source.indexOf('const Write = {'), source.indexOf('// 손가락 · 마우스 · S펜으로 쓰기'));
function setup(width, dpr = 2) {
  const canvas = {};
  const pad = { clientWidth: width, style: { setProperty() {} } };
  const env = { window: { devicePixelRatio: dpr }, $: selector => selector === '#write-pad' ? pad : canvas };
  const controller = vm.runInNewContext(writeBlock + '\nWrite;', env);
  let redraws = 0;
  controller.redraw = () => redraws++;
  return { controller, canvas, pad, env, redraws: () => redraws };
}
test('rotation and split view preserve normalized finger/pen positions and pressure', () => {
  const s = setup(500);
  s.controller.size = 500;
  const stroke = { pen: true, pts: [[125, 250, .3], [450, 400, .9]] };
  s.controller.strokes = [stroke];
  s.pad.clientWidth = 280;
  s.controller.resize();
  assert.equal(s.controller.strokes[0], stroke);
  [[70, 140, .3], [252, 224, .9]].forEach((point, i) => point.forEach((value, j) => {
    assert.ok(Math.abs(stroke.pts[i][j] - value) < 1e-9);
  }));
  assert.equal(s.canvas.width, 560);
  s.pad.clientWidth = 500;
  s.controller.resize();
  for (const [point, expected] of [[stroke.pts[0], [125,250,.3]], [stroke.pts[1], [450,400,.9]]]) {
    point.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9));
  }
  assert.equal(s.redraws(), 2);
});
test('hidden pad does not collapse existing ink or recreate its bitmap', () => {
  const s = setup(0);
  s.controller.size = 420;
  s.controller.strokes = [{ pen: false, pts: [[200, 200, .5]] }];
  s.controller.resize();
  assert.equal(s.controller.size, 420);
  assert.deepEqual(s.controller.strokes[0].pts, [[200, 200, .5]]);
  assert.equal(s.canvas.width, undefined);
  assert.equal(s.redraws(), 0);
});
test('DPR-only change updates sharpness without moving the ink', () => {
  const s = setup(320, 3);
  s.controller.size = 320;
  s.controller.strokes = [{ pen: true, pts: [[80, 160, .75]] }];
  s.controller.resize();
  assert.deepEqual(s.controller.strokes[0].pts, [[80, 160, .75]]);
  assert.equal(s.canvas.width, 960);
  assert.equal(s.canvas.height, 960);
  assert.equal(s.controller.dpr, 3);
});
