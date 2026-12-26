// Claude 用（/claude）と文章だけの入口（/ai）の試験。記名：Duet（2026-12-26）
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG } from '../src/catalog.js';
import { MemoryStore, sha256Hex } from '../src/store.js';
import { writeResult } from '../src/cache.js';
import { appKey, handle, hostKey, DEFAULT_PARSER_VERSION } from '../src/app.js';
import { widgetHtml } from '../src/widget-current.js';
import { UI_CALL_TOOL, claudeWidgetHtml, claudeWidgetUri, isClaudeWidgetUri } from '../src/widget-claude.js';
import { withoutUpload, withConfirmationRef } from '../src/claude-host.js';
import { pickOption } from '../src/text-host.js';
import { questionText } from '../src/text-view.js';

const TOKEN = 'host-entry-token';
const Q = 'https://www.moj.go.jp/q.pdf';
const cat = CATALOG.land_surveyor;

/** 土地家屋調査士の検証済み過去問（模擬）を、共有の保存に入れておく */
async function makeEnv() {
  const env = { STORE: new MemoryStore(), API_TOKEN: TOKEN, PUBLIC_BASE_URL: 'https://engine.test', answers: {}, offset: 0,
    fetchPdf: async () => { throw new Error('no net'); }, fetchText: async () => { throw new Error('no net'); } };
  env.clock = () => Date.now() + env.offset;
  for (const year of [2025, 2024, 2023]) for (const section of ['午前の部', '午後の部']) {
    const q = cat.officialPdfPins[year][section], a = cat.officialPdfPins[year].answers?.[section] ?? cat.officialPdfPins[year].answer;
    const packets = Array.from({ length: cat.uploadQuestionCounts[section] }, (_, i) => {
      const questionId = `land_surveyor:${year}:${section}:${i + 1}`, correctAnswer = (i * 7 + year) % 5 + 1;
      env.answers[questionId] = correctAnswer;
      return { questionId, year, section, questionNumber: i + 1, fieldId: section === '午前の部' ? 'l1' : 'l3', questionType: 'multiple_choice', stem: `${year} ${section} 問${i + 1}の本文。正しいものはどれか。`, stemMode: 'text',
        choices: ['ア', 'イ', 'ウ', 'エ', 'オ'].map((c) => `${c}の記述（${year}-${i + 1}）`), choiceMode: 'text', correctAnswer, questionPdfUrl: Q, answerPdfUrl: Q, questionPdfSha256: q, answerPdfSha256: a,
        diagramRequired: false, figures: [], verification: { visual: 'question_level_pdf_graphics_checked' }, evidence: { questionPdfPages: [i + 1] } };
    });
    await writeResult(env.STORE, { qualificationId: 'land_surveyor', year, section, questionSha256: q, answerSha256: a, parserVersion: DEFAULT_PARSER_VERSION, owner: '_shared' },
      { status: 'ready', parserVersion: DEFAULT_PARSER_VERSION, qualificationId: 'land_surveyor', year, section, questionPdfSha256: q, answerPdfSha256: a, packets, excluded: [], packetCount: packets.length }, {}, Date.now());
  }
  return env;
}
let id = 1;
const post = (env, path, body, headers = {}) => handle(new Request(`https://engine.test${path}`, { method: 'POST', headers, body: JSON.stringify(body) }), env);
const rpc = async (env, kind, method, params) => (await (await post(env, `/${kind}/${hostKey(TOKEN, kind)}`, { jsonrpc: '2.0', id: id++, method, params })).json());
const claude = async (env, name, args) => (await rpc(env, 'claude', 'tools/call', { name, arguments: args })).result;
const ui = async (env, name, args) => (await claude(env, UI_CALL_TOOL, { name, arguments: args })).structuredContent;

