import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { MemoryStore } from '../src/store.js';
import { grade } from '../src/engine.js';
import { appKey, handle, openDescriptive } from '../src/app.js';
import { widgetHtml } from '../src/widget-current.js';
import { PNG, SRC, T0, assetsB64, fakeParser, fakeWeb, pdf } from './helpers.js';

// 採点→「次の問題へ」（AI解説を開かない）で出した問が、サーバーでは「まだ見せていない」ままになり、
// 終了→再開や枠の作り直しで1つ前の採点画面に戻っていた。始めから再開までの通し確認で見つけた4件の再発防止。
const TOKEN = 'shown-next-token';
const SOURCE = { adapter: SRC.adapter, year: SRC.year, section: SRC.section, questionUrl: SRC.questionUrl, answerUrl: SRC.answerUrl };
function makeEnv() {
  const web = fakeWeb({ [SRC.questionUrl]: pdf('q-v1'), [SRC.answerUrl]: pdf('a-v1') }); const parse = fakeParser(web);
  const env = { STORE: new MemoryStore(), API_TOKEN: TOKEN, fetchPdf: web.fetchPdf, now: T0, PARSER_URL: 'https://parser.example' };
  env.clock = () => (env.now += 1000);
  env.parserFetch = async (url, init) => { const b = JSON.parse(init.body); const bytes = (x) => Uint8Array.from(atob(x.base64), (c) => c.charCodeAt(0));
    const r = await parse({ question: { bytes: bytes(b.question) }, answer: { bytes: bytes(b.answer) } }); return new Response(JSON.stringify({ result: r.result, assets: assetsB64(r.assets) })); };
  return env;
}
async function call(env, method, path, body, chat = 'chat-A') {
  const res = await handle(new Request(`https://engine.example${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}`, 'x-qlp-host-chat': chat }, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return res.json();
}
async function begin(at = T0) {
  const env = makeEnv(); env.now = at;
  const s = await call(env, 'POST', '/v1/sessions', { qualificationId: SRC.qualificationId, sources: [SOURCE] });
  await call(env, 'POST', '/v1/study/start', { qualificationName: SRC.qualificationId, learnerId: s.learnerId });
  const next = (body) => call(env, 'POST', `/v1/sessions/${s.sessionId}/next`, body);
  const answer = (questionId) => call(env, 'POST', `/v1/sessions/${s.sessionId}/answer`, { questionId, value: 1 });
  const state = async () => (await env.STORE.get('ses/' + s.sessionId, 'json')).state;
  return { env, s, next, answer, state };
}

test('先取りした問を見せたら、見せた時刻が採点より後になり、再開でその問が出る', async () => {
  const { env, s, next, answer, state } = await begin();
  const q = (await next()).question; const graded = await answer(q.questionId);
  assert.equal((await state()).current.prefetched, true);
  const shown = await next(); // 取り出しただけでは「見せた」にならない
  assert.equal(shown.question.questionId, graded.next.question.questionId, '同じ問のまま');
  assert.equal((await state()).current.prefetched, true);
  assert.equal((await app(env, 'nextQuestion', { sessionId: s.sessionId, question: 'shown:' + (await state()).current.shownRef })).structuredContent.status, 'shownRecorded');
  const { handoff } = await call(env, 'GET', `/v1/sessions/${s.sessionId}/handoff`);
  const imp = await call(env, 'POST', '/v1/handoff/import', { handoff }, 'chat-B');
  await call(env, 'POST', '/v1/study/start', { qualificationName: SRC.qualificationId, learnerId: imp.learnerId }, 'chat-B');
  const v = await call(env, 'GET', `/v1/sessions/${imp.sessionId}/restore?resumeLast=1`, undefined, 'chat-B');
  assert.equal(v.status, 'question'); assert.equal(v.question.questionId, shown.question.questionId);
});

test('記述式を開いたまま択一を直接指定したら、戻ったときもその択一が出る', async () => {
  const { env, s, next } = await begin();
  const raw = await env.STORE.get('ses/' + s.sessionId, 'json');
  raw.state.descriptiveCurrent = { questionId: 'd:2016:pm:21', qualificationId: SRC.qualificationId, year: 2016, section: 'pm', number: 21, shownAt: env.clock(), revealedAt: null, text: '記述式', pages: [], layout: [] };
  await env.STORE.put('ses/' + s.sessionId, JSON.stringify(raw));
  const q = (await next({ question: `${SRC.year}年 問1` })).question;
  const v = await call(env, 'GET', `/v1/sessions/${s.sessionId}/restore`);
  assert.equal(v.status, 'question'); assert.equal(v.question.questionId, q.questionId);
  assert.equal((await next()).question.questionId, q.questionId, '指定なしの次問でも古い記述式に戻らない');
});

const script = widgetHtml();
const slice = (from, to) => { const a = script.indexOf(from), b = script.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return script.slice(a, b); };
function marker(state, rpc, setTimeout) {
  const c = { state, bridgeReady: true, setTimeout, Promise, rpc: (m, p) => rpc(p.name, p.arguments) };
  vm.runInNewContext(slice('  function markShown(view){', '  async function callTool(name, args){') + '\nglobalThis.mark = markShown;', c);
  return c.mark;
}
const wait = (ms = 5) => new Promise((d) => setTimeout(d, ms));

for (const now of [{ status: 'question', question: { questionId: 'q3' } }, { status: 'restoredGrade', grade: { questionId: 'q3' } }, { status: 'remediation' }]) test(`サーバー側の問が変わって採点できないときは、いまの画面を出して続けられる：${now.status}`, async () => {
  const el = () => ({ style: {}, isConnected: true, setAttribute() {}, scrollIntoView() {}, classList: { add() {} } });
  const renders = [], notes = [];
  const c = { console, state: { question: { questionId: 'q1' }, sessionId: 's', answered: false }, renders, latestFocusTurn: 0, locked: false,
    qlpResampleTransition: async () => {}, qlpSpin() {}, saveRecentView() {}, showGrade() { throw new Error('採点していない'); }, render: (v) => renders.push(v),
    document: { getElementById: () => el() }, app: { querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML: (w, h) => notes.push(h) },
    callTool: async (name) => name === 'submitAnswer' ? { error: 'QUESTION_BINDING_MISMATCH' } : now };
  vm.runInNewContext(slice('  async function answer(v){', '  // 解説はAIが学習履歴に応じて作る。') + '\nglobalThis.go = answer;', c);
  await c.go('2');
  assert.equal(renders[0], now); assert.match(notes.join(), /前の問題への回答は記録していません/);
});

for (const status of ['confirmation_question', 'confirmation_result', 'remediation_question']) test(`再開：${status} はそのまま出し、作り直しの画面へ進まない`, async () => {
  const calls = [], renders = [];
  const c = { data: { qualificationName: 'x', learnerId: 'l', sessionId: 's' }, state: { sessionId: 's' }, wrong: 0, fields: [], isResuming: false, resumedStudyId: null, studyLid: null, currentStudyId: null,
    saveIds() {}, openScope: (m) => { throw new Error('openScope ' + m); }, render: (v) => renders.push(v),
    callTool: async (name) => { calls.push(name); return name === 'startStudy' ? { studyId: 'st', learnerId: 'l' } : { status }; } };
  vm.runInNewContext(slice('async function resumeWithScope(chosen){', 'function openScope(message, initialTopic){') + '\nglobalThis.go = resumeWithScope;', c);
  await c.go({ mode: 'auto' });
  assert.deepEqual(calls, ['startStudy', 'getStudySnapshot']); assert.equal(renders[0].status, status);
});

// Dot の独立確認（2026-12-26）で見つかった3経路：「見せた」の通知が遅れて、次の採点より後に届く。
// 画面が実際に送る呼び出しを捕まえ、届く順だけを変えて、本物の /app（MCP）に通す。
async function app(env, name, args, path = `/app/${appKey(TOKEN)}`) {
  const res = await handle(new Request(`https://engine.example${path}`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args, _meta: { 'openai/session': 'c1' } } }) }), env);
  return (await res.json()).result;
}
async function shownFlow({ lost = false, dup = false } = {}) {
  const { env, s } = await begin(); const sid = s.sessionId; const held = []; let n = 0;
  const tool = async (name, args) => { const r = await app(env, name, { sessionId: sid, ...args }); return r._meta?.qlp ?? r.structuredContent; };
  // 正答を送る。間違いが3問続くと確認問題に切り替わり、確かめたい流れから外れるため
  const submit = async (questionId) => tool('submitAnswer', { questionId, confidence: 'sure', value: String((await env.STORE.get('ses/' + sid, 'json')).state.current.correctAnswer) });
  const g1 = await submit((await tool('nextQuestion')).question.questionId);
  const mark = marker({ sessionId: sid }, (name, args) => {
    if (lost && !n++) return tool(name, args).then(() => { throw new Error('response lost'); });
    return new Promise((done) => held.push(() => tool(name, args).then((r) => { done(r); return r; })));
  }, setTimeout);
  mark(g1.next); if (dup) mark(g1.next);
  while (held.length < (dup ? 2 : 1)) await wait();
  const state = async () => (await env.STORE.get('ses/' + sid, 'json')).state;
  const last = async () => { const v = await call(env, 'GET', `/v1/sessions/${sid}/restore?resumeLast=1`); return `${v.status}:${v.question?.questionId}`; };
  return { env, sid, q2: g1.next.question, tool, submit, held, state, last };
}
for (const [name, opt, early, late] of [['通知が8秒より遅れる', {}, [], [0]], ['返事が消えて送り直した分が遅れる', { lost: true }, [], [0]], ['二重に送り、後の分だけ先に着く', { dup: true }, [1], [0]]])
  test(`遅れて届いた「見せた」で、まだ見せていない次の問を出さない：${name}`, async () => {
    const f = await shownFlow(opt); for (const i of early) await f.held[i]();
    assert.equal((await f.submit(f.q2.questionId)).grade.questionId, f.q2.questionId);
    const before = JSON.stringify(await f.state());
    for (const i of late) await f.held[i]();
    assert.ok(JSON.stringify(await f.state()) === before, '遅れた通知は学習の記録を変えない');
    assert.equal(await f.last(), `restoredGrade:${f.q2.questionId}`);
  });
