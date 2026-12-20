'use strict';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'widget.js'), 'utf8');

function extract(name) {
  let start = src.indexOf('function ' + name);
  assert.ok(start >= 0, name + ' not found in widget.js');
  if (src.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0;
  let i = src.indexOf('{', start);
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('unbalanced braces in ' + name);
}

function run(code, ctx) {
  const context = vm.createContext(ctx);
  vm.runInContext(code, context);
  return context;
}

function fakeEl() {
  return { textContent: '', classList: { remove: () => {}, add: () => {}, toggle: () => {} }, style: {}, remove: () => {}, setAttribute: () => {}, disabled: false, onclick: null };
}

function makeRestoreCtx() {
  const ctx = {
    window: {},
    document: { getElementById: (id) => (id === 'studyScopeChoices' || id === 'reopenStudy' || id === 'recoverStudy' ? null : fakeEl()), hidden: false, hasFocus: () => true },
    localStorage: { removeItem: () => {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    locked: false,
    restoring: false,
    hasView: true,
    recentPreview: false,
    lastRenderedSignature: null,
    manualRestoreInProgress: false,
    myAt: 0,
    renderFocusTurn: 0,
    foregroundTransitionDepth: 0,
    foregroundTransitionSequence: 0,
    restoringAtTransition: 0,
    lastForegroundTransitionAt: 0,
    studyLid: null,
    currentInput: { qualificationId: 'q1' },
    state: { sessionId: 's1', question: null, answered: false, next: null, explanation: '', showAnswer: false, mode: 'study', answer: '', selected: null },
    app: { classList: { remove: () => {} }, style: {}, insertAdjacentHTML: () => {} },
    input: () => ({ sessionId: 's1' }),
    openaiOutput: () => ({}),
    loadIds: () => ({ sid: 's1', lid: 's1' }),
    showRecovery: () => {},
    callTool: async () => ({ status: 'restored', question: null }),
    restoreGuardAction: () => 'keep',
    diag: () => {},
    claimFirstFrame: () => true,
    descriptiveStorageKey: () => 'descriptive-key',
    qlpSpin: () => {},
    render: () => { ctx.rendered = true; },
    scrollUp: () => { ctx.scrollCalls = (ctx.scrollCalls || 0) + 1; },
    saveRecentView: () => {},
    scrollCalls: 0,
    rendered: false,
  };
  return ctx;
}

async function runRestore(ctx, manual, opts) {
  run(extract('restoreFromServer'), ctx);
  return ctx.restoreFromServer(manual, opts);
}

describe('issue5 restore scroll: poll must not scroll, explicit restore must', () => {
  test('studyViewPoll passes a poll marker to restoreFromServer', () => {
    const ctx = {
      document: { getElementById: () => null, hidden: false, hasFocus: () => true },
      ownedSession: true,
      locked: false,
      sourceManagerOpen: false,
      bridgeReady: true,
      restoring: false,
      lastLocalInteractionAt: 0,
      setTimeout: () => 0,
      restoreFromServer: (manual, opts) => { ctx.restoreArgs = [manual, opts]; },
    };
    run(extract('studyViewPoll'), ctx);
    ctx.studyViewPoll();
    assert.ok(ctx.restoreArgs, 'studyViewPoll should call restoreFromServer');
    assert.equal(ctx.restoreArgs[0], false);
    assert.ok(ctx.restoreArgs[1] && ctx.restoreArgs[1].fromPoll === true, 'poll restore must be marked { fromPoll: true }');
  });

  test('restore via poll does not scroll up', async () => {
    const ctx = makeRestoreCtx();
    const ok = await runRestore(ctx, false, { fromPoll: true });
    assert.equal(ok, true, 'restore should succeed');
    assert.equal(ctx.rendered, true, 'restore should render');
    assert.equal(ctx.scrollCalls, 0, 'poll restore must not scroll up');
  });

  test('explicit restore scrolls up when render was skipped', async () => {
    const ctx = makeRestoreCtx();
    const ok = await runRestore(ctx, true);
    assert.equal(ok, true, 'restore should succeed');
    assert.equal(ctx.scrollCalls, 1, 'explicit restore must scroll up once');
  });

  test('resume (fromResume) restore scrolls up when render was skipped', async () => {
    const ctx = makeRestoreCtx();
    const ok = await runRestore(ctx, false, { fromResume: true });
    assert.equal(ok, true, 'restore should succeed');
    assert.equal(ctx.scrollCalls, 1, 'fromResume restore must scroll up once');
  });

  test('return from background scrolls up once and consumes the mark', async () => {
    const ctx = makeRestoreCtx();
    ctx.window.__qlpScrollOnResume = true;
    const ok = await runRestore(ctx, false);
    assert.equal(ok, true, 'restore should succeed');
    assert.equal(ctx.scrollCalls, 1, 'return-from-background restore must scroll up once');
    assert.equal(ctx.window.__qlpScrollOnResume, false, 'the resume mark must be consumed');
  });

  test('plain non-manual restore does not scroll up', async () => {
    const ctx = makeRestoreCtx();
    const ok = await runRestore(ctx, false);
    assert.equal(ok, true, 'restore should succeed');
    assert.equal(ctx.scrollCalls, 0, 'a plain restore must not scroll up on its own');
  });

  test('explicit restore does not scroll a second time when render already drew', async () => {
    const ctx = makeRestoreCtx();
    ctx.render = () => { ctx.renderFocusTurn += 1; ctx.rendered = true; };
    const ok = await runRestore(ctx, true);
    assert.equal(ok, true, 'restore should succeed');
    assert.equal(ctx.rendered, true, 'restore should render');
    assert.equal(ctx.scrollCalls, 0, 'render already scrolls on a fresh draw, so restore must not scroll again');
  });
});

describe('issue5 spinner: no undefined-variable spinner calls', () => {
  test('readPublishedLesson spins the refresh button variable', () => {
    const code = extract('readPublishedLesson');
    const refresh = code.slice(code.indexOf("getElementById('refreshLesson')"), code.indexOf("getElementById('refreshLesson')") + 400);
    assert.ok(refresh.includes('qlpSpin(b)'), 'readPublishedLesson must spin b');
    assert.ok(!refresh.includes('qlpSpin(button)'), 'readPublishedLesson must not spin the undefined button');
  });

  test('checkExp spins the check button variable', () => {
    const start = src.indexOf("getElementById('checkExp')");
    assert.ok(start >= 0, 'checkExp handler not found');
    const code = src.slice(start, start + 1500);
    assert.ok(code.includes('qlpSpin(b)'), 'checkExp handler must spin b');
    assert.ok(!code.includes('qlpSpin(button)'), 'checkExp handler must not spin the undefined button');
  });

  test('itemMenu does not spin an undefined notice after the explanation request', () => {
    const code = extract('itemMenu');
    assert.ok(!code.includes('qlpSpin(notice)'), 'itemMenu must not call qlpSpin(notice)');
  });

  test('source manager spins the element looked up by id', () => {
    assert.ok(src.includes("qlpSpin(document.getElementById('sourceManageStatus'))"), 'must use getElementById for sourceManageStatus');
    assert.ok(!src.includes('qlpSpin(sourceManageStatus)'), 'must not rely on the window named element');
  });

  test('registration status spins only while parsing or waiting for confirmation', () => {
    const code = extract('updateLicensedStatus');
    assert.ok(code.includes('running.length || staged.length'), 'spinner must be limited to parsing / waiting states');
    const spinAt = code.indexOf('qlpSpin(notice)');
    assert.ok(spinAt > 0, 'updateLicensedStatus must still spin while parsing or waiting');
    const guardAt = code.indexOf('running.length || staged.length');
    assert.ok(guardAt >= 0 && guardAt < spinAt, 'the spinner call must sit under the parsing / waiting guard');
  });

  test('lesson practice error notice receives its error flag in scope', () => {
    const code = extract('showMenu');
    assert.ok(code.includes('function(message, error)'), 'the practice error callback must take an error flag');
    const notify = extract('openPracticeAfterLesson');
    assert.ok(/notify\([^)]*,\s*true\)/.test(notify), 'the error path must pass the error flag to its notify callback');
  });
});

// Follow-up to 00038: the direct scrollUp() at the visibilitychange /
// pageshow return points (present up to 00036) was dropped, so returning
// from another app did not scroll up when restoreFromServer returned
// early (keep/skip for an unanswered question, restoreIdle, fetch error).
// These tests run the real return handlers together with the real
// restoreFromServer in the keep path; they fail on 00038 (scrollCalls 0)
// and pass once the direct scrollUp() lines are restored. The
// __qlpScrollOnResume mark must keep being set as well.
describe('issue5 resume scroll: direct scrollUp on return', () => {
  function makeResumeCtx() {
    const ctx = makeRestoreCtx();
    // Unanswered multiple-choice question on screen: restoreGuardAction
    // returns 'keep', so restoreFromServer returns before its own scroll.
    ctx.state.question = { questionId: 'q1' };
    ctx.state.answered = false;
    const handlers = {};
    ctx.document.addEventListener = (name, fn) => { handlers[name] = fn; };
    ctx.window.addEventListener = (name, fn) => { handlers[name] = fn; };
    const start = src.indexOf("document.addEventListener('visibilitychange'");
    assert.ok(start >= 0, 'visibilitychange handler found');
    const pageshowAt = src.indexOf("window.addEventListener('pageshow'", start);
    assert.ok(pageshowAt > start, 'pageshow handler found');
    const end = src.indexOf('\n  });', pageshowAt);
    assert.ok(end > pageshowAt, 'pageshow handler end found');
    run('var wasHidden = false;\n' + extract('restoreFromServer') + '\n' + src.slice(start, end + 6), ctx);
    return { ctx, handlers };
  }
  async function settle() {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  test('visibilitychange return scrolls up with an unanswered question (keep path)', async () => {
    const { ctx, handlers } = makeResumeCtx();
    ctx.document.hidden = true;
    handlers.visibilitychange();
    assert.equal(ctx.scrollCalls, 0, 'hiding does not scroll');
    ctx.document.hidden = false;
    handlers.visibilitychange();
    await settle();
    assert.equal(ctx.scrollCalls, 1, 'returning from another app scrolls up even though restore keeps the question');
    assert.ok(ctx.window.__qlpScrollOnResume === true, 'resume mark is still set');
  });

  test('pageshow (persisted) return scrolls up with an unanswered question (keep path)', async () => {
    const { ctx, handlers } = makeResumeCtx();
    handlers.pageshow({ persisted: true });
    await settle();
    assert.equal(ctx.scrollCalls, 1, 'bfcache return scrolls up even though restore keeps the question');
    assert.ok(ctx.window.__qlpScrollOnResume === true, 'resume mark is still set');
  });
});
