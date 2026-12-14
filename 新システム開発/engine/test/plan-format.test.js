// Issue #5 (plan/format order): the study plan itself carries the question
// format, deciding the plan decides the format, and no format step appears
// after the plan is decided. MC-only qualifications show no format choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CATALOG } from '../src/catalog.js';
import { MemoryStore } from '../src/store.js';
import { handle } from '../src/app.js';
import { newState, normalizeFormatDistribution, updatePlan } from '../src/engine.js';
import { SRC, T0, fakeParser, fakeWeb, pdf, assetsB64 } from './helpers.js';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(here, '..', 'src', 'widget.js'), 'utf8');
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
const callUi = async (env, name, args) => (await rpc(env, 'tools/call', { name, arguments: args }, { path: '/app' })).body.result;

function extractFunction(name) {
  const start = script.indexOf('function ' + name);
  if (start < 0) throw new Error('missing function ' + name);
  let i = script.indexOf('{', start);
  let depth = 0;
  for (; i < script.length; i++) {
    if (script[i] === '{') depth++;
    else if (script[i] === '}') { depth--; if (depth === 0) return script.slice(start, i + 1); }
  }
  throw new Error('unbalanced ' + name);
}
function loadPlanHelpers() {
  const src = ['isDescriptiveStartWish', 'wantsDescriptiveFirst', 'descriptiveScopeNumber', 'hasDescriptiveFormat', 'planFormatLabel', 'firstOrderedFieldIsDescriptive', 'effectivePlanFormat'].map(extractFunction).join('\n');
  return new Function(src + '\nreturn { effectivePlanFormat, planFormatLabel, hasDescriptiveFormat };')();
}
const LAND = { qualificationId: 'land_surveyor', name: '土地家屋調査士', fields: Object.values(CATALOG.land_surveyor.fields) };
const MC_ONLY = { qualificationId: 'q063', name: '測量士補', fields: Object.values(CATALOG.surveyor.fields) };

test('計画画面に問題形式が含まれている', () => {
  const start = script.indexOf('function planPanel(');
  const end = script.indexOf('function planEditMenu', start);
  const panel = script.slice(start, end);
  assert.match(panel, /問題形式：/, '計画画面に問題形式の行がある');
  assert.match(panel, /planFormatLabel\(effFormat\)/, '計画画面は実効形式を表示する');
  assert.match(panel, /hasDescriptiveFormat\(ov\) \?/, '形式の行は記述式のある資格だけに出る');
  const draft = script.slice(script.indexOf('function draftPlan'), script.indexOf('function isDescriptiveStartWish'));
  assert.match(draft, /questionPreference: 'any'/, '計画案の既定はミックス');
  assert.match(draft, /formatDistribution: \[50, 50\]/, 'ミックスの既定配分は択一50：記述50');
  const save = script.slice(script.indexOf('async function startStudyNow'), script.indexOf('  // 学習開始（U09）'));
  assert.match(save, /questionPreference: effFormat\.questionPreference,/, '保存時に計画の形式を送る');
  assert.match(save, /formatDistribution: effFormat\.formatDistribution \|\| undefined,/, '保存時に計画の配分を送る');
});

