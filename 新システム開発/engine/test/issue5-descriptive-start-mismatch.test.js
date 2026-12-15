import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, overviewFor } from '../src/app.js';
import { MemoryStore } from '../src/store.js';
import { widgetHtml } from '../src/widget-current.js';

// Reproduction of the 2026-12-13 20:57 JST field failure (issue #5):
// with an in-progress session left over from the afternoon, starting a
// study plan whose first field is the land descriptive question must open
// question 21 directly, without a selection screen or the resume menu.
// Production log (qlp-engine-verify 2026-12-13 11:57:40-42Z):
// plan-save startMode=descriptive firstOrderedField=l4, study-start with
// no startMode, study-start-plan replay=false planStartMode=descriptive
// firstOrderedField=l4. No descriptiveQuestion call followed; instead
// getStudySnapshot was called at 11:57:43Z.
const QUALIFICATION = '\u571f\u5730\u5bb6\u5c4b\u8abf\u67fb\u58eb';
const FIELDS = overviewFor('land_surveyor').fields;
const DESCRIPTIVE_FIRST = [FIELDS[3], FIELDS[2], FIELDS[4], FIELDS[5], FIELDS[0], FIELDS[1]];
const SESSION_ID = '5527598c-3b1a-49e5-8036-8b0f67b890a5';
const widgetSrc = widgetHtml();

function sliceWidgetFunction(name) {
  let start = widgetSrc.indexOf('async function ' + name + '(');
  if (start === -1) start = widgetSrc.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' is defined in the widget');
  const ends = [widgetSrc.indexOf('\nfunction ', start + 1), widgetSrc.indexOf('\n  function ', start + 1), widgetSrc.indexOf('\nasync function ', start + 1), widgetSrc.indexOf('\n  async function ', start + 1)].filter((n) => n !== -1);
  assert.ok(ends.length, name + ' ends before the next function');
  return widgetSrc.slice(start, Math.min(...ends));
}

function loadWidgetFunctions(names) {
  const src = names.map(sliceWidgetFunction).join('\n');
  return new Function(src + '\nreturn {' + names.join(', ') + '};')();
}

