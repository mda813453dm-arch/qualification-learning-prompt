// Issue #5 最小再現シナリオ（本件）:
// 深い位置の問題画面で選択肢（ラジオ）を選ぶと再配置（qlp-placed-at-view）が起き、
// 位置合わせ余白が約2,900〜3,000px付いて #app 全高が約6,500pxになるのに、
// ホストへの通知高と外枠高が再配置前の値のまま固まり、
// 「解答する」ボタンが外枠の外に出てホストの最大スクロールでも届かない事象。
//
// Env: PLAYWRIGHT_MODULE_PATH (必須), BROWSER_NAME (chromium|webkit, 既定 chromium),
//      WIDGET_HTML_FILE (事前レンダリング済みHTML) または ENGINE_DIR (engineツリー),
//      WAIT_MS (既定 15000)
// 出力: 判定を含むJSONを標準出力へ。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { widgetHtml } from '../src/widget-current.js';

// Issue #5 最小再現ハーネス用・計装付きモックホスト。
// 先行調査（parallel-check/host-install.mjs）から、この再現フローで使う
// ツール応答だけに絞ったもの。製品コードは含まない。
// 計装（先行調査と同一）:
//  - window.callLog:   [{t, ev:'call'|'reply', id, name, args}]
//  - window.pending:   {id: {name, args, t}} 応答がまだ無い呼び出し
//  - window.notifyLog: [{t, h}] openai.notifyIntrinsicHeight スタブへの通知
//  - window.deliverLog:[{t, status}]
//  - window.protocolErrors: 想定外ツール等の記録
// モックの前提（先行調査と同一）:
//  - nextQuestion は最初の2回だけ TEMPORARY_UNAVAILABLE で失敗し、3回目で問題を返す
//    （widget-browser 系テストの「再試行」2回を再現するため）。
//  - submitAnswer は value='3' で正解、'分からない' で dontKnow の採点を返す。
function installHost({ html, first, question, nextQuestion }) {
  window.calls = []; window.followups = []; window.fullMessages = []; window.internal = []; window.protocolErrors = []; window.failNextCalls = 2;
  window.callLog = []; window.pending = {}; window.deliverLog = [];
  let ready = false;
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'width:100%;height:600px;border:0';
  window.deliver = params => {
    window.deliverLog.push({ t: Date.now(), status: (params && params.structuredContent && params.structuredContent.status) || (params && params._meta && params._meta.qlp && params._meta.qlp.status) || null });
    iframe.contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params }, '*');
  };
  window.addEventListener('message', event => {
    if (event.source !== iframe.contentWindow) return;
    const m = event.data; if (!m || m.jsonrpc !== '2.0') return;
    window.calls.push(m);
    const isCall = m.method === 'tools/call';
    if (isCall && m.id !== undefined) {
      window.callLog.push({ t: Date.now(), ev: 'call', id: m.id, name: m.params.name, args: m.params.arguments });
      window.pending[m.id] = { name: m.params.name, args: m.params.arguments, t: Date.now() };
    }
    const reply = data => {
      if (isCall && m.id !== undefined) {
        window.callLog.push({ t: Date.now(), ev: 'reply', id: m.id, name: m.params.name });
        delete window.pending[m.id];
      }
      iframe.contentWindow.postMessage({ jsonrpc: '2.0', id: m.id, result: data }, '*');
    };
    if (m.method === 'ui/initialize') {
      if (m.params.protocolVersion !== '2026-01-26') window.protocolErrors.push('invalid UI version');
      reply({ protocolVersion: '2026-01-26', hostCapabilities: {} });
    } else if (m.method === 'ui/notifications/initialized') {
      ready = true; window.deliver(first);
    } else if (m.method === 'tools/call') {
      if (!ready) window.protocolErrors.push('tool before initialized');
      const op = m.params.name;
      if (op === 'startSession') {
        const q = String(m.params.arguments.qualificationId || '');
        if (!q.includes('宅建')) reply({ isError: true, structuredContent: { error: 'QUALIFICATION_NOT_SUPPORTED' } });
        else reply({ structuredContent: { ...first._meta.qlp, sessionId: '31bab97d-246d-49d2-a394-bbbb7becdcad' } });
      }
      else if (op === 'chooseItem') reply({ structuredContent: { status: 'item',
        mode: m.params.arguments.mode, fieldName: m.params.arguments.fieldName,
        journey: { fieldIndex: 1, fieldTotal: 8 } } });
      else if (op === 'reportUiEvent' || op === 'saveProfile') reply({ structuredContent: { status: 'recorded' } });
      else if (op === 'saveStudyPlan') {
        window.savedPlanStartMode = m.params.arguments.startMode ||
          (/記述式から/.test(m.params.arguments.otherNote || '') ? 'descriptive' : 'standard');
        reply({ structuredContent: { status: 'planSaved', startMode: window.savedPlanStartMode } });
      }
      else if (op === 'startStudy') reply({ structuredContent: { status: 'study', learnerId: 'testlearner', studyId: 'test-study', display: '学習を開始しました', startMode: window.savedPlanStartMode || 'standard' } });
      else if (op === 'nextQuestion') {
        if (window.failNextCalls > 0) {
          window.failNextCalls--;
          reply({ structuredContent: { status: 'error', error: 'TEMPORARY_UNAVAILABLE' } });
        } else reply({ structuredContent: question });
      }
      else if (op === 'submitAnswer') {
        const payload = { structuredContent: { grade: m.params.arguments.value === 'スキップ'
          ? { skipped: true } : m.params.arguments.value === '分からない'
          ? { dontKnow: true, questionId: m.params.arguments.questionId, correctAnswer: 3, acceptedAnswers: [3], answerPdfUrl: 'https://qlp.test/answers.pdf' }
          : { correct: true, selected: '3', correctAnswer: '3' }, next: nextQuestion } };
        reply(payload);
      }
      else if (op === 'redisplayQuestion') reply({ structuredContent: nextQuestion });
      else if (op === 'explainSpec') reply({ structuredContent: {
        status: 'explanationContext', explanationRef: 'E-abcdefghABCDEFGH', sessionId: '0e709a6b-12aa-4939-a6f5-3a70e7e9aa30', question: question.question,
        grade: { questionId: question.question.questionId, correct: true, selected: '3', correctAnswer: '3' }
      } });
      else if (op === 'getStudySnapshot') {
        const args = m.params.arguments;
        if (args.publishedExplanationOnly === true) {
          const sid = args.sessionId;
          const knownIds = [first._meta.qlp.sessionId, '31bab97d-246d-49d2-a394-bbbb7becdcad'];
          reply({ structuredContent: knownIds.includes(sid)
            ? { status: 'noPublishedExplanation', sessionId: sid }
            : { status: 'error', error: 'SESSION_NOT_FOUND' } });
        } else reply({ structuredContent: nextQuestion });
      }
      else window.protocolErrors.push('unexpected tool ' + op);
    } else if (m.method === 'ui/update-model-context') {
      window.internal.push(m.params);
      reply({});
    } else if (m.method === 'ui/message') {
      window.followups.push(m.params.content[0].text);
      window.fullMessages.push(m.params.content);
      reply({});
    }
  });
  iframe.src='https://widget.test/widget';
  iframe.setAttribute('sandbox','allow-scripts allow-same-origin');
  document.body.appendChild(iframe);
  window.hostHeights=[];
  window.addEventListener('message', e => {
    if(e.source!==iframe.contentWindow || e.origin!=='https://widget.test') return;
    if(e.data?.fixtureHeight > 0) {
      window.hostHeights.push(e.data.fixtureHeight);
      iframe.style.height=e.data.fixtureHeight+'px';
    }
    if(e.data?.fixtureMetric) (window.fixtureMetrics ||= []).push(e.data.fixtureMetric);
  });
}

