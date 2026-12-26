import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetHtml } from '../src/widget.js';

const html = widgetHtml();
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'widget script is present in widgetHtml()');

function sliceFunction(name) {
  const start = script.indexOf('  function ' + name);
  assert.notEqual(start, -1, name + ' is defined in the widget script');
  const rest = script.slice(start);
  const next = rest.indexOf('\n  function ', 10);
  assert.notEqual(next, -1, 'next function after ' + name);
  return rest.slice(0, next);
}

class FakeElement {
  constructor(tag) {
    this.tagName = (tag || 'div').toUpperCase();
    this.children = [];
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.className = '';
    this._html = '';
    this._listeners = {};
    this._bySelector = new Map();
    this.removed = false;
    this.onclick = null;
  }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  appendChild(el) { this.children.push(el); return el; }
  remove() { this.removed = true; }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  querySelector(sel) {
    if (!this._bySelector.has(sel)) this._bySelector.set(sel, new FakeElement(sel.startsWith('img') ? 'img' : 'div'));
    return this._bySelector.get(sel);
  }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { top: 10, bottom: 100, left: 0, right: 100, width: 100, height: 90 }; }
  click() { if (typeof this.onclick === 'function') this.onclick(); }
}

test('a stale descriptive item does not redraw the screen, so the shown figure button keeps working', () => {
  const body = new FakeElement('body');
  const figBtn = new FakeElement('button');
  figBtn.setAttribute('data-figure', 'https://example.test/fig.png');
  figBtn.setAttribute('data-alt', 'figure 1');
  const app = new FakeElement('div');
  app.querySelectorAll = (sel) => (sel === '.fig-open' ? [figBtn] : []);
  app.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
  const fakeDocument = { getElementById: () => null, createElement: (t) => new FakeElement(t), body };
  const fakeWindow = { innerHeight: 800, scrollY: 0 };
  const bindSrc = sliceFunction('bindFigures');
  const bindFigures = new Function('app', 'document', 'window', 'esc', 'qlpVisibleTop', 'qlpVisibleTopInView', 'qlpVisibleHeight', 'qlpActionVisibleTop', bindSrc + '\n; return bindFigures;')(app, fakeDocument, fakeWindow, (v) => String(v ?? ''), 0, false, 0, 0);
  const calls = [];
  let publishResult = true;
  const showSrc = sliceFunction('showDescriptiveQuestion');
  const make = new Function('markShown', 'app', 'document', 'state', 'descriptiveScreen', 'esc', 'safeUrl', 'descriptiveBlockHtml', 'descriptiveMenuButtons', 'endBar', 'scrollUp', 'publishDescriptive', 'bindFigures', 'bindEnd', 'bindDescriptiveNavigation', 'openFigureViewer', 'waitForPublishedDescriptive', 'showDescriptiveRevision', 'showDescriptivePending', showSrc + '\n; return showDescriptiveQuestion;');
  const bindWrapped = (...args) => { calls.push('bindFigures'); return bindFigures(...args); };
  const show = make(() => {}, app, fakeDocument, {}, null, (v) => String(v ?? ''), (u) => u || '', () => '', () => '', () => '', () => {}, () => { calls.push('publish'); return publishResult; }, bindWrapped, () => { calls.push('bindEnd'); }, () => { calls.push('bindDescriptiveNavigation'); }, () => {}, () => {}, () => {}, () => {});
  const q = { questionId: 'q1', sessionId: 'sess-1', shownAt: 2000, year: '2024', section: '', number: 1, layout: [] };
  show({ question: q, status: 'descriptiveQuestion' });
  assert.ok(app.innerHTML.includes('記述式'), 'the question screen is drawn');
  assert.ok(calls.includes('bindFigures'), 'bindFigures runs when the new item is published');
  assert.equal(typeof figBtn.onclick, 'function', 'the figure button gets a tap handler');
  figBtn.click();
  assert.equal(body.children.length, 1, 'tapping the figure button opens the overlay');
  body.children[0].querySelector('[data-close]').onclick();
  assert.equal(body.children[0].removed, true, 'closing removes the overlay');
  publishResult = false;
  const htmlBefore = app.innerHTML;
  const bindsBefore = calls.filter((c) => c === 'bindFigures').length;
  show({ question: { questionId: 'q0', sessionId: 'sess-1', shownAt: 1000, year: '2023', section: '', number: 9, layout: [] }, status: 'descriptiveQuestion' });
  assert.equal(app.innerHTML, htmlBefore, 'the stale item does not rewrite the screen');
  assert.ok(app.innerHTML.includes('2024'), 'the shown question is still the current one');
  assert.equal(calls.filter((c) => c === 'bindFigures').length, bindsBefore, 'no rebind happens for the stale item');
  assert.equal(typeof figBtn.onclick, 'function', 'the shown figure button keeps its tap handler');
  figBtn.click();
  assert.equal(body.children.length, 2, 'tapping the figure button still opens the overlay');
  assert.ok(body.children[1].innerHTML.includes('https://example.test/fig.png'), 'the overlay still shows the enlarged figure');
});

