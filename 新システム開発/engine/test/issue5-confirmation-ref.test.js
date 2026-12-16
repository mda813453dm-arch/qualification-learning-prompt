import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOG } from '../src/catalog.js';
import { MemoryStore } from '../src/store.js';
import { handle } from '../src/app.js';
import { SRC, assetsB64, fakeParser, fakeWeb } from './helpers.js';
import { widgetHtml } from '../src/widget.js';
import { confirmationWidgetHtml } from '../src/confirmation-widget-compat.js';
import { widgetHtml as widgetHtml207 } from '../src/widget-v207.js';
const TOKEN = 'test-token';
const T0 = Date.parse('2026-12-14T00:00:00Z');
function pdf(kind) { return 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 ' + kind).toString('base64'); }
function makeEnv(parserOptions = {}) {
  const web = fakeWeb({ [SRC.questionUrl]: pdf('q-v1'), [SRC.answerUrl]: pdf('a-v1') });
  const parse = fakeParser(web, parserOptions);
  return { STORE: new MemoryStore(), API_TOKEN: TOKEN, fetchPdf: web.fetchPdf, clock: () => T0, PARSER_URL: 'https://parser.example', parserFetch: async (u, init) => { const b = JSON.parse(init.body); const bytes = (x) => Uint8Array.from(atob(x.base64), (c) => c.charCodeAt(0)); const r = await parse({ question: { bytes: bytes(b.question) }, answer: { bytes: bytes(b.answer) } }); return new Response(JSON.stringify({ result: r.result, assets: assetsB64(r.assets) })); } };
}
const rpc = async (env, method, params, { path = '/mcp', token = TOKEN } = {}) => { const res = await handle(new Request('https://engine.example' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ jsonrpc: '2.0', id: '1', method, params }) }), env); return { status: res.status, body: await res.json() }; };
const call = async (env, name, args, path = '/mcp') => (await rpc(env, 'tools/call', { name, arguments: args }, { path })).body.result;
const appCall = async (env, name, args) => call(env, name, args, '/app');
async function startCheckSession(env) {
  const s = await call(env, 'startSession', { qualificationId: SRC.qualificationId, sources: [SRC] });
  const sessionId = s.structuredContent.sessionId;
  const fieldName = CATALOG[SRC.qualificationId].fields.s1;
  return { sessionId, fieldName };
}
function asQuestion(result) {
  if (result?._meta?.qlp) return result._meta.qlp;
  if (result?.structuredContent) return result.structuredContent;
  const text = result?.content?.[0]?.text;
  if (typeof text === 'string') { try { return JSON.parse(text); } catch { return {}; } }
  return {};
}
test('(a) 画面のボタンだけで確認問題へ進み、照会番号から第1問が登録される', async () => {
  const env = makeEnv();
  const { sessionId, fieldName } = await startCheckSession(env);
  const choice = await appCall(env, 'chooseItem', { sessionId, fieldName, mode: 'check' });
  assert.equal(choice.structuredContent.status, 'item');
  const confirmationRef = choice.structuredContent.confirmationRef;
  assert.match(confirmationRef, /^C-[A-Za-z0-9_-]{16}$/);
  const logs = [];
  const orig = console.log;
  console.log = (...a) => { logs.push(a.join(' ')); };
  let registered;
  try {
    registered = await call(env, 'registerConfirmationQuestion', { confirmationRef, question: '確認問題の第1問の本文です。', choices: ['A', 'B', 'C'], correctAnswer: 2, explanation: '正答の理由を説明します。' });
  } finally { console.log = orig; }
  assert.equal(registered.isError, false, JSON.stringify(registered));
  const q = asQuestion(registered);
  assert.equal(q.status, 'confirmation_question', JSON.stringify(registered));
  assert.equal(q.position, 1);
  assert.equal(q.total, 3);
  assert.ok(q.challengeId);
  const entry = logs.map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((e) => e?.event === 'issue5-log' && e?.action === 'registerConfirmationQuestion');
  assert.ok(entry, 'registerConfirmationQuestion の [issue5-log] が記録されること');
  assert.equal(entry.sessionId, sessionId);
  assert.equal(entry.fieldId, 's1');
  assert.equal(entry.count, 1);
  assert.equal('question' in entry, false, '問題文はログに記録しない');
  const view = await appCall(env, 'restoreStudyView', { sessionId });
  const restored = asQuestion(view);
  assert.equal(restored.status, 'confirmation_question');
  assert.equal(restored.challengeId, q.challengeId);
  const compatHtml = confirmationWidgetHtml(widgetHtml());
  assert.match(compatHtml, /照会番号：/);
  assert.match(compatHtml, /data\.confirmationRef/);
});
test('(b) 登録が30秒より後に完了してもポーリングが拾う', () => {
  const src = readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8');
  const m = src.match(/var checkDelays = \[([0-9, ]+)\]/);
  assert.ok(m, 'checkDelays が見つかること');
  const delays = m[1].split(',').map((v) => Number(v.trim()));
  assert.ok(delays.length >= 8, '間隔は8回以上');
  for (let i = 1; i < delays.length; i++) assert.ok(delays[i] > delays[i - 1], '間隔は徐々に広がる');
  const total = delays.reduce((a, b) => a + b, 0);
  assert.ok(total >= 110000, '合計は約2分 (' + total + 'ms)');
  assert.ok(total <= 130000, '合計は2分程度に収まる (' + total + 'ms)');
  const seg = src.slice(src.indexOf('registerConfirmationQuestionに登録して画面に表示してください'));
  assert.match(seg.slice(0, 4000), /confirmationPollGeneration\+\+;/);
  assert.match(seg.slice(0, 4000), /checkPollId = confirmationPollGeneration;/);
  assert.match(seg.slice(0, 4000), /checkPublished\(0\);/);
  assert.match(src, /if \(index >= checkDelays\.length \|\| checkPollId !== confirmationPollGeneration\) return;/);
  const compatHtml = confirmationWidgetHtml(widgetHtml());
  assert.ok(compatHtml.length > 1000);
});
test('(c) startupRestorePaused で止まったときに最新の表示の目印が付かない', () => {
  const html207 = widgetHtml207();
  const fn = html207.match(/function startupRestorePaused\(\)\{([\s\S]*?)\n\s*\}/);
  assert.ok(fn, 'startupRestorePaused が見つかること');
  const body = fn[1];
  assert.equal(/scrollUp/.test(body), false, 'scrollUp を呼ばない');
  assert.equal(/最新の表示/.test(body), false, '最新の表示ですの目印を付けない');
  assert.match(body, /古い/);
  assert.match(body, /学習記録を変更せず/);
});
test('(d) 確認問題の開始で descriptiveCurrent が消え、復元が確認問題を返す', async () => {
  const env = makeEnv();
  const { sessionId, fieldName } = await startCheckSession(env);
  const before = await env.STORE.get('ses/' + sessionId, 'json');
  before.state.descriptiveCurrent = { questionId: 'descriptive-q1', fieldId: 's1', prompt: '記述式の問題文です。' };
  await env.STORE.put('ses/' + sessionId, JSON.stringify(before));
  const choice = await appCall(env, 'chooseItem', { sessionId, fieldName, mode: 'check' });
  assert.equal(choice.structuredContent.status, 'item');
  const after = await env.STORE.get('ses/' + sessionId, 'json');
  assert.equal(after.state.descriptiveCurrent, null);
  assert.ok(after.state.confirmation);
  assert.equal(after.state.confirmation.fieldId, 's1');
  const view = await appCall(env, 'restoreStudyView', { sessionId });
  const restored = asQuestion(view);
  assert.equal(restored.status, 'confirmation_pending');
  assert.equal(restored.position, 1);
  assert.match(restored.confirmationRef ?? '', /^C-[A-Za-z0-9_-]{16}$/);
});