const SESSION_ID = '0e709a6b-12aa-4939-a6f5-3a70e7e9aa30';
const LEARNER_ID = 'testlearner';

// 合成ペイロード（すべて試験用の固定値。実ユーザー情報は含まない）。
function makePayloads() {
  const onboarding = { status: 'needPlan', learnerId: LEARNER_ID, sessionId: SESSION_ID,
    overview: { name: '測量士補', title: '測量士補', fields: ['測量に関する法規'] },
    onboarding: [
      { kind: 'exempt', prompt: '免除制度を利用しますか？', choices: ['免除を利用する', '免除を利用しない'] },
      { kind: 'status', prompt: '現在の学習状況を選んでください。', choices: ['未着手', '基礎学習中', '応用学習中', '過去問演習中'] },
    ] };
  const question = { status: 'question', sessionId: SESSION_ID, question: {
    questionId: 'test:2025:main:1', year: 2025, questionNumber: 1, fieldName: '測量に関する法規',
    stem: '試験用の問題文', choices: ['選択肢A', '選択肢B', '選択肢C', '選択肢D'],
    stemMode: 'official_image', choiceMode: 'official_image', figures: [{ url: 'https://qlp.test/figure.png' }],
  } };
  const nextQuestion = { status: 'question', sessionId: SESSION_ID, question: {
    ...question.question, questionId: 'test:2025:main:2', questionNumber: 2,
  } };
  const result = (body) => ({ _meta: { qlp: body }, structuredContent: { status: body.status } });
  return { onboarding, question, nextQuestion, result };
}

