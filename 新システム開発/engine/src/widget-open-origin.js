// Issue #5（2026-12-18、記名：Duet）：記述式の問題を「誰が開いたか」をサーバのログで見分けるための目印。
// 画面から openDescriptiveQuestion を呼ぶときだけ、引数に origin を足す（AIは付けない）。
// origin には個人情報・問題文を入れない。画面の枠ごとの乱数ID、直前に押されたボタン、呼び出し元の関数名だけ。
const CALL_TOOL = '  async function callTool(name, args){\n';
const BIND_NAV = '  function bindDescriptiveNavigation(q){\n';

const HELPERS = String.raw`  var QLP_FRAME_ID = Math.random().toString(36).slice(2, 10);
  var qlpFrameLoadedAt = Date.now();
  var qlpOpenSeq = 0, qlpLastTap = null, qlpFrameShownQid = '';
  try {
    document.addEventListener('click', function(ev){
      var t = ev && ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('button') : null;
      if (!t) return;
      qlpLastTap = { action: String(t.id || t.textContent || '').trim().slice(0, 24), trusted: !!ev.isTrusted,
        pointer: String(ev.pointerType || ''), at: Date.now() };
    }, true);
  } catch (e) {}
  function qlpCallerNames(){
    try {
      var names = [], m, re = /([A-Za-z_$][\w$]{2,})(?=@|\s+\()/g, s = String(new Error().stack || '');
      while ((m = re.exec(s)) && names.length < 4) {
        if (['qlpCallerNames', 'qlpWithOpenOrigin', 'callTool', 'Error', 'async'].indexOf(m[1]) === -1) names.push(m[1].slice(0, 40));
      }
      return names;
    } catch (e) { return []; }
  }
  function qlpWithOpenOrigin(args){
    var now = Date.now();
    var tap = qlpLastTap && now - qlpLastTap.at < 60000 ? qlpLastTap : null;
    qlpLastTap = null;
    return Object.assign({}, args, { origin: { via: 'widget', frame: QLP_FRAME_ID,
      frameAgeSec: Math.round((now - qlpFrameLoadedAt) / 1000), seq: ++qlpOpenSeq,
      action: tap ? tap.action : 'auto', trusted: tap ? tap.trusted : null, pointer: tap ? tap.pointer : '',
      msSinceTap: tap ? now - tap.at : null, shownQuestionId: qlpFrameShownQid, callers: qlpCallerNames(),
      bridge: bridgeReady ? 'rpc' : (window.openai && window.openai.callTool ? 'openai' : 'wait') } });
  }
`;

export function withOpenOrigin(html) {
  for (const anchor of [CALL_TOOL, BIND_NAV]) {
    if (html.split(anchor).length !== 2) throw new Error('OPEN_ORIGIN_ANCHOR_MISSING: ' + anchor.trim());
  }
  html = html.replace(CALL_TOOL, () => HELPERS + CALL_TOOL +
    "    if (name === 'openDescriptiveQuestion') args = qlpWithOpenOrigin(args);\n");
  html = html.replace(BIND_NAV, () => BIND_NAV + "    qlpFrameShownQid = String(q && q.questionId || '');\n");
  return html;
}
