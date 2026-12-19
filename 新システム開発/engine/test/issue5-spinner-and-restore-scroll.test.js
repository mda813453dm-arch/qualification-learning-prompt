'use strict';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'widget.js'), 'utf8');
function extract(source, name) {
  const start = source.indexOf('function ' + name);
  let depth = 0;
  let i = source.indexOf('{', start);
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1); }
  }
  throw new Error('unbalanced ' + name);
  throw new Error('unbalanced ' + name);
}
function makeEl() {
  const el = { children: [], classes: [], attrs: {}, textContent: '', style: {}, isConnected: true };
  el.classList = { add: (c) => el.classes.push(c), toggle: (c, f) => { if (f) el.classes.push(c); } };
  el.insertBefore = (child, ref) => { el.children.unshift(child); return child; };
  el.insertAdjacentHTML = (pos, html) => { el.children.unshift({ html }); };
  el.setAttribute = (k, v) => { el.attrs[k] = v; };
  Object.defineProperty(el, 'firstChild', { get: () => el.children[0] || null });
  return el;
}
function run(code, ctx) { const c = vm.createContext(ctx); vm.runInContext(code, c); return c; }
test('issue5-spinner: qlpSpin adds spinner first', () => {
  const ctx = { document: { createElement: () => makeEl() } };
  run(extract(src, 'qlpSpin'), ctx);
  const el = makeEl(); el.textContent = 'waiting...';
  ctx.qlpSpin(el);
  assert.equal(el.textContent, 'waiting...');
  assert.equal(el.children.length, 1);
  assert.ok(el.children[0].classes.includes('qlp-spinner'));
  assert.equal(el.children[0].attrs['aria-hidden'], 'true');
});
test('issue5-spinner: showProgress spins only when not error', () => {
  const ctx = { document: { createElement: () => makeEl() } };
  run(extract(src, 'qlpSpin'), ctx);
  const okEl = makeEl(); const okCtx = Object.assign({}, ctx, { progress: okEl });
  run(extract(src, 'showProgress'), okCtx);
  okCtx.showProgress('grading...', false);
  assert.equal(okEl.textContent, 'grading...');
  assert.ok(okEl.children[0].classes.includes('qlp-spinner'));
  const errEl = makeEl(); const errCtx = Object.assign({}, ctx, { progress: errEl });
  run(extract(src, 'showProgress'), errCtx);
  errCtx.showProgress('failed...', true);
  assert.equal(errEl.children.length, 0);
});
test('issue5-spinner: selectedPdfStatus spins only when not error', () => {
  const ctx = { document: { createElement: () => makeEl() } };
  run(extract(src, 'qlpSpin'), ctx);
  const node = makeEl();
  const okCtx = Object.assign({}, ctx, { document: { createElement: () => makeEl(), getElementById: () => node }, selectingPdf: true });
  run(extract(src, 'selectedPdfStatus'), okCtx);
  okCtx.selectedPdfStatus('sending...', false);
  assert.equal(node.textContent, 'sending...');
  assert.ok(node.children[0].classes.includes('qlp-spinner'));
});
test('issue5-spinner: waiting displays call qlpSpin', () => {
  const calls = ['qlpSpin(statusNode)', 'qlpSpin(button)', 'qlpSpin(status)', 'qlpSpin(notice)', 'qlpSpin(progress)', 'qlpSpin(node)'];
  for (const call of calls) assert.ok(src.includes(call), 'missing ' + call);
  assert.ok(src.includes('qlpSpin(document.getElementById("nextStatus"))'));
});
test('issue5-restore-scroll: restore scrolls up after render', () => {
  const fn = extract(src, 'restoreFromServer');
  const renderAt = fn.indexOf('render(restored)');
  const scrollAt = fn.indexOf('scrollUp()');
  assert.ok(renderAt >= 0);
  assert.ok(scrollAt > renderAt);
});