async function setupPage(browser, widgetHtmlStr, payloads) {
  const page = await browser.newPage({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://qlp.test/**', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>' }));
  await page.route('https://qlp.test/figure.png', route => route.fulfill({
    contentType: 'image/png', headers: { 'access-control-allow-origin': '*' },
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAAQ0lEQVR42u3PMQ0AAAgDIG1g/5Y20sQDGtA5VXWVJk2aNGnSpEmTJk2aNGnSpEmTJk2aNGnSpEmTJk2aNGnSpEmTJk1aZcsBDhYqnkMAAAAASUVORK5CYII=', 'base64'),
  }));
  const boot = "window.notifyLog=[];window.openai={toolOutput:{status:'needPlan'},displayMode:'inline',notifyIntrinsicHeight(h){h=Math.ceil(h);window.notifyLog.push({h});parent.postMessage({fixtureHeight:h},'https://qlp.test');}};";
  await page.route('https://widget.test/widget', route => route.fulfill({contentType:'text/html',
    body:widgetHtmlStr.replace('<script>', () => '<script>'+boot+'</'+'script><script>')}));
  await page.goto('https://qlp.test/');
  await page.evaluate(installHost, { html: widgetHtmlStr, first: payloads.result(payloads.onboarding), question: payloads.question, nextQuestion: payloads.nextQuestion });
  return { page, errors };
}


const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const BROWSER_NAME = process.env.BROWSER_NAME || 'chromium';
const WAIT_MS = Number(process.env.WAIT_MS || 15000);

let widgetHtmlStr, widgetSource;
if (process.env.WIDGET_HTML_FILE) {
  widgetHtmlStr = readFileSync(process.env.WIDGET_HTML_FILE, 'utf8');
  widgetSource = process.env.WIDGET_HTML_FILE;
} else if (process.env.ENGINE_DIR) {
  const { widgetHtml } = await import(process.env.ENGINE_DIR + '/src/widget-current.js');
  widgetHtmlStr = widgetHtml();
  widgetSource = process.env.ENGINE_DIR;
} else {
  widgetHtmlStr = widgetHtml();
  widgetSource = 'widget-current';
}

const payloads = makePayloads();
const browser = await (BROWSER_NAME === 'webkit' ? webkit : chromium).launch({ headless: true, ...(BROWSER_NAME === 'webkit' && process.env.LOCAL_WEBKIT ? { executablePath: process.env.LOCAL_WEBKIT } : {}) });
const out = { scenario: 'repro', browser: BROWSER_NAME, widgetSource, snaps: {}, ok: false };

async function snap(page, ui, label) {
  const outer = await page.evaluate(() => {
    const f = document.querySelector('iframe');
    const r = f.getBoundingClientRect();
    return { scrollY: window.scrollY, iframeTop: Math.round(r.top), iframeHeight: Math.round(r.height) };
  }).catch(() => null);
  const inner = await ui.locator('#app').evaluate(el => ({
    offsetHeight: el.offsetHeight, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
    padTop: Math.round(parseFloat(getComputedStyle(el).paddingTop) * 10) / 10,
    placedAtView: el.classList.contains('qlp-placed-at-view'),
  })).catch(e => ({ error: String(e).slice(0, 160) }));
  const notify = await ui.locator('#app').evaluate(el => el.ownerDocument.defaultView.notifyLog ? el.ownerDocument.defaultView.notifyLog.slice() : []).catch(() => []);
  out.snaps[label] = { at: Date.now(), outer, inner, notifyCount: notify.length, lastNotify: notify.at(-1) || null };
  return out.snaps[label];
}

try {
  const { page, errors } = await setupPage(browser, widgetHtmlStr, payloads);
  out.pageErrors = errors;
  const ui = page.frameLocator('iframe');

  // --- 操作列（READMEの番号と対応） ---
  // 1-2. オンボーディング: 免除を利用しない → 過去問演習中
  await ui.getByRole('button', { name: '2 免除を利用しない' }).waitFor({ timeout: WAIT_MS });
  await ui.getByRole('button', { name: '2 免除を利用しない' }).click();
  await ui.getByRole('button', { name: '4 過去問演習中' }).click();
  await ui.locator('#stageAck').waitFor({ timeout: WAIT_MS });
  // 3. 分野指定で始める
  await ui.getByRole('button', { name: /特定の分野・間違えた問題から始める/ }).click();
  await ui.getByRole('heading', { name: '学習する分野を選択' }).waitFor({ timeout: WAIT_MS });
  // 4. 自由入力に「測量に関する」と入れ、開始ボタンを合成クリックで押す
  await ui.locator('#studyScopeFreeField').fill('測量に関する');
  await page.waitForTimeout(380);
  await ui.locator('#studyScopeFreeStart').evaluate(b => b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })));
  // 5. 実践問題から開始
  await ui.getByRole('button', { name: /実践問題から/ }).waitFor({ timeout: WAIT_MS });
  await ui.getByRole('button', { name: /実践問題から/ }).click();
  // 6. nextQuestion の失敗2回に対して「再試行」を2回押し、問題画面へ
  await ui.locator('#nextHere:not([disabled])').waitFor({ timeout: WAIT_MS });
  await ui.getByRole('button', { name: '再試行' }).click();
  await ui.locator('#nextHere:not([disabled])').waitFor({ timeout: WAIT_MS });
  await ui.getByRole('button', { name: '再試行' }).click();
  await ui.locator('input[name=ans][value="3"]').waitFor({ timeout: WAIT_MS });
  out.steps = { questionReached: true };

  // 7. 長文フィラーを選択肢の前に挿入し、外枠が追いつくまで待つ（深い位置の条件づくり）
  await ui.locator('#app').evaluate(el => {
    const filler = document.createElement('div');
    filler.id = 'issue5-old-question-filler';
    filler.textContent = '長文問題の画面位置テスト '.repeat(180);
    el.insertBefore(filler, el.querySelector('.choices'));
  });
  await page.waitForFunction(() => window.hostHeights?.at(-1) >= 2500, null, {timeout:WAIT_MS});
  const radio=ui.locator('input[name=ans][value="3"]');
  await radio.scrollIntoViewIfNeeded();
  const radioState = el => ({ checked: el.checked, focus:el.ownerDocument.activeElement === el, pad:el.closest('#app').style.paddingTop });
  out.before = await radio.evaluate(radioState);
  out.before.y = await page.evaluate(() => scrollY);
  if(process.env.SELECT_MODE === 'keyboard') { await radio.focus(); await page.keyboard.press('Space'); }
  else await ui.locator('label.opt[data-n="3"] span').tap();
  await page.waitForTimeout(390);
  out.after = await radio.evaluate(radioState);
  out.after.y = await page.evaluate(() => scrollY);

  const tail=Number(process.env.HOST_TAIL || 0);
  if(tail) await page.evaluate(px=>{
    const el=document.createElement('section'); el.style.height=px+'px'; el.textContent='後続会話';
    document.querySelector('iframe').after(el);
  },tail);
  out.tail=tail;
  out.control=process.env.NEGATIVE_CONTROL || 'none';
  assert.equal(await ui.locator('#issue5-old-question-filler').count(),1);
  out.childOrigin = await ui.locator('#app').evaluate(el=>el.ownerDocument.location.origin);
  out.parentOrigin=await page.evaluate(()=>location.origin);
  assert.notEqual(out.parentOrigin,out.childOrigin);
  const readPointer = async selector => {
    const btn=ui.locator(selector);
    const r=await btn.evaluate(el=>{
      const b=el.getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2};
    });
    const geom=await page.evaluate(r=>{
      const frame=document.querySelector('iframe'), f0=frame.getBoundingClientRect();
      const before=Math.round(scrollY);
      window.scrollTo(0,Math.max(0,scrollY+f0.top+r.y-innerHeight/2));
      const f=frame.getBoundingClientRect();
      const x=f.left+r.x,y=f.top+r.y;
      return {x,y,before,after:Math.round(scrollY),hit:document.elementFromPoint(x,y)===frame&&r.y<f.height&&r.y>=0};
    },r);
    return geom;
  };
  const markerVisible = async sel => {
    const bounding = await ui.locator(sel).first().boundingBox();
    const frame = await page.locator('iframe').boundingBox();
    const view=await page.evaluate(()=>innerHeight);
    const top=bounding?.y, bottom=top+bounding?.height;
    return {top:Math.round(top), visible:!!bounding&&Math.min(bottom,view,frame.y+frame.height)>Math.max(top,0,frame.y)};
  };
  const measureParts = async (label) => {
    const inr = await ui.locator('#app').evaluate(el => {
      const style=getComputedStyle(el), r=el.getBoundingClientRect(), d=el.ownerDocument;
      const top=Number.parseFloat(style.paddingTop)||0;
      const cssBottom=Number.parseFloat(style.paddingBottom)||0;
      const latest=d.querySelector('.latest');
      const grade=[...d.querySelectorAll('.stem')].find(n=>n.textContent.includes('■採点'));
      return { app:r.height,pad:top,inlinePad:el.style.paddingTop,appTop:r.top,base:parseFloat(el.dataset.qlpBasePad)||12,overflow:style.overflowY,scrollTop:el.scrollTop,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,body:r.height-top,botPad:cssBottom,latest:latest?.getBoundingClientRect().top, gradeTop:grade?.getBoundingClientRect().top, gradeBottom:grade?.getBoundingClientRect().bottom,
        children:[...el.children].map(n=>({class:n.className, tag:n.tagName,height:Math.round(n.getBoundingClientRect().height)})) };
    });
    const outer=await page.evaluate(() => {
      const f=document.querySelector('iframe').getBoundingClientRect();
      return {frame:Math.round(f.height),frameTop:f.top,after:Math.round(document.documentElement.scrollHeight - (scrollY+f.bottom)), y:Math.round(scrollY), h:innerHeight};
    });
    (out.parts ||= {})[label]={inr,outer};
  };
  out.submitPointer=await readPointer('#decide');
  await measureParts('beforeAnswer');
  assert(out.submitPointer.hit,'submit outside frame');
  const t0=Date.now();
  await page.mouse.click(out.submitPointer.x,out.submitPointer.y);
  await ui.locator('#exp').waitFor({timeout:WAIT_MS});
  out.gradeLatency=Date.now()-t0;
  await measureParts('onGrade');
  await page.waitForTimeout(380);
  if(out.control==='retained') await ui.locator('#app').evaluate(el=>{
    const child=document.createElement('div'); child.id='issue5-old-question-filler';
    child.textContent='長文問題の画面位置テスト'; el.appendChild(child);
  });
  if(out.control==='padding') await ui.locator('#app').evaluate(el=>{
    el.style.paddingTop=(parseFloat(getComputedStyle(el).paddingTop)+100)+'px';
    el.ownerDocument.defaultView.openai.notifyIntrinsicHeight(el.scrollHeight+2);
  });
  if(out.control==='invisible') await ui.locator('.stem:has-text("■採点")').evaluate(el=>{
    el.style.transform='translateY(-10000px)';
  });
  if(out.control==='host-jump') await page.evaluate(()=>{ window.scrollBy(0,-180); });
  out.grade={latest:await markerVisible('.latest'), summary:await markerVisible('.stem:has-text("■採点")')};
  await measureParts('gradeStable');
  const gradeText = await ui.locator('.stem:has-text("■採点")').innerText();
  out.acceptance = {};
  out.acceptance.oldGone = (await ui.locator('#issue5-old-question-filler').count())===0
    && (await ui.locator('input[name=ans]').count())===0
    && !(await ui.locator('#app').innerText()).includes('長文問題の画面位置テスト');
  out.acceptance.gradeVisible=out.grade.latest.visible && out.grade.summary.visible && gradeText.includes('正解');
  const pre=out.parts.beforeAnswer, post=out.parts.gradeStable;
  // With more conversation below the widget, natural height changes cannot
  // clamp scrollY. This tests actual host position instead of a function signature.
  if(tail>0){
    out.acceptance.gradeScroll={ before:pre.outer.y, after:post.outer.y };
    assert(Math.abs(pre.outer.y-post.outer.y)<=2,'A4 host jumped on grading');
  }
  // 独立の幾何測定。採点直前の親画面で枠上端が隠れた量を使う。
  // DOM由来のマーカー位置は余白抜き。通常時16pxの見やすさ用間隔＋丸め2pxを許容。
  const minimum=Math.max(post.inr.base, Math.ceil(-pre.outer.frameTop-(post.inr.latest-post.inr.pad)));
  out.acceptance.padding={ actual:post.inr.pad, minimum, excess:post.inr.pad-minimum, allowance:18 };
  out.acceptance.noInnerScroll=post.inr.overflow==='visible'&&Math.abs(post.inr.scrollHeight-post.inr.clientHeight)<4&&post.inr.scrollTop===0;
  if(out.control==='invisible') assert(out.acceptance.gradeVisible,'A2 grade not visible');
  assert(out.acceptance.oldGone,'A1 old question retained');
  assert(out.acceptance.padding.excess<=18,'A3 excess padding');
  assert(out.acceptance.noInnerScroll,'unwanted internal scroll');
  assert(out.acceptance.gradeVisible,'A2 grade not visible');
  out.nextPointer=await readPointer('#next');
  assert(out.nextPointer.hit,'next outside frame');
  const t1=Date.now();
  if(process.env.NEXT_DOUBLE_TAP) await ui.locator('#next').evaluate(el=>{el.click();el.click();});
  else if(process.env.SELECT_MODE==='keyboard') { await ui.locator('#next').focus(); await page.keyboard.press('Enter'); }
  else await page.touchscreen.tap(out.nextPointer.x,out.nextPointer.y);
  await ui.getByRole('heading',{name:/問2/}).waitFor({timeout:WAIT_MS});
  out.nextLatency=Date.now()-t1;
  await page.waitForTimeout(380);
  out.next={latest:await markerVisible('.latest'), heading:await markerVisible('h2'),focus:await ui.locator('.latest').evaluate(el=>el.ownerDocument.activeElement===el)};
  if(tail>0){
    out.acceptance.nextScroll={ before:out.nextPointer.after, after:await page.evaluate(()=>Math.round(scrollY)) };
    assert(Math.abs(out.acceptance.nextScroll.before-out.acceptance.nextScroll.after)<=2,'A4 host jumped on next question');
  }
  if (out.parts?.gradeStable && out.parts?.beforeAnswer) {
    const q=out.parts.beforeAnswer, g=out.parts.gradeStable;
    const minimumPad=Math.ceil(Math.max(0, g.inr.pad-(g.outer.frameTop+g.inr.latest)));
    out.bounds={minimumPad, minFrame:Math.ceil(g.inr.body+minimumPad+2), currentFrame:g.outer.frame, beforeFrame:q.outer.frame, padIncrease:g.inr.pad-q.inr.pad};
  }
  out.callSequence=await page.evaluate(()=>window.callLog.filter(x=>x.ev==='call').map(c=>[c.name,c.args?.questionId]));
  out.protocolErrors=await page.evaluate(()=>window.protocolErrors);
  out.sampleTrace=await page.evaluate(()=>window.fixtureMetrics);
  assert(out.after.checked&&out.after.focus&&Math.abs(out.before.y-out.after.y)<=2&&out.before.pad===out.after.pad);
  assert.deepEqual(out.callSequence.filter(x=>x[0]==='submitAnswer'),[['submitAnswer','test:2025:main:1']]);
  assert.equal(out.callSequence.filter(x=>x[0]==='nextQuestion').length,3,'prefetched question should not be requested again');
  assert.deepEqual(out.protocolErrors,[]);
  assert.deepEqual(errors,[]);
  if(!process.env.FUNCTION_ONLY) assert(out.grade.latest.visible&&out.grade.summary.visible&&out.next.latest.visible&&out.next.heading.visible&&out.next.focus,'expected results should be in viewport');
  out.ok=true;
} catch(e) {
  process.exitCode=1; out.error=String(e.message??e).slice(0,500);
} finally {
  console.log(JSON.stringify(out,null,1)); await browser.close();
}
