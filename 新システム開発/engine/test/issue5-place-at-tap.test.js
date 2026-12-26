import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const widgetSrc = fs.readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8');

function extractFunction(name) {
  const start = widgetSrc.indexOf('function ' + name + '()');
  assert.ok(start >= 0, name + ' exists');
  let depth = 0;
  for (let i = widgetSrc.indexOf('{', start); i < widgetSrc.length; i++) {
    if (widgetSrc[i] === '{') depth++;
    else if (widgetSrc[i] === '}' && --depth === 0) return widgetSrc.slice(start, i + 1);
  }
  throw new Error('unbalanced ' + name);
}

function makePlacement(overrides) {
  const timers = [];
  const diags = [];
  const app = {
    style: {}, dataset: {},
    classList: { contains: () => false, toggle: () => {} },
    querySelector: () => null,
    getBoundingClientRect: () => ({ top: 100 }),
  };
  const sandbox = {
    locked: false,
    app,
    qlpUserActionAt: Date.now(),
    qlpActionVisibleTop: 500,
    qlpVisibleTop: 200,
    qlpTapTop: null,
    qlpTapNatural: false,
    qlpTapAnswerRadio: false,
    qlpTapActionAt: 0,
    qlpBasePad: () => 0,
    QLP_VIEW_GAP: 16,
    QLP_TAP_PLACE_OFFSET: 160,
    diag: (name, payload) => diags.push({ name, payload }),
    setTimeout: (fn) => { timers.push(fn); return 0; },
    Date,
    window: { scrollY: 0, innerHeight: 800, openai: {} },
    document: { documentElement: { scrollHeight: 800 } },
    ...overrides,
  };
  if (sandbox.qlpTapActionAt) sandbox.qlpTapActionAt = sandbox.qlpUserActionAt;
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('qlpPlaceAtView'), sandbox);
  vm.runInContext('qlpPlaceAtView();', sandbox);
  for (const fn of timers) fn();
  return { app, diags, sandbox };
}

test('place-at-tap: natural height puts the new content head 160px above the tapped component', () => {
  const { app, diags } = makePlacement({ qlpTapTop: 600, qlpTapNatural: true, qlpTapActionAt: 1 });
  assert.equal(app.style.paddingTop, '340px');
  const place = diags.find((d) => d.name === 'place_at_view');
  assert.ok(place, 'place_at_view diag is kept');
  assert.equal(place.payload.pad, 340);
});

test('place-at-tap: the head never goes above the top of the document', () => {
  const { app } = makePlacement({
    qlpTapTop: 100, qlpTapNatural: true, qlpTapActionAt: 1,
  });
  assert.equal(app.style.paddingTop, '');
});

test('place-at-tap: an answer-radio tap falls back to the existing placement', () => {
  const { app } = makePlacement({ qlpTapTop: 600, qlpTapNatural: true, qlpTapAnswerRadio: true, qlpTapActionAt: 1 });
  assert.equal(app.style.paddingTop, '116px');
});

test('place-at-tap: a non-natural-height frame falls back to the existing placement', () => {
  const { app } = makePlacement({ qlpTapTop: 600, qlpTapNatural: false, qlpTapActionAt: 1 });
  assert.equal(app.style.paddingTop, '116px');
});

test('qlpOnUserAction records the tap from arguments[0] without changing its header line', () => {
  assert.equal(widgetSrc.split('function qlpOnUserAction(){').length - 1, 1);
  const target = { tagName: 'BUTTON', parentNode: null, getBoundingClientRect: () => ({ top: 300 }) };
  const sandbox = {
    qlpUserActionAt: 0, qlpActionVisibleTop: null, qlpVisibleTop: 50,
    qlpTapTop: null, qlpTapNatural: false, qlpTapAnswerRadio: false, qlpTapActionAt: 0,
    qlpLastVisibleEntry: null, target,
    window: { scrollY: 100, innerHeight: 800 },
    document: { documentElement: { scrollHeight: 800 } },
    Date,
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('qlpOnUserAction'), sandbox);
  vm.runInContext("qlpOnUserAction({ type: 'pointerdown', target });", sandbox);
  assert.equal(sandbox.qlpTapTop, 400);
  assert.equal(sandbox.qlpTapNatural, true);
  assert.equal(sandbox.qlpTapAnswerRadio, false);
  assert.equal(sandbox.qlpTapActionAt, sandbox.qlpUserActionAt);
  assert.ok(sandbox.qlpUserActionAt > 0);
});

