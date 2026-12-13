import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const widgetSrc = readFileSync(path.join(__dirname, '..', 'src', 'widget.js'), 'utf8');

function loadShouldRenderLateOutput() {
  const start = widgetSrc.indexOf('function shouldRenderLateOutput');
  assert.notEqual(start, -1, 'shouldRenderLateOutput is defined in widget.js');
  const end = widgetSrc.indexOf('\n}\n', start);
  assert.notEqual(end, -1, 'shouldRenderLateOutput ends with a closing brace');
  const src = widgetSrc.slice(start, end + 3);
  return new Function('hasView', 'lastRenderedSignature', 'descriptiveScreen', 'stableViewSignature', 'lastGlobalsSignature', 'myAt', 'recentPreview', src + '; return shouldRenderLateOutput;');
}

// Signature stub: identical content gives an identical signature, different
// content (different question id / shownAt / status) gives a different one.
function signature(data) {
  return JSON.stringify([data.status, data.sessionId, data.question && data.question.questionId, data.question && data.question.shownAt, data.explanationMarkdown || null]);
}

const current = { sessionId: 'sess-1', questionId: 'q1', shownAt: 2000, status: 'descriptiveQuestion', screen: 'question' };
function oldOutput() {
  return { status: 'descriptiveQuestion', sessionId: 'sess-1', question: { questionId: 'q1', shownAt: 1000 } };
}
function newOutput() {
  return { status: 'descriptiveQuestion', sessionId: 'sess-1', question: { questionId: 'q2', shownAt: 3000 } };
}

test('late new question is redrawn when a view is already shown', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, signature(oldOutput()), current, signature, null, 0);
  assert.equal(fn(newOutput()), true);
});

test('old shownAt does not overwrite a newer display', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, signature(newOutput()), { sessionId: 'sess-1', questionId: 'q2', shownAt: 3000, status: 'descriptiveQuestion', screen: 'question' }, signature, null, 0);
  assert.equal(fn(oldOutput()), false);
});

test('already displayed identical content is not redrawn', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, signature(oldOutput()), current, signature, null, 0);
  assert.equal(fn(oldOutput()), false);
});

test('first view is rendered', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(false, null, null, signature, null, 0);
  assert.equal(fn(newOutput()), true);
});

test('descriptive reveal of the same question and shownAt is still rendered', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, signature(oldOutput()), current, signature, null, 0);
  const reveal = { status: 'descriptiveActions', sessionId: 'sess-1', explanationMarkdown: 'explanation', question: { questionId: 'q1', shownAt: 2000 } };
  assert.equal(fn(reveal), true);
});


test('stale globals delivered again after a standard result do not overwrite it', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const standard = { status: 'menu', sessionId: 'sess-1', menu: { prompt: 'next?', choices: ['next question'] } };
  // The old menu was rendered once via globals, then a standard result replaced it.
  const fn = shouldRender(true, signature(standard), current, signature, signature(oldOutput()), 0);
  assert.equal(fn(oldOutput()), false);
});

test('an old timestamp does not overwrite a newer display', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, signature(oldOutput()), current, signature, null, 5000);
  assert.equal(fn({ status: 'descriptiveQuestion', sessionId: 'sess-1', at: 1000, question: { questionId: 'q9', shownAt: 900 } }), false);
});

test('a new non-descriptive learning screen is redrawn', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, signature(oldOutput()), null, signature, null, 0);
  assert.equal(fn({ status: 'plan', sessionId: 'sess-1' }), true);
});

test('redraws a real result that arrives while a cached preview is shown, even with an older timestamp', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, null, null, signature, null, 5000, true);
  assert.equal(fn({ ...newOutput(), at: 4000 }), true);
});

test('redraws a real result that arrives while a cached preview is shown, even when its signature matches a recorded globals signature', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, null, null, signature, signature(newOutput()), 0, true);
  assert.equal(fn(newOutput()), true);
});

test('does not redraw the same content while a cached preview is shown', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const fn = shouldRender(true, signature(newOutput()), null, signature, null, 0, true);
  assert.equal(fn(newOutput()), false);
});

test('does not redraw an older descriptive item while a cached preview is shown', () => {
  const shouldRender = loadShouldRenderLateOutput();
  const current = { sessionId: 'sess-1', shownAt: 3000 };
  const fn = shouldRender(true, null, current, signature, null, 0, true);
  assert.equal(fn({ ...newOutput(), question: { questionId: 'q2', shownAt: 2000 } }), false);
});