test('順番どおり届けば出した問に戻る。二度目も同じ', async () => {
  const f = await shownFlow({ dup: true }); assert.match(await f.last(), /^restoredGrade:/);
  for (const send of f.held) { await send(); assert.equal(await f.last(), `question:${f.q2.questionId}`); }
});
test('採点の保存の途中に通知が割り込んでも、採点の記録を消さない', async () => {
  const f = await shownFlow(); const put = f.env.STORE.put.bind(f.env.STORE); const keys = []; let once = false;
  f.env.STORE.put = async (k, ...r) => { if (once) keys.push(k); else if (k.startsWith('ses/')) { once = true; await f.held[0](); const n = keys.splice(0); assert.ok(n.every((x) => x.startsWith('shown/')), n.join()); } return put(k, ...r); };
  await f.submit(f.q2.questionId); assert.equal(Object.keys((await f.state()).history).length, 2);
  assert.equal(await f.last(), `restoredGrade:${f.q2.questionId}`);
});
test('通知が届く前に開いた記述式は、最後の画面のまま', async () => {
  const f = await shownFlow(); const raw = await f.env.STORE.get('ses/' + f.sid, 'json');
  raw.state.descriptiveCurrent = { questionId: 'd', year: 2016, section: 'pm', number: 21, shownAt: f.env.clock(), text: '記述式', pages: [], layout: [] };
  await f.env.STORE.put('ses/' + f.sid, JSON.stringify(raw)); await f.held[0]();
  assert.match(await f.last(), /^descriptiveQuestion:/);
});
test('同じ問がもう一度出ても、前に出たときの通知は効かない。別のチャットの再開にも引き継ぐ', async () => {
  const f = await shownFlow(); let q = f.q2, again = null;
  for (let i = 0; i < 40 && !again; i++) { q = (await f.submit(q.questionId)).next.question; if (q.questionId === f.q2.questionId) again = q; }
  assert.ok(again && again.shownRef !== f.q2.shownRef, '同じ問が先取りされた');
  assert.equal((await f.held[0]()).status, 'shownIgnored'); assert.match(await f.last(), /^restoredGrade:/);
  assert.equal((await f.tool('nextQuestion', { question: 'shown:' + again.shownRef })).status, 'shownRecorded');
  const { handoff } = await call(f.env, 'GET', `/v1/sessions/${f.sid}/handoff`); const imp = await call(f.env, 'POST', '/v1/handoff/import', { handoff }, 'chat-B');
  await call(f.env, 'POST', '/v1/study/start', { qualificationName: SRC.qualificationId, learnerId: imp.learnerId }, 'chat-B');
  const v = await call(f.env, 'GET', `/v1/sessions/${imp.sessionId}/restore?resumeLast=1`, undefined, 'chat-B');
  assert.equal(`${v.status}:${v.question.questionId}`, `question:${again.questionId}`);
});
test('番号の形を確かめ、番号はAIに見せず、操作時刻も延ばさない', async () => {
  const f = await shownFlow(); const at = (await f.env.STORE.get('ses/' + f.sid, 'json')).lastInteractionAt;
  for (const bad of ['', 'x', '../ses/abc', 'a'.repeat(17)]) assert.equal((await f.tool('nextQuestion', { question: 'shown:' + bad })).error, 'SHOWN_REF_INVALID');
  await f.held[0](); assert.equal((await f.env.STORE.get('ses/' + f.sid, 'json')).lastInteractionAt, at);
  await f.submit(f.q2.questionId);
  // 応答の作り方が違う道具を、画面つき（/app）と画面なし（/mcp）の両方で通す
  for (const path of [undefined, `/mcp/${TOKEN}`]) for (const [name, args] of [['submitAnswer', { questionId: f.q2.questionId, value: '1' }], ['getStudySnapshot', {}], ['restoreStudyView', {}]]) {
    const r = await app(f.env, name, { sessionId: f.sid, ...args }, path); if (!r) continue; // /mcp に無い道具
    assert.match(JSON.stringify(r), new RegExp(f.q2.questionId)); assert.equal(/shownRef/.test(JSON.stringify(r)), !path, name);
    delete r._meta; assert.doesNotMatch(JSON.stringify(r), /shownRef/, name);
  }
});
test('「見せた」は画面からの単独の指定だけ受け付け、ほかは何も変えずに断る', async () => {
  const f = await shownFlow(); const question = 'shown:' + f.q2.shownRef; const all = () => JSON.stringify([...f.env.STORE.map ?? []]); const before = [await f.last(), JSON.stringify(await f.state()), all()];
  for (const [args, path] of [[{}, `/mcp/${TOKEN}`], [{ topic: '本文' }], [{ clearTopic: true }], [{ fieldName: 'f1' }]]) {
    const r = await app(f.env, 'nextQuestion', { sessionId: f.sid, question, ...args }, path);
    assert.equal(r.isError, true); assert.match(r.content[0].text, /SHOWN_REF_INVALID/);
  }
  assert.equal((await call(f.env, 'POST', `/v1/shown/${f.sid}`, { shownRef: f.q2.shownRef })).status, undefined, '直接の呼び出しも受け付けない');
  assert.deepEqual([await f.last(), JSON.stringify(await f.state()), all()], before);
  await f.held[0](); assert.match(await f.last(), /^question:/);
});
test('通信が切れても画面は止めず、間を置いて送り直し、3回であきらめる', async () => {
  let n = 0; const ms = []; marker({ sessionId: 's' }, async () => { n++; throw new Error('network'); }, (f, t) => { ms.push(t); setTimeout(f, 0); })({ question: { shownRef: 'r' } });
  await wait(30); assert.equal(n, 3); assert.deepEqual(ms, [3000]);
});

