import test from 'node:test';
import assert from 'node:assert/strict';
import { importHandoff, SCHEMA } from '../src/handoff.js';
const PLAN = {
  examDate: null,
  fieldWeights: {},
  orderedFields: ['field-a', 'field-b'],
  methodChoice: 'balanced',
  reviewPreset: 'ai',
  reviewIntervalsMinutes: [1440, 4320],
  questionPreference: 'descriptive',
  startMode: 'descriptive',
  formatDistribution: null,
  revision: 1,
};
test('handoff import preserves the descriptive plan', () => {
  const text = JSON.stringify({
    schema: SCHEMA,
    qualificationId: 'land_surveyor',
    learnerId: 'testlearner1',
    questions: [],
    plan: PLAN,
  });
  const state = importHandoff(text, { now: 1780000000000 });
  assert.equal(state.plan.startMode, 'descriptive');
  assert.equal(state.plan.questionPreference, 'descriptive');
  assert.deepEqual(state.plan.orderedFields, ['field-a', 'field-b']);
  assert.equal(state.plan.reviewPreset, 'ai');
  assert.equal(state.plan.revision, 1);
});
