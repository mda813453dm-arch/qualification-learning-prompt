import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import { handle, overviewFor } from '../src/app.js';
import { widgetHtml } from '../src/widget-current.js';
import { T0 } from './helpers.js';

// 計画の分野順の先頭が記述式の分野なら、形式がミックスでも記述式から始める。
// 先頭が択一の分野なら従来どおり択一から始める。記述のみの従来動作は変えない。
function setup() {
  const env = { STORE: new MemoryStore(), API_TOKEN: 'plan-first-field-start-test', now: T0 };
  env.clock = () => env.now;
  const chat = 'e'.repeat(64);
  const call = async (method, path, value) => {
    const response = await handle(new Request('https://engine.example' + path, {
      method, headers: { authorization: 'Bearer ' + env.API_TOKEN,
        'content-type': 'application/json', 'x-qlp-host-chat': chat },
      body: value === undefined ? undefined : JSON.stringify(value),
    }), env);
    return { status: response.status, body: await response.json() };
  };
  return { env, call };
}

const FIELDS = overviewFor('land_surveyor').fields;
const DESCRIPTIVE_FIRST = [FIELDS[3], FIELDS[2], FIELDS[4], FIELDS[5], FIELDS[0], FIELDS[1]];
const MULTIPLE_CHOICE_FIRST = [FIELDS[2], FIELDS[3], FIELDS[4], FIELDS[5], FIELDS[0], FIELDS[1]];

async function startWithPlan(call, { orderedFields, questionPreference, startMode }) {
  const session = await call('POST', '/v1/sessions', { qualificationId: 'land_surveyor', sources: [] });
  assert.equal(session.status, 201, JSON.stringify(session.body));
  const { sessionId, learnerId } = session.body;
  const saved = await call('POST', '/v1/sessions/' + sessionId + '/plan', {
    orderedFields, methodChoice: 'balanced', reviewPreset: 'ai', startMode, questionPreference,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.orderedFields[0], orderedFields[0], 'the saved plan keeps the requested first field');
  assert.equal(saved.body.questionPreference, questionPreference);
  assert.equal(saved.body.startMode, startMode);
  const started = await call('POST', '/v1/study/start', { qualificationName: '土地家屋調査士', learnerId, sessionId });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  return started.body;
}

test('mix plan whose first field is descriptive starts with descriptive', async () => {
  const { call } = setup();
  const body = await startWithPlan(call, { orderedFields: DESCRIPTIVE_FIRST, questionPreference: 'any', startMode: 'standard' });
  assert.equal(body.startMode, 'descriptive');
});

test('mix plan whose first field is multiple-choice starts with multiple-choice', async () => {
  const { call } = setup();
  const body = await startWithPlan(call, { orderedFields: MULTIPLE_CHOICE_FIRST, questionPreference: 'any', startMode: 'standard' });
  assert.equal(body.startMode, 'standard');
});

test('descriptive-only plan still starts with descriptive', async () => {
  const { call } = setup();
  const body = await startWithPlan(call, { orderedFields: DESCRIPTIVE_FIRST, questionPreference: 'descriptive', startMode: 'descriptive' });
  assert.equal(body.startMode, 'descriptive');
});

// --- plan display ---
const widgetSrc = widgetHtml();
function sliceFunction(name) {
  const start = widgetSrc.indexOf('  function ' + name);
  assert.notEqual(start, -1, name + ' is defined in widget.js');
  const end = widgetSrc.indexOf('\n  function ', start + 1);
  assert.notEqual(end, -1, name + ' ends before the next function');
  return widgetSrc.slice(start, end);
}
function loadPlanFormat() {
  const scopeSrc = sliceFunction('descriptiveScopeNumber');
  const start = widgetSrc.indexOf('\nfunction hasDescriptiveFormat');
  assert.notEqual(start, -1, 'hasDescriptiveFormat is defined in widget.js');
  const effStart = widgetSrc.indexOf('function effectivePlanFormat', start);
  assert.notEqual(effStart, -1, 'effectivePlanFormat is defined in widget.js');
  const nextFn = widgetSrc.slice(effStart + 1).search(/\n  ?function /);
  assert.notEqual(nextFn, -1, 'effectivePlanFormat ends before the next function');
  const end = effStart + 1 + nextFn;
  const span = widgetSrc.slice(start, end);
  return new Function('wantsDescriptiveFirst', scopeSrc + '\n' + span + '\n; return { hasDescriptiveFormat, planFormatLabel, effectivePlanFormat, firstOrderedFieldIsDescriptive };')(() => false);
}
const OVERVIEW = { qualificationId: 'land_surveyor', name: '土地家屋調査士', fields: FIELDS };

test('plan display: mix plan with a descriptive first field starts with descriptive but stays a mix', () => {
  const { effectivePlanFormat, planFormatLabel } = loadPlanFormat();
  const eff = effectivePlanFormat({ questionPreference: 'any', formatDistribution: [50, 50], orderedFields: DESCRIPTIVE_FIRST }, OVERVIEW);
  assert.equal(eff.questionPreference, 'any');
  assert.equal(eff.startMode, 'descriptive');
  assert.equal(eff.descriptiveFirst, true);
  const label = planFormatLabel(eff);
  assert.ok(label.includes('ミックス'), label);
  assert.ok(label.includes('最初は記述式から'), label);
});

test('plan display: mix plan with a multiple-choice first field starts with multiple-choice', () => {
  const { effectivePlanFormat, planFormatLabel } = loadPlanFormat();
  const eff = effectivePlanFormat({ questionPreference: 'any', formatDistribution: [50, 50], orderedFields: MULTIPLE_CHOICE_FIRST }, OVERVIEW);
  assert.equal(eff.questionPreference, 'any');
  assert.equal(eff.startMode, 'standard');
  assert.equal(eff.descriptiveFirst, false);
  const label = planFormatLabel(eff);
  assert.ok(label.includes('ミックス'), label);
  assert.ok(!label.includes('最初は記述式から'), label);
});

test('plan display: descriptive-only plan is unchanged', () => {
  const { effectivePlanFormat, planFormatLabel } = loadPlanFormat();
  const eff = effectivePlanFormat({ questionPreference: 'descriptive', orderedFields: DESCRIPTIVE_FIRST }, OVERVIEW);
  assert.equal(eff.questionPreference, 'descriptive');
  assert.equal(eff.startMode, 'descriptive');
  assert.equal(eff.descriptiveFirst, true);
  assert.equal(planFormatLabel(eff), '記述のみ');
});