async function runWidgetPlanStart(choice, opts = {}) {
  const helpers = loadWidgetFunctions(['startStudyNow', 'planFirstFieldIsDescriptive', 'effectivePlanFormat', 'descriptiveMorningExempt', 'descriptivePlanFirstNumber', 'descriptivePlanNumbers', 'descriptiveScopeNumber', 'descriptiveTopicYear', 'descriptiveTopicNumber', 'descriptiveTopicYearInfo', 'hasDescriptiveFormat', 'firstOrderedFieldIsDescriptive', 'wantsDescriptiveFirst', 'openDescriptiveByNumber']);
  const calls = [];
  const rendered = [];
  const menus = [];
  const saved = {};
  const set = (key, value) => { saved[key] = key in globalThis ? globalThis[key] : undefined; globalThis[key] = value; };
  set('app', { querySelectorAll: () => [] });
  set('state', { sessionId: SESSION_ID, learnerId: 'learner-1' });
  set('studyStartPending', false);
  set('onboardProfile', { exemption: 'confirmed' });
  set('onboardOv', { exemptionExcludeFields: [FIELDS[0], FIELDS[1]] });
  set('draftPlan', () => ({ orderedFields: (opts.draftFields || DESCRIPTIVE_FIRST), methodChoice: 'balanced', reviewPreset: 'ai' }));
  set('saveIds', () => {});
  set('showStudyStartFailure', (message) => { calls.push({ name: 'showStudyStartFailure', args: { message } }); throw new Error('showStudyStartFailure: ' + message); });
  set('showDescriptiveMenu', (...args) => { menus.push(args); });
  set('render', (view) => { rendered.push(view); });
  set('itemStart', () => { calls.push({ name: 'itemStart' }); });
  set('startScopeSelectionForPlan', () => { calls.push({ name: 'startScopeSelectionForPlan' }); });
  set('callTool', async (name, args) => {
    calls.push({ name, args });
    if (name === 'saveStudyPlan') return { status: 'planSaved', startMode: opts.saveStartMode || 'descriptive' };
      if (name === 'startStudy' && opts.startStudyError) return { error: 'X' };
    if (name === 'startStudy') return { studyId: 'study-1', learnerId: 'learner-1', startMode: opts.startStudyMode || 'descriptive' };
    if (name === 'openDescriptiveQuestion') return { status: 'descriptiveQuestion', number: args.number, year: args.year };
    if (name === 'getStudySnapshot') return { status: 'resumeReady' };
    throw new Error('unexpected tool call: ' + name);
  });
  try {
    await helpers.startStudyNow(QUALIFICATION, 'learner-1', choice);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
  return { calls, rendered, menus };
}

function assertOpenedQuestion21(result) {
  const opened = result.calls.filter((c) => c.name === 'openDescriptiveQuestion');
  assert.equal(opened.length, 1, 'openDescriptiveQuestion must be called exactly once, got: ' + JSON.stringify(result.calls.map((c) => c.name)) + ' menus=' + JSON.stringify(result.menus) + ' rendered=' + JSON.stringify(result.rendered.map((v) => v && v.status)));
  assert.equal(opened[0].args.number, 21, 'the first plan field (land descriptive) is question 21');
  assert.equal(result.menus.length, 0, 'no selection screen may appear before question 21');
  assert.ok(!result.rendered.some((v) => v && v.status === 'resumeReady'), 'the resume menu must not be rendered on a plan start');
  assert.ok(result.rendered.some((v) => v && v.status === 'descriptiveQuestion' && v.number === 21), 'question 21 must be rendered');
}

test('field choice: land descriptive plan start opens question 21 directly', async () => {
  const result = await runWidgetPlanStart({ mode: 'field', fieldName: FIELDS[3] });
  assertOpenedQuestion21(result);
});

test('topic choice: descriptive wish plan start opens question 21 directly', async () => {
  const result = await runWidgetPlanStart({ mode: 'topic', topic: 'descriptive' });
  assertOpenedQuestion21(result);
});

test('auto choice: plan start still opens question 21 directly', async () => {
  const result = await runWidgetPlanStart({ mode: 'auto' });
  assertOpenedQuestion21(result);
});

test('field-code orderedFields: plan start opens question 21 directly', async () => {
  const result = await runWidgetPlanStart({ mode: 'auto' }, { draftFields: ['l4', 'l5', 'l3', 'l6'] });
  assertOpenedQuestion21(result);
});

function setup(nowMs) {
  const env = { STORE: new MemoryStore(), API_TOKEN: 'issue5-plan-start-resume-absorption-test', now: nowMs };
  env.clock = () => env.now;
  const chat = 'e'.repeat(64);
  const call = async (method, path, value) => {
    const response = await handle(new Request('https://engine.example' + path, { method, headers: { authorization: 'Bearer ' + env.API_TOKEN, 'content-type': 'application/json', 'x-qlp-host-chat': chat }, body: value === undefined ? undefined : JSON.stringify(value) }), env);
    return { status: response.status, body: await response.json() };
  };
  return { env, call };
}

async function startAfternoonSession(call) {
  const created = await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] });
  assert.equal(created.status, 201);
  const { sessionId, learnerId } = created.body;
  const planned = await call('POST', '/v1/sessions/' + sessionId + '/plan', { orderedFields: DESCRIPTIVE_FIRST, methodChoice: 'balanced', reviewPreset: 'ai', startMode: 'standard', questionPreference: 'any' });
  assert.equal(planned.status, 200);
  const started = await call('POST', '/v1/study/start', { qualificationName: QUALIFICATION, learnerId, sessionId });
  assert.equal(started.status, 201);
  return { sessionId, learnerId };
}



// The harness has no past-paper parser, so a graded answer cannot be
// produced through /next for land_surveyor here. Model answered progress
// at the learner-state level instead: the guard reads exactly this state.
async function seedAnsweredProgress(env, learnerId) {
  const saved = await env.STORE.get('lrnstate/' + learnerId, 'json');
  assert.ok(saved, 'learner state exists after the afternoon study');
  await env.STORE.put('lrnstate/' + learnerId, JSON.stringify({ ...saved, history: { 'q-afternoon-1': 'correct' } }));
}

test('server: plan start after an in-progress afternoon session does not return the resume menu', async () => {
  const { call } = setup(Date.parse('2026-12-13T07:00:00Z'));
  const { sessionId, learnerId } = await startAfternoonSession(call);
  const reopened = await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] });
  assert.equal(reopened.status, 201);
  assert.notEqual(reopened.body.status, 'resumeReady', 'the afternoon study has no answered progress yet, so reopening continues it instead of offering resume');
  const eveningSessionId = reopened.body.sessionId;
  const eveningLearnerId = reopened.body.learnerId;
  const planned = await call('POST', '/v1/sessions/' + eveningSessionId + '/plan', { orderedFields: DESCRIPTIVE_FIRST, methodChoice: 'balanced', reviewPreset: 'ai', startMode: 'descriptive', questionPreference: 'descriptive' });
  assert.equal(planned.status, 200);
  const started = await call('POST', '/v1/study/start', { qualificationName: QUALIFICATION, learnerId: eveningLearnerId, sessionId: eveningSessionId });
  assert.equal(started.status, 201);
  assert.equal(started.body.startMode, 'descriptive');
  const snapshot = await call('GET', '/v1/sessions/' + eveningSessionId + '/restore');
  assert.equal(snapshot.status, 200);
  assert.notEqual(snapshot.body.status, 'resumeReady', 'after a plan start the snapshot must not fall back to the resume menu');
  const reentry = await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] });
  assert.equal(reentry.status, 201);
  assert.notEqual(reentry.body.status, 'resumeReady', 're-entering after a plan start must continue the plan study instead of showing the resume menu');
});