// 「取得した」と「画面に出した」の区別（2026-12-26、Dot の再点検）。AIが取り出しただけの問は、別のチャットの再開で出さない。
// path：undefined は画面つき（/app）、MCP は画面なし（/mcp）。取り出しは本物の nextQuestion、再開は引き継ぎの取り込みから通す。
const MCP = `/mcp/${TOKEN}`;
async function study({ to = 2, wrong = false, draw = true } = {}) {
  const { env, s } = await begin(Date.now() - 6e5); let sid = s.sessionId;
  const f = { env, sid: () => sid, state: async () => (await env.STORE.get('ses/' + sid, 'json')).state };
  f.fetch = async (args = {}, path) => { const r = await app(env, 'nextQuestion', { sessionId: sid, ...args }, path); return r._meta?.qlp ?? r.structuredContent; };
  f.draw = async (view) => { assert.ok(view.question?.shownRef, '画面に渡す番号がある'); assert.equal((await f.fetch({ question: 'shown:' + view.question.shownRef })).status, 'shownRecorded'); };
  f.answer = async (questionId, miss) => { const right = ((await f.state()).current.back?.current ?? (await f.state()).current).correctAnswer; const r = await app(env, 'submitAnswer', { sessionId: sid, questionId, confidence: 'sure', value: String(miss ? right % 5 + 1 : right) }); return r._meta?.qlp ?? r.structuredContent; };
  f.open = async (year, widget = true) => { const v = await openDescriptive({ ...env, QLP_WIDGET: widget, PARSER_VERSION: 'x', PUBLIC_BASE_URL: '', fetchPdf: async () => D_PDF, parserFetch: async () => ({ ok: true, status: 200, json: async () => ({ kind: 'descriptive', status: 'ready', year, section: '午後の部', number: 21, questionSha256: D_SHA, pageNumbers: [1], pages: { 'p1.png': btoa(String.fromCharCode(...PNG)) }, diagrams: {}, text: '第21問 記述式', gradingMode: 'none', layout: [{ kind: 'text', text: '第21問 記述式' }, { kind: 'text', text: '本文' }] }) }) },
    sid, await f.state(), Date.now(), {}, { year, section: '午後の部', number: 21, questionId: 'd' + year, url: 'https://example.go.jp/d.pdf', sha: D_SHA }); env.now = Date.now(); return v; };
  f.last = (v) => `${v.status}:${v.question?.questionId ?? v.menu?.kind}`;
  f.reload = async () => f.last(await call(env, 'GET', `/v1/sessions/${sid}/restore`));
  f.again = async () => f.last(f.view = await call(env, 'GET', `/v1/sessions/${sid}/restore?resumeLast=1`)); // 引き継ぎを通さず、同じ学習枠で最後の画面を出す
  f.tool = async (name, args = {}) => { const r = await app(env, name, { sessionId: sid, ...args }); return r._meta?.qlp ?? r.structuredContent; };
  f.resume = async () => { env.now += 5;
    const { handoff } = await call(env, 'GET', `/v1/sessions/${sid}/handoff`); const imp = await call(env, 'POST', '/v1/handoff/import', { handoff }, 'chat-B'); f.imported = imp;
    await call(env, 'POST', '/v1/study/start', { qualificationName: SRC.qualificationId, learnerId: imp.learnerId }, 'chat-B'); sid = imp.sessionId;
    const v = await call(env, 'GET', `/v1/sessions/${sid}/restore?resumeLast=1`, undefined, 'chat-B'); f.view = v; return f.last(v); };
  const q1 = await f.fetch(); if (draw) await f.draw(q1); f.q1 = q1.question.questionId;
  if (to >= 1) f.next = (await f.answer(f.q1, wrong)).next;
  if (to >= 2) await f.draw(f.next); f.q2 = f.next?.question.questionId;
  return f;
}
const D_PDF = pdf('desc'); const D_SHA = Buffer.from(await crypto.subtle.digest('SHA-256', D_PDF)).toString('hex');
for (const [where, path] of [['/app', undefined], ['/mcp', MCP]]) test(`${where}：AIが次の問を取り出しただけなら採点の画面に戻り、画面に出した後はその問に戻る`, async () => {
  for (const drawn of [false, true]) {
    const f = await study({ to: 1 }); const got = await f.fetch({}, path); assert.equal(got.question.questionId, f.q2 ?? f.next.question.questionId);
    if (drawn) await f.draw(f.next);
    assert.equal(await f.resume(), drawn ? `question:${got.question.questionId}` : `restoredGrade:${f.q1}`);
    if (!drawn) { assert.equal(f.view.next.question.questionId, got.question.questionId, '次の問も一緒に返す'); assert.match(f.view.nextNotice, /見ていた/); }
  }
});
const PICKS = [['問の名指し', { question: `${SRC.year}年 問3` }], ['新しい問題', { question: '新しい問題' }], ['論点の指定', { topic: '問3の本文' }]];
for (const [name, args] of PICKS) test(`${name}で取り出しただけなら、答えている途中の問に戻って答えられる。出した後は選んだ問に戻る`, async () => {
  for (const drawn of [false, true]) {
    const f = await study(); const was = (await f.state()).set; const got = await f.fetch(args);
    assert.equal(got.status, 'question', JSON.stringify(got).slice(0, 200)); assert.notEqual(got.question.questionId, f.q2);
    assert.equal(await f.reload(), `question:${got.question.questionId}`, '同じチャットの中では、選んだ問のまま');
    if (drawn) await f.draw(got); const want = drawn ? got.question.questionId : f.q2;
    assert.equal(await f.resume(), `question:${want}`); if (!drawn) assert.deepEqual((await f.state()).set, was, '分野の数え方も戻す');
    assert.equal((await f.answer(want)).grade.questionId, want, '戻った問に答えられる');
  }
});
test('取り出しを2回続けても、見ていた問に戻る', async () => {
  const f = await study({ to: 0 }); await f.fetch({ question: `${SRC.year}年 問3` }); await f.fetch({ question: `${SRC.year}年 問2` });
  assert.equal(await f.resume(), `question:${f.q1}`);
});
test('答えが届いた問は、通知が無くても見たと扱う', async () => {
  const f = await study(); const got = await f.fetch({ question: `${SRC.year}年 問3` });
  await app(f.env, 'submitAnswer', { sessionId: f.sid(), questionId: got.question.questionId, value: '1', confidence: 'sure' });
  assert.equal(await f.resume(), `restoredGrade:${got.question.questionId}`);
});
test('記述式：取り出しただけなら前の画面に、出した後や解答を開いた後はその記述式に戻る', async () => {
  let f = await study({ to: 1 }); await f.open(2024); assert.equal(await f.resume(), `restoredGrade:${f.q1}`);
  f = await study({ to: 1 }); await f.draw(await f.open(2024)); assert.equal(await f.resume(), 'descriptiveQuestion:d2024');
  f = await study({ to: 1 }); await f.draw(await f.open(2024)); await f.open(2023); await f.open(2022); assert.equal(await f.resume(), 'descriptiveQuestion:d2024');
});
test('記述式から択一へ：取り出しただけなら記述式に、出した後は択一に戻る', async () => {
  for (const args of [{ question: `${SRC.year}年 問3` }, { question: '択一式に戻る' }]) for (const drawn of [false, true]) {
    const f = await study({ to: 1 }); await f.draw(await f.open(2024)); const got = await f.fetch(args); assert.equal(got.status, 'question');
    assert.equal(await f.reload(), `question:${got.question.questionId}`); assert.equal((await f.fetch()).question.questionId, got.question.questionId);
    if (drawn) await f.draw(got);
    assert.equal(await f.resume(), drawn ? `question:${got.question.questionId}` : 'descriptiveQuestion:d2024');
  }
});
test('画面なし（/mcp）：取り出した問は、復習の期限が来ても別の問にすり替えず、再開後も続きから答えられる', async () => {
  const f = await study({ to: 1, wrong: true }); const got = await f.fetch({}, MCP);
  const r = await f.env.STORE.get('ses/' + f.sid(), 'json'); assert.ok(Object.keys(r.state.review).length); for (const x of Object.values(r.state.review)) Object.assign(x, { dueDate: '2000-01-01', dueAt: null }); await f.env.STORE.put('ses/' + f.sid(), JSON.stringify(r));
  assert.equal((await f.fetch({}, MCP)).question.questionId, got.question.questionId);
  const pick = await f.fetch({ question: `${SRC.year}年 問3` }, MCP); assert.equal(await f.resume(), `restoredGrade:${f.q1}`);
  assert.equal(f.view.next.question.questionId, pick.question.questionId); assert.equal((await f.fetch({}, MCP)).question.questionId, pick.question.questionId);
  assert.equal((await f.answer(pick.question.questionId)).grade.questionId, pick.question.questionId);
});
test('見せた印は、間を空けて再開しても残る', async () => {
  const f = await study(); f.env.now += 30 * 864e5; const lid = (await f.state()).learnerId; const real = Date.now; Date.now = () => f.env.now;
  try { const imp = await call(f.env, 'POST', '/v1/handoff/import', { handoff: lid }, 'chat-B'); await call(f.env, 'POST', '/v1/study/start', { qualificationName: SRC.qualificationId, learnerId: lid }, 'chat-B');
    assert.equal(f.last(await call(f.env, 'GET', `/v1/sessions/${imp.sessionId}/restore?resumeLast=1`, undefined, 'chat-B')), `question:${f.q2}`); } finally { Date.now = real; }
});

