import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overviewFor } from '../src/app.js';
import { widgetHtml } from '../src/widget-current.js';

// 問題2の再現テスト: 記述式の開始で不要な問題選択をさせられる。
// 午前免除あり・計画の先頭が午後の部（土地の記述）のとき、選択画面を挟まず
// 問21（土地の記述式）を直接開く。選択画面が出る経路でも午前の問11と
// 建物の問22を選択肢に出さない。開始ボタンは通常の文言のまま。

const FIELDS = overviewFor('land_surveyor').fields;
const DESCRIPTIVE_FIRST = [FIELDS[3], FIELDS[2], FIELDS[4], FIELDS[5], FIELDS[0], FIELDS[1]];
const widgetSrc = widgetHtml();

function sliceWidgetFunction(name) {
  const start = widgetSrc.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' is defined in the widget');
  const ends = [widgetSrc.indexOf('\nfunction ', start + 1), widgetSrc.indexOf('\n  function ', start + 1)].filter((x) => x !== -1);
  assert.ok(ends.length, name + ' ends before the next function');
  return widgetSrc.slice(start, Math.min(...ends));
}

function loadDescriptiveHelpers() {
  const names = ['descriptiveScopeNumber', 'descriptiveMenuQuestions', 'descriptivePlanNumbers', 'descriptiveMorningExempt', 'descriptivePlanFirstNumber', 'descriptiveVisibleQuestions'];
  const src = names.map(sliceWidgetFunction).join('\n');
  return new Function(src + '\n; return { descriptiveScopeNumber, descriptiveMenuQuestions, descriptivePlanNumbers, descriptiveMorningExempt, descriptivePlanFirstNumber, descriptiveVisibleQuestions };')();
}

function withWidgetGlobals(profile, overview, orderedFields, fn) {
  const savedProfile = globalThis.onboardProfile;
  const savedOverview = globalThis.onboardOv;
  const savedDraft = globalThis.draftPlan;
  globalThis.onboardProfile = profile;
  globalThis.onboardOv = overview;
  globalThis.draftPlan = () => ({ orderedFields });
  try {
    return fn();
  } finally {
    if (savedProfile === undefined) delete globalThis.onboardProfile; else globalThis.onboardProfile = savedProfile;
    if (savedOverview === undefined) delete globalThis.onboardOv; else globalThis.onboardOv = savedOverview;
    if (savedDraft === undefined) delete globalThis.draftPlan; else globalThis.draftPlan = savedDraft;
  }
}

test('概要は午前免除の除外分野を公開する', () => {
  assert.deepEqual(overviewFor('land_surveyor').exemptionExcludeFields, [FIELDS[0], FIELDS[1]]);
});

test('計画の先頭が土地の記述で午前免除ありなら先頭の問番号は21', () => {
  const h = loadDescriptiveHelpers();
  assert.equal(h.descriptiveScopeNumber(FIELDS[3]), 21);
  assert.equal(h.descriptiveScopeNumber(FIELDS[1]), 11);
  assert.equal(h.descriptiveScopeNumber(FIELDS[4]), 22);
  withWidgetGlobals({ exemption: 'confirmed' }, { exemptionExcludeFields: [FIELDS[0], FIELDS[1]] }, DESCRIPTIVE_FIRST, () => {
    assert.equal(h.descriptiveMorningExempt(), true);
    assert.equal(h.descriptivePlanFirstNumber(), 21);
    assert.deepEqual(h.descriptivePlanNumbers(DESCRIPTIVE_FIRST), [21]);
    assert.deepEqual(h.descriptiveVisibleQuestions(null, null), [21]);
  });
});

test('選択画面が出る経路でも午前の問題と建物の問題は選択肢に無い', () => {
  const h = loadDescriptiveHelpers();
  assert.deepEqual(h.descriptiveMenuQuestions(null, [21], true), [21]);
  assert.deepEqual(h.descriptiveMenuQuestions(null, [21], false), [21]);
  assert.deepEqual(h.descriptiveMenuQuestions(null, null, true), [21, 22]);
  assert.deepEqual(h.descriptiveMenuQuestions(null, null, false), [11, 21, 22]);
});

test('計画開始は選択画面を挟まず先頭分野の問題を直接開く', () => {
  assert.ok(widgetSrc.includes("if (planFirstNumber) { await openDescriptiveByNumber(planFirstNumber, 2025); return; }"), 'plan start opens the first descriptive question directly');
  assert.ok(widgetSrc.includes("if (firstDescNumber) { studyField = field; saveIds(); openDescriptiveByNumber(firstDescNumber, 2025).catch(function(){ diag('descriptive_open_failed'); showDescriptiveMenu(2025); }); return; }"), 'field start opens its descriptive question directly');
  assert.ok(widgetSrc.includes('descriptiveMenuAllowedNumbers = resumeNumbers; showDescriptiveMenu(2025, null, null);'), 'resume narrows the menu to the plan fields');
});

test('計画画面の開始ボタンは形式によらず通常の文言のまま', () => {
  assert.ok(!widgetSrc.includes('学習を開始して記述式を選ぶ'), 'two-stage start label is gone');
  assert.ok(widgetSrc.includes('この学習計画で始める'), 'standard start label is present');
});
