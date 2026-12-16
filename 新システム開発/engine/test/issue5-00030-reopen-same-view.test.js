import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml } from '../src/widget.js';

// Duet reproduction test issue5-00030: reopening ("resume in this frame") the same
// question must redraw it, and reopening a different question must redraw it too.
// The AI-shared page with the full original text could not be fetched from this
// environment, so this file reproduces the same behaviour against widget.js.
// Incident 2026-12-16 18:58: Q22 was open, "resume in this frame" did nothing
// because lastRenderedSignature still held the last drawn view and render()
// discarded the redraw as the same view.

const embedded = widgetHtml().split('<script>')[1].split('</script>')[0];

function extract(src, name) {
  const re = new RegExp(`(?:async\\s+)?function ${name}\\s*\\(`);
  const m = re.exec(src);
  assert.ok(m, `function ${name} not found in widget.js`);
  const start = m.index;
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error(`unbalanced braces in ${name}`);
}

const RESTORE_FNS = ['restoreGuardAction', 'restoreFromServer'].map((n) => extract(embedded, n)).join('\n');
const RENDER_FNS = ['stableViewSignature', 'render'].map((n) => extract(embedded, n)).join('\n');

function elementStub() {
  return {
    disabled: false, textContent: '', isConnected: false, hidden: false,
    classList: { add: () => {}, remove: () => {}, contains: () => false, toggle: () => {} },
    style: {}, dataset: {},
    insertAdjacentHTML: () => {}, appendChild: () => {}, remove: () => {},
    querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
    addEventListener: () => {}, setAttribute: () => {}, focus: () => {},
  };
}

function buildRestoreContext(snapshot, opts = {}) {
  const renders = [];
  const diags = [];
  const ctx = {
    console,
    window: {},
    document: { getElementById: (id) => ((id === 'reopenStudy' || id === 'recoverStudy') ? elementStub() : null), querySelector: () => null, hidden: false },
    localStorage: { removeItem: () => {}, getItem: () => null, setItem: () => {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    state: { sessionId: 's1', question: null, next: null, answered: false },
    app: elementStub(),
    hasView: opts.hasView ?? false,
    locked: false,
    restoring: false,
    myAt: 0,
    recentPreview: opts.recentPreview ?? false,
    lastRenderedSignature: opts.lastRenderedSignature ?? null,
    manualRestoreInProgress: false,
    studyLid: null,
    foregroundTransitionDepth: 0,
    restoringAtTransition: 0,
    foregroundTransitionSequence: 0,
    lastForegroundTransitionAt: 0,
    diag: (stage, detail) => { diags.push({ stage, detail }); },
    claimFirstFrame: () => true,
    descriptiveStorageKey: (sid) => `desc-${sid}`,
    loadIds: () => ({ lid: null }),
    render: (data) => { renders.push(data); },
    saveRecentView: () => {},
    callTool: async (name) => {
      assert.equal(name, 'getStudySnapshot');
      return snapshot;
    },
  };
  vm.createContext(ctx);
  vm.runInContext(RESTORE_FNS, ctx);
  return { ctx, renders, diags };
}

const snapshotQ22 = { status: 'descriptiveQuestion', restored: true, question: { questionId: 'desc-2025-22', year: 2025, number: 22, shownAt: 100 } };
const snapshotQ23 = { status: 'descriptiveQuestion', restored: true, question: { questionId: 'desc-2025-23', year: 2025, number: 23, shownAt: 300 } };

test('issue5-00030: manual reopen clears the rendered signature so the same question is redrawn', async () => {
  const { ctx, renders } = buildRestoreContext(snapshotQ22, { lastRenderedSignature: 'last-drawn-view' });
  const ok = await vm.runInContext('restoreFromServer(true)', ctx);
  assert.equal(ok, true);
  assert.equal(ctx.lastRenderedSignature, null, 'manual restore must clear lastRenderedSignature');
  assert.equal(ctx.manualRestoreInProgress, false, 'manual flag is reset after render');
  assert.equal(renders.length, 1, 'the restored view is rendered');
  assert.equal(renders[0].question.questionId, 'desc-2025-22');
});

test('issue5-00030: automatic restore without a recent preview keeps the rendered signature', async () => {
  const { ctx, renders } = buildRestoreContext(snapshotQ22, { lastRenderedSignature: 'last-drawn-view', recentPreview: false });
  const ok = await vm.runInContext('restoreFromServer(false)', ctx);
  assert.equal(ok, true);
  assert.equal(ctx.lastRenderedSignature, 'last-drawn-view', 'automatic restore must keep the suppression');
  assert.equal(renders.length, 1);
});

test('issue5-00030: automatic restore after a recent preview still clears the signature', async () => {
  const { ctx } = buildRestoreContext(snapshotQ22, { lastRenderedSignature: 'last-drawn-view', recentPreview: true });
  await vm.runInContext('restoreFromServer(false)', ctx);
  assert.equal(ctx.lastRenderedSignature, null);
});

test('issue5-00030: a different question has a different view signature, so it is redrawn', () => {
  const ctx = { console, diag: () => {}, state: { sessionId: 's1', question: null, answered: false } };
  vm.createContext(ctx);
  vm.runInContext(extract(embedded, 'stableViewSignature'), ctx);
  ctx.a = snapshotQ22;
  ctx.b = snapshotQ23;
  assert.notEqual(
    vm.runInContext('stableViewSignature(a)', ctx),
    vm.runInContext('stableViewSignature(b)', ctx),
    'Q22 and Q23 views must not share a signature, so render() cannot discard Q23 as the same view',
  );
  assert.equal(vm.runInContext('stableViewSignature(a)', ctx), vm.runInContext('stableViewSignature(a)', ctx));
});

test('issue5-00030: render() records when it discards the same restored view, including manual', () => {
  const diags = [];
  const ctx = {
    console,
    document: { getElementById: () => elementStub(), querySelector: () => null, hidden: false },
    app: elementStub(),
    sourceManagerOpen: false,
    state: { sessionId: 's1', question: { questionId: 'desc-2025-22', shownAt: 100 }, answered: false },
    lastLearningView: null,
    hasView: true,
    lastRenderedSignature: null,
    manualRestoreInProgress: false,
    licensedPollGeneration: 0,
    attachmentPollGeneration: 0,
    customsPollGeneration: 0,
    lessonPollGeneration: 0,
    confirmationPollGeneration: 0,
    stamp: () => {},
    locked: false,
    diag: (stage, detail) => { diags.push({ stage, detail }); },
  };
  vm.createContext(ctx);
  vm.runInContext(RENDER_FNS, ctx);
  ctx.view = snapshotQ22;
  ctx.lastRenderedSignature = vm.runInContext('stableViewSignature(view)', ctx);
  ctx.manualRestoreInProgress = true;
  vm.runInContext('render(view)', ctx);
  assert.equal(diags.length, 1, 'the discarded redraw is recorded once');
  assert.equal(diags[0].stage, 'render_skipped_same_view');
  assert.equal(diags[0].detail.manual, true, 'the record says the discard happened during a manual restore');
  assert.equal(diags[0].detail.questionId, 'desc-2025-22');
});
