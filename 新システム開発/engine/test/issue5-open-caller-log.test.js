// Issue #5：記述式を「誰が開いたか」をサーバのログに残す（記名：Duet、2026-12-18）。
import test from "node:test";
import assert from "node:assert/strict";
import { handleRpc } from "../src/mcp.js";
import { widgetHtml } from "../src/widget-current.js";

const SID = "3aa35710-0218-49a9-b0e1-de982e1f516b";
const body = { status: "descriptiveQuestion", sessionId: SID, question: { questionId: "desc-2024-pm-21", year: 2024, section: "午後", number: 21, text: "問題文そのもの" } };

async function call(argsExtra, paramsExtra = {}, widget = true) {
  const logs = [];
  const original = console.log;
  console.log = (...a) => logs.push(a.join(" "));
  let res;
  try {
    res = await handleRpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "openDescriptiveQuestion", arguments: { sessionId: SID, year: 2024, section: "午後", number: 21, ...argsExtra }, ...paramsExtra } }, async () => ({ status: 200, body }), { widget });
  } finally { console.log = original; }
  const line = logs.find((l) => l.includes("open-descriptive-caller"));
  return { res, line, rec: line ? JSON.parse(line.slice(line.indexOf("{"))) : null, logs };
}

test("画面からの呼び出し：origin を整えて記録し、_meta は値を残さずキー名だけ", async () => {
  const origin = { via: "widget", frame: "ab12cd34", frameAgeSec: 41, seq: 2, action: "next-descriptive", trusted: true, pointer: "touch", msSinceTap: 120, shownQuestionId: "desc-2025-pm-22", callers: ["goDescriptiveNext", "HTMLButtonElement.onclick"], bridge: "rpc", extra: "捨てる" };
  const { res, rec, line } = await call({ origin }, { _meta: { "openai/userLocation": { city: "Matsudo" }, "openai/locale": "ja-JP" } });
  assert.equal(res.error, undefined);
  assert.ok(rec, "caller line");
  assert.equal(rec.sessionId, SID);
  assert.equal(rec.hasOrigin, true);
  assert.equal(rec.widgetConnection, true);
  assert.equal(rec.origin.action, "next-descriptive");
  assert.equal(rec.origin.trusted, true);
  assert.equal(rec.origin.frame, "ab12cd34");
  assert.deepEqual(rec.origin.callers, ["goDescriptiveNext", "HTMLButtonElement.onclick"]);
  assert.equal(rec.origin.extra, undefined);
  assert.deepEqual(rec.metaKeys, ["openai/userLocation", "openai/locale"]);
  assert.ok(!line.includes("Matsudo"));
  assert.ok(!line.includes("ja-JP"));
  assert.ok(!line.includes("問題文そのもの"));
  assert.equal(rec.questionId, "desc-2024-pm-21");
  assert.equal(rec.year, 2024);
  assert.equal(rec.number, 21);
  assert.equal(rec.area, "土地");
});

test("origin が無い呼び出し（AIのツール呼び出し）は hasOrigin=false", async () => {
  const { rec, logs } = await call({});
  assert.equal(rec.hasOrigin, false);
  assert.equal(rec.origin, null);
  assert.deepEqual(rec.metaKeys, []);
  assert.equal(rec.area, "土地");
  // 既存の記録行は形を変えない。
  assert.ok(logs.some((l) => l.includes("open-descriptive-question")));
});

test("おかしな origin は長さ・型を切りそろえる", async () => {
  const { rec } = await call({ origin: { action: "x".repeat(200), trusted: "yes", seq: "3", callers: ["a", 5, "b", "c", "d", "e"] } });
  assert.equal(rec.origin.action.length, 24);
  assert.equal(rec.origin.trusted, null);
  assert.equal(rec.origin.seq, null);
  assert.deepEqual(rec.origin.callers, ["a", "b", "c", "d"]);
});

test("配信する画面に呼び出し元の付与が1回ずつ入り、スクリプトとして読める", () => {
  const html = widgetHtml();
  const count = (s) => html.split(s).length - 1;
  assert.equal(count("var QLP_FRAME_ID = "), 1);
  assert.equal(count("if (name === 'openDescriptiveQuestion') args = qlpWithOpenOrigin(args);"), 1);
  assert.equal(count("qlpFrameShownQid = String(q && q.questionId || '');"), 1);
  const scripts = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length > 0);
  for (const s of scripts) assert.doesNotThrow(() => new Function(s));
});

test("問22は建物として記録する", async () => {
  const { rec } = await call({ number: 22 });
  assert.equal(rec.number, 22);
  assert.equal(rec.area, "建物");
  assert.equal(rec.hasOrigin, false);
});