// Dot の再点検（00045d）：記述式の閲覧記録と、同じ学習枠で戻した画面の操作。「次の記述式」は、本物の画面の選び方に、新しい枠が受け取る履歴だけを渡して確かめる。
const nextYear = (view) => vm.runInNewContext(slice('function descriptiveSupportedYears(){', '// 指定した問番号の出題済み記録だけを消す') + `
  ;(() => { const shown = {}; descriptiveHistoryKeys(q.descriptiveHistory).forEach((k) => { shown[k] = true; }); shown[descriptiveShownKey(q.year, q.number)] = true; return descriptiveNextTarget(q, shown).year; })()`, { q: view.question });
const verify = (f, q) => f.tool('verifyCurrentDescriptive', { questionId: q.questionId, shownAt: q.shownAt });
for (const [name, drawn, want] of [['取り出しただけの年度は飛ばさない', 'no', 2023], ['画面に出した年度は繰り返さない', 'yes', 2022], ['通知が次の年度を開いた後に届いても、見た年度に数える', 'late', 2022]])
  test(`次の記述式：${name}`, async () => {
    const f = await study({ to: 0 }); const d23 = await f.open(2023); if (drawn === 'yes') await f.draw(d23); await f.draw(await f.open(2024)); if (drawn === 'late') await f.draw(d23);
    const v = await f.tool('getStudySnapshot'); assert.equal(f.last(v), 'descriptiveQuestion:d2024');
    assert.equal((await verify(f, v.question)).status, 'descriptiveCurrentVerified'); assert.equal(nextYear(v), want);
    const end = JSON.stringify(await call(f.env, 'POST', `/v1/study/${await f.env.STORE.get('lrnstudy/' + (await f.state()).learnerId)}/end`, { sessionId: f.sid() }));
    assert.match(end, /2024年度[^／"]*記述式を閲覧/); assert.equal(/2023年度[^／"]*記述式を閲覧/.test(end), drawn !== 'no', '引き継ぎの学習内容');
  });