test('qlpOnUserAction marks an answer-radio tap and a tall document', () => {
  const radio = { tagName: 'INPUT', type: 'radio', parentNode: null, getBoundingClientRect: () => ({ top: 300 }) };
  const sandbox = {
    qlpUserActionAt: 0, qlpActionVisibleTop: null, qlpVisibleTop: 50,
    qlpTapTop: null, qlpTapNatural: false, qlpTapAnswerRadio: false, qlpTapActionAt: 0,
    qlpLastVisibleEntry: null, radio,
    window: { scrollY: 0, innerHeight: 800 },
    document: { documentElement: { scrollHeight: 800 } },
    Date,
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('qlpOnUserAction'), sandbox);
  vm.runInContext("qlpOnUserAction({ type: 'click', target: radio });", sandbox);
  assert.equal(sandbox.qlpTapAnswerRadio, true);
  sandbox.window.innerHeight = 800;
  sandbox.document.documentElement.scrollHeight = 4000;
  vm.runInContext("qlpOnUserAction({ type: 'click', target: radio });", sandbox);
  assert.equal(sandbox.qlpTapNatural, false);
});

test('qlpOnUserAction treats a wide visible frame as natural for place-at-tap', () => {
  const radio = { tagName: 'INPUT', type: 'radio', parentNode: null, getBoundingClientRect: () => ({ top: 300 }) };
  const sandbox = {
    qlpUserActionAt: 0, qlpActionVisibleTop: null, qlpVisibleTop: 50,
    qlpTapTop: null, qlpTapNatural: false, qlpTapAnswerRadio: false, qlpTapActionAt: 0,
    qlpVisibleHeight: 1300, qlpLastVisibleEntry: null, radio,
    window: { scrollY: 0, innerHeight: 800 },
    document: { documentElement: { scrollHeight: 4000 } },
    Date,
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('qlpOnUserAction'), sandbox);
  vm.runInContext("qlpOnUserAction({ type: 'click', target: radio });", sandbox);
  assert.equal(sandbox.qlpTapNatural, true);
});

test('qlpOnUserAction keeps a tall document non-natural when the visible frame is not wide', () => {
  const radio = { tagName: 'INPUT', type: 'radio', parentNode: null, getBoundingClientRect: () => ({ top: 300 }) };
  const sandbox = {
    qlpUserActionAt: 0, qlpActionVisibleTop: null, qlpVisibleTop: 50,
    qlpTapTop: null, qlpTapNatural: false, qlpTapAnswerRadio: false, qlpTapActionAt: 0,
    qlpVisibleHeight: 800, qlpLastVisibleEntry: null, radio,
    window: { scrollY: 0, innerHeight: 800 },
    document: { documentElement: { scrollHeight: 4000 } },
    Date,
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('qlpOnUserAction'), sandbox);
  vm.runInContext("qlpOnUserAction({ type: 'click', target: radio });", sandbox);
  assert.equal(sandbox.qlpTapNatural, false);
});

test('qlpOnUserAction uses the device screen height when the frame itself is fully visible', () => {
  const radio = { tagName: 'BUTTON', parentNode: null, getBoundingClientRect: () => ({ top: 41000 }) };
  const sandbox = {
    qlpUserActionAt: 0, qlpActionVisibleTop: null, qlpVisibleTop: 0,
    qlpTapTop: null, qlpTapNatural: false, qlpTapAnswerRadio: false, qlpTapActionAt: 0,
    qlpVisibleHeight: 41506, qlpLastVisibleEntry: null, radio,
    window: { scrollY: 0, innerHeight: 41506, screen: { height: 844 } },
    document: { documentElement: { scrollHeight: 41520 } },
    Date,
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('qlpOnUserAction'), sandbox);
  vm.runInContext("qlpOnUserAction({ type: 'click', target: radio });", sandbox);
  assert.equal(sandbox.qlpTapNatural, true);
});
