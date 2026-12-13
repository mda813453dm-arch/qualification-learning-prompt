// Issue #5: figure zoom position. The overlay is position:fixed,
// so its top is a viewport coordinate anchored to the tapped
// figure, not a document coordinate. With the frame scrolled
// (scrollY 800, app top -800) and the figure at 300px in the
// viewport, the overlay must start at 300px, not at the document
// coordinate 800px, which lies below a 600px viewport.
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

test('scrolled figure opens at the tapped figure viewport top (issue5)', () => {
  // app の上端は画面の 800px 上 (scrollY 800)、見える高さは 600px。
  // IntersectionObserver の値は古いまま (0) にしておく。
  const { context, button, overlay, scroll } = buildContext({ scrollY: 800, appTop: -800, appBottom: 1200, viewportHeight: 600, buttonTop: 300 });
  assert.equal(context.qlpVisibleTop, 0, 'precondition: stale visible top');
  button.onclick();
  assert.equal(overlay.style.top, '300px', 'overlay must start at the tapped figure, inside the viewport');
  assert.equal(overlay.style.height, '300px', 'overlay fills the viewport from the tapped figure to its bottom');
  assert.ok(parseInt(overlay.style.top, 10) < 600, 'overlay starts inside the 600px viewport');
  assert.ok(parseInt(overlay.style.top, 10) + parseInt(overlay.style.height, 10) > 0, 'overlay overlaps the viewport');
  assert.equal(context.qlpVisibleTop, 800, 'visible top is re-measured on open');
  assert.equal(context.qlpActionVisibleTop, 800, 'tap-time visible top is refreshed on open');
  assert.equal(scroll.scrollTop, 0, 'figure starts at its top-left');
  assert.equal(scroll.scrollLeft, 0);
});

test('figure at the top of the document opens at 0px (issue5-4/5)', () => {
  const { context, button, overlay } = buildContext({ scrollY: 0, appTop: 0, appBottom: 2000, viewportHeight: 600 });
  button.onclick();
  assert.equal(overlay.style.top, '0px');
  assert.equal(overlay.style.height, '600px');
  assert.equal(context.qlpVisibleTop, 0);
});
