import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { handleRpc } from '../src/mcp.js';
import { WIDGET_VERSION } from '../src/widget-current.js';

const widgetSrc = fs.readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8');

function extractPlaceAtView() {
  const start = widgetSrc.indexOf('function qlpPlaceAtView()');
  assert.ok(start >= 0, 'qlpPlaceAtView exists');
  let depth = 0;
  for (let i = widgetSrc.indexOf('{', start); i < widgetSrc.length; i++) {
    if (widgetSrc[i] === '{') depth++;
    else if (widgetSrc[i] === '}' && --depth === 0) return widgetSrc.slice(start, i + 1);
  }
  throw new Error('unbalanced qlpPlaceAtView');
}

function makePlacement() {
  const timers = [];
  const diags = [];
  const app = {
    style: {}, dataset: {},
    classList: { contains: () => false, toggle: () => {} },
    querySelector: () => null,
    getBoundingClientRect: () => ({ top: 0 }),
  };
  const sandbox = {
    locked: false,
    app,
    qlpUserActionAt: Date.now(),
    qlpActionVisibleTop: 500,
    qlpVisibleTop: 200,
    qlpPlacePad: -1,
    QLP_VIEW_GAP: 16, QLP_TAP_PLACE_OFFSET: 160, qlpTapTop: null, qlpTapNatural: false, qlpTapAnswerRadio: false, qlpTapActionAt: 0,
    qlpBasePad: () => 0,
    window: { scrollY: 0, innerHeight: 800, openai: { displayMode: 'fullscreen' } },
    document: { documentElement: { scrollHeight: 3000 }, body: { scrollHeight: 3000 } },
    diag: (stage, detail) => diags.push({ stage, detail }),
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  };
  vm.createContext(sandbox);
  vm.runInContext(extractPlaceAtView(), sandbox);
  return { sandbox, app, timers, diags, place: () => vm.runInContext('qlpPlaceAtView()', sandbox) };
}

test('qlpPlaceAtView aligns to liveTop when it is above pressTop', () => {
  const { app, place } = makePlacement();
  place();
  // liveTop=200, appTop=0, gap=16: content top lands at the live visible top,
  // not at pressTop=500 below the visible range.
  assert.equal(app.style.paddingTop, '216px');
});

test('place_at_view diagnostic is sent once per operation with nine fields', () => {
  const { sandbox, timers, diags, place } = makePlacement();
  place();
  place();
  assert.equal(timers.length, 1, 'scheduled once for the same operation');
  assert.equal(timers[0].ms, 600);
  sandbox.qlpVisibleTop = 216;
  timers[0].fn();
  assert.equal(diags.length, 1);
  assert.equal(diags[0].stage, 'place_at_view');
  assert.deepEqual({ ...diags[0].detail }, {
    pressTop: 500, tapTop: -1, tapNat: 0, liveTop: 200, nowTop: 216, pad: 216, docH: 3000, winH: 800, full: true,
  });
});

const rpc = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });
const opts = { widget: true, baseUrl: 'https://qlp.example' };
const api = () => { throw Error('diagnostics must not touch study data'); };
const report = (id, args) => handleRpc(rpc(id, 'tools/call', { name: 'reportUiEvent', arguments: args }), api, opts);

test('reportUiEvent accepts widget diagnostic stages with diag and rejects unknown stages', async () => {
  const stages = [
    'render_skipped_same_view',
    'startup_snapshot_retry',
    'descriptive_verify_failed',
    'place_at_view',
  ];
  for (let i = 0; i < stages.length; i++) {
    const res = await report(100 + i, {
      stage: stages[i], version: WIDGET_VERSION, diag: { pressTop: 500, full: true },
    });
    assert.equal(res.result.isError, undefined, stages[i] + ' accepted');
    assert.equal(res.result.structuredContent.status, 'recorded', stages[i]);
  }
  const unknown = await report(200, {
    stage: 'totally_unknown_stage', version: WIDGET_VERSION, diag: { pressTop: 1 },
  });
  assert.equal(unknown.result.isError, true);
  assert.match(JSON.stringify(unknown.result), /ARGUMENT_INVALID/);
});