/** 画面をそのまま見せて、番号を返すだけの利用者 */
class Chat {
  constructor(env) { this.env = env; }
  async call(name, args) {
    const r = (await rpc(this.env, 'ai', 'tools/call', { name, arguments: args })).result;
    assert.deepEqual(Object.keys(r).filter((k) => !['content', 'isError'].includes(k)), [], '文章だけを返す');
    this.text = r.content[0].text; this.failed = !!r.isError;
    this.no = /画面番号：(\S+)/.exec(this.text)?.[1] ?? this.no;
    this.view = /――― 画面 ―――\n([\s\S]*)\n――― 画面ここまで/.exec(this.text)?.[1] ?? '';
    return this.view;
  }
  key(re) { const o = [...this.view.matchAll(/^- ([0-9A-Z]+)：(.*)$/gm)].find((m) => re.test(m[2])); assert.ok(o, `${re} が無い\n${this.view}`); return o[1]; }
  pick(re) { return this.call('choose', { screen: this.no, choice: this.key(re) }); }
  say(choice, more = {}) { return this.call('choose', { screen: this.no, choice, ...more }); }
  get qid() { const m = /■(\d{4})年度 (午[前後]の部) 問(\d+)/.exec(this.view); return `land_surveyor:${m[1]}:${m[2]}:${m[3]}`; }
  right() { return this.say(String(this.env.answers[this.qid])); }
  wrong() { return this.say(String(this.env.answers[this.qid] % 5 + 1)); }
  async state() { const c = await this.env.STORE.get(`textview/${this.no.split('.')[0]}`, 'json'); return (await this.env.STORE.get(`ses/${c.sessionId}`, 'json')).state; }
  async toQuestion() {
    await this.call('start', { qualification: '土地家屋調査士' }); await this.pick(/適用確定/); await this.pick(/基礎学習中/);
    await this.pick(/この学習計画で始める/); await this.pick(/実践問題から/); assert.match(this.view, /番号で答えてください/);
  }
}

test('入口の鍵は、互いに別で、別の入口では使えない', async () => {
  const env = await makeEnv();
  const keys = { app: appKey(TOKEN), claude: hostKey(TOKEN, 'claude'), ai: hostKey(TOKEN, 'ai'), token: TOKEN };
  assert.equal(new Set(Object.values(keys)).size, 4);
  assert.equal(hostKey(TOKEN, 'other'), null); assert.equal(hostKey('', 'ai'), null);
  const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  for (const kind of ['claude', 'ai']) for (const [name, key] of Object.entries(keys)) {
    assert.equal((await post(env, `/${kind}/${key}`, list)).status, name === kind ? 200 : 404, `/${kind} に ${name} の鍵`);
    assert.equal((await post(env, `/${kind}`, list, { authorization: `Bearer ${key}` })).status, name === kind ? 200 : 404);
  }
  for (const kind of ['claude', 'ai']) {
    assert.notEqual((await post(env, `/app/${keys[kind]}`, list)).status, 200);
    assert.notEqual((await post(env, `/mcp/${keys[kind]}`, list)).status, 200);
    assert.equal((await handle(new Request(`https://engine.test/${kind}/${keys[kind]}`), env)).status, 405);
    assert.equal((await post(env, `/${kind}`, list)).status, 404);
  }
});

test('ChatGPT版の画面には、Claude用の直しが混ざらない', () => {
  const gpt = widgetHtml();
  for (const word of [UI_CALL_TOOL, 'qlpHost', 'ChatGPT版で使えます']) assert.ok(!gpt.includes(word), word);
  assert.notEqual(claudeWidgetHtml(), gpt);
  assert.ok(isClaudeWidgetUri(claudeWidgetUri()));
});

