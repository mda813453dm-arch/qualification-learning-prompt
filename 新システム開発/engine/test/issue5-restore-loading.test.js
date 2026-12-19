import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml } from '../src/widget.js';
import { widgetHtml as currentWidgetHtml } from '../src/widget-current.js';

// Duet reproduction test issue5-restore-loading: reopening ("resume in this frame") the same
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
  const nodes = new Map();
 const app = elementStub();
 app.insertAdjacentHTML = (pos, html) => { const m = html.match(/id="([^"]+)"/); if (!m) return; const id = m[1]; nodes.set(id, { id, html, textContent: '', remove() { nodes.delete(id); } }); };
const ctx = {
    console,
    window: {},
    document: { getElementById: (id) => nodes.get(id) || ((id === 'reopenStudy' || id === 'recoverStudy') ? elementStub() : null), querySelector: () => null, hidden: false },
    localStorage: { removeItem: () => {}, getItem: () => null, setItem: () => {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    state: { sessionId: 's1', question: null, next: null, answered: false },
    app,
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
  return { ctx, renders, diags, nodes };
}

const snapshotQ22 = { status: 'descriptiveQuestion', restored: true, question: { questionId: 'desc-2025-22', year: 2025, number: 22, shownAt: 100 } };
const snapshotQ23 = { status: 'descriptiveQuestion', restored: true, question: { questionId: 'desc-2025-23', year: 2025, number: 23, shownAt: 300 } };

test('issue5-restore-loading: initial html shows the loading notice', () => {
  const notice = '<div id="restoreLoading" class="notice" role="status"><span class="qlp-spinner" aria-hidden="true"></span>読み込んでいます…</div>';
  assert.ok(widgetHtml().includes(notice));
  assert.ok(currentWidgetHtml().includes(notice));
});

test('issue5-restore-loading: loading notice is shown while the snapshot is being fetched', async () => {
  const { ctx, nodes } = buildRestoreContext(snapshotQ22, { lastRenderedSignature: 'last-drawn-view' });
  let resolveSnapshot;
  const pending = new Promise((resolve) => { resolveSnapshot = resolve; });
  ctx.callTool = () => pending;
  const restore = vm.runInContext('restoreFromServer(true)', ctx);
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  assert.ok(nodes.has('restoreLoading'), 'loading notice should be shown while fetching');
  const loading = nodes.get('restoreLoading');
  assert.ok(loading.html.includes('class="notice" role="status"'));
  assert.ok(loading.html.includes('読み込んでいます…'));
  resolveSnapshot(snapshotQ22);
  assert.equal(await restore, true);
  assert.ok(!nodes.has('restoreLoading'), 'loading notice should be gone after render');
});

test('issue5-restore-loading: loading notice is removed when restore fails', async () => {
  const { ctx, nodes } = buildRestoreContext(snapshotQ22, { lastRenderedSignature: 'last-drawn-view' });
  ctx.callTool = async () => { throw new Error('snapshot failed'); };
  await vm.runInContext('restoreFromServer(true)', ctx);
  assert.ok(!nodes.has('restoreLoading'), 'loading notice should not remain after failure');
  assert.ok(nodes.has('restoreError'), 'existing error notice should be shown instead');
  assert.ok(nodes.get('restoreError').textContent.includes('復元できませんでした'));
});
