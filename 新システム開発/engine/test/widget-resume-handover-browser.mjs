// Browser repro: handover resume button (Issue #5 case R).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { widgetHtml } from '../src/widget.js';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const sessionId = 'resume-handover-test-session';
const START_MODE = process.env.RESUME_STARTMODE || 'descriptive';
const snapshot = {
  status: 'resumeReady', sessionId, learnerId: 'resume-learner-1',
  qualificationId: 'surveyor', qualificationName: '土地家屋調査士',
  answeredCount: 0, wrongCount: 0,
  fields: ['午後の部（土地・建物の記述）'],
  startMode: START_MODE,
  pendingQuestion: '2025年度 午後 問21（記述式）', restored: 0,
};
const nextQ = {
  status: 'question', sessionId,
  question: { questionId: 'q021:2025:午後:記述', year: 2025, questionNumber: 21,
    fieldName: '午後の部（土地・建物の記述）', stem: '検証用記述式 問21', choices: [] },
};
for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://qlp.test/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>' }));
    await page.goto('https://qlp.test/');
    await page.evaluate(([html, snapshot, nextQ, sessionId, startMode]) => {
      window.outgoing = [];
      window.mount = (id, initial) => {
        const frame = document.createElement('iframe');
        frame.id = id;
        frame.style.cssText = 'width:100%;height:660px;border:0;';
        const boot = { toolInput: { sessionId }, toolOutput: initial, displayMode: 'inline' };
        const injection = '<script>window.openai=' + JSON.stringify(boot) + ';</script><script>';
        window.addEventListener('message', e => {
          if (e.source !== frame.contentWindow || !e.data || e.data.jsonrpc !== '2.0') return;
          const m = e.data;
          window.outgoing.push({ from: id, method: m.method, name: m.params?.name, args: m.params?.arguments });
          const reply = j => frame.contentWindow.postMessage({ jsonrpc: '2.0', id: m.id, result: j }, '*');
          if (m.method !== 'tools/call') { if (m.id !== undefined) reply({}); return; }
          if (m.params.name === 'startStudy') reply({ structuredContent: { studyId: 'study-resume-1', sessionId, startMode, resumed: true } });
          else if (m.params.name === 'nextQuestion') reply({ structuredContent: nextQ });
          else if (m.params.name === 'getStudySnapshot') reply({ structuredContent: snapshot });
          else reply({ structuredContent: { status: 'recorded' } });
        });
        frame.srcdoc = html.replace('<script>', injection);
        document.body.appendChild(frame);
        return frame;
      };
      window.mount('resume', snapshot);
    }, [widgetHtml(), snapshot, nextQ, sessionId, START_MODE]);
    const frame = page.frameLocator('#resume');
    await frame.getByRole('button', { name: '学習を再開する', exact: true }).waitFor({ timeout: 10000 });
    const before = await page.evaluate(() => window.outgoing.length);
    await frame.getByRole('button', { name: '学習を再開する', exact: true }).click();
    await page.waitForTimeout(3000);
    const outgoing = await page.evaluate(() => window.outgoing);
    const calls = outgoing.slice(before);
    console.log(name + ' all outgoing: ' + JSON.stringify(outgoing));
    console.log(name + ' resume calls: ' + JSON.stringify(calls));
    console.log(name + ' errors: ' + JSON.stringify(errors));
    const bodyText = await frame.locator('body').innerText();
    console.log(name + ' screen: ' + JSON.stringify(bodyText.slice(0, 500)));
    const start = calls.find(c => c.name === 'startStudy');
    assert.ok(start, 'resume button calls startStudy');
    assert.equal(start.args?.sessionId, sessionId, 'startStudy uses the imported session');
    assert.equal(start.args?.learnerId, snapshot.learnerId, 'startStudy uses the snapshot learner');
    assert.equal(start.args?.qualificationName, snapshot.qualificationName, 'startStudy uses the snapshot qualification');
    assert.equal('questionPreference' in (start.args || {}), false, 'resume startStudy sends no questionPreference');
    assert.equal('startMode' in (start.args || {}), false, 'resume startStudy sends no startMode');
    const firstTool = calls.find(c => c.method === 'tools/call');
    assert.equal(firstTool?.name, 'startStudy', 'startStudy is the first tool call after the resume tap');
    assert.equal(bodyText.includes('分野名・論点を直接入力'), false, 'resume must not land on the field-selection screen');
    assert.deepEqual(errors, []);
    console.log(name + ': PASS resume button request recorded (startMode=' + START_MODE + ')');
  } finally {
    await browser.close();
  }
}