test('/claude：画面の道具一覧に、ChatGPT専用の項目・PDF添付の道具が無い', async () => {
  const env = await makeEnv();
  const { tools } = (await rpc(env, 'claude', 'tools/list')).result;
  assert.ok(!/openai\//.test(JSON.stringify(tools)));
  assert.ok(!tools.some((t) => /attach/i.test(t.name)));
  assert.deepEqual(tools.find((t) => t.name === UI_CALL_TOOL)._meta.ui.visibility, ['app']);
  const uri = tools.find((t) => t.name === 'startSession')._meta.ui.resourceUri;
  const page = (await rpc(env, 'claude', 'resources/read', { uri })).result.contents[0];
  assert.equal(page.mimeType, 'text/html;profile=mcp-app');
  assert.ok((await rpc(env, 'claude', 'resources/read', { uri: 'ui://qlp/claude-000000000000.html' })).result, '前の版の画面の住所でも、いまの画面を返す');
});

test('/claude：回答前の正答と、表示の控えは、AIの読む文に出ない', async () => {
  const env = await makeEnv();
  const s = (await claude(env, 'startSession', { qualificationId: '土地家屋調査士' }))._meta.qlp, sid = s.sessionId || s.learnerId;
  await ui(env, 'saveProfile', { sessionId: s.learnerId, exemption: 'no', stage: 2 });
  await ui(env, 'saveStudyPlan', { sessionId: sid, orderedFields: s.overview.fields, methodChoice: 'balanced', reviewPreset: 'ai' });
  const st = await ui(env, 'startStudy', { qualificationName: '土地家屋調査士', learnerId: s.learnerId, sessionId: sid });
  assert.ok(st.studyId, JSON.stringify(st));
  const r = await claude(env, 'nextQuestion', { sessionId: sid });
  const seen = JSON.stringify({ c: r.content, s: r.structuredContent });
  assert.ok(!/correctAnswer|acceptedAnswers|shownRef/.test(seen));
  const refused = await claude(env, 'nextQuestion', { sessionId: sid, question: 'shown:AAAAAAAAAAAAAAAA' });
  assert.equal(refused.isError, true, 'AIは、見せたことの控えを付けられない');
});

test('PDFが要る資格では、添付を勧めず、ChatGPT版で使えることを伝える', () => {
  const body = withoutUpload({ status: 'sourceUnavailable', qualificationId: CATALOG.gyoseishoshi?.qualificationId ?? 'gyoseishoshi', qualificationName: '行政書士', sourceAttachmentSupported: true, notice: 'PDFを添付すると使えます。' });
  assert.equal(body.sourceAttachmentSupported, false);
  assert.ok(!/添付すると/.test(body.notice)); assert.match(body.notice, /ChatGPT版|まだ用意できていません/);
});

test('照会番号は、引継ぎで再開した後のセッションに結び直す', async () => {
  const store = new MemoryStore(), ref = 'C-aaaaaaaaaaaaaaaa';
  await store.put(`lesson/request/${ref}`, JSON.stringify({ sessionId: 'old', fieldId: 'l3', createdAt: 1 }));
  await store.put('ses/new', JSON.stringify({ state: { confirmation: { fieldId: 'l3', count: 1, confirmationRef: ref } } }));
  const body = await withConfirmationRef(store, { status: 'confirmation_pending', sessionId: 'new' });
  assert.equal(body.confirmationRef, ref);
  assert.equal((await store.get(`lesson/request/${ref}`, 'json')).sessionId, 'new');
  const other = { status: 'question', sessionId: 'new' };
  assert.equal(await withConfirmationRef(store, other), other);
});

test('番号・記号・全角・「番」・「勘」・文言で選べる', () => {
  const o = [{ k: '1', label: '次の問題へ' }, { k: '2', label: 'AIの詳しい解説を読む' }, { k: 'A', label: '学習を終了する', act: 'end' }];
  const k = (t) => pickOption(o, t).option?.k ?? null;
  for (const [t, want] of [['1', '1'], ['１', '1'], ['1番', '1'], ['1番です', '1'], ['選択肢2', '2'], ['a', 'A'], ['Ａ', 'A'], ['次の問題へ', '1'], ['解説', '2'], ['9', null], ['', null], ['する', null], ['の', null], ['学習', null], ['終了', 'A'], ['学習を終了する', 'A'], ['10', null], ['1と3', null]]) assert.equal(k(t), want, t);
  const p = [{ k: '1', label: '選択肢1', act: 'answer' }, { k: 'A', label: '分からない（正答を見て復習に回す）', act: 'answer' }, { k: 'B', label: '学習を終了する', act: 'end' }];
  for (const [t, want] of [['復習', null], ['分からない', 'A'], ['分からない（正答を見て復習に回す）', 'A'], ['1 迷った', '1'], ['2024年度 問1', null]]) assert.equal(pickOption(p, t).option?.k ?? null, want, t);
  assert.equal(pickOption(o, '解説', { exact: true }).option, null);
  assert.deepEqual([pickOption(o, '2 勘').option.k, pickOption(o, '2 勘').guess, pickOption(o, '1 以後も').always], ['2', true, true]);
});

test('/ai：道具は文章だけ。画面の部品・PDF添付・正答の項目を持たない', async () => {
  const env = await makeEnv();
  const init = (await rpc(env, 'ai', 'initialize', { protocolVersion: '2025-06-18' })).result;
  assert.equal(init.protocolVersion, '2025-06-18'); assert.equal(init.capabilities.resources, undefined);
  const { tools } = (await rpc(env, 'ai', 'tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['start', 'resume', 'choose', 'currentScreen', 'openQuestion', 'saveExplanation', 'saveQuestion', 'finish']);
  assert.ok(!/_meta|openai|ChatGPT|resourceUri/.test(JSON.stringify(tools) + init.instructions));
  assert.ok((await rpc(env, 'ai', 'tools/call', { name: 'nextQuestion', arguments: {} })).error);
});

test('/ai：計画から採点・解説・終了・再開まで、番号だけで進む', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion();
  const first = c.qid; await c.right();
  assert.match(c.view, /✓ 正解/); assert.ok(!/の本文。/.test(c.text), '先に用意した次の問題を、AIに渡さない');
  await c.pick(/次の問題へ/); const second = c.qid; assert.notEqual(second, first); await c.wrong();
  assert.match(c.view, /✕ 不正解/);
  await c.pick(/AIの詳しい解説/); assert.match(c.text, /【AIの作業】/);
  await c.call('saveExplanation', { screen: c.no, body: '根拠となる条文と、選んだ答えの誤りを説明します。'.repeat(8) });
  assert.match(c.view, /■AIの解説（公式の解説ではありません）/);
  await c.pick(/次の問題へ/); const third = c.qid;
  assert.deepEqual(Object.keys((await c.state()).history), [first, second]);
  await c.pick(/学習を終了/); const handoff = /引継ぎID：([a-z0-9]+)/.exec(c.view)[1];
  const d = new Chat(env); await d.call('resume', { handoff }); assert.match(d.view, /回答済み：2問/);
  await d.pick(/学習を再開する/); assert.equal(d.qid, third);
});

test('/ai：回答前の問題に正答を付けず、同じ返事が重なっても1回だけ採点する', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion(); assert.ok(!/correctAnswer|shownRef|正答：/.test(c.text));
  const screen = c.no, choice = String(env.answers[c.qid]);
  await Promise.all([1, 2, 3].map(() => new Chat(env).call('choose', { screen, choice })));
  assert.equal(Object.keys((await c.state()).history).length, 1);
  await c.call('choose', { screen, choice: '2' }); assert.match(c.view, /受け付け済みか、古い画面/); assert.match(c.view, /✓ 正解/);
  assert.equal(Object.keys((await c.state()).history).length, 1);
});

test('/ai：無い番号・知らない画面番号・頼んでいない登録では、何も進まない', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion(); const screen = c.no;
  await c.say('9'); assert.match(c.view, /この画面にありません/); assert.equal(c.no, screen);
  await c.call('saveQuestion', { screen, question: '頼んでいない問題です。', choices: ['a', 'b'], correctAnswer: 1, explanation: '頼んでいない理由です。' });
  assert.ok(c.failed); assert.equal(c.no, screen);
  for (const bad of ['', 'T-aaaaaaaaaaaaaaaa.1', '../ses/x', 'T-aaaaaaaaaaaaaaaa']) { const d = new Chat(env); await d.call('choose', { screen: bad, choice: '1' }); assert.ok(d.failed, bad); }
});

