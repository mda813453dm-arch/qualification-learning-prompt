import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const widgetSrc = readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8');
function load(name, params) {
  const start = widgetSrc.indexOf('function ' + name);
  assert.notEqual(start, -1, name + ' is defined in widget.js');
  const end = widgetSrc.indexOf('\n}\n', start);
  const src = widgetSrc.slice(start, end + 3);
  return new Function(...params, src + '; return ' + name + ';')();
}
const loadRedraw = () => load('isDescriptiveRedraw', ['data', 'currentSessionId']);
const loadStart = () => load('shouldStartWithDescriptive', ['planFormat', 'isLandSurveyor']);
const descQ = (sessionId) => ({ status: 'descriptiveQuestion', sessionId,
  question: { questionId: 'desc-2025-21', shownAt: 3000 } });
test('chat descriptive question redraws over unanswered MC', () => {
  assert.equal(loadRedraw()(descQ('sess-1'), 'sess-1'), true);
});
test('descriptive reveal redraws over unanswered MC', () => {
  const d = descQ('sess-1'); d.status = 'descriptiveReveal';
  assert.equal(loadRedraw()(d, 'sess-1'), true);
});
test('descriptive actions redraw over unanswered MC', () => {
  const d = descQ('sess-1'); d.status = 'descriptiveActions';
  assert.equal(loadRedraw()(d, 'sess-1'), true);
});
test('MC question does not redraw over unanswered MC', () => {
  assert.equal(loadRedraw()({ status: 'question', sessionId: 'sess-1' }, 'sess-1'), false);
});
test('descriptive from another session does not redraw', () => {
  assert.equal(loadRedraw()(descQ('sess-2'), 'sess-1'), false);
});
test('descriptive with no session id is treated as current', () => {
  assert.equal(loadRedraw()(descQ(undefined), 'sess-1'), true);
});
test('plan start uses descriptiveFirst for mix plans', () => {
  const fn = loadStart();
  assert.equal(fn({ descriptiveFirst: true, questionPreference: 'any' }, true), true);
  assert.equal(fn({ descriptiveFirst: true, questionPreference: 'descriptive' }, true), true);
  assert.equal(fn({ descriptiveFirst: false, questionPreference: 'any' }, true), false);
  assert.equal(fn({ descriptiveFirst: true, questionPreference: 'any' }, false), false);  assert.equal(fn({ descriptiveFirst: false, questionPreference: 'multipleChoice' }, true), false);
  assert.equal(fn(null, true), false);
});
test('render guard lets descriptive redraw through', () => {
  assert.ok(widgetSrc.includes('!isDescriptiveRedraw(data, state.sessionId)'));
});
test('itemStart starts with descriptive when plan is descriptive-first', () => {
  assert.ok(widgetSrc.includes('shouldStartWithDescriptive(planFormat, landSurveyor)'));
});
