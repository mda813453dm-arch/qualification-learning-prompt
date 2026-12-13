// Issue #5 案1: 再開の開始呼び出しが失敗しても、サーバ側スナップショットが
// 生きていればその画面を復元する。取り込み→再開ボタンの開始呼び出し→次の問題
// という順序そのままで、修正前はエラー画面だけが出て復元は試みられず、
// 修正後は復元した問題が表示される。
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml } from '../src/widget.js';

const embedded = widgetHtml().split('<script>')[1].split('</script>')[0];

function extractLines(src, startMarker, endMarker) {
  const lines = src.split('\n');
  const s = lines.findIndex((l) => l.includes(startMarker));
  assert.ok(s >= 0, 'start not found: ' + startMarker);
  const e = lines.findIndex((l, i) => i > s && l.includes(endMarker));
  assert.ok(e > s, 'end not found: ' + endMarker);
  return lines.slice(s, e).join('\n');
}

function extractTopLevelFunction(src, startMarker) {
  const lines = src.split('\n');
  const s = lines.findIndex((l) => l.trim() === startMarker);
  assert.ok(s >= 0, 'start not found: ' + startMarker);
  const indent = lines[s].slice(0, lines[s].length - lines[s].trimStart().length);
  let e = -1;
  for (let i = s + 1; i < lines.length; i++) {
    if (lines[i] === indent + '}') { e = i; break; }
  }
  assert.ok(e > s, 'end not found: ' + startMarker);
  return lines.slice(s, e + 1).join('\n');
}

function makeEl() {
  const el = {
    style: {}, textContent: '', disabled: false,
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, appendChild() {}, remove() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 }; },
    onclick: null, innerHTML: '',
  };
  return el;
}

function buildContext(snapshotBehavior) {
  const calls = { render: [], openScope: [], getSnapshot: [], recovery: [] };
  const state = {
    sessionId: '11111111-2222-3333-4444-555555555555',
    resumedStudyId: null, studyFormat: 'choice',
    question: null, grade: null, answered: false,
  };
  const context = {
    console, setTimeout, clearTimeout, Date,
    state,
    isResuming: false, restoring: false,
    foregroundTransitionDepth: 0, lastForegroundTransitionAt: 0,
    foregroundTransitionSequence: 0, restoringAtTransition: 0,
    locked: false, hasView: false, myAt: 0, recentPreview: false, lastRenderedSignature: null,
    currentInput: {}, currentOutput: {}, studyLid: null,
    app: makeEl(),
    document: {
      getElementById: (id) => (id === 'studyScopeChoices' ? null : makeEl()),
      createElement: () => makeEl(),
      body: makeEl(),
      querySelectorAll: () => [],
    },
    window: { innerHeight: 600, innerWidth: 800, scrollY: 0, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    startStudy: async () => { throw new Error('RESUME_STUDY_NOT_STARTED'); },
    nextQuestion: async () => { throw new Error('unexpected nextQuestion'); },
    nextDescriptiveQuestion: async () => { throw new Error('unexpected'); },
    showDescriptiveMenu: () => { throw new Error('unexpected'); },
    openScope: (msg) => { calls.openScope.push(msg); },
    render: (view) => {
      calls.render.push(view);
      if (view && view.question) state.question = view.question;
      if (view && view.status) state.status = view.status;
    },
    saveRecentView: () => {},
    showRecovery: (msg) => { calls.recovery.push(msg); },
    showRestoreError: () => {},
    claimFirstFrame: () => true,
    descriptiveStorageKey: () => 'qlp-desc',
    loadIds: () => ({}),
    callTool: async (name, args) => {
      if (name !== 'getStudySnapshot') throw new Error('unexpected callTool ' + name);
      calls.getSnapshot.push(args);
      if (snapshotBehavior === 'fail') return { status: 'error', error: 'SESSION_NOT_FOUND' };
      return { status: 'question', question: { questionId: 'q063', id: 'q063', text: 'restored question' }, sessionId: state.sessionId };
    },
  };
  const resumeCode = extractLines(embedded, 'async function resumeWithScope(chosen){', 'function openScope(message, initialTopic){');
  const restoreCode = extractTopLevelFunction(embedded, 'async function restoreFromServer(manual, opts){');
  vm.createContext(context);
  vm.runInContext(resumeCode + '\n' + restoreCode, context);
  return { context, calls, state };
}

test('resume start failure falls back to snapshot restore (issue5-1)', async () => {
  const { context, calls, state } = buildContext('ok');
  await context.resumeWithScope({ mode: 'field', field: 's1' });
  assert.equal(calls.getSnapshot.length, 1, 'restoreFromServer should try getStudySnapshot once');
  assert.equal(calls.getSnapshot[0].sessionId, state.sessionId);
  assert.equal(calls.openScope.length, 0, 'error screen must not appear when restore succeeds');
  assert.equal(calls.render.length, 1, 'restored view should be rendered');
  assert.equal(calls.render[0].question.questionId, 'q063');
  assert.equal(state.question.questionId, 'q063');
  assert.equal(context.isResuming, false, 'isResuming must be released');
});

test('resume start failure with dead snapshot still shows the error screen (issue5-1)', async () => {
  const { context, calls } = buildContext('fail');
  await context.resumeWithScope({ mode: 'field', field: 's1' });
  assert.equal(calls.getSnapshot.length, 1, 'restore should be tried once even when it fails');
  assert.equal(calls.render.length, 0, 'no restored view when snapshot is dead');
  assert.equal(calls.openScope.length, 1, 'error screen appears only when restore fails');
  assert.match(calls.openScope[0], /続きの学習を取得できませんでした/);
  assert.equal(context.isResuming, false);
});
