// Isolated fixture, never publish this test URI.
import { widgetHtml as render } from './widget-descriptive-topic-candidate.js';
import { WIDGET_VERSION as RELEASE } from './widget-v211.js';
export { WIDGET_MIME, PREPARED_LESSONS } from './widget-v211.js';
export const WIDGET_URI = 'ui://qlp/question-v9211.html';
export const WIDGET_VERSION = '2026-12-01.9211';
// Issue #5: do not leave the outer frame at the height before placement.
const OLD_PLACEMENT = `    app.style.paddingTop = pad > base ? pad + 'px' : '';
    app.classList.toggle('qlp-placed-at-view', pad > base);`;
const NEW_PLACEMENT = `    var nextPadding = pad > base ? pad + 'px' : '';
    var paddingChanged = app.style.paddingTop !== nextPadding;
    app.style.paddingTop = nextPadding;
    app.classList.toggle('qlp-placed-at-view', pad > base);
    if (paddingChanged) fit();`;

// Selection is not a transition. Freeze the anchor for each actual render and
// do not let one-shot measurements from a previous interaction retarget it.
const PLACEMENT_CHANGES = [
  [OLD_PLACEMENT, NEW_PLACEMENT],
  ["  function qlpOnUserAction(){\n    qlpUserActionAt", "  var qlpActionSequence = 0;\n  function qlpAnswerRadio(target) {\n    if (!target || !app.contains(target) || typeof target.closest !== 'function') return null;\n    var input = target.closest('input[type=\"radio\"][name=\"ans\"]');\n    if (input) return input;\n    var label = target.closest('label');\n    return label && label.control && label.control.matches('input[type=\"radio\"][name=\"ans\"]') ? label.control : null;\n  }\n  function qlpOnUserAction(event){\n    if (qlpAnswerRadio(event && event.target)) {\n      // Keep the currently displayed question in place while it is being answered.\n      ++qlpActionSequence;\n      ++latestFocusTurn;\n      return;\n    }\n    qlpUserActionAt"],
  ["var at = qlpUserActionAt;", "var at = ++qlpActionSequence;"],
  ["at === qlpUserActionAt", "at === qlpActionSequence"],
  ["function qlpPlaceAtView(){", "function qlpPlaceAtView(v){"],
  ["    var v = qlpActionVisibleTop;\n", ""],
  ["    qlpPlaceAtView();\n    // noMark", "    var renderTop = qlpActionVisibleTop;\n    qlpPlaceAtView(renderTop);\n    // noMark"],
  ["      qlpPlaceAtView();\n      var active", "      qlpPlaceAtView(renderTop);\n      var active"],
  ["active.isContentEditable || active.matches('textarea,", "active.isContentEditable || qlpAnswerRadio(active) || active.matches('textarea,"],
  ["    var nextBtn = function(inPlace){\n      document.getElementById('next').onclick = inPlace ? nextInPlace : function(){ nextBelow(nextInPlace); };\n    };\n", "    var nextBtn = function(inPlace){\n      var b = document.getElementById('next');\n      b.onclick = async function(){\n        if (b.disabled) return;\n        b.disabled = true;\n        var origin = latestFocusTurn;\n        // Sample before the old frame is replaced by the loading view.\n        // Keep a bounded fallback if IntersectionObserver cannot report a visible area.\n        await qlpResampleTransition(origin);\n        if (!b.isConnected || origin !== latestFocusTurn || locked) return;\n        if (inPlace) await nextInPlace();\n        else nextBelow(nextInPlace);\n      };\n    };\n"],
  ["    try {\n      var r = await callTool('submitAnswer', { sessionId:sid, questionId:qid, value:String(v), confidence:confidence });\n", "    try {\n      await qlpResampleTransition(latestFocusTurn);\n      if (locked || state.sessionId !== sid || state.question?.questionId !== qid) return;\n      var r = await callTool('submitAnswer', { sessionId:sid, questionId:qid, value:String(v), confidence:confidence });\n"],
  ["  var QLP_VIEW_GAP = 16;\n", "  var qlpVisibleSampleSeq = 0;\n  var QLP_VIEW_GAP = 16;\n"],
  ["        qlpVisibleTop = v;\n", "        qlpVisibleTop = v;\n        ++qlpVisibleSampleSeq;\n"],
  ["  function qlpBasePad(){\n", "  function qlpResampleTransition(turn) {\n    if (typeof IntersectionObserver !== 'function') return Promise.resolve();\n    return new Promise(function(resolve){\n      var observer;\n      var done = false;\n      var seq = ++qlpActionSequence;\n      var observedBefore = qlpVisibleSampleSeq;\n      function finish(v) {\n        if (done) return;\n        done = true;\n        clearTimeout(deadline);\n        if (observer) observer.disconnect();\n        if (turn === latestFocusTurn && seq === qlpActionSequence && v !== null) {\n          qlpVisibleTop = v;\n          qlpActionVisibleTop = v;\n        }\n        resolve();\n      }\n      var deadline = setTimeout(function(){\n        var fresh = qlpVisibleSampleSeq > observedBefore ? qlpVisibleTop : null;\n        finish(fresh);\n      }, 90);\n      try {\n        observer = new IntersectionObserver(function(entries){ finish(qlpReadVisibleTop(entries && entries[0])); });\n        observer.observe(app);\n      } catch(e) { finish(null); }\n    });\n  }\n  function qlpBasePad(){\n"]
];

export function widgetHtml() {
  let html = render().replaceAll(RELEASE, WIDGET_VERSION);
  for (const [before, after] of PLACEMENT_CHANGES) {
    if (html.split(before).length !== 2) throw new Error('Issue #5 widget placement anchor must occur exactly once: ' + before.slice(0, 72));
    html = html.replace(before, after);
  }
  return html;
}
