import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml } from '../src/widget.js';

// 案A: 押した枠で測った位置を、別の新しい枠へ持ち越さない。
// 00040 が localStorage に保存した位置を新しい枠の余白に使うと、
// 新しい枠の先頭に大きな空白が入って内容が見える範囲の外へ押し出される。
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
    'var qlpUserActionAt = 0;',
    'var qlpActionVisibleTop = null;',
    'var app = { style: { paddingTop: "0px" },',
    '  classList: { toggle: function(c, on) { __toggled = on; }, contains: function(c) { return false; } },',
    '  querySelector: function(s) { return null; },',
    '  getBoundingClientRect: function() { return { top: 0 }; } };',
    'window.scrollY = 0;',
    'window.localStorage = {',
    '  getItem: function(k) { return k in __store ? __store[k] : null; },',
    '  setItem: function(k, v) { __store[k] = String(v); },',
    '  removeItem: function(k) { delete __store[k]; }',
    '};',
    'function qlpBasePad() { return 0; }',
  ].join('\n');
  // 実装前 (a1c3ac5) でも同じテストが「余白が付いてしまう」形で失敗するよう、
  // 旧い保存・読込の補助関数が残っている場合だけ取り込む。
  const legacy = ['qlpButtonFocusStorage', 'qlpSaveButtonFocus', 'qlpLoadButtonFocus']
    .filter((name) => SRC.includes('function ' + name))
    .map(extract)
    .join('\n');
  const keyDecl = SRC.includes('QLP_BUTTON_FOCUS_KEY')
    ? "var QLP_BUTTON_FOCUS_KEY = 'qlp-button-focus';\n"
    : '';
  vm.runInContext(
    preamble + '\n' + keyDecl + legacy + '\n' + extract('qlpPlaceAtView'),
    sandbox,
  );
  if (savedEntry) {
    vm.runInContext(
      "window.localStorage.setItem('qlp-button-focus', " +
        JSON.stringify(JSON.stringify(savedEntry)) + ');',
      sandbox,
    );
  }
  return sandbox;
}

function runPlace(sandbox, opts) {
  const fromPoll = !!(opts && opts.fromPoll);
  return vm.runInContext(
    'qlpPlaceAtView(' + fromPoll + ');'
      + '({ pad: app.style.paddingTop, toggled: __toggled, store: __store })',
    sandbox,
  );
}

test('操作記録を持たない新しい枠では、localStorage に保存値があっても余白が付かず先頭から表示される', () => {
  // 別の枠で押した位置 (top=1200) が保存されていても、新しい枠へ持ち越さない。
  const ctx = buildContext({ at: Date.now(), top: 1200 });
  const r = runPlace(ctx);
  assert.equal(r.pad, '0px');
  assert.equal(r.toggled, null);
});

test('起動時に、残っている保存値 (qlp-button-focus) が消される', () => {
  const m = SRC.match(/try\s*\{\s*window\.localStorage\.removeItem\('qlp-button-focus'\);\s*\}\s*catch\s*\(e\)\s*\{\}/);
  assert.ok(m, 'startup removeItem for qlp-button-focus missing');
  // ウィジェットの初期化時 (最初の描画や callTool より前) に置かれていること。
  assert.ok(m.index < SRC.indexOf('function callTool'), 'cleanup must run at widget startup');
  const sandbox = {};
  sandbox.window = {
    localStorage: {
      store: { 'qlp-button-focus': '{"at":1,"top":1200}', other: 'keep' },
      removeItem(k) { delete this.store[k]; },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(m[0], sandbox);
  assert.equal('qlp-button-focus' in sandbox.window.localStorage.store, false);
  assert.equal(sandbox.window.localStorage.store.other, 'keep');
});
