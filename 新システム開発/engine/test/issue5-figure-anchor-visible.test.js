// Issue #5: figure zoom anchored to the tapped figure.
// Repro for the 2026-12-12 report: on a phone the frame is
// scrolled by the host page, window.scrollY and the #app top
// stay at 0, so a document-coordinate overlay starts above
// the visible range. These tests fail with the document-
// coordinate placement and pass with the figure anchor.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml } from '../src/widget.js';

const embedded = widgetHtml().split('<script>')[1].split('</script>')[0];

function extractTopLevelFunction(src, startMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, 'start not found: ' + startMarker);
  let i = src.indexOf('{', start);
  let depth = 0;
  let mode = null;
  for (; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (mode === 'line') { if (ch === '\n') mode = null; continue; }
    if (mode === 'block') { if (ch === '*' && next === '/') { mode = null; i++; } continue; }
    if (mode === "'" || mode === '"' || mode === '`') {
      if (ch === '\\') { i++; continue; }
      if (ch === mode) mode = null;
      continue;
    }
    if (ch === '/' && next === '/') { mode = 'line'; i++; continue; }
    if (ch === '/' && next === '*') { mode = 'block'; i++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { mode = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('unbalanced: ' + startMarker);
}

function makeButton(buttonTop) {
  return { getAttribute: (name) => (name === 'aria-label' ? '図を開く' : 'fig-1'), onclick: null, getBoundingClientRect: () => ({ top: buttonTop, bottom: buttonTop + 120, left: 0, right: 100, width: 100, height: 120 }) };
}

function buildContext({ scrollY, appTop, appBottom, viewportHeight, buttonTop = 0 }) {
  const button = makeButton(buttonTop);
  const scroll = { clientWidth: 400, scrollTop: 99, scrollLeft: 99 };
  const img = { style: {}, addEventListener() {}, src: '' };
  const closeBtn = { onclick: null };
  const plusBtn = { onclick: null };
  const minusBtn = { onclick: null };
  const overlays = [];
  const overlay = {
    style: {}, scrollTop: 99,
    className: '', innerHTML: '',
    setAttribute() {},
    querySelector: (sel) => {
      if (sel === '.fig-scroll') return scroll;
      if (sel === 'img') return img;
      if (sel === '[data-close]') return closeBtn;
      if (sel === '[data-plus]') return plusBtn;
      if (sel === '[data-minus]') return minusBtn;
      return null;
    },
  };
  const app = {
    querySelectorAll: (sel) => (sel === '.fig-open' ? [button] : []),
    getBoundingClientRect: () => ({ top: appTop, bottom: appBottom, left: 0, right: 800, width: 800, height: appBottom - appTop }),
  };
  const context = {
    console, setTimeout, clearTimeout,
    esc: (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    app,
    document: {
      createElement: () => overlay,
      body: { appendChild: (el) => { overlays.push(el); } },
    },
    window: { innerHeight: viewportHeight, innerWidth: 800, scrollY },
  };
  const preamble = 'var qlpVisibleTop = 0, qlpActionVisibleTop = 0, qlpVisibleHeight = 0, qlpVisibleTopInView = 0;';
  vm.createContext(context);
  vm.runInContext(preamble + '\n' + extractTopLevelFunction(embedded, 'function bindFigures(){'), context);
  context.bindFigures();
  return { context, button, overlay, scroll, img, overlays };
}

test('host-scrolled frame: figure at 1000px in a tall iframe opens at the figure, visible in the outer viewport (issue5)', () => {
  const frameTop = -800;
  const outerHeight = 667;
  const { button, overlay } = buildContext({ scrollY: 0, appTop: 0, appBottom: 2000, viewportHeight: 1400, buttonTop: 1000 });
  button.onclick();
  assert.equal(overlay.style.top, '1000px', 'document coordinate 0 would put the overlay above the outer viewport');
  assert.equal(overlay.style.height, '400px');
  const outerTop = frameTop + parseInt(overlay.style.top, 10);
  assert.ok(outerTop >= 0 && outerTop < outerHeight, 'overlay starts inside the outer viewport');
  assert.ok(outerTop + parseInt(overlay.style.height, 10) > 0, 'overlay overlaps the outer viewport');
});

test('figure rect unavailable: overlay falls back to the app visible top (issue5)', () => {
  const { button, overlay } = buildContext({ scrollY: 0, appTop: 100, appBottom: 2000, viewportHeight: 600, buttonTop: 200 });
  delete button.getBoundingClientRect;
  button.onclick();
  assert.equal(overlay.style.top, '100px');
  assert.equal(overlay.style.height, '500px');
});

test('figure partly above the viewport: overlay is clamped to the viewport top (issue5)', () => {
  const { button, overlay } = buildContext({ scrollY: 0, appTop: 0, appBottom: 2000, viewportHeight: 600, buttonTop: -50 });
  button.onclick();
  assert.equal(overlay.style.top, '0px');
  assert.equal(overlay.style.height, '600px');
});

test('figure near the bottom: overlay keeps a usable height (issue5)', () => {
  const { button, overlay } = buildContext({ scrollY: 0, appTop: 0, appBottom: 2000, viewportHeight: 600, buttonTop: 550 });
  button.onclick();
  assert.equal(overlay.style.top, '550px');
  assert.equal(overlay.style.height, '240px');
});
