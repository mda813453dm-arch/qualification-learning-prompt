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
  const code = ['descriptiveScopeNumber', 'descriptiveMorningExempt', 'descriptiveOrderedNumbers', 'descriptiveNextNumber', 'descriptiveSupportedYears', 'descriptiveShownKey', 'descriptiveHistoryKeys', 'descriptiveNextTarget', 'descriptiveResetShownHistory', 'descriptiveSeedShownHistory', 'descriptiveMarkShown', 'descriptiveNavSetBusy'].map(function(name){ return sliceWidgetFunction(widgetSrc, name); }).concat(['async ' + sliceWidgetFunction(widgetSrc, 'goDescriptiveNext')]).join('\n');
  return new Function(code + '; return { descriptiveScopeNumber: descriptiveScopeNumber, descriptiveMorningExempt: descriptiveMorningExempt, descriptiveOrderedNumbers: descriptiveOrderedNumbers, descriptiveNextNumber: descriptiveNextNumber, descriptiveSupportedYears: descriptiveSupportedYears, descriptiveShownKey: descriptiveShownKey, descriptiveHistoryKeys: descriptiveHistoryKeys, descriptiveNextTarget: descriptiveNextTarget, descriptiveResetShownHistory: descriptiveResetShownHistory, descriptiveSeedShownHistory: descriptiveSeedShownHistory, descriptiveMarkShown: descriptiveMarkShown, descriptiveNavSetBusy: descriptiveNavSetBusy, goDescriptiveNext: goDescriptiveNext };')();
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
  delete globalThis.document;
  return fn();
}

const EXEMPT_PROFILE = { exemption: 'confirmed' };
const EXEMPT_OVERVIEW = { exemptionExcludeFields: [FIELDS[0], FIELDS[1]] };
const NO_EXEMPT_PROFILE = { exemption: 'none' };
const NO_EXEMPT_OVERVIEW = { exemptionExcludeFields: [] };
const ALL_YEARS = [];
for (let y = 2025; y >= 2007; y--) ALL_YEARS.push(y);

function lastCall(){ return capturedCalls[capturedCalls.length - 1]; }
function key(call){ return call.args.year + '-' + call.args.number; }

// 画面のボタン3つと「読み込み中」表示を最小限に再現する
function fakeDocument(){
  const nodes = {};
  const row = {
    insertAdjacentHTML: function(pos, html){
      const m = /id="([^"]+)"/.exec(html);
      if (m) nodes[m[1]] = { id: m[1], html: html, parentNode: row };
    },
    removeChild: function(node){ delete nodes[node.id]; }
  };
  ['nextDescriptive', 'backDescriptive', 'returnMcq'].forEach(function(id){
    nodes[id] = { id: id, disabled: false, textContent: id === 'nextDescriptive' ? '次の記述式へ' : id, parentNode: row };
  });
  return { getElementById: function(id){ return nodes[id] || null; }, nodes: nodes };
}

test('(a) with morning exemption, Q21 stays Q21 and Q22 stays Q22 in another year', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [FIELDS[1], FIELDS[3], FIELDS[4]], async function(){
    await helpers.goDescriptiveNext({ number: 22, year: 2025 });
    assert.equal(capturedCalls.length, 1);
    assert.equal(capturedCalls[0].name, 'openDescriptiveQuestion');
    assert.deepEqual([capturedCalls[0].args.number, capturedCalls[0].args.year, capturedCalls[0].args.section], [22, 2024, '午後の部']);
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.deepEqual([capturedCalls[1].args.number, capturedCalls[1].args.year], [21, 2024]);
  });
});

test('(b) the plan field order is not used: every number keeps its own number', async function(){
  const plan = [FIELDS[4], FIELDS[3], FIELDS[1]];
  await withWidgetGlobals(NO_EXEMPT_PROFILE, NO_EXEMPT_OVERVIEW, plan, async function(){
    assert.deepEqual(helpers.descriptiveOrderedNumbers(), [22, 21, 11]);
    await helpers.goDescriptiveNext({ number: 22, year: 2025 });
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    await helpers.goDescriptiveNext({ number: 11, year: 2025 });
    assert.deepEqual(capturedCalls.map(key), ['2024-22', '2024-21', '2024-11']);
    assert.equal(capturedCalls[2].args.section, '午前の部');
  });
});