test('/ai：3問続けて間違えると、補強の確認問題に正解するまで先へ進まない', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion(); await c.wrong(); await c.pick(/次の問題へ/); await c.wrong(); await c.pick(/次の問題へ/); await c.wrong();
  assert.ok(!/次の問題へ/.test(c.view)); await c.pick(/確認問題で基本/);
  const q = { question: '補強の確認問題です。正しいのはどれか。', choices: ['正しい', '誤り', '不明'], correctAnswer: 1, explanation: '一番が正しい理由の説明です。' };
  await c.call('saveQuestion', { screen: c.no, ...q }); assert.match(c.view, /■補強の確認問題/); assert.ok(!/理由の説明/.test(c.text));
  await c.say('2'); assert.match(c.view, /✕ 不正解/); await c.pick(/別の確認問題/);
  await c.call('saveQuestion', { screen: c.no, ...q, question: '別の補強の確認問題です。どれか。' }); await c.say('1'); assert.match(c.view, /✓ 正解/);
  await c.pick(/公式過去問に戻る/); assert.match(c.view, /番号で答えてください/);
});

test('/ai：60分たってから答えても、同じ問題として採点される', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion(); await c.right(); await c.pick(/次の問題へ/); const q = c.qid;
  env.offset = 61 * 60e3; await c.right();
  assert.match(c.view, /続きから開き直しました/); assert.match(c.view, /✓ 正解/);
  assert.match((await c.state()).history[q].result, /correct$/);
  assert.equal(Object.keys((await c.state()).history).length, 2);
});

