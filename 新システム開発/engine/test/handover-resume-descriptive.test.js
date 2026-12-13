import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { CATALOG } from '../src/catalog.js';
import { MemoryStore } from '../src/store.js';
import { SRC, T0, pdf, fakeWeb, fakeParser, assetsB64 } from './helpers.js';
const S2 = (ad) => ({ ...SRC, adapter: ad });
const SRCQ = (f, ad) => ({ ...SRC, questionId: 'q063', fieldIds: f, answers: [3, 1, 4], figureOn: [], adapter: ad, qualificationId: SRC.qualificationId, year: SRC.year, section: SRC.section });
let now = T0;
function makeEnv(f, ad) { const w = fakeWeb({ [SRC.questionUrl]: pdf('q'), [SRC.answerUrl]: pdf('a') }); const p = fakeParser(w, { src: SRCQ(f, ad) }); return { STORE: new MemoryStore(), API_TOKEN: 't', fetchPdf: w.fetchPdf, clock: () => (now += 1000), QLP_WIDGET: true, PARSER_URL: 'https://parser.example', parserFetch: p.fetch }; }
async function call(e, c, m, path, b) { const r = await handle(new Request('https://engine.example' + path, { method: m, headers: { authorization: 'Bearer t', 'content-type': 'application/json', 'x-qlp-host-chat': c }, body: b ? JSON.stringify(b) : undefined }), e); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; } return { http: r.status, ...j }; }
const TOKEN = 't';
let nextId = 1;
async function rpc(env, method, params, opts) {
  const path = (opts && opts.path) || '/mcp';
  const token = (opts && opts.token !== undefined) ? opts.token : TOKEN;
  const res = await handle(new Request('https://engine.example' + path, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }) }), env);
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}
const callUi = async (env, name, args) => (await rpc(env, 'tools/call', { name, arguments: args }, { path: '/app' })).body.result;
test('descriptive plan survives handover; resume tap serves a question', async () => {
  const ad = SRC.adapter; CATALOG.land_surveyor.sources = [S2(ad)];
  const env = makeEnv(['s1', 's2', 's2'], ad);
  const A = 't-A-surveyor', B = 't-B-surveyor';
  const s = await call(env, A, 'POST', '/v1/sessions', { qualificationId: CATALOG.land_surveyor.qualificationId, sources: [S2(ad)] });
  const fields = Object.values(CATALOG.land_surveyor.fields);
  const plan = await callUi(env, 'saveStudyPlan', { sessionId: s.sessionId, orderedFields: fields, methodChoice: 'balanced', reviewPreset: 'ai', questionPreference: 'descriptive', startMode: 'descriptive', formatDistribution: [70, 30] });
  console.log('PLAN', JSON.stringify(plan.structuredContent));
  assert.equal(plan.structuredContent.startMode, 'descriptive');
  const h = await call(env, A, 'GET', '/v1/sessions/' + s.sessionId + '/handoff');
  const imp = await call(env, B, 'POST', '/v1/handoff/import', { handoff: h.handoff });
  assert.equal(imp.status, 'resumeReady'); assert.equal(imp.answeredCount, 0);
  assert.equal(imp.startMode, 'descriptive');
  console.log('IMP', imp.startMode, JSON.stringify(imp).slice(0, 300));
  const rstRes = await callUi(env, 'startStudy', { qualificationName: CATALOG.land_surveyor.qualificationId, learnerId: imp.learnerId || s.learnerId, sessionId: imp.sessionId });
  console.log('RST_RES', JSON.stringify(rstRes).slice(0, 500));
  const rst = rstRes?.structuredContent;
  console.log('RST', rst?.startMode, JSON.stringify(rst).slice(0, 300));
  const nq = await call(env, B, 'POST', '/v1/sessions/' + imp.sessionId + '/next', { sessionId: imp.sessionId, clearTopic: true });
  console.log('NQ', nq.status, JSON.stringify(nq).slice(0, 300));
  assert.equal(rst.startMode, 'descriptive');
});
