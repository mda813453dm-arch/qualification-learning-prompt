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

test("未回答の択一表示中に新しい記述式が来たら読み直しで置き換える", () => {
  const action = load("restoreGuardAction", ["restored", "displayedQuestion"]);
  const displayed = { questionId: "mc-1", shownAt: 1000 };
  // チャットで依頼された、より新しい記述式は置き換える。
  assert.equal(action(
    { status: "descriptiveQuestion", question: { questionId: "desc-21", shownAt: 2000 } }, displayed), "replace");
  // 古い記述式の残りでは未回答の択一を消さない。
  assert.equal(action(
    { status: "descriptiveQuestion", question: { questionId: "desc-old", shownAt: 500 } }, displayed), "skip");
  assert.equal(action(
    { status: "descriptiveQuestion", question: { questionId: "desc-same", shownAt: 1000 } }, displayed), "skip");
});

test("従来どおり置き換えない・置き換えるケースが壊れていない", () => {
  const action = load("restoreGuardAction", ["restored", "displayedQuestion"]);
  const displayed = { questionId: "mc-1", shownAt: 1000 };
  // 同じ問題の読み直しは表示を保つ。
  assert.equal(action({ status: "question", question: { questionId: "mc-1", shownAt: 1000 } }, displayed), "keep");
  // 同じ問題の採点保存は置き換える（採点表示へ進む）。
  assert.equal(action({ status: "restoredGrade", grade: { questionId: "mc-1" } }, displayed), "replace");
  // 別の問題の採点や待機画面では未回答の択一を消さない。
  assert.equal(action({ status: "restoredGrade", grade: { questionId: "mc-2" } }, displayed), "skip");
  assert.equal(action({ status: "resumeReady" }, displayed), "skip");
  assert.equal(action({ status: "question", question: { questionId: "mc-2", shownAt: 2000 } }, displayed), "skip");
});

test("読み直しガードは判定関数を使い、捨てた状態を記録する", () => {
  assert.match(widgetSrc, /restoreGuardAction\(restored, state\.question\)/);
  assert.match(widgetSrc, /diag\('restore_guard_skip'/);
  assert.match(widgetSrc, /discardedStatus/);
});