test('計画画面で形式を変更できる', () => {
  const menu = script.slice(script.indexOf('function planEditMenu'), script.indexOf('function planEditFields'));
  assert.match(menu, /hasDescriptiveFormat\(onboardOv\)/, '形式の項目は記述式のある資格だけに出る');
  assert.match(menu, /問題形式/, '見直しメニューに問題形式がある');
  assert.match(menu, /planEditFormat\(\)/, '見直しメニューから形式の編集へ進める');
  const edit = script.slice(script.indexOf('function planEditFormat'), script.indexOf('function planEditReview'));
  assert.match(edit, /'multiple_choice', '択一のみ'/, '択一のみを選べる');
  assert.match(edit, /'descriptive', '記述のみ'/, '記述のみを選べる');
  assert.match(edit, /'any', '択一＋記述のミックス（択一50：記述50）', \[50, 50\]/, 'ミックス（50：50）を選べる');
  assert.match(edit, /\[70, 30\]/, 'ミックスの配分（70：30）を選べる');
  assert.match(edit, /\[30, 70\]/, 'ミックスの配分（30：70）を選べる');
  assert.match(edit, /d\.formatExplicit = true/, '形式の選択は明示的な決定として記録される');
  assert.match(edit, /planRevised\(/, '形式の変更後は計画画面に戻る');
});

test('計画の決定後に形式選択のステップが出ない', () => {
  const start = script.indexOf('function itemStart(r, learner, choice){');
  const end = script.indexOf('  // 項目開始A（U07）', start);
  const source = script.slice(start, end);
  assert.doesNotMatch(source, /landDescStart/, '計画の決定後に記述式を選ぶ画面は出さない');
  assert.doesNotMatch(source, /landMcStart/, '計画の決定後に択一式を選ぶ画面は出さない');
  assert.doesNotMatch(source, /開始する問題形式/, '計画の決定後に形式選択の画面は出さない');
  assert.match(source, /effectivePlanFormat\(draftPlan\(\)/, '計画で決めた形式で開始する');
  assert.match(source, /shouldStartWithDescriptive\(planFormat, landSurveyor\)/, '記述のみの計画は記述式へ進む');
  assert.match(source, /descriptiveScopeNumber\(chosenField\)/, '記述式の分野を選んだ場合は分野で振り分ける');
});

test('実効形式：土地家屋調査士は既定でミックス、希望があれば記述のみ', () => {
  const { effectivePlanFormat, planFormatLabel, hasDescriptiveFormat } = loadPlanHelpers();
  assert.equal(hasDescriptiveFormat(LAND), true);
  assert.equal(hasDescriptiveFormat(MC_ONLY), false);
  assert.equal(hasDescriptiveFormat({ qualificationId: 'other', name: 'その他', fields: ['午後・土地・記述'] }), true);
  assert.deepEqual(effectivePlanFormat({ questionPreference: 'any', formatDistribution: [50, 50] }, LAND),
    { questionPreference: 'any', formatDistribution: [50, 50], startMode: 'standard', descriptiveFirst: false });
  assert.deepEqual(effectivePlanFormat({ questionPreference: 'any', formatDistribution: [70, 30] }, LAND).formatDistribution, [70, 30]);
  assert.equal(effectivePlanFormat({ questionPreference: 'descriptive' }, LAND).startMode, 'descriptive');
  assert.equal(effectivePlanFormat({ questionPreference: 'descriptive' }, LAND).descriptiveFirst, true);
  assert.equal(effectivePlanFormat({ questionPreference: 'multiple_choice' }, LAND).formatDistribution, null);
  assert.equal(effectivePlanFormat({ questionPreference: 'any', otherNote: '記述式から始める' }, LAND).questionPreference, 'descriptive');
  assert.equal(effectivePlanFormat({ questionPreference: 'any', formatExplicit: true, otherNote: '記述式から始める' }, LAND).questionPreference, 'any');
  assert.equal(planFormatLabel({ questionPreference: 'any', formatDistribution: [70, 30] }), '択一＋記述のミックス（択一70：記述30）');
  assert.equal(planFormatLabel({ questionPreference: 'multiple_choice' }), '択一のみ');
  assert.equal(planFormatLabel({ questionPreference: 'descriptive' }), '記述のみ');
});

test('実効形式：択一のみの資格では形式選択が出ず、常に択一のみ', () => {
  const { effectivePlanFormat } = loadPlanHelpers();
  assert.deepEqual(effectivePlanFormat({ questionPreference: 'any', formatDistribution: [50, 50] }, MC_ONLY),
    { questionPreference: 'multiple_choice', formatDistribution: null, startMode: 'standard', descriptiveFirst: false });
  assert.equal(effectivePlanFormat({ questionPreference: 'descriptive', otherNote: '記述式から始める' }, MC_ONLY).questionPreference, 'multiple_choice');
});

test('エンジン：形式の配分は正規化して計画に残る', () => {
  assert.deepEqual(normalizeFormatDistribution([50, 50]), [50, 50]);
  assert.deepEqual(normalizeFormatDistribution([70, 30]), [70, 30]);
  assert.equal(normalizeFormatDistribution([70, 20]), null);
  assert.equal(normalizeFormatDistribution([50]), null);
  assert.equal(normalizeFormatDistribution('50:50'), null);
  assert.equal(normalizeFormatDistribution([101, -1]), null);
  const kept = newState({ qualificationId: 'land_surveyor', plan: { formatDistribution: [70, 30] }, now: 0 });
  assert.deepEqual(kept.plan.formatDistribution, [70, 30]);
  const dropped = newState({ qualificationId: 'land_surveyor', plan: { formatDistribution: [70, 20] }, now: 0 });
  assert.equal(dropped.plan.formatDistribution, null);
  const none = newState({ qualificationId: 'land_surveyor', plan: {}, now: 0 });
  assert.equal(none.plan.formatDistribution, null);
  const updated = updatePlan(kept, { extra: { formatDistribution: [30, 70] } }, { now: 1 });
  assert.deepEqual(updated.plan.formatDistribution, [30, 70]);
});

async function startLandSession(env) {
  const first = await callUi(env, 'startSession', { qualificationId: '土地家屋調査士', sources: [] });
  return first.structuredContent;
}

test('保存：ミックスの計画は形式と配分をそのまま保存する', async () => {
  const env = makeEnv();
  const { sessionId } = await startLandSession(env);
  const fields = Object.values(CATALOG.land_surveyor.fields);
  const saved = await callUi(env, 'saveStudyPlan', { sessionId, orderedFields: fields, methodChoice: 'balanced', reviewPreset: 'ai', questionPreference: 'any', formatDistribution: [70, 30] });
  assert.equal(saved.structuredContent.status, 'planSaved');
  assert.equal(saved.structuredContent.questionPreference, 'any');
  assert.deepEqual(saved.structuredContent.formatDistribution, [70, 30]);
});

test('保存：記述のみ・択一のみの計画では配分は残らない', async () => {
  const env = makeEnv();
  const { sessionId } = await startLandSession(env);
  const fields = Object.values(CATALOG.land_surveyor.fields);
  const saved = await callUi(env, 'saveStudyPlan', { sessionId, orderedFields: fields, methodChoice: 'balanced', reviewPreset: 'ai', questionPreference: 'descriptive', startMode: 'descriptive', formatDistribution: [70, 30] });
  assert.equal(saved.structuredContent.status, 'planSaved');
  assert.equal(saved.structuredContent.questionPreference, 'descriptive');
  assert.equal(saved.structuredContent.startMode, 'descriptive');
  assert.equal(saved.structuredContent.formatDistribution, null);
});

test('保存：配分の合計が100でなければ計画を保存しない', async () => {
  const env = makeEnv();
  const { sessionId } = await startLandSession(env);
  const fields = Object.values(CATALOG.land_surveyor.fields);
  const res = await rpc(env, 'tools/call', { name: 'saveStudyPlan', arguments: { sessionId, orderedFields: fields, methodChoice: 'balanced', reviewPreset: 'ai', questionPreference: 'any', formatDistribution: [70, 20] } }, { path: '/app' });
  assert.equal(res.body.result.isError, true);
  assert.match(JSON.stringify(res.body), /PLAN_FORMAT_DISTRIBUTION_INVALID/);
});

test('保存：択一のみの資格は択一のみの計画になる', async () => {
  const env = makeEnv();
  const first = await callUi(env, 'startSession', { qualificationId: '測量士補', sources: [] });
  assert.equal(first.structuredContent.overview.qualificationId, 'q063');
  const fields = Object.values(CATALOG.surveyor.fields);
  const saved = await callUi(env, 'saveStudyPlan', { sessionId: first.structuredContent.sessionId, orderedFields: fields, methodChoice: 'balanced', reviewPreset: 'ai', questionPreference: 'multiple_choice' });
  assert.equal(saved.structuredContent.status, 'planSaved');
  assert.equal(saved.structuredContent.questionPreference, 'multiple_choice');
  assert.equal(saved.structuredContent.formatDistribution, null);
});
