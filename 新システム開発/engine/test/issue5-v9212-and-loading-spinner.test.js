import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRpc } from '../src/mcp.js';
import { widgetHtml as currentWidgetHtml, WIDGET_URI } from '../src/widget-current.js';

const V9212 = 'ui://qlp/question-v9212.html';
const V9213 = 'ui://qlp/question-v9213.html';
const V211 = 'ui://qlp/question-v211.html';
async function readResource(uri) {
  return handleRpc({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri } }, async () => {}, { widget: true });
}
test('v9212は今の画面（現行ウィジェットHTML）を返す', async () => {
  assert.equal(WIDGET_URI, V9213);
  const res = await readResource(V9212);
  assert.equal(res.result.contents[0].uri, V9212);
  assert.equal(res.result.contents[0].text, currentWidgetHtml());
  assert.match(res.result.contents[0].text, /2026-12-06\.9213/);
  assert.equal(res.result.contents[0].text.includes('2026-12-06.9212'), false);
});
test('v9212以外のlegacy URIは現行版と別画面のままである', async () => {
  const res = await readResource(V211);
  assert.notEqual(res.result.contents[0].text, currentWidgetHtml());
  const list = await handleRpc({ jsonrpc: '2.0', id: 2, method: 'resources/list', params: {} }, async () => {}, { widget: true });
  assert.ok(list.result.resources.some((r) => r.uri === V9212));
  assert.ok(list.result.resources.some((r) => r.uri === V211));
});
test('読み込み表示に共通の回転スピナーがある', () => {
  const html = currentWidgetHtml();
  assert.ok(html.includes('.qlp-spinner{'));
  assert.ok(html.includes('@keyframes qlp-spin'));
  assert.ok(html.includes('<p><span class="qlp-spinner" aria-hidden="true"></span>学習画面を読み込んでいます…</p>'));
  assert.ok(html.includes('<div id="restoreLoading" class="notice" role="status"><span class="qlp-spinner" aria-hidden="true"></span>読み込んでいます…</div>'));
  assert.ok(html.includes('<span class="qlp-busy-spinner qlp-spinner" aria-hidden="true"></span>'));
  const embedded = html.split('<script>')[1].split('</script>')[0];
  assert.ok(embedded.includes('<div id="descriptiveNextStatus" class="notice" role="status" aria-live="polite"><span class="qlp-spinner" aria-hidden="true"></span>次の記述式を読み込んでいます…</div>'));
  assert.ok(embedded.includes('<div id="restoreLoading" class="notice" role="status"><span class="qlp-spinner" aria-hidden="true"></span>読み込んでいます…</div>'));
});
test('読み込み文言は変わらない', () => {
  const html = currentWidgetHtml();
  assert.ok(html.includes('学習画面を読み込んでいます…'));
  assert.ok(html.includes('読み込んでいます…'));
  assert.ok(html.includes('次の記述式を読み込んでいます…'));
});
