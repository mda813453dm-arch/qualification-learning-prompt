// Issue #5 案2: getStudySnapshot の SESSION_NOT_FOUND には要求された
// セッションIDの形と解決のどの段階で失敗したかを残す。MCP経由の importHandoff
// でも [issue5-log] handoff-import が出る。どちらも挙動は変えない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import { handle } from '../src/app.js';
import { SRC, T0, assetsB64, fakeParser, fakeWeb, pdf } from './helpers.js';

const TOKEN = 'mcp-token';

function makeEnv(parserOptions = {}) {
  const web = fakeWeb({ [SRC.questionUrl]: pdf('q-v1'), [SRC.answerUrl]: pdf('a-v1') });
  const parse = fakeParser(web, parserOptions);
  const env = { STORE: new MemoryStore(), API_TOKEN: TOKEN, fetchPdf: web.fetchPdf, clock: () => T0, PARSER_URL: 'https://parser.example' };
  env.parserFetch = async (u, init) => {
    const b = JSON.parse(init.body);
    const bytes = (x) => Uint8Array.from(atob(x.base64), (c) => c.charCodeAt(0));
    const r = await parse({ question: { bytes: bytes(b.question) }, answer: { bytes: bytes(b.answer) } });
    return new Response(JSON.stringify({ result: r.result, assets: assetsB64(r.assets) }));
  };
  return env;
}

let nextId = 1;
async function rpc(env, method, params, { path = '/mcp', token = TOKEN } = {}) {
  const res = await handle(new Request(`https://engine.example${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  }), env);
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}
const call = async (env, name, args) => (await rpc(env, 'tools/call', { name, arguments: args })).body.result;
const appCall = async (env, name, args, meta) => (await rpc(env, 'tools/call', { name, arguments: args, _meta: meta }, { path: '/app' })).body.result;

function captureConsoleLog() {
  const lines = [];
  const orig = console.log;
  console.log = (...args) => { lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); };
  return { lines, restore() { console.log = orig; } };
}

const S2 = (ad) => ({ ...SRC, adapter: ad });
const SRCQ = (f, ad) => ({ ...SRC, questionId: 'q063', fieldIds: f, answers: [3, 1, 4], figureOn: [], adapter: ad, qualificationId: SRC.qualificationId, year: SRC.year, section: SRC.section });

async function restCall(e, c, m, path, b) {
  const r = await handle(new Request('https://engine.example' + path, { method: m, headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json', 'x-qlp-host-chat': c }, body: b ? JSON.stringify(b) : undefined }), e);
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  return { http: r.status, ...j };
}

test('getStudySnapshot of an unknown session logs the id shape and the failing stage (issue5-2)', async () => {
  const env = makeEnv();
  const cap = captureConsoleLog();
  try {
    const id = '11111111-2222-3333-4444-555555555555';
    const res = await appCall(env, 'getStudySnapshot', { sessionId: id }, { 'openai/session': 'anonymous-conversation-a-123456' });
    assert.equal(res.isError, true, JSON.stringify(res));
    assert.equal(res.structuredContent?.error, 'SESSION_NOT_FOUND');
    const line = cap.lines.find((l) => l.includes('[issue5-log]') && l.includes('snapshot-not-found'));
    assert.ok(line, 'snapshot-not-found log missing: ' + cap.lines.join('\n'));
    assert.match(line, /"source":"getStudySnapshot"/);
    assert.match(line, /"isUuid":true/);
    assert.match(line, /"length":36/);
    assert.match(line, /"prefix8":"11111111"/);
    assert.match(line, /"stage":"no-learner-id"/);
    assert.ok(!line.includes('11111111-2222-3333-4444-555555555555'), 'full session id must not be logged');
  } finally { cap.restore(); }
});

test('importHandoff via MCP logs handoff-import with the new session id (issue5-2)', async () => {
  const env = makeEnv({ src: SRCQ(['s1'], 'surveyor') });
  const A = 't-A-surveyor';
  const s = await restCall(env, A, 'POST', '/v1/sessions', { qualificationId: 'surveyor', sources: [S2('surveyor')] });
  assert.ok(s.sessionId, 'session ' + JSON.stringify(s));
  const st = await restCall(env, A, 'POST', '/v1/study/start', { qualificationName: 'surveyor', learnerId: s.learnerId, sessionId: s.sessionId });
  assert.ok(st.http === 200 || st.http === 201, 'startStudy ' + st.http + ' ' + JSON.stringify(st));
  const q1 = await restCall(env, A, 'POST', '/v1/sessions/' + s.sessionId + '/next', { sessionId: s.sessionId });
  assert.equal(q1.status, 'question', JSON.stringify(q1));
  const h = await restCall(env, A, 'GET', '/v1/sessions/' + s.sessionId + '/handoff');
  assert.ok(h.handoff, 'handoff ' + JSON.stringify(h));
  const cap = captureConsoleLog();
  try {
    const sessionB = { 'openai/session': 'anonymous-conversation-b-123456' };
    const imp = await appCall(env, 'importHandoff', { handoff: h.handoff }, sessionB);
    assert.ok(!imp.isError, 'importHandoff ' + JSON.stringify(imp));
    const line = cap.lines.find((l) => l.includes('[issue5-log]') && l.includes('handoff-import') && l.includes('"sessionId"'));
    assert.ok(line, 'MCP handoff-import log missing: ' + cap.lines.join('\n'));
    assert.match(line, /"successful":true/);
    assert.ok(!line.includes(h.handoff), 'handoff payload must not be logged');
  } finally { cap.restore(); }
});