test('同じ学習枠で戻した画面は、そのまま操作できる', async () => {
  let f = await study({ to: 0 }); await f.draw(await f.open(2024)); const d23 = await f.open(2023);
  assert.equal(await f.again(), 'descriptiveQuestion:d2024'); assert.equal((await verify(f, f.view.question)).status, 'descriptiveCurrentVerified');
  assert.equal((await f.fetch({ question: 'shown:' + d23.question.shownRef })).status, 'shownRecorded', '後から出たなら、見た年度に数える'); assert.equal(await f.again(), 'descriptiveQuestion:d2024');
  assert.equal((await f.tool('revealDescriptiveAnswer', { questionId: 'd2024' })).status, 'descriptiveReveal');
  f = await study(); const q3 = await f.fetch({ question: `${SRC.year}年 問3` }); assert.equal(await f.again(), `question:${f.q2}`);
  assert.equal((await f.fetch({ question: 'shown:' + q3.question.shownRef })).status, 'shownIgnored'); assert.equal(await f.again(), `question:${f.q2}`);
  assert.equal((await f.answer(f.q2)).grade.questionId, f.q2);
});
test('通知が後から届いた画面にも戻れる：選び直しを重ねても、最後に見た問が分かる', async () => {
  const f = await study(); const q3 = await f.fetch({ question: `${SRC.year}年 問3` }); await f.fetch({ question: `${SRC.year}年 問1` }); await f.draw(q3); assert.equal(await f.resume(), `question:${q3.question.questionId}`);
  const g = await study({ to: 1 }); const a = await g.open(2024); await g.open(2023); await g.draw(a); assert.equal(await g.resume(), 'descriptiveQuestion:d2024');
});
test('画面なし（/mcp）の記述式：取り出しただけでは確定せず、前の画面と取り出した問の両方を伝える', async () => {
  let f = await study({ to: 0 }); await f.draw(await f.open(2024)); await f.open(2023, false); assert.equal(await f.resume(), 'descriptiveQuestion:d2024');
  for (const v of [f.view, f.imported]) assert.match(v.nextNotice, /2023年度 午後の部 問21.*見ていた/); assert.equal((await verify(f, f.view.question)).status, 'descriptiveCurrentVerified');
  f = await study({ to: 0, draw: false }); await f.open(2024, false); await f.open(2023, false); await f.resume(); // 見た画面が一つも無いときは、最初に取り出した問から
  assert.equal((await f.fetch({}, MCP)).question.questionId, f.q1); assert.match(f.view.nextNotice, /2023年度.*2024年度/);
  f = await study({ to: 1 }); await f.open(2023, false); assert.equal(await f.resume(), `restoredGrade:${f.q1}`); assert.match(f.view.nextNotice, /2023年度 午後の部 問21/);
});
test('取り出しただけの問に隠れても、目の前の問に答えられ、選んだ問はその次に出る。区分だけが違う同じ番号の問には採点しない', async () => {
  const f = await study(); const q3 = await f.fetch({ question: `${SRC.year}年 問3` }); const r = await f.tool('submitAnswer', { questionId: f.q2, value: '1', confidence: 'sure' });
  assert.equal(r.grade.questionId, f.q2); assert.equal(r.next.question.questionId, q3.question.questionId);
  const cur = { questionId: 'x:2025:午前の部:1', source: {}, choiceCount: 5, correctAnswer: 1 };
  for (const id of ['x:2025:午後の部:1', '2025年度 午後の部 問1', 'x:2024:午前の部:1']) assert.equal(grade({ current: cur }, { questionId: id, value: '1' }, { today: '2026-12-26', now: 1 }).reason, 'QUESTION_BINDING_MISMATCH', id);
});
test('記述式を見ている間に別の年度を取り出しただけなら、見ている問の確認と解答の表示が通る', async () => {
  const f = await study({ to: 0 }); const d = await f.open(2024); await f.draw(d); await f.open(2023);
  assert.equal((await verify(f, d.question)).status, 'descriptiveCurrentVerified'); assert.equal((await f.tool('revealDescriptiveAnswer', { questionId: 'd2024' })).question.questionId, 'd2024');
  assert.equal(await f.resume(), 'descriptiveReveal:d2024');
});
test('操作を機械的に組み合わせても、再開は最後に見た画面に戻り、そのまま続けられる', async () => {
  const real = Date.now;
  try { for (let seed = 1; seed <= 40; seed++) {
    let x = seed * 7919; const pick = (a) => a[(x = (x * 48271) % 2147483647) % a.length];
    Date.now = real; const f = await study({ to: 0 }); f.env.now = real(); Date.now = () => (f.env.now += 1);
    const log = [`種${seed}`]; let last = `question:${f.q1}`, viewed = new Set(), graded = 0, late = []; const ok = (c, m) => assert.ok(c, `${m}\n${log.join('\n')}`);
    const show = async (v, how) => { if (!v.question || how === 'none') return; if (how === 'late') return void late.push(v); if (v.question.shownRef) await f.draw(v); last = f.last(v); if (/^descriptive/.test(last)) viewed.add(v.question.questionId); };
    for (let i = 0; i < 12; i++) {
      const op = pick(['択一', '択一', '記述', '記述', '答える', '解答', '読み直し', '同じ枠', '別のチャット', '届く']), how = pick(['now', 'now', 'none', 'none', 'late']); log.push(`${op} ${how} ← ${last}`);
      if (op === '択一') await show(await f.fetch(pick([{}, { question: `${SRC.year}年 問3` }, { question: `${SRC.year}年 問2` }, { question: '択一式に戻る' }])), how === 'late' ? 'none' : how);
      if (op === '記述') { const v = await f.open(pick([2025, 2024, 2023])); await show(v, how); }
      if (op === '届く' && late.length) { const v = late.pop(); await f.fetch({ question: 'shown:' + v.question.shownRef }); if ((await f.state()).descriptiveWaiting?.some((w) => w.shownRef === v.question.shownRef)) { viewed.add(v.question.questionId); last = null; } }
      if (op === '答える' && last?.startsWith('question:')) { const id = last.slice(9); const r = await f.tool('submitAnswer', { questionId: id, value: String({ 1: 3, 2: 1, 3: 4 }[id.at(-1)]), confidence: 'sure' }); ok(r.grade?.questionId === id, `答えられない ${r.error}`); last = `restoredGrade:${id}`; }
      if (op === '解答' && last?.startsWith('descriptive')) { const id = last.split(':')[1]; const v = await f.tool('revealDescriptiveAnswer', { questionId: id }); ok(v.question?.questionId === id, `解答を表示できない ${v.error}`); last = f.last(v); viewed.add(id); }
      if (op === '読み直し') await show(await f.tool('getStudySnapshot'), 'now');
      if (op === '同じ枠' || op === '別のチャット') { const got = op === '同じ枠' ? await f.again() : await f.resume(); ok(!last || got === last, `戻った画面 ${got}`); last = got; if (/^descriptive/.test(got)) ok((await verify(f, f.view.question)).status === 'descriptiveCurrentVerified', '戻った画面を操作できない'); }
      const st = await f.state(); const have = new Set([...Object.keys(st.descriptiveHistory ?? {})]); if (last) ok([...have].every((k) => viewed.has(k)), `見ていない年度の閲覧記録 ${[...have]}`);
      ok(Object.keys(st.history).length >= graded, '採点の記録が減った'); graded = Object.keys(st.history).length;
    }
  } } finally { Date.now = real; }
});
