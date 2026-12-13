import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import { handle, overviewFor } from '../src/app.js';
import { widgetHtml } from '../src/widget-current.js';
import { T0 } from './helpers.js';

// 問題1の再現テスト: チャットで頼んだ問21が「照合できませんでした」で止まる。
// 2026-12-13の実機では、学習開始済みのセッションで
// GET /v1/sessions/{id}/restore?publishedExplanationOnly=1 が restoreNotCurrent を返し、
// 起動時の照合がそれ以外を受け付けず表示を止めた。
// 修正後は同一セッションの進行中画面を完全復元で開き直す。別セッションでは引き続き止める。

const FIELDS = overviewFor('land_surveyor').fields;
const DESCRIPTIVE_FIRST = [FIELDS[3], FIELDS[2], FIELDS[4], FIELDS[5], FIELDS[0], FIELDS[1]];
const widgetSrc = widgetHtml();

function setup() {
  const env = { STORE: new MemoryStore(), API_TOKEN: 'issue5-chat-q21-restore-test', now: T0 };
  env.clock = () => env.now;
  const chat = 'e'.repeat(64);
  const call = async (method, path, value) => {
    const response = await handle(new Request('https://engine.example' + path, {
      method, headers: { authorization: 'Bearer ' + env.API_TOKEN, 'content-type': 'application/json', 'x-qlp-host-chat': chat },
      body: value === undefined ? undefined : JSON.stringify(value),
    }), env);
    return { status: response.status, body: await response.json() };
  };
  return { env, call };
}

async function startWithPlan(call) {
  const session = await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] });
  assert.equal(session.status, 201, JSON.stringify(session.body));
  const { sessionId, learnerId } = session.body;
  const saved = await call('POST', '/v1/sessions/' + sessionId + '/plan', {
    orderedFields: DESCRIPTIVE_FIRST, methodChoice: 'balanced', reviewPreset: 'ai', startMode: 'descriptive', questionPreference: 'descriptive',
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const started = await call('POST', '/v1/study/start', { qualificationName: '土地家屋調査士', learnerId, sessionId });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  return { sessionId, learnerId };
}

function sliceWidgetFunction(name) {
  const start = widgetSrc.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' is defined in the widget');
  const ends = [widgetSrc.indexOf('\nfunction ', start + 1), widgetSrc.indexOf('\n  function ', start + 1)].filter((x) => x !== -1);
  assert.ok(ends.length, name + ' ends before the next function');
  return widgetSrc.slice(start, Math.min(...ends));
}

function loadStartupSnapshotAction() {
  const src = sliceWidgetFunction('startupSnapshotAction');
  return new Function(src + '\n; return startupSnapshotAction;')();
}

test('学習開始済みセッションの公開解説のみ復元は restoreNotCurrent を返す', async () => {
  const { call } = setup();
  const { sessionId } = await startWithPlan(call);
  const res = await call('GET', '/v1/sessions/' + sessionId + '/restore?publishedExplanationOnly=1');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'restoreNotCurrent');
  assert.equal(res.body.sessionId, sessionId);
});

test('完全復元は学習開始済みセッションの画面を返す', async () => {
  const { call } = setup();
  const { sessionId } = await startWithPlan(call);
  const res = await call('GET', '/v1/sessions/' + sessionId + '/restore');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.restored, true);
  assert.equal(res.body.sessionId, sessionId);
});

test('起動時のスナップショット判定は同一セッションの進行中画面を完全復元へ回す', () => {
  const action = loadStartupSnapshotAction();
  const sid = 'session-1';
  assert.equal(action({ status: 'restoreNotCurrent', sessionId: sid }, sid), 'restoreFull');
  assert.equal(action({ status: 'menu', sessionId: sid, explanationQuestionId: 'q1', menu: { kind: 'next', sessionId: sid, body: 'x' } }, sid), 'renderView');
  assert.equal(action({ status: 'noPublishedExplanation', sessionId: sid }, sid), 'renderOnboarding');
  assert.equal(action({ status: 'needPlan', sessionId: sid }, sid), 'pause');
  assert.equal(action(null, sid), 'pause');
});

test('起動時の照合は別セッションの画面では引き続き表示を止める', () => {
  const action = loadStartupSnapshotAction();
  const sid = 'session-1';
  assert.equal(action({ status: 'restoreNotCurrent', sessionId: 'session-2' }, sid), 'pause');
  assert.equal(action({ status: 'menu', sessionId: 'session-2', explanationQuestionId: 'q1', menu: { kind: 'next', sessionId: 'session-2', body: 'x' } }, sid), 'pause');
  assert.equal(action({ status: 'menu', sessionId: sid, explanationQuestionId: 'q1', menu: { kind: 'next', sessionId: 'session-2', body: 'x' } }, sid), 'pause');
});

test('起動時の分岐は restoreFull を完全復元につなぐ', () => {
  assert.ok(widgetSrc.includes("startupSnapshotAction(view, sid) === 'restoreFull'"), 'restoreFull branch exists in the widget');
  assert.ok(widgetSrc.includes("callTool('getStudySnapshot', {sessionId: sid})"), 'full snapshot is requested without publishedExplanationOnly');
});
