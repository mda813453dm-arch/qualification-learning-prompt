import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { overviewFor } from '../src/app.js';

const FIELDS = overviewFor('land_surveyor').fields;
const widgetSrc = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'widget.js'), 'utf8');

function sliceWidgetFunction(src, name){
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('missing widget function: ' + name);
  const ends = [src.indexOf('\nfunction ', start + 1), src.indexOf('\n  function ', start + 1)].filter(function(i){ return i !== -1; });
  const end = ends.length ? Math.min.apply(null, ends) : src.length;
  return src.slice(start, end);
}

function loadDescriptiveNext(){
  const code = ['descriptiveScopeNumber', 'descriptiveMorningExempt', 'descriptiveOrderedNumbers', 'descriptiveNextNumber', 'descriptiveSupportedYears', 'descriptiveShownKey', 'descriptiveHistoryKeys', 'descriptiveNextTarget', 'descriptiveResetShownHistory', 'descriptiveSeedShownHistory', 'descriptiveMarkShown'].map(function(name){ return sliceWidgetFunction(widgetSrc, name); }).concat(['async ' + sliceWidgetFunction(widgetSrc, 'goDescriptiveNext')]).join('\n');
  return new Function(code + '; return { descriptiveScopeNumber: descriptiveScopeNumber, descriptiveMorningExempt: descriptiveMorningExempt, descriptiveOrderedNumbers: descriptiveOrderedNumbers, descriptiveNextNumber: descriptiveNextNumber, descriptiveSupportedYears: descriptiveSupportedYears, descriptiveShownKey: descriptiveShownKey, descriptiveHistoryKeys: descriptiveHistoryKeys, descriptiveNextTarget: descriptiveNextTarget, descriptiveResetShownHistory: descriptiveResetShownHistory, descriptiveSeedShownHistory: descriptiveSeedShownHistory, descriptiveMarkShown: descriptiveMarkShown, goDescriptiveNext: goDescriptiveNext };')();
}

const helpers = loadDescriptiveNext();
let capturedCalls = [];
let rendered = null;

function withWidgetGlobals(profile, overview, orderedFields, fn){
  globalThis.onboardProfile = profile;
  globalThis.onboardOv = overview;
  globalThis.onboardQv = overview;
  globalThis.draftPlan = function(){ return { orderedFields: orderedFields }; };
  globalThis.requireCurrentDescriptive = async function(){ return true; };
  globalThis.state = { sessionId: 'test-session' };
  globalThis.app = { insertAdjacentHTML: function(){} };
  capturedCalls = [];
  rendered = null;
  globalThis.callTool = async function(name, args){ capturedCalls.push({ name: name, args: args }); return { status: 'descriptiveQuestion', number: args.number }; };
  globalThis.render = function(v){ rendered = v; };
  return fn();
}

const EXEMPT_PROFILE = { exemption: 'confirmed' };
const EXEMPT_OVERVIEW = { exemptionExcludeFields: [FIELDS[0], FIELDS[1]] };
const NO_EXEMPT_PROFILE = { exemption: 'none' };
const NO_EXEMPT_OVERVIEW = { exemptionExcludeFields: [] };

test('(a) with morning exemption, next descriptive never goes to Q11', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [FIELDS[1], FIELDS[3], FIELDS[4]], async function(){
    assert.equal(helpers.descriptiveMorningExempt(), true);
    assert.deepEqual(helpers.descriptiveOrderedNumbers(), [21, 22]);
    assert.equal(helpers.descriptiveNextNumber(22), 21);
    assert.equal(helpers.descriptiveNextNumber(21), 22);
    assert.equal(helpers.descriptiveNextNumber(11), 21);
    await helpers.goDescriptiveNext({ number: 22, year: 2025 });
    assert.equal(capturedCalls.length, 1);
    assert.equal(capturedCalls[0].name, 'openDescriptiveQuestion');
    assert.equal(capturedCalls[0].args.number, 21);
    assert.notEqual(capturedCalls[0].args.number, 11);
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(capturedCalls[1].args.number, 21);
    assert.equal(capturedCalls[1].args.year, 2024);
    assert.notEqual(capturedCalls[1].args.number, 22);
  });
});

test('(b) with a plan, next follows the plan descriptive order', async function(){
  const plan = [FIELDS[4], FIELDS[3], FIELDS[1]];
  await withWidgetGlobals(NO_EXEMPT_PROFILE, NO_EXEMPT_OVERVIEW, plan, async function(){
    assert.deepEqual(helpers.descriptiveOrderedNumbers(), [22, 21, 11]);
    assert.equal(helpers.descriptiveNextNumber(22), 21);
    assert.equal(helpers.descriptiveNextNumber(21), 11);
    assert.equal(helpers.descriptiveNextNumber(11), 22);
    await helpers.goDescriptiveNext({ number: 22, year: 2025 });
    assert.equal(capturedCalls[0].args.number, 21);
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(capturedCalls[1].args.number, 11);
    await helpers.goDescriptiveNext({ number: 11, year: 2025 });
    assert.equal(capturedCalls[2].args.number, 22);
    assert.equal(capturedCalls[2].args.year, 2024);
  });
});

test('(b) with a plan and morning exemption, Q11 is skipped in plan order', async function(){
  const plan = [FIELDS[4], FIELDS[1], FIELDS[3]];
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, plan, async function(){
    assert.deepEqual(helpers.descriptiveOrderedNumbers(), [22, 21]);
    assert.equal(helpers.descriptiveNextNumber(22), 21);
    assert.equal(helpers.descriptiveNextNumber(21), 22);
    await helpers.goDescriptiveNext({ number: 22, year: 2025 });
    assert.equal(capturedCalls[0].args.number, 21);
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(capturedCalls[1].args.number, 22);
    assert.equal(capturedCalls[1].args.year, 2024);
  });
});

test('(c) without exemption and without a plan, Q11 stays in plan order and the next question crosses years', async function(){
  await withWidgetGlobals(NO_EXEMPT_PROFILE, NO_EXEMPT_OVERVIEW, [], async function(){
    assert.deepEqual(helpers.descriptiveOrderedNumbers(), [11, 21, 22]);
    assert.equal(helpers.descriptiveNextNumber(11), 21);
    assert.equal(helpers.descriptiveNextNumber(21), 22);
    assert.equal(helpers.descriptiveNextNumber(22), 11);
    await helpers.goDescriptiveNext({ number: 11, year: 2025 });
    assert.equal(capturedCalls[0].args.number, 21);
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(capturedCalls[1].args.number, 22);
    await helpers.goDescriptiveNext({ number: 22, year: 2025 });
    assert.equal(capturedCalls[2].args.number, 11);
    assert.equal(capturedCalls[2].args.year, 2024);
  });
});
test('(d) after every descriptive question is shown, the next question wraps to the first one', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [FIELDS[1], FIELDS[3], FIELDS[4]], async function(){
    const expected = [];
    for (let y = 2025; y >= 2010; y--) expected.push(y + '-21', y + '-22');
    expected.shift();
    expected.push('2025-21');
    let q = { number: 21, year: 2025 };
    const seen = [];
    for (let i = 0; i < expected.length; i++) {
      await helpers.goDescriptiveNext(q);
      const last = capturedCalls[capturedCalls.length - 1];
      seen.push(last.args.year + '-' + last.args.number);
      q = { number: last.args.number, year: last.args.year };
    }
    assert.deepEqual(seen, expected);
  });
});
