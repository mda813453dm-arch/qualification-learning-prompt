// 2026-12-17 実機（検証版00032・引継ぎID byjfsq7qut）の2件をサーバとして再現する。（記名：Duet）
// A：画面に出ていない記述式（2025問22・2024問22・2023問21）が引継ぎの「閲覧」に載る。
// B：免除ありを選んだのに、引継ぎの「免除」「学習の段階」が未確認、「学習済みの領域」が記録なし。
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, overviewFor } from '../src/app.js';
import { MemoryStore } from '../src/store.js';
import { widgetHtml } from '../src/widget-current.js';

const FIELDS = overviewFor('land_surveyor').fields; // [l1..l6]
const T0 = Date.parse('2026-12-17T05:05:00Z');     // 14:05 JST
function makeEnv() {
  let now = T0;
  const env = { STORE: new MemoryStore(), API_TOKEN: 't', clock: () => now };
  env.advance = (ms) => { now += ms; return now; };
  env.now = () => now;
  return env;
}
async function call(env, chat, m, path, b) {
  const r = await handle(new Request('https://engine.example' + path, { method: m,
    headers: { authorization: 'Bearer t', 'content-type': 'application/json', 'x-qlp-host-chat': chat },
    body: b ? JSON.stringify(b) : undefined }), env);
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  return { http: r.status, ...j };
}
const qid = (y, n) => `land_surveyor:${y}:午後の部:${n}`;
// openDescriptive が保存する閲覧記録と同じ形（本番は公式PDFの解析が要るため、記録の書き込みだけを再現する）。
async function recordOpen(env, sid, year, number, at) {
  const raw = JSON.parse(await env.STORE.get('ses/' + sid));
  const st = raw.state;
  st.descriptiveHistory = { ...(st.descriptiveHistory ?? {}),
    [qid(year, number)]: { year, section: '午後の部', number, viewedAt: at, viewed: true, gradingMode: 'none' } };
  st.descriptiveCurrent = { questionId: qid(year, number), year, section: '午後の部', number, shownAt: at, revealedAt: null };
  await env.STORE.put('ses/' + sid, JSON.stringify({ ...raw, savedAt: at, lastInteractionAt: at, state: st }));
}
async function setupExemptLandFirst(env, chat) {
  const s = await call(env, chat, 'POST', '/v1/sessions', { qualificationId: '土地家屋調査士', sources: [] });
  assert.equal(s.http, 201);
  // 画面の saveProfile と同じ：sessionId 欄に引継ぎIDを渡す
  const p = await call(env, chat, 'POST', '/v1/sessions/' + s.learnerId + '/profile', { exemption: 'confirmed', stage: '基礎学習中' });
  assert.equal(p.exemption, 'confirmed');
  const plan = await call(env, chat, 'POST', '/v1/sessions/' + s.sessionId + '/plan',
    { orderedFields: [FIELDS[3], FIELDS[4], FIELDS[2], FIELDS[5]], methodChoice: 'balanced', reviewPreset: 'ai', startMode: 'descriptive' });
  assert.equal(plan.status, 'planSaved');
  return s;
}
function handoffOf(end) {
  const text = String(end.display ?? '');
  const block = text.slice(text.indexOf('【学習引き継ぎデータ】'));
  return block;
}

test('B：免除あり・学習段階を選んだ記述式だけの学習でも、引継ぎに免除・段階・閲覧した領域が載る', async () => {
  const env = makeEnv();
  const s = await setupExemptLandFirst(env, 'chat-B');
  const st = await call(env, 'chat-B', 'POST', '/v1/study/start', { qualificationName: '土地家屋調査士', learnerId: s.learnerId, sessionId: s.sessionId });
  assert.equal(st.http, 201);
  await recordOpen(env, s.sessionId, 2025, 21, env.advance(60e3));
  env.advance(60e3);
  // 画面の終了ボタンと同じ：studyId 欄に引継ぎIDを渡す
  const end = await call(env, 'chat-B', 'POST', '/v1/study/' + s.learnerId + '/end', { sessionId: s.sessionId });
  assert.equal(end.http, 200);
  const h = handoffOf(end);
  assert.match(h, /・免除：あり（午前の部（測量・択一）・午前の部（測量・記述）を免除）/, h);
  assert.match(h, /・学習の段階：2：基礎学習中/, h);
  assert.match(h, /■4\. 学習済みの領域\n・午後の部（土地の記述）（記述式を閲覧・採点なし）/, h);
  assert.doesNotMatch(h, /・免除：未確認/);
});