test('showDescriptiveRevision does not redraw when publishDescriptive returns false', () => {
  const calls = [];
  let publishResult = true;
  const app = new FakeElement('div');
  const retryBtn = new FakeElement('button');
  const fakeDocument = { getElementById: () => retryBtn, createElement: (t) => new FakeElement(t), body: new FakeElement('body') };
  const src = sliceFunction('showDescriptiveRevision');
  const make = new Function('app', 'document', 'esc', 'safeUrl', 'descriptiveMenuButtons', 'endBar', 'scrollUp', 'publishDescriptive', 'bindEnd', 'bindDescriptiveNavigation', src + '\n; return showDescriptiveRevision;');
  const show = make(app, fakeDocument, (v) => String(v ?? ''), (u) => u || '', () => '', () => '', () => {}, () => { calls.push('publish'); return publishResult; }, () => { calls.push('bindEnd'); }, () => { calls.push('bindDescriptiveNavigation'); });
  const q = { questionId: 'q1', sessionId: 'sess-1', shownAt: 2000, year: '2024', section: '', number: 1 };
  const d = { question: q, providedReference: { answers: [{ number: 1, answer: '10' }], source: 'src', sourceUrl: '', roundingNote: '' } };
  show(d);
  assert.ok(app.innerHTML.includes('解説の再確認'), 'the revision screen is drawn when published');
  assert.ok(calls.includes('bindEnd'), 'bindEnd runs when the revision is published');
  publishResult = false;
  const htmlBefore = app.innerHTML;
  const bindsBefore = calls.filter((c) => c !== 'publish').length;
  show({ question: { questionId: 'q0', sessionId: 'sess-1', shownAt: 1000, year: '2023', section: '', number: 9 }, providedReference: { answers: [], source: '', sourceUrl: '', roundingNote: '' } });
  assert.equal(app.innerHTML, htmlBefore, 'the stale revision does not rewrite the screen');
  assert.equal(calls.filter((c) => c !== 'publish').length, bindsBefore, 'no bindings run for the stale revision');
});

test('bindFigures attaches a tap handler that opens the enlarged figure', () => {
  const src = sliceFunction('bindFigures');
  const body = new FakeElement('body');
  const figBtn = new FakeElement('button');
  figBtn.setAttribute('data-figure', 'https://example.test/fig.png');
  figBtn.setAttribute('data-alt', 'figure 1');
  const app = new FakeElement('div');
  app.querySelectorAll = (sel) => (sel === '.fig-open' ? [figBtn] : []);
  app.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
  const fakeDocument = { createElement: (t) => new FakeElement(t), body, getElementById: () => null };
  const fakeWindow = { innerHeight: 800, scrollY: 0 };
  const make = new Function('app', 'document', 'window', 'esc', 'qlpVisibleTop', 'qlpVisibleTopInView', 'qlpVisibleHeight', 'qlpActionVisibleTop', src + '\n; return bindFigures;');
  const bindFigures = make(app, fakeDocument, fakeWindow, (v) => String(v ?? ''), 0, false, 0, 0);
  bindFigures();
  assert.equal(typeof figBtn.onclick, 'function', 'the figure button gets a tap handler');
  figBtn.click();
  assert.equal(body.children.length, 1, 'tapping opens an overlay');
  const overlay = body.children[0];
  assert.ok(overlay.innerHTML.includes('https://example.test/fig.png'), 'the overlay shows the enlarged figure');
  const closeBtn = overlay.querySelector('[data-close]');
  assert.equal(typeof closeBtn.onclick, 'function', 'the overlay has a close handler');
  closeBtn.onclick();
  assert.equal(overlay.removed, true, 'closing removes the overlay');
});