test('server: reopening a session with answered progress still offers resume', async () => {
  const { env, call } = setup(Date.parse('2026-12-13T07:00:00Z'));
  const { learnerId } = await startAfternoonSession(call);
  await seedAnsweredProgress(env, learnerId);
  const reopened = await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] });
  assert.equal(reopened.status, 201);
  assert.equal(reopened.body.status, 'resumeReady', 'plain resume without a plan start must keep working');
});


async function mcpSnapshot(env, sessionId) {
  const res = await handle(new Request("https://engine.example/app", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + env.API_TOKEN }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "getStudySnapshot", arguments: { sessionId }, _meta: { "openai/session": "anonymous-conversation-issue5" } } }) }), env);
  const body = await res.json();
  return body.result.structuredContent;
}
async function seedJobDone(env, learnerId) {
  const key = "job/" + encodeURIComponent("land_surveyor~" + learnerId);
  await env.STORE.put(key, JSON.stringify({ sources: [{ status: "done" }] }));
}

test("snapshot after a plan start with answered progress shows no resume menu", async () => {
  const { env, call } = setup(Date.parse("2026-12-13T07:00:00Z"));
  const { sessionId, learnerId } = await startAfternoonSession(call);
  await seedAnsweredProgress(env, learnerId);
  env.now = Date.parse("2026-12-13T10:00:00Z");
  const reopened = await call("POST", "/v1/sessions", { qualificationId: "land_surveyor", sources: [] });
  assert.equal(reopened.body.status, "resumeReady");
  const { sessionId: eveningSessionId, learnerId: eveningLearnerId } = reopened.body;
  await seedJobDone(env, eveningLearnerId);
  env.now = Date.parse("2026-12-13T10:01:00Z");
  const planned = await call("POST", "/v1/sessions/" + eveningSessionId + "/plan", { orderedFields: DESCRIPTIVE_FIRST, methodChoice: "balanced", reviewPreset: "ai", startMode: "descriptive", questionPreference: "descriptive" });
  assert.equal(planned.status, 200);
  const started = await call("POST", "/v1/study/start", { qualificationName: "land_surveyor", learnerId: eveningLearnerId, sessionId: eveningSessionId });
  assert.equal(started.body.startMode, "descriptive");
  const snapshot = await mcpSnapshot(env, eveningSessionId);
  // In this harness no parsed questions are stored, so the first-question attempt surfaces as sourceUnavailable. In the real environment the same nextView call opens descriptive question 21.
  assert.notEqual(snapshot.status, "resumeReady");
  assert.notEqual(snapshot.status, "restoreIdle");
  assert.equal(snapshot.status, "sourceUnavailable");
});

test("snapshot without a plan start still shows the resume menu", async () => {
  const { env, call } = setup(Date.parse("2026-12-13T07:00:00Z"));
  const { sessionId, learnerId } = await startAfternoonSession(call);
  await seedAnsweredProgress(env, learnerId);
  env.now = Date.parse("2026-12-13T10:00:00Z");
  const reopened = await call("POST", "/v1/sessions", { qualificationId: "land_surveyor", sources: [] });
  assert.equal(reopened.body.status, "resumeReady");
  await seedJobDone(env, learnerId);
  const snapshot = await mcpSnapshot(env, reopened.body.sessionId);
  assert.equal(snapshot.status, "resumeReady");
});
const STANDARD_FIELDS = [FIELDS[0], FIELDS[1], FIELDS[2], FIELDS[3], FIELDS[4], FIELDS[5]];
test("issue5 (i): saved descriptive, startStudy standard opens descriptive 21", async () => {
  const r = await runWidgetPlanStart({ mode: "auto" }, { startStudyMode: "standard" });
  assertOpenedQuestion21(r);
});
test("issue5 (ii): saved descriptive, startStudy descriptive opens descriptive 21", async () => {
  const r = await runWidgetPlanStart({ mode: "auto" }, {});
  assertOpenedQuestion21(r);
});
test("issue5 (iii): standard plan keeps the multiple-choice flow", async () => {
  const o = { draftFields: STANDARD_FIELDS, saveStartMode: "standard", startStudyMode: "standard" };
  const r = await runWidgetPlanStart({ mode: "auto" }, o);
  const opened = r.calls.filter((c) => c.name === "openDescriptiveQuestion");
  assert.equal(opened.length, 0);
  const started = r.calls.filter((c) => c.name === "itemStart");
  assert.equal(started.length, 1);
});
test("issue5 (iv): descriptive-first start that fails still opens descriptive 21", async () => {
  const r = await runWidgetPlanStart({ mode: "auto" }, { startStudyError: true });
  assertOpenedQuestion21(r);
});
