import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { CATALOG } from '../src/catalog.js';
import { MemoryStore } from '../src/store.js';
import { SRC, T0, pdf, fakeWeb, fakeParser, assetsB64 } from './helpers.js';
const S2 = (ad) => ({ ...SRC, adapter: ad });
const SRCQ = (f, ad) => ({ ...SRC, questionId: 'q063', fieldIds: f, answers: [3, 1, 4], figureOn: [], adapter: ad, qualificationId: SRC.qualificationId, year: SRC.year, section: SRC.section });
function makeEnv(f, ad) { const w = fakeWeb({ [SRC.questionUrl]: pdf('q'), [SRC.answerUrl]: pdf('a') }); const p = fakeParser(w, { src: SRCQ(f, ad) }); return { STORE: new MemoryStore(), API_TOKEN: 't', fetchPdf: w.fetchPdf, clock: () => T0, QLP_WIDGET: true, PARSER_URL: 'https://parser.example',
parserFetch: async (u, init) => { const b = JSON.parse(init.body); const by = (x) => Uint8Array.from(atob(x.base64), (c) => c.charCodeAt(0)); const r = await p({ question: { bytes: by(b.question) }, answer: { bytes: by(b.answer) } }); return new Response(JSON.stringify({ result: r.result, assets: assetsB64(r.assets) })); } }; }
async function call(e, c, m, path, b) { const r = await handle(new Request('https://engine.example' + path, { method: m, headers: { authorization: 'Bearer t', 'content-type': 'application/json', 'x-qlp-host-chat': c }, body: b ? JSON.stringify(b) : undefined }), e); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; } return { http: r.status, ...j }; }
test('0-answer handover resume serves a question (widget path)', async () => {
  const ad = SRC.adapter; CATALOG.surveyor.sources = [S2(ad)];
  const env = makeEnv(['s1', 's2', 's2'], ad);
  const A = 't-A-surveyor', B = 't-B-surveyor';
  const s = await call(env, A, 'POST', '/v1/sessions', { qualificationId: 'surveyor', sources: [S2(ad)] });
  const st = await call(env, A, 'POST', '/v1/study/start', { qualificationName: 'surveyor', learnerId: s.learnerId, sessionId: s.sessionId });
  assert.ok(st.http === 200 || st.http === 201, 'startStudy ' + st.http);
  const q1 = await call(env, A, 'POST', '/v1/sessions/' + s.sessionId + '/next', { sessionId: s.sessionId });
  assert.equal(q1.status, 'question');
  const h = await call(env, A, 'GET', '/v1/sessions/' + s.sessionId + '/handoff');
  const imp = await call(env, B, 'POST', '/v1/handoff/import', { handoff: h.handoff });
  assert.equal(imp.status, 'resumeReady'); assert.equal(imp.answeredCount, 0);
  const rs = await call(env, B, 'POST', '/v1/study/start', { qualificationName: imp.qualificationName, learnerId: imp.learnerId, sessionId: imp.sessionId });
  assert.ok(rs.http === 200 || rs.http === 201, 'resume startStudy ' + rs.http);
  const nq = await call(env, B, 'POST', '/v1/sessions/' + imp.sessionId + '/next', { sessionId: imp.sessionId, clearTopic: true });
  assert.equal(nq.status, 'question');
});
