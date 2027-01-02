import test from 'node:test';
import assert from 'node:assert/strict';
import { openDescriptive } from '../src/app.js';
import { MemoryStore, sha256Hex } from '../src/store.js';

// 1x1 PNG (decodeAssets requires real PNG magic bytes for .png assets).
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SECTION = '\u5348\u5f8c\u306e\u90e8';
const QUESTION_TEXT = '\u7b2c21\u554f Look at the figure and answer.';
const pdfBytes = new TextEncoder().encode('fake-official-pdf-bytes-q21');

function parserResult(sha) {
  return {
    kind: 'descriptive', status: 'ready', year: 2025, section: SECTION, number: 21,
    questionSha256: sha, pageNumbers: [1],
    pages: { 'p1.png': PNG_B64 },
    diagrams: { 'f1.png': PNG_B64 },
    text: QUESTION_TEXT, gradingMode: 'none',
    layout: [
      { kind: 'text', text: QUESTION_TEXT },
      { kind: 'figure', file: 'f1.png', page: 1 },
    ],
  };
}

async function setup() {
  const sha = await sha256Hex(pdfBytes);
  const store = new MemoryStore();
  let parserCalls = 0;
  const parserFetch = async () => {
    parserCalls++;
    return { ok: true, status: 200, json: async () => parserResult(sha) };
  };
  const env = {
    STORE: store, PARSER_URL: 'https://parser.example.invalid', PARSER_TOKEN: 'parser-token',
    PARSER_VERSION: '0.8.2', parserFetch, fetchPdf: async () => pdfBytes,
    PUBLIC_BASE_URL: 'https://example.invalid',
  };
  const spec = { year: 2025, section: SECTION, number: 21, questionId: 'desc-2025-pm-21', url: 'https://example.invalid/q21.pdf', sha };
  const requested = { year: 2025, section: SECTION, number: 21 };
  return { sha, store, env, spec, requested, calls: () => parserCalls };
}

function figureUrl(view, sha) {
  return view.question.layout.find((block) => block.kind === 'figure').url;
}

test('openDescriptive reuses a saved parsed result for the same PDF SHA and question number', async () => {
  const { sha, store, env, spec, requested, calls } = await setup();
  const first = await openDescriptive(env, 'sess-cache-1', {}, 1000, requested, spec);
  assert.equal(calls(), 1);
  assert.equal(figureUrl(first, sha), `https://example.invalid/v1/diagram/${sha}/21/f1.png`);
  const second = await openDescriptive(env, 'sess-cache-1', {}, 2000, requested, spec);
  assert.equal(calls(), 1);
  assert.equal(second.status, 'descriptiveQuestion');
  assert.equal(figureUrl(second, sha), `https://example.invalid/v1/diagram/${sha}/21/f1.png`);
  const diagram = await store.get(`diagram/${sha}/21/f1.png`, 'arrayBuffer');
  assert.ok(diagram && diagram.byteLength > 0);
});

test('a parser version change busts the saved descriptive parse', async () => {
  const { sha, env, spec, requested, calls } = await setup();
  await openDescriptive(env, 'sess-cache-2', {}, 1000, requested, spec);
  assert.equal(calls(), 1);
  env.PARSER_VERSION = '0.8.3';
  const again = await openDescriptive(env, 'sess-cache-2', {}, 2000, requested, spec);
  assert.equal(calls(), 2);
  assert.equal(figureUrl(again, sha), `https://example.invalid/v1/diagram/${sha}/21/f1.png`);
});

test('a saved parse from before the layout revision is parsed again once', async () => {
  const { sha, store, env, spec, requested, calls } = await setup();
  await openDescriptive(env, 'sess-cache-3', {}, 1000, requested, spec);
  assert.equal(calls(), 1);
  const key = `descriptive-parsed/${sha}/21`;
  const { layoutRev, ...old } = await store.get(key, 'json');
  assert.equal(typeof layoutRev, 'number');
  await store.put(key, JSON.stringify(old));
  await openDescriptive(env, 'sess-cache-3', {}, 2000, requested, spec);
  assert.equal(calls(), 2);
  await openDescriptive(env, 'sess-cache-3', {}, 3000, requested, spec);
  assert.equal(calls(), 2);
});
