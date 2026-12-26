/**
 * Claude（MCP Apps 標準のホスト）用の学習画面。記名：Duet（2026-12-26）
 *
 * ChatGPT用の画面（widget-current.js）に、ホストの違いだけを上から重ねる。出題・採点・進行の部分は共通のまま。
 * ChatGPT用のHTMLはこのファイルの影響を受けない。
 *
 * 違い（公式：claude.com/docs/connectors/building/mcp-apps/ の display-modes・design-guidelines・send-messages）
 *  - 画面からの呼び出しは、画面専用の道具 uiCall 1つにまとめる（_meta が届かないホストでも、中身が structuredContent で届く）
 *  - ui/message は、利用者が許可するか、入力欄から自分で送る形。断られても画面には分からないので、頼み直すボタンを出しておく
 *  - スマホでは枠の高さに上限があり、超えた分は切れる。全画面の操作と、安全な余白を付ける
 *  - ファイルの受け渡し（window.openai.uploadFile）は無い。押しても進まないボタンを出さない
 */
import { createHash } from 'node:crypto';
import { widgetHtml, WIDGET_MIME } from './widget-current.js';

export { WIDGET_MIME };
export const UI_CALL_TOOL = 'uiCall';

function replaceOnce(html, from, to, count = 1) {
  const n = html.split(from).length - 1;
  if (n !== count) throw new Error(`CLAUDE_WIDGET_ANCHOR(${n}): ${from.trim().slice(0, 80)}`);
  return html.split(from).join(to);
}

const PDF_NOTICE = 'この版では、PDFの追加にまだ対応していません。登録済みの年度の問題で学習できます。PDFが要る資格・年度は、ChatGPT版で使えます。';

const HOST_STYLE = `<style id="qlp-claude-host">
:root{--qlp-sat:0px;--qlp-sar:0px;--qlp-sab:0px;--qlp-sal:0px}
body{padding-left:var(--qlp-sal);padding-right:var(--qlp-sar)}
#app.study-viewport:not(.is-old){padding-bottom:calc(16px + var(--qlp-sab))}
html.study-fullscreen #app.study-viewport:not(.is-old){padding-top:calc(12px + var(--qlp-sat));padding-bottom:calc(96px + var(--qlp-sab))}
#qlpHostBar{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 14px 0;font-size:13px;color:var(--sub);line-height:1.5}
#qlpHostBar[hidden]{display:none}
#qlpHostBar button{flex:none;font:inherit;font-weight:700;min-height:44px;padding:8px 14px;border:1px solid var(--acc);border-radius:10px;background:var(--accbg);color:var(--acc);cursor:pointer}
.choices button,.choices .opt,.row button{min-height:44px}
#qlpAskBar{display:flex;gap:10px;align-items:center;justify-content:space-between;margin:0 14px calc(14px + var(--qlp-sab));padding:12px;border:2px solid var(--acc);border-radius:12px;background:var(--accbg);color:var(--acc);font-size:14px;line-height:1.6}
#qlpAskBar[hidden]{display:none}
#qlpAskBar button{flex:none;font:inherit;font-weight:700;min-height:44px;padding:8px 14px;border:1px solid var(--acc);border-radius:10px;background:transparent;color:var(--acc);cursor:pointer}
#qlpAskBar button:disabled{opacity:.45}
html.study-fullscreen.qlp-asking #app.study-viewport:not(.is-old){padding-bottom:12px}
html.study-fullscreen.qlp-asking #qlpAskBar{margin-bottom:calc(96px + var(--qlp-sab))}
#licensedInstructions,label:has(>#licensedAck),#licensedFileStatus,#licensedProgress{display:none!important}
</style>`;