test('/ai：見せる前に会話が終わった問題は、出題済みにしない', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion(); await c.right(); const lid = (await c.state()).learnerId; await c.pick(/次の問題へ/); const q = c.qid;
  const d = new Chat(env); await d.call('resume', { handoff: `引継ぎID：${lid}` }); await d.pick(/学習を再開する/);
  assert.match(d.view, /✓ 正解/); await d.pick(/次の問題へ/); assert.equal(d.qid, q);
});

test('/claude：登録先の無い解説を「登録できた」にしない。チャットでの解説依頼は、採点済みの問題だけを読める', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion(); const { sessionId } = await env.STORE.get(`textview/${c.no.split('.')[0]}`, 'json');
  assert.equal((await claude(env, 'explainSpec', { sessionId })).isError, true, '回答前は読めない');
  const q = c.qid; await c.right();
  const bad = await claude(env, 'showMenu', { kind: 'next', sessionId, body: '根拠を説明します。'.repeat(20) });
  assert.equal(bad.isError, true); assert.match(bad.structuredContent.howToProceed, /登録できていません/);
  assert.equal((await claude(env, 'showMenu', { kind: 'lesson', body: '根拠を説明します。'.repeat(20) })).isError, true);
  assert.equal((await claude(env, 'explainSpec', {})).isError, true);
  const read = (await claude(env, 'explainSpec', { sessionId })).structuredContent;
  assert.equal(read.question.questionId, q); assert.match(read.howToProceed, /解説をチャットに書く/); assert.ok(!/showMenu\(\{/.test(read.howToProceed));
});

test('/ai：問題を直接指定して始めても、学習を終えて記録を残せる', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.call('start', { qualification: '土地家屋調査士' }); await c.pick(/利用しない/); await c.pick(/基礎学習中/);
  await c.call('openQuestion', { screen: c.no, question: '2024年度 午後の部 問13' }); assert.match(c.view, /2024年度 午後の部 問13/);
  await c.right(); await c.pick(/学習を終了/); assert.match(c.view, /学習を終了しました/); assert.match(c.view, /2024年度 午後の部 問13：正解/);
  const d = new Chat(env); await d.call('start', { qualification: '土地家屋調査士' }); await d.pick(/利用しない/); await d.pick(/基礎学習中/); await d.pick(/この学習計画で始める/);
  await d.call('start', { qualification: '土地家屋調査士', screen: d.no }); await d.call('finish', { screen: d.no }); assert.match(d.view, /学習を終了しました|続きから再開/);
});