test('(c) Q11 (no morning exemption) goes to Q11 of another year, never to Q21/Q22', async function(){
  await withWidgetGlobals(NO_EXEMPT_PROFILE, NO_EXEMPT_OVERVIEW, [], async function(){
    let q = { number: 11, year: 2025 };
    for (let i = 0; i < 3; i++) { await helpers.goDescriptiveNext(q); q = { number: lastCall().args.number, year: lastCall().args.year }; }
    assert.deepEqual(capturedCalls.map(key), ['2024-11', '2023-11', '2022-11']);
  });
});

test('(d) years are 2025 down to 2007 (19 per number)', function(){
  const years = helpers.descriptiveSupportedYears();
  assert.equal(years.length, 19);
  assert.equal(years[0], 2025);
  assert.equal(years[years.length - 1], 2007);
  assert.ok(years.includes(2009) && years.includes(2008));
});

test('(e) after every year of the same number is shown, it wraps to the newest year (2025) and continues', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [FIELDS[1], FIELDS[3], FIELDS[4]], async function(){
    const expected = ALL_YEARS.slice(1).map(function(y){ return y + '-21'; }).concat(['2025-21', '2024-21']);
    let q = { number: 21, year: 2025 };
    for (let i = 0; i < expected.length; i++) {
      await helpers.goDescriptiveNext(q);
      q = { number: lastCall().args.number, year: lastCall().args.year };
    }
    assert.deepEqual(capturedCalls.map(key), expected);
  });
});

test('(f) starting in the middle, the wrap still goes to 2025 first', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    let q = { number: 22, year: 2018 };
    for (let i = 0; i < 19; i++) { await helpers.goDescriptiveNext(q); q = { number: lastCall().args.number, year: lastCall().args.year }; }
    const seen = capturedCalls.map(key);
    assert.deepEqual(seen.slice(0, 11), [2017,2016,2015,2014,2013,2012,2011,2010,2009,2008,2007].map(function(y){ return y + '-22'; }));
    assert.deepEqual(seen.slice(11, 18), [2025,2024,2023,2022,2021,2020,2019].map(function(y){ return y + '-22'; }));
    assert.equal(seen[18], '2025-22');
  });
});

test('(g) wrapping one number does not erase the shown record of the other number', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    await helpers.goDescriptiveNext({ number: 22, year: 2025 });
    let q = { number: 21, year: 2025 };
    for (let i = 0; i < 19; i++) { await helpers.goDescriptiveNext(q); q = { number: lastCall().args.number, year: lastCall().args.year }; }
    assert.equal(key(lastCall()), '2025-21');
    assert.equal(state.descriptiveShownKeys['2025-22'], true);
    await helpers.goDescriptiveNext({ number: 22, year: 2024 });
    assert.equal(key(lastCall()), '2023-22');
  });
});

test('(h) server history marks shown years for the same number only', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    const history = { a: { year: 2024, number: 21 }, b: { year: 2025, number: 22 }, c: { year: 2023, number: 21 } };
    await helpers.goDescriptiveNext({ number: 21, year: 2025, descriptiveHistory: history });
    assert.equal(key(lastCall()), '2022-21');
    await helpers.goDescriptiveNext({ number: 22, year: 2024, descriptiveHistory: history });
    assert.equal(key(lastCall()), '2023-22');
  });
});

test('(i) loading: buttons are disabled and a status is shown while loading; a second press opens nothing', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    const doc = fakeDocument();
    globalThis.document = doc;
    let release;
    const gate = new Promise(function(r){ release = r; });
    globalThis.callTool = async function(name, args){ capturedCalls.push({ name: name, args: args }); await gate; return { status: 'descriptiveQuestion', number: args.number }; };
    const first = helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(doc.nodes.nextDescriptive.disabled, true);
    assert.equal(doc.nodes.backDescriptive.disabled, true);
    assert.equal(doc.nodes.returnMcq.disabled, true);
    assert.equal(doc.nodes.nextDescriptive.textContent, '次の記述式を読み込んでいます…');
    assert.ok(doc.nodes.descriptiveNextStatus, 'status shown');
    assert.match(doc.nodes.descriptiveNextStatus.html, /role="status"/);
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    await new Promise(function(r){ setTimeout(r, 0); });
    release();
    await first;
    assert.equal(capturedCalls.length, 1);
    assert.equal(state.descriptiveNextBusy, false);
    assert.ok(rendered);
  });
});