const HOST_SCRIPT = String.raw`
  // ---- Claude（MCP Apps 標準のホスト）とのやり取り ----
  var qlpHostContext = {}, qlpHostBar = null;
  function qlpHostOut(method, params){
    // 画面からの呼び出しは uiCall 1つにまとめる
    if (method === 'tools/call') return { name: 'uiCall', arguments: { name: params.name, arguments: params.arguments || {} } };
    if (method === 'ui/message') return { role: params.role, content: params.content };
    return params;
  }

  // ---- AIへの依頼（ui/message） ----
  // Claude では、利用者が許可するか入力欄から送るまで、AIは読まない。断られたかどうかは画面には分からない
  // （成功の返事は「読まれた」証拠にならない。公式：send-messages）。そこで、依頼を送ったら結果を待つ側の
  // 処理はそのまま続け、頼み直すボタンを、結果が届くまでいつも出しておく。自動では送り直さない。
  var QLP_ASK_WAIT_MS = 300000, qlpAskState = null, qlpAskBar = null, qlpConfirmRefs = {};
  function qlpAskDeadline(base){ return Math.max(Number(base) || 0, qlpAskState ? qlpAskState.at + (window.__qlpTestExplanationWaitMs || QLP_ASK_WAIT_MS) : 0); }
  // 利用者が読んで同意する文なので短くし、AIが登録先を取り違えないように番号を必ず付ける
  function qlpAskText(text){
    text = String(text || '');
    var sid = state.sessionId ? '（学習番号：' + state.sessionId + '）' : '';
    var fix = /に限り、分野「([^」]*)」のAI作成確認問題/.exec(text);
    if (fix) return '「' + fix[1] + '」の補強の確認問題を1問作成して、学習画面に登録してください。' + sid;
    if (/^getDescriptiveContextのprovidedReference/.test(text)) return 'いま開いている記述式のAI参考解答・解説を、参照先の解答案と照合し直して、学習画面に登録してください。' + sid;
    var desc = /^(.*?問\d+)の(?:建物の)?AI参考解答・解説をお願いします/.exec(text);
    if (desc) return desc[1] + 'のAI参考解答・解説を作成して、学習画面に登録してください。' + sid;
    var check = /^(.*の確認問題・第\d+問)/.exec(text);
    if (check) {
      var ref = (/照会番号：(C-[A-Za-z0-9_-]{16})/.exec(text) || [])[1] || qlpConfirmRefs[state.sessionId];
      return check[1] + 'を作成して、学習画面に登録してください。' + (ref ? '（照会番号：' + ref + '）' : sid);
    }
    return /(?:照会|照合|学習)番号：/.test(text) ? text : text + sid;
  }
  function qlpAsk(params){
    qlpAskState = { text: qlpAskText(params && params.content && params.content[0] && params.content[0].text), at: 0, resting: true, refused: false };
    qlpSendAsk();
    return Promise.resolve({});
  }
  function qlpSendAsk(){
    var a = qlpAskState;
    if (!a) return;
    var turn = a.turn = (a.turn || 0) + 1;
    a.at = Date.now(); a.resting = true; a.refused = false;
    qlpDrawAsk();
    // 続けて送ると受け付けられないことがあるので、少し間を空けてから押せるようにする
    setTimeout(function(){ if (qlpAskState === a && a.turn === turn) { a.resting = false; qlpDrawAsk(); } }, window.__qlpTestAskRestMs || 10000);
    rpc('ui/message', { raw: true, role: 'user', content: [{ type: 'text', text: a.text }] }).then(function(r){
      if (r && r.isError && qlpAskState === a && a.turn === turn) { a.refused = true; qlpDrawAsk(); }
    }).catch(function(){ /* 時間切れは、送れなかった証拠にならない */ });
  }
  function qlpDrawAsk(){
    var a = locked ? null : qlpAskState;
    if (!qlpAskBar) {
      if (!a || !app || !app.parentNode || typeof document.createElement !== 'function') return;
      qlpAskBar = document.createElement('div');
      qlpAskBar.id = 'qlpAskBar';
      qlpAskBar.innerHTML = '<span role="status"></span><button type="button" id="qlpAskAgain">AIにもう一度頼む</button>';
      app.parentNode.insertBefore(qlpAskBar, app.nextSibling);
      qlpAskBar.querySelector('button').addEventListener('click', function(){ if (qlpAskState && !qlpAskState.resting && !locked) qlpSendAsk(); });
    }
    qlpAskBar.hidden = !a;
    document.documentElement.classList.toggle('qlp-asking', !!a);
    if (a) {
      qlpAskBar.querySelector('span').textContent = a.refused
        ? 'AIがまだ受け取っていません。入力欄に依頼の文が入っていれば送信し、無ければ少し待ってから、もう一度頼んでください。'
        : 'AIに頼みました。確認が出たら許可を、入力欄に依頼の文が入っていたら送信を押してください。できあがると、この画面に出ます。';
      qlpAskBar.querySelector('button').disabled = a.resting;
    }
    fit();
  }
  function qlpAskDone(){ if (qlpAskState) { qlpAskState = null; qlpDrawAsk(); } }
  // 待っている間に画面が自分で読み直すだけの道具。これ以外を呼んだら、利用者は次へ進んでいる
  var QLP_PASSIVE = ['getStudySnapshot', 'getDescriptiveActions', 'reportUiEvent', 'explainSpec', 'verifyCurrentDescriptive', 'getOfficialLibrary'];
  function qlpNoteView(data){ if (data && data.confirmationRef && data.sessionId) qlpConfirmRefs[data.sessionId] = data.confirmationRef; }
  function qlpSeen(name, args, data){
    qlpNoteView(data);
    if (QLP_PASSIVE.indexOf(name) < 0 && !(name === 'nextQuestion' && /^shown:/.test(String(args && args.question || '')))) qlpAskDone();
    return data;
  }
  var QLP_WAITING = ['lesson_pending', 'confirmation_pending', 'remediation', 'descriptiveReveal', 'restoredGrade'];
  function qlpBeforeRender(data){ qlpNoteView(data); if (data && QLP_WAITING.indexOf(data.status) < 0) qlpAskDone(); }
  // 解説か確認問題を、登録先の番号を取ってから頼む
  async function qlpStartItem(field, mode, button){
    if (!field) { ask(mode === 'explain' ? '今の分野の基礎解説を作成して、学習画面に登録してください。' : '今の分野の確認問題・第1問を作成して、学習画面に登録してください。'); return; }
    if (button) button.disabled = true;
    try {
      var chosen = await callTool('chooseItem', { sessionId: state.sessionId, fieldName: field, mode: mode });
      if (!chosen || chosen.error || chosen.status !== 'item') throw new Error('ITEM_NOT_RECORDED');
      if (mode === 'explain') render({ status: 'lesson_pending', sessionId: state.sessionId, fieldName: field, lessonRef: chosen.lessonRef, journey: chosen.journey, notice: preparedLessons[field] ? '基礎解説を表示しました。AIの追加解説は任意です。' : 'AIの基礎解説を準備しています。' });
      else render({ status: 'confirmation_pending', sessionId: state.sessionId, fieldName: field, position: 1, total: 3, journey: chosen.journey, confirmationRef: chosen.confirmationRef });
      if (!preparedLessons[field]) ask(mode === 'explain' ? lessonRequestMessage(field, chosen.lessonRef) : field + 'の確認問題・第1問を作成');
    } catch(e) {
      if (button && button.isConnected) button.disabled = false;
      app.insertAdjacentHTML('beforeend', '<div class="notice" role="alert">切り替えられませんでした。学習の記録は変わっていません。もう一度押してください。</div>');
    }
  }
  function qlpAskDescriptive(q){
    ask(String(q.year || '') + '年度 ' + (q.section || '') + ' 問' + String(q.number || '') + 'のAI参考解答・解説をお願いします');
    waitForPublishedDescriptive(q);
  }
  function qlpFullscreen(){ return qlpHostContext.displayMode === 'fullscreen'; }
  function qlpHostBarHeight(){ return [qlpHostBar, qlpAskBar].reduce(function(sum, bar){ return sum + (bar && !bar.hidden ? (bar.offsetHeight || 0) + (bar === qlpAskBar ? 14 : 0) : 0); }, 0); }
  function qlpUpdateHostBar(){
    if (!qlpHostBar) {
      if (!app || !app.parentNode || typeof document.createElement !== 'function') return;
      qlpHostBar = document.createElement('div');
      qlpHostBar.id = 'qlpHostBar'; qlpHostBar.hidden = true;
      qlpHostBar.innerHTML = '<span>画面の下が切れるときは、右のボタンで大きく表示できます。</span><button type="button" id="qlpExpand">大きく表示</button>';
      app.parentNode.insertBefore(qlpHostBar, app);
      qlpHostBar.querySelector('button').addEventListener('click', function(){
        // 全画面は、利用者が押した直後の依頼だけが受け付けられる
        rpc('ui/request-display-mode', { mode: 'fullscreen' }).then(function(r){
          if (r && r.mode) qlpApplyHost({ displayMode: r.mode });
        }).catch(function(){});
      });
    }
    var modes = qlpHostContext.availableDisplayModes;
    qlpHostBar.hidden = !(Array.isArray(modes) && modes.indexOf('fullscreen') >= 0) || qlpFullscreen() || locked;
  }
  function qlpApplyHost(ctx){
    if (!ctx || typeof ctx !== 'object') return;
    Object.keys(ctx).forEach(function(k){ if (ctx[k] !== undefined) qlpHostContext[k] = ctx[k]; });
    var root = document.documentElement;
    if (qlpHostContext.theme === 'dark' || qlpHostContext.theme === 'light') {
      root.setAttribute('data-theme', qlpHostContext.theme); root.style.colorScheme = qlpHostContext.theme;
    }
    var inset = qlpHostContext.safeAreaInsets || {};
    [['top','--qlp-sat'],['right','--qlp-sar'],['bottom','--qlp-sab'],['left','--qlp-sal']].forEach(function(x){
      var v = Number(inset[x[0]]); root.style.setProperty(x[1], (Number.isFinite(v) && v > 0 ? Math.min(v, 200) : 0) + 'px');
    });
    var was = root.classList.contains('study-fullscreen');
    syncDisplayMode(); qlpUpdateHostBar();
    if (was !== root.classList.contains('study-fullscreen') && hasView && !locked) scrollUp();
    fit();
  }
  // ホストからの依頼には必ず返事をする（ping・片付け）。返事が無いと、切断と扱われることがある
  function qlpHostRequest(m){
    if (m.id == null || !m.method) return false;
    var known = m.method === 'ping' || m.method === 'ui/resource-teardown';
    window.parent.postMessage(known ? { jsonrpc: '2.0', id: m.id, result: {} }
      : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } }, '*');
    return true;
  }
  // 最初の結果に画面用の全文が付いていないホストでは、AI向けの短い控えだけが届く。そのまま描かず、番号で読み直す
  function qlpHostToolResult(params){
    if (params && params._meta && params._meta.qlp) { renderHostUpdate(params._meta.qlp); return; }
    var brief = params && params.structuredContent;
    if (!brief && params && Array.isArray(params.content)) {
      try { brief = JSON.parse(params.content[0].text); } catch(e) {}
    }
    if (!brief || typeof brief !== 'object') return;
    if (brief.error || !brief.sessionId) { render(brief.error ? Object.assign({ status: 'toolError' }, brief) : brief); return; }
    if (hasView || locked) return;
    state.sessionId = state.sessionId || brief.sessionId;
    ready.then(function(){ return brief.viewRef ? callTool('openFrameView', { viewRef: brief.viewRef }) : null; }).catch(function(){ return null; }).then(function(view){
      if (view && !view.error && view.sessionId === brief.sessionId) return view;
      return callTool('getStudySnapshot', { sessionId: brief.sessionId });
    }).then(function(view){
      if (hasView || locked || !view || view.error || view.sessionId !== brief.sessionId) return;
      renderHostUpdate(view);
    }).catch(function(){});
  }
  // 枠の中のリンクは、ホストに頼んで開く（枠から直接は開けない）
  try {
    document.addEventListener('click', function(ev){
      var a = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('a[href]') : null;
      if (!a || !/^https:\/\//.test(a.href)) return;
      ev.preventDefault();
      if (!bridgeReady) return;
      rpc('ui/open-link', { url: a.href }).then(function(r){ if (r && r.isError) throw new Error('LINK_DECLINED'); }).catch(function(){
        if (a.isConnected && !a.nextElementSibling?.classList?.contains('qlp-link-text')) {
          a.insertAdjacentHTML('afterend', '<span class="qlp-link-text notice"></span>');
          a.nextElementSibling.textContent = '　開けないときは、このアドレスをブラウザで開いてください：' + a.href;
          fit();
        }
      });
    });
  } catch(e) {}
`;

