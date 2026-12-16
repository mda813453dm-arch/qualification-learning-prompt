import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { widgetHtml } from '../src/widget.js';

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

const FNS = [
  'descriptiveVerifyErrorText', 'isDescriptiveStaleError', 'adoptNewerDescriptiveShownAt',
  'fetchNewerDescriptiveShownAt', 'showDescriptiveVerifyNotice', 'requireCurrentDescriptive',
].map((n) => extract(embedded, n)).join('\n');

function buildContext(verifyImpl, snapshotImpl) {
  const diags = [];
  const notices = [];
  const calls = [];
  const ctx = {
    console,
    state: { sessionId: 's1', question: null },
    diag: (stage, detail) => { diags.push({ stage, detail }); },
    obsoleteCalls: 0,
    obsoleteDescriptive: function () { ctx.obsoleteCalls++; },
    app: { insertAdjacentHTML: (_pos, html) => { notices.push(html); } },
    callTool: async (name, args) => {
      calls.push([name, args]);
      if (name === 'verifyCurrentDescriptive') return verifyImpl(args);
      if (name === 'getStudySnapshot') return snapshotImpl ? snapshotImpl(args) : null;
      throw new Error(`unexpected tool ${name}`);
    },
  };
  vm.createContext(ctx);
  vm.runInContext(FNS, ctx);
  return { ctx, diags, notices, calls };
}

const Q22 = () => ({ questionId: 'desc-2025-22', year: 2025, number: 22, shownAt: 100 });
const verified = (q) => ({ status: 'descriptiveCurrentVerified', questionId: q.questionId, shownAt: q.shownAt });

async function runRequire(ctx, q) {
  ctx.q = q;
  return vm.runInContext('requireCurrentDescriptive(q)', ctx);
}

test('issue5: same question with only a newer shownAt proceeds to the next question', async () => {
  let verifyCalls = 0;
  const { ctx, diags, calls } = buildContext(async (args) => {
    verifyCalls++;
    if (args.shownAt === 100) throw new Error('409 DESCRIPTIVE_ACTIONS_STALE');
    if (args.shownAt === 200) return verified({ questionId: 'desc-2025-22', shownAt: 200 });
    throw new Error(`unexpected shownAt ${args.shownAt}`);
  }, async () => ({ status: 'descriptiveQuestion', question: { questionId: 'desc-2025-22', shownAt: 200 } }));
  const q = Q22();
  ctx.state.question = q;
  const ok = await runRequire(ctx, q);
  assert.equal(ok, true);
  assert.equal(q.shownAt, 200, 'server shownAt is adopted');
  assert.equal(ctx.obsoleteCalls, 0, 'old view must not be shown');
  assert.equal(verifyCalls, 2, 'verify is retried once with the adopted shownAt');
  assert.ok(diags.some((d) => d.stage === 'descriptive_verify_shownat_adopted'), 'adoption is recorded in diag');
  assert.ok(calls.some(([n]) => n === 'getStudySnapshot'), 'snapshot is consulted to learn the server shownAt');
});

test('issue5: verify returning a newer shownAt for the same question also adopts it', async () => {
  let verifyCalls = 0;
  const { ctx } = buildContext(async (args) => {
    verifyCalls++;
    if (args.shownAt === 100) return { status: 'descriptiveCurrentVerified', questionId: 'desc-2025-22', shownAt: 200 };
    return verified({ questionId: 'desc-2025-22', shownAt: 200 });
  });
  const q = Q22();
  ctx.state.question = q;
  const ok = await runRequire(ctx, q);
  assert.equal(ok, true);
  assert.equal(q.shownAt, 200);
  assert.equal(ctx.obsoleteCalls, 0);
  assert.equal(verifyCalls, 2);
});

test('issue5: a genuinely different question on the server still shows the old view', async () => {
  const { ctx, diags } = buildContext(async () => {
    throw new Error('409 DESCRIPTIVE_ACTIONS_STALE');
  }, async () => ({ status: 'descriptiveQuestion', question: { questionId: 'desc-2025-23', shownAt: 300 } }));
  const q = Q22();
  const ok = await runRequire(ctx, q);
  assert.equal(ok, false);
  assert.equal(ctx.obsoleteCalls, 1);
  assert.equal(q.shownAt, 100, 'shownAt must not be adopted from another question');
  assert.ok(diags.some((d) => d.stage === 'descriptive_verify_failed' && d.detail.reason === 'stale'));
});

test('issue5: stale with no newer shownAt on the server still shows the old view', async () => {
  const { ctx } = buildContext(async () => {
    throw new Error('409 DESCRIPTIVE_ACTIONS_STALE');
  }, async () => ({ status: 'descriptiveQuestion', question: { questionId: 'desc-2025-22', shownAt: 100 } }));
  const q = Q22();
  const ok = await runRequire(ctx, q);
  assert.equal(ok, false);
  assert.equal(ctx.obsoleteCalls, 1);
});

test('issue5: a transient failure is retried once and then stops visibly, not as the old view', async () => {
  let verifyCalls = 0;
  const { ctx, diags, notices } = buildContext(async () => {
    verifyCalls++;
    throw new Error('fetch failed');
  });
  const q = Q22();
  const ok = await runRequire(ctx, q);
  assert.equal(ok, false);
  assert.equal(verifyCalls, 2, 'verify is tried exactly twice');
  assert.equal(ctx.obsoleteCalls, 0, 'a transient failure must not silently show the old view');
  assert.equal(notices.length, 1, 'the user sees a notice');
  assert.ok(diags.some((d) => d.stage === 'descriptive_verify_failed' && d.detail.reason === 'transient'));
});

test('issue5: a transient failure that recovers on retry proceeds', async () => {
  let verifyCalls = 0;
  const { ctx } = buildContext(async (args) => {
    verifyCalls++;
    if (verifyCalls === 1) throw new Error('fetch failed');
    return verified({ questionId: 'desc-2025-22', shownAt: args.shownAt });
  });
  const q = Q22();
  const ok = await runRequire(ctx, q);
  assert.equal(ok, true);
  assert.equal(verifyCalls, 2);
  assert.equal(ctx.obsoleteCalls, 0);
});

test('issue5: a mismatched questionId in the verify reply shows the old view', async () => {
  const { ctx, diags } = buildContext(async () => ({
    status: 'descriptiveCurrentVerified', questionId: 'desc-2025-23', shownAt: 100,
  }));
  const q = Q22();
  const ok = await runRequire(ctx, q);
  assert.equal(ok, false);
  assert.equal(ctx.obsoleteCalls, 1);
  assert.ok(diags.some((d) => d.stage === 'descriptive_verify_mismatch'));
});
