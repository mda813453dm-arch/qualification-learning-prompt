// 実機確認（2026-12-29、検証版00046）：採点・解説の画面の「問題分野を選択」で記述式の分野を選んでも、
// 「出題可能な公式過去問がありません」と断って元の画面に残っていた。再開の有無は関係ない。その再発防止。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, sha256Hex } from '../src/store.js';
import { handle } from '../src/app.js';
import { CATALOG } from '../src/catalog.js';
import { DESCRIPTIVE_FILES, DESCRIPTIVE_YEARS } from '../src/descriptive.js';
import { widgetHtml } from '../src/widget-current.js';

const TOKEN = 'field-jump-descriptive', T0 = Date.now();
const cat = CATALOG.land_surveyor, F = cat.fields;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function setup(t, plan = null) {
  const pdfs = {}, pins = cat.officialPdfPins, before = structuredClone(pins);
  t.after(() => { for (const y of Object.keys(pins)) delete pins[y]; Object.assign(pins, before); });
  for (const y of [2025, 2024]) for (const sec of ['午前の部', '午後の部']) {
    const b = new TextEncoder().encode('%PDF-1.7\n' + y + sec); (pins[y] ??= {})[sec] = await sha256Hex(b);
    pdfs[`https://www.moj.go.jp/content/${DESCRIPTIVE_FILES[y][sec]}.pdf`] = b;
  }
  const env = { STORE: new MemoryStore(), API_TOKEN: TOKEN, PARSER_URL: 'https://parser.example', now: T0, fetchText: async () => '',
    fetchPdf: async (u) => { if (!pdfs[u]) throw new Error('404'); return pdfs[u]; },
    parserFetch: async (url, init) => { const { year, section, number, pdf } = JSON.parse(init.body); const text = `第${number}問 ${year}年度の記述式。` + '設問文。'.repeat(120);
      return new Response(JSON.stringify({ kind: 'descriptive', status: 'ready', year, section, number, questionSha256: pdf.sha256, gradingMode: 'none',
        text, pageNumbers: [15], layout: [{ kind: 'text', text }, { kind: 'text', text: '面積を求める。' }], pages: { 'p15.png': PNG }, diagrams: {} })); } };
  env.clock = () => (env.now += 1);
  const call = async (method, path, value) => { const r = await handle(new Request('https://engine.example' + path, { method,
    headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json', 'x-qlp-host-chat': 'd'.repeat(64) },
    body: value === undefined ? undefined : JSON.stringify(value) }), env); return { status: r.status, body: await r.json() }; };
  const s = (await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] })).body;
  await call('POST', '/v1/study/start', { qualificationName: 'land_surveyor', learnerId: s.learnerId });
  const saved = async () => (await env.STORE.get('ses/' + s.sessionId, 'json')).state;
  const edit = async (fn) => { const raw = await env.STORE.get('ses/' + s.sessionId, 'json'); fn(raw.state); await env.STORE.put('ses/' + s.sessionId, JSON.stringify(raw)); };
  if (plan) await edit((st) => { st.plan = { ...(st.plan ?? {}), ...plan }; });
  const pick = async (fid) => { const r = await call('POST', `/v1/sessions/${s.sessionId}/next`, { fieldName: F[fid] }); assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300)); return r.body; };
  return { env, pick, edit, saved };
}
const viewed = (env, year, number) => ({ year, number, section: '午後の部', viewedAt: env.clock() });

test('記述式の分野を選ぶと、その分野の問番号の記述式が開く', async (t) => {
  const { pick } = await setup(t);
  for (const [fid, section, number] of [['l5', '午後の部', 22], ['l4', '午後の部', 21], ['l2', '午前の部', 11]]) {
    const r = await pick(fid);
    assert.equal(r.status, 'descriptiveQuestion');
    assert.deepEqual([r.question.year, r.question.section, r.question.number], [2025, section, number]);
  }
});

test('この学習で見た年度は飛ばし、建物を見ても土地の年度は進まない', async (t) => {
  const { pick, edit, env } = await setup(t);
  await edit((st) => { st.descriptiveHistory = { a: viewed(env, 2025, 22) }; });
  assert.equal((await pick('l5')).question.year, 2024);
  assert.equal((await pick('l4')).question.year, 2025);
});

test('全年度を見終えたら最新年度へ戻る', async (t) => {
  const { pick, edit, env } = await setup(t);
  await edit((st) => { st.descriptiveHistory = Object.fromEntries(DESCRIPTIVE_YEARS.map((y) => [y, viewed(env, y, 22)])); });
  assert.equal((await pick('l5')).question.year, 2025);
});

test('択一だけの計画では記述式を開かず、理由を伝える', async (t) => {
  const { pick, saved } = await setup(t, { questionPreference: 'multiple_choice', questionPreferenceScope: 'all' });
  const r = await pick('l5');
  assert.equal(r.status, 'formatUnavailable'); assert.match(r.notice, /択一のみ/);
  assert.equal((await saved()).descriptiveCurrent ?? null, null);
});

test('補強の途中は、分野を選んでも記述式を開かない', async (t) => {
  const { pick, edit } = await setup(t);
  await edit((st) => { st.remediation = { required: true, fieldId: 'l3', attempts: 0 }; });
  assert.equal((await pick('l5')).status, 'remediation');
});

test('確認問題の途中は択一も記述式も開かず、学習状態を変えない。3問終えたら最新年度から開く（Dotの点検 2026-12-29）', async (t) => {
  const { pick, edit, saved } = await setup(t);
  for (const count of [0, 1, 2]) {
    await edit((st) => { st.itemMode = 'check'; st.set = { fieldId: 'l3', count: 0, target: null, years: [] }; st.confirmation = { fieldId: 'l3', count, correct: 0, challenge: null }; });
    const before = await saved();
    for (const fid of ['l1', 'l2', 'l4', 'l5']) {
      const r = await pick(fid);
      assert.equal(r.status, 'confirmation_pending', `${count}問目まで・${fid}`); assert.equal(r.position, count + 1);
    }
    assert.deepEqual(await saved(), before);
  }
  await edit((st) => { st.confirmation.count = 3; });
  const r = await pick('l5');
  assert.equal(r.status, 'descriptiveQuestion'); assert.equal(r.question.year, 2025);
});

test('解説の途中も、分野を選んで記述式へ飛ばせない（確認問題を始める前の控えがあるときも同じ）', async (t) => {
  const { pick, edit, saved } = await setup(t);
  for (const confirmation of [null, { fieldId: 'l3', count: 0, correct: 0, challenge: null }]) {
    await edit((st) => { st.itemMode = 'explain'; st.set = { fieldId: 'l3', count: 0, target: null, years: [] }; st.confirmation = confirmation; });
    const before = await saved();
    assert.equal((await pick('l5')).status, 'lesson_pending');
    assert.deepEqual(await saved(), before);
  }
});

test('学習画面：選んだ分野と問番号が合う記述式だけを表示し、確認問題の準備は記述式では呼ばない', () => {
  const html = widgetHtml();
  assert.match(html, /descNo && r\.status === 'descriptiveQuestion'/);
  assert.match(html, /Number\(r\.question\.number\) !== descNo/);
  assert.match(html, /typeof opts\.prepare === 'function' && !descNo/);
});