/** 端末の暗い色の指定を、ホストの色の指定（data-theme）にも従わせる */
function themed(html) {
  const open = /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/g;
  let out = '', at = 0, m;
  while ((m = open.exec(html))) {
    let depth = 1, i = open.lastIndex;
    while (depth && i < html.length) { const c = html[i++]; if (c === '{') depth += 1; else if (c === '}') depth -= 1; }
    const body = html.slice(open.lastIndex, i - 1);
    const scope = (prefix) => body.replace(/([^{}]+)\{([^{}]*)\}/g, (_, sel, rule) =>
      `${sel.split(',').map((s) => s.trim() === ':root' ? prefix : `${prefix} ${s.trim()}`).join(',')}{${rule}}`);
    out += html.slice(at, m.index) + `@media (prefers-color-scheme:dark){${scope('html:not([data-theme="light"])')}}${scope('html[data-theme="dark"]')}`;
    at = i; open.lastIndex = i;
  }
  return out + html.slice(at);
}

export function withClaudeHost(html) {
  html = themed(html);
  // PDFの追加がまだ無い版なので、追加する時期の勧めは出さない
  html = replaceOnce(html, '<b>追加する時期は自由です。</b> おすすめは①初回の実践前、②分野別50％の区切り、③登録済み問題が残り少なくなったときです。回答途中でも登録状況を確認できますが、登録作業は回答後がスムーズです。今の問題と学習記録は保持します。', '今の問題と学習記録は保持します。');
  html = replaceOnce(html, '</head>', `${HOST_STYLE}</head>`);
  // 通信
  html = replaceOnce(html, "method === 'ui/initialize' ? 5000 : 45000)", "method === 'ui/initialize' ? 9000 : method === 'ui/message' ? 300000 : 60000)");
  html = replaceOnce(html, '  function rpc(method, params){ return new Promise(', "  function rpc(method, params){ if (method === 'ui/message' && !(params && params.raw)) return qlpAsk(params); return new Promise(");
  html = replaceOnce(html, "{ jsonrpc: '2.0', id: id, method: method, params: params }", "{ jsonrpc: '2.0', id: id, method: method, params: qlpHostOut(method, params) }");
  html = replaceOnce(html, '  function notify(method, params){', `${HOST_SCRIPT}  function notify(method, params){`);
  html = replaceOnce(html, "    if (m.method === 'ui/notifications/tool-input'",
    "    if (qlpHostRequest(m)) return;\n    if (m.method === 'ui/notifications/host-context-changed') { qlpApplyHost(m.params); return; }\n    if (m.method === 'ui/notifications/tool-cancelled') { if (!hasView && !locked) unavailable(); return; }\n    if (m.method === 'ui/notifications/tool-input'");
  html = replaceOnce(html, "if (m.method === 'ui/notifications/tool-result' && m.params) renderHostUpdate(full(m.params));", "if (m.method === 'ui/notifications/tool-result' && m.params) qlpHostToolResult(m.params);");
  html = replaceOnce(html, 'appCapabilities: {}, appInfo:', "appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] }, appInfo:");
  html = replaceOnce(html, '}).then(function(){\n    bridgeReady = true;', '}).then(function(hostReply){\n    bridgeReady = true;\n    qlpApplyHost(hostReply && hostReply.hostContext || {});');
  // 全画面・高さ
  html = replaceOnce(html, "if (window.openai && window.openai.displayMode === 'fullscreen') classes.add('study-fullscreen');", "if (qlpFullscreen()) classes.add('study-fullscreen');");
  html = replaceOnce(html, "full: !!(window && window.openai && window.openai.displayMode === 'fullscreen')", 'full: qlpFullscreen()');
  html = replaceOnce(html, 'var contentHeight = app.offsetHeight + busyHeight + navHeight;', 'qlpUpdateHostBar();\n    var contentHeight = app.offsetHeight + busyHeight + navHeight + qlpHostBarHeight();');
  // 全画面では枠の中でスクロールし、新しい内容は先頭に出す。余白で位置を合わせると、先頭が空白になる
  html = replaceOnce(html, '  function qlpPlaceAtView(v){\n', "  function qlpPlaceAtView(v){\n    if (qlpFullscreen()) { app.style.paddingTop = ''; app.classList.remove('qlp-placed-at-view'); return; }\n");
  // AIへの依頼：利用者が許可・送信するまで長く待ち、頼み直したらそこから数え直す
  html = replaceOnce(html, '      return full(r);\n    } finally {\n      if (guarding)', '      return qlpSeen(name, args, full(r));\n    } finally {\n      if (guarding)');
  html = replaceOnce(html, '  function render(data){\n', '  function render(data){\n    qlpBeforeRender(data);\n');
  html = replaceOnce(html, '    descriptiveScreen = null;\n    app.style.opacity', '    descriptiveScreen = null; qlpAskDone();\n    app.style.opacity');
  html = replaceOnce(html, '(window.__qlpTestExplanationWaitMs || 75000)', '(window.__qlpTestExplanationWaitMs || QLP_ASK_WAIT_MS)', 2);
  html = replaceOnce(html, 'while (Date.now() < deadline) {', 'while (Date.now() < qlpAskDeadline(deadline)) {', 2);
  html = replaceOnce(html, 'var delay = attempt < 6 ? 500 : attempt < 16 ? 900 : 1600;', 'var delay = attempt < 6 ? 500 : attempt < 16 ? 900 : attempt < 40 ? 1600 : 3500;');
  html = replaceOnce(html, 'Math.min(delay, Math.max(0, deadline - Date.now()))', 'Math.min(delay, Math.max(400, qlpAskDeadline(deadline) - Date.now()))');
  html = replaceOnce(html, 'var lessonPollDelays = hasPrepared ? [1500, 3500, 4500] : [2500, 5500, 10000, 16000];', 'var lessonPollDelays = [2500, 4000, 5000, 6000, 6000, 6000];');
  html = replaceOnce(html, 'if (index >= lessonPollDelays.length) {', 'if (index >= lessonPollDelays.length && Date.now() >= qlpAskDeadline(0)) {');
  html = replaceOnce(html, '}, lessonPollDelays[index]);', '}, lessonPollDelays[index] || 6000);');
  html = replaceOnce(html, 'var checkDelays = [2000, 3000, 5000, 8000, 12000, 15000, 20000, 25000, 30000];', 'var checkDelays = [2000, 3000, 4000, 5000, 6000, 6000, 6000, 6000, 6000, 6000];');
  html = replaceOnce(html, 'if (index >= checkDelays.length) {', 'if (index >= checkDelays.length && Date.now() >= qlpAskDeadline(0)) {');
  html = replaceOnce(html, '}, checkDelays[index]);', '}, checkDelays[index] || 6000);');
  html = replaceOnce(html, 'for (var attempt=0; attempt<12; attempt++){', 'for (var attempt=0; attempt<12 || Date.now() < qlpAskDeadline(0); attempt++){');
  html = replaceOnce(html, 'setTimeout(done,2500);', 'setTimeout(done, attempt < 20 ? 2500 : 5000);');
  // 登録先の番号が付かない依頼を無くす
  html = replaceOnce(html, "wb('wExp', function(){ ask((studyField || '今の分野') + 'の解説をお願いします。'); });", "wb('wExp', function(){ qlpStartItem(data.fieldName || studyField, 'explain', this); });");
  html = replaceOnce(html, "wb('wChk', function(){ ask((studyField || '今の分野') + 'の確認問題（AIが作った問題）を出してください。'); });", "wb('wChk', function(){ qlpStartItem(data.fieldName || studyField, 'check', this); });");
  html = replaceOnce(html, "function(){ ask(d.fieldName + 'を詳しく復習します。解説を表示してください。', '今回の分野を詳しく復習'); };", "function(){ qlpStartItem(d.fieldName, 'explain', this); };");
  // 記述式の「準備中」：頼み直しと、ほかの問題へ移る操作を出す（再開した画面では、依頼がまだ送られていないことがある）
  html = replaceOnce(html, '<button id="retryDescriptivePublish">解説の登録状況を再確認する</button></div>\';', '<button id="retryDescriptivePublish">解説の登録状況を再確認する</button><button id="askDescriptivePublish">AIに解説を頼む</button></div>\' + descriptiveMenuButtons() + endBar();');
  html = replaceOnce(html, "    document.getElementById('retryDescriptivePublish').onclick = function(){ waitForPublishedDescriptive(q); };", "    document.getElementById('retryDescriptivePublish').onclick = function(){ waitForPublishedDescriptive(q); };\n    bindEnd(); bindDescriptiveNavigation(q);\n    document.getElementById('askDescriptivePublish').onclick = function(){ this.disabled = true; qlpAskDescriptive(q); };");
  // 案内は、画面の下の帯（qlpAskBar）に1つだけ出す
  html = replaceOnce(html, '    app.prepend(banner);\n', '');
  // 文言
  html = replaceOnce(html, 'AI詳細解説を依頼しています。ChatGPTの画面下部に「アクセスを許可」などの確認が表示された場合は、許可を選んでください。解説は確認後に表示されます。', 'AIに詳しい解説を頼んでいます。');
  html = replaceOnce(html, 'ChatGPTへの依頼を送れませんでした。接続が戻ってから再依頼できます。', 'AIへの依頼を送れませんでした。接続が戻ってから、もう一度押してください。');
  html = replaceOnce(html, 'もう一度「参考解答を表示」と送ってください。', '同じボタンをもう一度押してください。');
  // PDFの追加（この版では未対応）
  html = replaceOnce(html, 'var canAttach = !!data.sourceAttachmentSupported && (missing.length > 0 || !!ref);', 'var canAttach = false;');
  html = replaceOnce(html, '        (lib.sourceAttachmentSupported ?\n', '        (false ?\n');
  html = replaceOnce(html, 'この資格のPDF取込方式は未実装です。現在の履歴を保持し、取込可能な年度だけ表示します。', PDF_NOTICE);
  // 追加済みの問題が無いときは、添付の説明ではなく、ふつうの「過去問が無い」画面（AI確認問題へ進める）を出す
  html = replaceOnce(html, "if (data.status === 'sourceUnavailable' && data.permissionedUpload) {", "if (data.status === 'sourceUnavailable' && data.permissionedUpload && [data.personalUploadedYears, data.importingYears, data.pendingOfficialAnswerYears].some(function(v){ return Array.isArray(v) && v.length; })) {");
  html = html.replace(/        '<div class="notice"><b>利用許諾の確認<\/b>[^\n]*\n/, '');
  html = replaceOnce(html, "notice: 'まだ利用できる公式問題を確認できません。公式PDFの登録、またはAI確認問題を選んでください。'", "notice: data.notice, refreshMessage: 'もう一度確認しましたが、使える公式過去問はまだありません。'");
  html = replaceOnce(html, "esc(data.notice || '利用できる公式問題を確認してください。') + '</div>' +", "esc(data.notice || '利用できる公式問題を確認してください。') + '</div>' + (data.refreshMessage ? '<div class=\"notice\" role=\"status\">' + esc(data.refreshMessage) + '</div>' : '') +");
  html = replaceOnce(html, "'<h3>PDFを追加で取り込む</h3>' +", `'<div class="notice" role="status"><b>${PDF_NOTICE}</b></div>' +`);
  html = html.replace(/'<div class="row"><label class="file-picker" id="licensedLocalPick">[\s\S]*?<\/label><\/div>' \+\n/, '');
  html = replaceOnce(html, `'<div class="notice">従来どおり下のチャット欄（＋）からもPDFを送信できます。すでにエンジンに登録済みの年度は再送不要です。</div>' +\n`, '');
  return html;
}

let cached = null;
function build() {
  if (!cached) {
    const html = withClaudeHost(widgetHtml());
    // 画面の中身が変われば住所も変わる（ホストが古い画面を使い回さないように）
    cached = { html, uri: `ui://qlp/claude-${createHash('sha256').update(html).digest('hex').slice(0, 12)}.html` };
  }
  return cached;
}
export const claudeWidgetHtml = () => build().html;
export const claudeWidgetUri = () => build().uri;
export const isClaudeWidgetUri = (uri) => /^ui:\/\/qlp\/claude-[a-f0-9]{12}\.html$/.test(String(uri ?? ''));
