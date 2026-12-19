import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml as currentWidgetHtml } from '../src/widget-current.js';

const SID = '11111111-2222-3333-4444-555555555555';
const NEED_PLAN = { status: 'needPlan', planReady: false, onboarding: [{ id: 'on1' }], sessionId: SID };
const MENU_VIEW = { sessionId: SID, status: 'menu', explanationQuestionId: 'q1', menu: { kind: 'next', sessionId: SID, body: 'x' } };
const FULL_VIEW = { sessionId: SID, status: 'menu', explanationQuestionId: 'q2', menu: { kind: 'next', sessionId: SID, body: 'y' } };
const RESTORE_VIEW = { sessionId: SID, status: 'restoreNotCurrent' };

function extract(name, code) {
  const start = code.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' is present');
  let i = code.indexOf('{', start);
  let depth = 0;
  for (; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}') { depth--; if (depth === 0) return code.slice(start, i + 1); }
  }
  throw new Error('unbalanced ' + name);
}
function flush() { return new Promise((resolve) => { setTimeout(resolve, 0); }); }
async function settle() { for (let i = 0; i < 12; i++) await flush(); }
function buildContext(responses) {
  const embedded = currentWidgetHtml().split('<script>')[1].split('</script>')[0];
  const timers = [];
  const calls = [];
  const diagCalls = [];
  const rendered = [];
  const restoreCalls = [];
  const fetchButton = { id: 'startupRestoreFetch', onclick: null };
  const app = { innerHTML: '', insertAdjacentHTML: () => {} };
  const queue = [...responses];
  const ctx = {
    window: { openai: { callTool: () => {} } },
    document: { getElementById: (id) => (id === 'startupRestoreFetch' ? fetchButton : null), createElement: () => ({}) },
    app,
    fit: () => {},
    diag: (stage, detail) => { diagCalls.push({ stage, detail }); },
    callTool: async (name, args) => {
      calls.push({ name, args });
      if (name !== 'getStudySnapshot') return {};
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    render: (view) => { rendered.push(view); },
    restoreFromServer: (manual) => { restoreCalls.push(manual); return true; },
    input: () => ({ sessionId: SID }),
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    console,
  };
  const preamble = 'var hasView=false; var locked=false; var renderFocusTurn=0; var state={sessionId:null}; var bridgeReady=true; var startupBridgeFailed=false; var pendingStartupNeedPlan=null; var startupNeedPlanCheck=null;';
  const fns = ['startupSnapshotAction', 'startupRestorePaused', 'isStartupOnboarding', 'isPartialStartupNeedPlan', 'renderHostUpdate'].map((n) => extract(n, embedded)).join('\n');
  vm.createContext(ctx);
  vm.runInContext(preamble + '\n' + fns, ctx);
  return { ctx, timers, calls, diagCalls, rendered, restoreCalls, fetchButton, app };
}
async function runTimer(timers) {
  const t = timers.shift();
  assert.ok(t, 'a retry timer is scheduled');
  t.fn();
  await settle();
  return t;
}
test('見つからないスナップショットを1秒後に読み直して復帰する', async () => {
  const t = buildContext([null, MENU_VIEW]);
  assert.equal(t.ctx.renderHostUpdate(NEED_PLAN), true);
  await settle();
  assert.equal(t.timers.length, 1);
  assert.equal(t.timers[0].ms, 1000);
  assert.deepEqual(t.diagCalls.map((d) => d.stage), ['startup_snapshot_retry']);
  assert.equal(t.diagCalls[0].detail.delay, 1000);
  assert.equal(t.diagCalls[0].detail.reason, 'missing');
  const timer = await runTimer(t.timers);
  assert.equal(timer.ms, 1000);
  assert.deepEqual(t.rendered, [MENU_VIEW]);
  assert.equal(t.calls.length, 2);
  assert.ok(t.calls.every((c) => c.name === 'getStudySnapshot' && c.args.sessionId === SID && c.args.publishedExplanationOnly === true));
  assert.equal(t.app.innerHTML.includes('古い可能性があります'), false);
});
test('通信失敗を1秒・2秒で読み直して復帰する', async () => {
  const t = buildContext([new Error('offline'), new Error('offline'), MENU_VIEW]);
  t.ctx.renderHostUpdate(NEED_PLAN);
  await settle();
  assert.equal(t.timers[0].ms, 1000);
  assert.equal(t.diagCalls[0].detail.reason, 'error');
  await runTimer(t.timers);
  assert.equal(t.timers[0].ms, 2000);
  assert.equal(t.diagCalls[1].detail.delay, 2000);
  await runTimer(t.timers);
  assert.deepEqual(t.rendered, [MENU_VIEW]);
  assert.equal(t.calls.length, 3);
});
test('読み直し切れで停止画面になり、取得ボタンが最新の学習画面を取得する', async () => {
  const t = buildContext([null, null, null, null]);
  t.ctx.renderHostUpdate(NEED_PLAN);
  await settle();
  assert.deepEqual(t.diagCalls.map((d) => d.detail.delay), [1000]);
  await runTimer(t.timers);
  assert.deepEqual(t.diagCalls.map((d) => d.detail.delay), [1000, 2000]);
  await runTimer(t.timers);
  assert.deepEqual(t.diagCalls.map((d) => d.detail.delay), [1000, 2000, 4000]);
  await runTimer(t.timers);
  assert.equal(t.calls.length, 4);
  assert.equal(t.timers.length, 0);
  assert.equal(t.rendered.length, 0);
  assert.ok(t.app.innerHTML.includes('古い可能性があります'));
  assert.ok(t.app.innerHTML.includes('startupRestoreFetch'));
  assert.ok(t.app.innerHTML.includes('最新の学習画面を取得'));
  assert.equal(typeof t.fetchButton.onclick, 'function');
  t.fetchButton.onclick();
  assert.deepEqual(t.restoreCalls, [true]);
});
test('画面が別の表示に変わったら読み直さない', async () => {
  const t = buildContext([null, MENU_VIEW]);
  t.ctx.renderHostUpdate(NEED_PLAN);
  await settle();
  assert.equal(t.timers.length, 1);
  t.ctx.renderFocusTurn = 1;
  await runTimer(t.timers);
  assert.equal(t.calls.length, 1);
  assert.deepEqual(t.rendered, []);
  assert.equal(t.app.innerHTML.includes('古い可能性があります'), false);
  assert.equal(t.diagCalls.length, 1);
});
test('完全復元も読み直す：空の完全復元を1秒後に読み直して表示する', async () => {
  const t = buildContext([RESTORE_VIEW, null, FULL_VIEW]);
  t.ctx.renderHostUpdate(NEED_PLAN);
  await settle();
  await settle();
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].args.publishedExplanationOnly, undefined);
  assert.equal(t.timers.length, 1);
  assert.equal(t.timers[0].ms, 1000);
  assert.equal(t.diagCalls[0].detail.reason, 'missing');
  await runTimer(t.timers);
  assert.deepEqual(t.rendered, [FULL_VIEW]);
  assert.equal(t.calls.length, 3);
});
test('判定は変えない：復元できない画面は即座に止まり、読み直さない', async () => {
  const t = buildContext([{ sessionId: SID, status: 'menu', menu: { kind: 'review' } }]);
  t.ctx.renderHostUpdate(NEED_PLAN);
  await settle();
  assert.equal(t.calls.length, 1);
  assert.equal(t.timers.length, 0);
  assert.deepEqual(t.diagCalls, []);
  assert.ok(t.app.innerHTML.includes('古い可能性があります'));
  assert.ok(t.app.innerHTML.includes('最新の学習画面を取得'));
});
test('公開解説なしの正規の案内は読み直さずに表示する', async () => {
  const t = buildContext([{ sessionId: SID, status: 'noPublishedExplanation' }]);
  t.ctx.renderHostUpdate(NEED_PLAN);
  await settle();
  assert.deepEqual(t.rendered, [NEED_PLAN]);
  assert.equal(t.timers.length, 0);
});
