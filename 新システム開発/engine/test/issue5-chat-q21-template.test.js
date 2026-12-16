import test from "node:test";
import assert from "node:assert/strict";
import { handleRpc } from "../src/mcp.js";
import { readFileSync } from "node:fs";
import { WIDGET_URI, widgetHtml } from "../src/widget-current.js";
const SID = "3aa35710-0218-49a9-b0e1-de982e1f516b";
const descriptiveBody = { status: "descriptiveQuestion", sessionId: SID,
question: { year: 2025, section: "午後の部", number: 21 } };
async function callApi(method, path, body) {
  assert.match(path, /descriptive/);
  return { status: 200, body: descriptiveBody };
}
test("tools/list template", async () => {
  const res = await handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, callApi, { widget: true });
  const tool = res.result.tools.find((t) => t.name === "openDescriptiveQuestion");
  assert.ok(tool);
  assert.equal(tool._meta["openai/outputTemplate"], WIDGET_URI);
  assert.equal(tool._meta.ui.resourceUri, WIDGET_URI);
  const mc = res.result.tools.find((t) => t.name === "nextQuestion");
  assert.equal(mc._meta["openai/outputTemplate"], undefined);
});
test("tools/call descriptive", async () => {
  const args = { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "openDescriptiveQuestion", arguments: { sessionId: SID, year: 2025, section: "\u5348\u5f8c\u306e\u90e8", number: 21 } } };
  const res = await handleRpc(args, callApi, { widget: true });
  assert.equal(res.error, undefined);
  const view = res.result.structuredContent; assert.ok(view, JSON.stringify(res).slice(0,800));
  assert.equal(view.status, "descriptiveQuestion");
  assert.equal(view.number, 21);
  assert.ok(widgetHtml().includes("descriptiveQuestion"));
test("itemStart saved startMode", () => {
  const src = readFileSync(new URL("../src/widget.js", import.meta.url), "utf8");
  const start = src.indexOf("function itemStart");
  const body = src.slice(start, start + 5000);
  assert.ok(body.includes("r.startMode === 'descriptive'"));
});
});

test("openDescriptiveQuestion は問題文を含めず引数と応答状態を記録し、表示済みと言わない", async () => {
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => logs.push(args.join(" "));
  let res;
  try {
    res = await handleRpc(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "openDescriptiveQuestion", arguments: { sessionId: SID, year: 2025, section: "午後", number: 21 } } },
      async () => ({ status: 200, body: { status: "descriptiveQuestion", sessionId: SID, question: { questionId: "desc-2025-pm-21", year: 2025, section: "午後", number: 21, layout: [{ kind: "figure", file: "f1.png", url: "https://example.invalid/v1/diagram/abc123/21/f1.png", page: 1 }, { kind: "figure", file: "f2.png", url: "/v1/diagram/abc123/21/f2.png", page: 1 }, { kind: "text", text: "Q21" }], text: "問題文そのもの", shownAt: 123 } } }),
      { widget: true },
    );
  } finally {
    console.log = originalLog;
  }
  assert.equal(res.error, undefined);
  const line = logs.find((l) => l.includes("open-descriptive-question"));
  assert.ok(line, logs.join("\n"));
  const recorded = JSON.parse(line.slice(line.indexOf("{")));
  assert.deepEqual(recorded, { year: 2025, section: "午後", number: 21, status: "descriptiveQuestion", questionId: "desc-2025-pm-21", diagramBlockCount: 2, diagramHttpsCount: 1, diagramUrlsAbsolute: false });
  assert.ok(!line.includes("問題文そのもの"));
  assert.ok(!line.includes("v1/diagram/"));
  assert.ok(!line.includes("example.invalid"));
  const modelText = (res.result.content || []).map((c) => c.text || "").join("\n");
  assert.match(modelText, /学習画面へ送った/);
  assert.match(modelText, /切り替わらなければ知らせてほしい/);
  assert.ok(!modelText.includes("学習画面に表示済み"));
});