test('/ai：計画の途中で論点を言われても、見直した計画を消さない', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.call('start', { qualification: '土地家屋調査士' }); await c.pick(/適用確定/); await c.pick(/基礎学習中/);
  await c.pick(/見直す/); await c.pick(/方法/); await c.pick(/公式過去問重視/); const plan = c.no;
  await c.call('openQuestion', { screen: plan, topic: '時効' });
  assert.match(c.view, /学習を始めてから指定できます/); assert.match(c.view, /公式過去問重視/); assert.equal(c.no, plan);
});

test('/ai：計画の途中で60分たっても、見直した計画のまま始まる', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.call('start', { qualification: '土地家屋調査士' }); await c.pick(/適用確定/); env.offset = 61 * 60e3; await c.pick(/基礎学習中/);
  await c.pick(/見直す/); await c.pick(/方法/); await c.pick(/公式過去問重視/); env.offset *= 2;
  await c.pick(/この学習計画で始める/); assert.match(c.view, /この項目はどう進めますか/);
  assert.match(JSON.stringify((await c.state()).plan), /10,10,80/);
});

test('/ai：記述式の一覧から戻っても、「見つかりません」と出ない', async () => {
  const env = await makeEnv(), c = new Chat(env);
  await c.toQuestion(); const q = c.qid; await c.pick(/記述式を開く/); await c.pick(/択一式に戻る/);
  assert.ok(!/見つかりません/.test(c.view)); assert.equal(c.qid, q);
});

test('/ai：図の絵の元データ（SVG）は出さず、公式の図のリンクを残す', () => {
  const t = questionText({ question: { screen: '■2025年度 問1\n\n問題の文\n\n<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>\n\n▶ 図が見えにくいときは：[図を開く（公式PDFの図）](https://engine.test/v1/figure/a.png)\n\n1　あ' } });
  assert.ok(!/<svg|<path/.test(t)); assert.match(t, /\[図を開く（公式PDFの図）\]\(https:/); assert.match(t, /問題の文/);
});

test('/ai：想定外の失敗の記録に、画面番号・引継ぎID・学習内容・鍵を残さない', async () => {
  const env = await makeEnv(), chat = new Chat(env); await chat.toQuestion();
  const { learnerId } = await chat.state(), screen = chat.no.split('.')[0], q = chat.qid, seen = chat.no;
  const secret = `${learnerId} ${hostKey(TOKEN, 'ai')} ${TOKEN}`, put = env.STORE.put.bind(env.STORE);
  const failures = [
    (k) => Object.assign(new Error(`5 NOT_FOUND: projects/p/databases/(default)/documents/qlp/${encodeURIComponent(k)} ${secret}`), { code: 5 }),
    () => { try { JSON.parse(`${q}の本文`); } catch (e) { return e; } },
    () => Object.assign(new Error(`失敗\n    at src/${learnerId}.js:1:1`), { name: secret, code: secret }),
    () => `${secret} ${q}`,
  ];
  const lines = [], real = {};
  for (const m of ['log', 'info', 'warn', 'error']) { real[m] = console[m]; console[m] = (...a) => lines.push(a.map((x) => (x instanceof Error ? x.stack : String(x))).join(' ')); }
  try {
    for (const make of failures) {
      env.STORE.put = async (k, ...rest) => { if (k.startsWith('textview/')) throw make(k); return put(k, ...rest); };
      await chat.call('openQuestion', { screen: seen, question: '2024年度 午後の部 問3' });
      assert.match(chat.view, /■/, '元の画面を見せる'); assert.equal(chat.no, seen);
    }
  } finally { Object.assign(console, real); env.STORE.put = put; }
  const own = lines.filter((l) => /text-host/.test(l));
  assert.equal(own.length, failures.length);
  for (const l of own) for (const bad of [screen, learnerId, TOKEN, hostKey(TOKEN, 'ai'), q, '本文', 'qlp/']) assert.ok(!l.includes(bad), `記録に出ている：${l}`);
  assert.match(own[0], /"code":"5"/); assert.match(own[1], /"type":"SyntaxError"/); assert.match(own[0], /text-host\.js:\d+/);
});
