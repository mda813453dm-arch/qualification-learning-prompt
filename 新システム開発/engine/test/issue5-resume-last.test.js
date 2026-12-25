import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import { handle } from '../src/app.js';
import { T0 } from './helpers.js';

const TOKEN = 'issue5-resume-last-test';

function setup() {
  const env = { STORE: new MemoryStore(), API_TOKEN: TOKEN, now: T0 };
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

async function startSession(call) {
  const session = await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] });
  assert.equal(session.status, 201, JSON.stringify(session.body));
  return session.body;
}

async function mutateState(env, sessionId, fn) {
  const rec = await env.STORE.get('ses/' + sessionId, 'json');
  fn(rec.state);
  await env.STORE.put('ses/' + sessionId, JSON.stringify(rec));
}

async function markStarted(env, learnerId) {
  await env.STORE.put('lrnstart/' + learnerId, String(T0));
}

test('resumeLast returns the descriptive question last shown', async () => {
  const { env, call } = setup();
  const { sessionId, learnerId } = await startSession(call);
  await markStarted(env, learnerId);
  await mutateState(env, sessionId, (state) => {
    state.descriptiveCurrent = { questionId: 'land_surveyor:2024:general:1', year: 2024, section: 'general', number: 1, shownAt: T0 + 1000, text: 'Descriptive question text', pages: [], layout: [{ kind: 'text', text: 'Descriptive question text' }], sourceUrl: 'https://example.test/q.pdf' };
    state.descriptiveHistory = [];
  });
  const res = await call('GET', '/v1/sessions/' + sessionId + '/restore?resumeLast=1');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'descriptiveQuestion');
  assert.equal(res.body.resumedLast, true);
  assert.equal(res.body.question.questionId, 'land_surveyor:2024:general:1');
  assert.equal(res.body.question.text, 'Descriptive question text');
});

test('resumeLast returns a published explanation menu from an older session with the session id remapped', async () => {
  const { env, call } = setup();
  const { sessionId, learnerId } = await startSession(call);
  await markStarted(env, learnerId);
  const oldId = '11111111-2222-3333-4444-555555555555';
  await mutateState(env, sessionId, (state) => {
    state.plan = { orderedFields: ['general'], methodChoice: 'balanced', reviewPreset: 'ai', startMode: 'descriptive', questionPreference: 'descriptive' };
    state.lastExplanation = { questionId: 'Q1', grade: { questionId: 'Q1' }, shownAt: T0 + 500 };
    state.publishedExplanation = { questionId: 'Q1', body: 'AI explanation body', shownAt: T0 + 1000, menu: { kind: 'next', body: 'next body', sessionId: oldId } };
    state.current = { questionId: 'Q2', prefetched: true, shownAt: T0 + 2000 };
  });
  const res = await call('GET', '/v1/sessions/' + sessionId + '/restore?resumeLast=1');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'menu');
  assert.equal(res.body.menu.sessionId, sessionId);
  assert.equal(res.body.menu.kind, 'next');
  assert.equal(res.body.explanationId, 'Q1');
  assert.equal(res.body.resumedLast, true);
});

test('resumeLast does not treat a prefetched next question as shown', async () => {
  const { env, call } = setup();
  const { sessionId, learnerId } = await startSession(call);
  await markStarted(env, learnerId);
  await mutateState(env, sessionId, (state) => {
    state.current = { questionId: 'Q2', prefetched: true, shownAt: T0 + 2000 };
  });
  const res = await call('GET', '/v1/sessions/' + sessionId + '/restore?resumeLast=1');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.resumedLast, undefined);
  assert.notEqual(res.body.question?.questionId, 'Q2');
});