test('(j) loading: on failure the buttons come back and the status is removed', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    const doc = fakeDocument();
    globalThis.document = doc;
    let notices = 0;
    globalThis.app = { insertAdjacentHTML: function(){ notices++; } };
    globalThis.callTool = async function(name, args){ capturedCalls.push({ name: name, args: args }); throw new Error('network'); };
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(notices, 1);
    assert.equal(doc.nodes.nextDescriptive.disabled, false);
    assert.equal(doc.nodes.backDescriptive.disabled, false);
    assert.equal(doc.nodes.returnMcq.disabled, false);
    assert.equal(doc.nodes.nextDescriptive.textContent, '次の記述式へ');
    assert.equal(doc.nodes.descriptiveNextStatus, undefined);
    assert.equal(state.descriptiveNextBusy, false);
    globalThis.callTool = async function(name, args){ capturedCalls.push({ name: name, args: args }); return { status: 'descriptiveQuestion', number: args.number }; };
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(capturedCalls.length, 2);
  });
});

test('(k) loading: when the current question cannot be verified, nothing is opened and the busy flag is cleared', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    globalThis.requireCurrentDescriptive = async function(){ return false; };
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(capturedCalls.length, 0);
    assert.equal(state.descriptiveNextBusy, false);
  });
});

test('(l) the wrap skips the year that is on screen: from 2024, the 19th press goes to 2024 only after 2025', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    let q = { number: 21, year: 2024 };
    for (let i = 0; i < 19; i++) { await helpers.goDescriptiveNext(q); q = { number: lastCall().args.number, year: lastCall().args.year }; }
    const seen = capturedCalls.map(key);
    assert.equal(seen[16], '2007-21');
    assert.equal(seen[17], '2025-21');
    assert.equal(seen[18], '2024-21');
    capturedCalls = [];
    state.descriptiveShownKeys = {}; state.descriptiveShownSeeded = true;
    for (const y of ALL_YEARS.slice(1)) state.descriptiveShownKeys[y + '-21'] = true;
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(key(lastCall()), '2024-21');
  });
});

test('(m) loading: when render keeps the old screen, the buttons come back', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    const doc = fakeDocument();
    globalThis.document = doc;
    globalThis.render = function(v){ rendered = v; };
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(doc.nodes.nextDescriptive.disabled, false);
    assert.equal(doc.nodes.nextDescriptive.textContent, '次の記述式へ');
    assert.equal(doc.nodes.descriptiveNextStatus, undefined);
  });
});

test('(n) loading: when render replaces the screen, the new buttons are left as they are', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    const doc = fakeDocument();
    globalThis.document = doc;
    const fresh = { id: 'nextDescriptive', disabled: false, textContent: '次の記述式へ', parentNode: null };
    globalThis.render = function(v){ rendered = v; doc.nodes.nextDescriptive = fresh; delete doc.nodes.descriptiveNextStatus; };
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(doc.getElementById('nextDescriptive'), fresh);
    assert.equal(state.descriptiveNextBusy, false);
  });
});

test('(o) loading: render throwing or verify failing restores the buttons', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    let doc = fakeDocument();
    globalThis.document = doc;
    globalThis.render = function(){ throw new Error('render'); };
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(doc.nodes.nextDescriptive.disabled, false);
    doc = fakeDocument();
    globalThis.document = doc;
    globalThis.requireCurrentDescriptive = async function(){ return false; };
    await helpers.goDescriptiveNext({ number: 21, year: 2025 });
    assert.equal(doc.nodes.returnMcq.disabled, false);
    assert.equal(doc.nodes.descriptiveNextStatus, undefined);
  });
});

test('(p) a question without a valid number opens nothing and keeps every shown record', async function(){
  await withWidgetGlobals(EXEMPT_PROFILE, EXEMPT_OVERVIEW, [], async function(){
    state.descriptiveShownKeys = { '2025-21': true, '2025-22': true };
    await helpers.goDescriptiveNext({ year: 2025 });
    assert.equal(capturedCalls.length, 0);
    assert.deepEqual(Object.keys(state.descriptiveShownKeys).sort(), ['2025-21', '2025-22']);
    assert.equal(state.descriptiveNextBusy, false);
  });
});