test('A（原因の再現）：同じ学習の中で前の試行に開いた記述式が、今回の引継ぎに混ざる（実機と同じ並び）', async () => {
  const env = makeEnv();
  const s = await setupExemptLandFirst(env, 'chat-A');
  const st1 = await call(env, 'chat-A', 'POST', '/v1/study/start', { qualificationName: '土地家屋調査士', learnerId: s.learnerId, sessionId: s.sessionId });
  // 前の試行：計画開始で2025問21 →「次の記述式」を3回（8394e6fの並び：2025-22, 2024-21, 2024-22）
  await recordOpen(env, s.sessionId, 2025, 21, env.advance(60e3));
  await recordOpen(env, s.sessionId, 2025, 22, env.advance(60e3));
  await recordOpen(env, s.sessionId, 2024, 21, env.advance(60e3));
  await recordOpen(env, s.sessionId, 2024, 22, env.advance(60e3));
  env.advance(20 * 60e3);
  // 終了せずに「この学習計画で始める」をやり直すと、同じ学習が再開される（開始時刻は前回のまま）
  const st2 = await call(env, 'chat-A', 'POST', '/v1/study/start', { qualificationName: '土地家屋調査士', learnerId: s.learnerId, sessionId: s.sessionId });
  assert.equal(st2.studyId, st1.studyId);
  assert.equal(st2.replayed, true);
  // 今回：計画開始で2025問21を開き直し（閲覧時刻が上書き）、「次の記述式」1回
  await recordOpen(env, s.sessionId, 2025, 21, env.advance(60e3));
  await recordOpen(env, s.sessionId, 2023, 21, env.advance(60e3));
  const end = await call(env, 'chat-A', 'POST', '/v1/study/' + s.learnerId + '/end', { sessionId: s.sessionId });
  const lines = handoffOf(end).split('\n').filter((l) => l.includes('：記述式を閲覧'));
  // 本人の引継ぎデータと同じ順：2025問22 / 2024問21 / 2024問22 / 2025問21 / 2023問21
  assert.deepEqual(lines.map((l) => (l.match(/(20\d\d)/) || [])[1] + '-' + (l.match(/問(\d+)/) || [])[1]),
    ['2025-22', '2024-21', '2024-22', '2025-21', '2023-21']);
});

// ---- 画面側：「次の記述式」が学習者の全履歴を見て年度を飛ばす ----
const widgetSrc = widgetHtml();
function slice(name) {
  let start = widgetSrc.indexOf('async function ' + name + '(');
  if (start === -1) start = widgetSrc.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name);
  const ends = ['\nfunction ', '\n  function ', '\nasync function ', '\n  async function '].map((t) => widgetSrc.indexOf(t, start + 1)).filter((n) => n !== -1);
  return widgetSrc.slice(start, Math.min(...ends));
}
test('A（画面）：前の試行の閲覧記録が渡ると、2025問21からの「次の記述式」1回で2023問21へ飛ぶ', async () => {
  const names = ['descriptiveScopeNumber', 'descriptiveMorningExempt', 'descriptiveOrderedNumbers', 'descriptiveSupportedYears', 'descriptiveShownKey', 'descriptiveHistoryKeys', 'descriptiveNextTarget', 'descriptiveResetShownHistory', 'descriptiveSeedShownHistory', 'descriptiveMarkShown', 'goDescriptiveNext'];
  // 読み込み表示の差分（descriptive-next-and-loading.diff）を当てた版にも対応する。
  if (widgetSrc.includes('function descriptiveNavSetBusy(')) names.splice(names.length - 1, 0, 'descriptiveNavSetBusy');
  const h = new Function(names.map(slice).join('\n') + '\nreturn {' + names.join(',') + '};')();
  const opened = [];
  const keep = {};
  const set = (k, v) => { keep[k] = globalThis[k]; globalThis[k] = v; };
  set('state', { sessionId: 'S' });
  set('onboardProfile', { exemption: 'confirmed' });
  set('onboardOv', { exemptionExcludeFields: [FIELDS[0], FIELDS[1]] });
  set('draftPlan', () => ({ orderedFields: [FIELDS[3], FIELDS[4], FIELDS[2], FIELDS[5]] }));
  set('requireCurrentDescriptive', async () => true);
  set('render', () => {});
  set('app', { insertAdjacentHTML() {} });
  set('document', { getElementById: () => null, querySelectorAll: () => [] });
  set('callTool', async (name, args) => { opened.push(args.year + '-' + args.number); return { status: 'descriptiveQuestion', year: args.year, number: args.number }; });
  try {
    const prior = { [qid(2025, 21)]: { year: 2025, number: 21 }, [qid(2025, 22)]: { year: 2025, number: 22 },
      [qid(2024, 21)]: { year: 2024, number: 21 }, [qid(2024, 22)]: { year: 2024, number: 22 } };
    await h.goDescriptiveNext({ year: 2025, number: 21, descriptiveHistory: prior });
    assert.deepEqual(opened, ['2023-21'], '前の試行の4件を飛ばして2023問21を開く（今回の画面では2025問21しか見ていない）');
  } finally { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; } }
});

test('A（直し方）：サーバは「次の記述式」の判断用に、進行中の学習で開いた記録だけを返す', async () => {
  const env = makeEnv();
  const s = await setupExemptLandFirst(env, 'chat-C');
  // 前回の学習（終了済み）で開いた記録
  await call(env, 'chat-C', 'POST', '/v1/study/start', { qualificationName: '土地家屋調査士', learnerId: s.learnerId, sessionId: s.sessionId });
  await recordOpen(env, s.sessionId, 2025, 22, env.advance(60e3));
  await recordOpen(env, s.sessionId, 2024, 21, env.advance(60e3));
  await call(env, 'chat-C', 'POST', '/v1/study/' + s.learnerId + '/end', { sessionId: s.sessionId });
  env.advance(10 * 60e3);
  // 新しい学習：2025問21を開いている
  const again = await call(env, 'chat-C', 'POST', '/v1/study/start', { qualificationName: '土地家屋調査士', learnerId: s.learnerId, sessionId: s.sessionId });
  assert.equal(again.http, 201, JSON.stringify(again));
  await recordOpen(env, s.sessionId, 2025, 21, env.advance(60e3));
  const r = await call(env, 'chat-C', 'GET', '/v1/sessions/' + s.sessionId + '/restore');
  assert.equal(r.status, 'descriptiveQuestion', JSON.stringify(r).slice(0, 300));
  const keys = Object.keys(r.question?.descriptiveHistory ?? r.descriptiveHistory ?? {});
  assert.deepEqual(keys, [qid(2025, 21)], '前回の学習の2025問22・2024問21は渡さない');
});
