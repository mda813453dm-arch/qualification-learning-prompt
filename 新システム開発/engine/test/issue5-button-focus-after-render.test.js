import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml } from '../src/widget.js';
const SRC = widgetHtml().split('<script>')[1].split('</script>')[0];
function extract(name) {
  const marker = 'function ' + name;
  const start = SRC.indexOf(marker);
  assert.ok(start >= 0, name + ' missing');
  const brace = SRC.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < SRC.length; i++) {
    if (SRC[i] === '{') depth++;
    if (SRC[i] === '}') { depth--; if (depth === 0) return SRC.slice(start, i + 1); }
  }
  throw new Error(name + ' extract failed');
}
function buildContext(savedEntry) {
  const sandbox = {};
  sandbox.window = {};
  vm.createContext(sandbox);
  const preamble = [
    'var __store = {};',
    'var __toggled = null;',
    'var locked = false;',
    'var isOld = false;',
    'var hasOldScreen = false;',
    'var QLP_VIEW_GAP = 16;',
    "var QLP_BUTTON_FOCUS_KEY = 'qlp-button-focus';",
    'var qlpUserActionAt = 0;',
    'var qlpActionVisibleTop = null;',
    'var app = { style: { paddingTop: "" }, dataset: {}, classList: { contains: function(n){ return n === "is-old" ? isOld : false; }, toggle: function(n, v){ __toggled = [n, v]; } }, querySelector: function(){ return hasOldScreen ? {} : null; }, getBoundingClientRect: function(){ return { top: 0 }; } };',
    'function qlpBasePad(){ return 0; }',
    'window.scrollY = 0;',
    'window.localStorage = { getItem: function(k){ return Object.prototype.hasOwnProperty.call(__store, k) ? __store[k] : null; }, setItem: function(k, v){ __store[k] = String(v); }, removeItem: function(k){ delete __store[k]; } };',
  ].join('\n');
  vm.runInContext(preamble, sandbox);
  vm.runInContext(extract('qlpButtonFocusStorage'), sandbox);
  vm.runInContext(extract('qlpSaveButtonFocus'), sandbox);
  vm.runInContext(extract('qlpLoadButtonFocus'), sandbox);
  vm.runInContext(extract('qlpPlaceAtView'), sandbox);
  if (savedEntry) vm.runInContext('__store["qlp-button-focus"] = ' + JSON.stringify(JSON.stringify(savedEntry)) + ';', sandbox);
  return sandbox;
}
test('new frame uses saved button position', () => {
  const ctx = buildContext({ at: Date.now(), top: 500 });
  vm.runInContext('qlpPlaceAtView();', ctx);
  assert.equal(ctx.app.style.paddingTop, '516px');
  assert.equal(ctx.__toggled[0], 'qlp-placed-at-view'); assert.equal(ctx.__toggled[1], true);
});
test('save stores button position in localStorage', () => {
  const ctx = buildContext(null);
  vm.runInContext('qlpUserActionAt = Date.now(); qlpActionVisibleTop = 500; qlpSaveButtonFocus();', ctx);
  const saved = JSON.parse(ctx.__store['qlp-button-focus']);
  assert.equal(saved.top, 500);
  assert.ok(Date.now() - saved.at < 5000);
});
test('expired saved position is not used', () => {
  const ctx = buildContext({ at: Date.now() - 61000, top: 500 });
  vm.runInContext('qlpPlaceAtView();', ctx);
  assert.equal(ctx.app.style.paddingTop, '');
});
test('locked or old frame does not use saved position', () => {
  const ctx = buildContext({ at: Date.now(), top: 500 });
  vm.runInContext('locked = true; qlpPlaceAtView();', ctx);
  assert.equal(ctx.app.style.paddingTop, '');
  const ctx2 = buildContext({ at: Date.now(), top: 500 });
  vm.runInContext('isOld = true; qlpPlaceAtView();', ctx2);
  assert.equal(ctx2.app.style.paddingTop, '');
});
test('poll render does not schedule scrollUp', () => {
  assert.ok(SRC.includes('opts.fromPoll'), 'restore keeps fromPoll guard');
  assert.ok(SRC.includes('Promise.resolve().then(function(){ if (!locked && thisRender === renderFocusTurn) scrollUp(); });'), 'render reservation string unchanged');
  assert.ok(SRC.includes('qlpLoadButtonFocus'), 'button focus is loaded in placeAtView');
});
