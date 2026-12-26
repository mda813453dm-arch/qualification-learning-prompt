# 学習エンジン（T4）

AIアプリから呼ばれる学習エンジン。出題順・正誤・復習・次問はここで決め、AIは返ってきた内容を表示するだけにする
（AI裁量排除、文書61）。Google Cloud の Cloud Run で動き、保存は Firestore（分解結果・セッション）と
Cloud Storage（図のPNG）を使う（方針7：2026年10月15日、Cloudflare から Google へ統一）。

## ChatGPT アプリの空白画面の切り分け（2026-10-19）

- `src/widget.js` の UI 通信は MCP Apps の `ui/initialize`（`2026-01-26`）→応答→`ui/notifications/initialized`→結果受信の順。MCP サーバー自体の `initialize` のバージョンとは別である。
- `window.openai.toolOutput` に要約・空オブジェクトだけが入っていても UI 初期化を省かない。旧 `window.openai` API は互換経路として残す。
- MIME は公式仕様の `text/html;profile=mcp-app` を維持。`text/html+skybridge` への変更は未実施。CSP の通信先を広げていない（ツールはホストブリッジを通り、図はエンジンのオリジンから取得）。
- 静的HTMLに見出しと読み込み案内を置く。初期化は5秒、データ待ちは10秒で案内へ移行する。後から正常な結果が届けば描画する。操作の通信期限は20秒で、自動再送しない。
- 診断は画面専用の `reportUiEvent`。固定の到達点と画面版だけを記録し、利用コード・学習内容・セッションIDは送らない。画面を再生成するテンプレートも付けない。
- 旧診断 `showMenu(kind=diag_*)` は公開スキーマの列挙値に無いため、ホスト側で拒否され得る。旧ログが0件という事実だけで JavaScript 未実行とは断定できない。
- `widget_ui.bridge_ready` は標準通信初期化の完了、`legacy_ready` は旧ブリッジ経路、`render_*` は描画処理への到達を表す。診断失敗は学習画面の描画を止めない。
- 回帰試験：`test/widget-bridge.test.js` は厳格なホスト模擬、`test/widget-browser.mjs` は Chromium / WebKit の375px実DOMで、免除→状況→文面送信→回答→採点→メニュー→引継ぎ全文を確認する。後者は `.github/workflows/widget-browser-test.yml` で実行。本番依存は増やさない。
- **これらは iPhone の ChatGPT アプリ内部での実機試験ではない。** 配置後に接続情報を更新し、新しい会話で確認する。まだ灰色なら、同版のWeb表示との比較と到達点ログでクライアント描画・通信・データの層を分ける。静的HTMLすら見えない場合も、アプリ側不具合と即断しない。
- 画面なしの代替（未実装案）：エンジンが現在の質問・固定番号一覧・ステップIDを返し、回答番号とIDをサーバーで照合してから次へ進む。範囲外・古いステップ・独自の選択肢は拒否する。モデルの表示文そのものの完全な固定は保証できないが、仕様外の回答で学習が進むことをエンジンで防げる。

公式資料：[UI quickstart](https://developers.openai.com/plugins/build/app-quickstart)、[UI bridge](https://developers.openai.com/plugins/build/chatgpt-ui)、[metadata](https://developers.openai.com/plugins/reference)。

## Claude 用の入口と、文章だけの入口（2026-12-26、記名：Duet）

同じエンジンに、入口を2つ足した。`/app`（ChatGPT）と `/mcp` の応答は変えていない。

| 入口 | 使うAI | 作り | 主なファイル |
|---|---|---|---|
| `/claude/<鍵>` | Claude（学習画面つき） | ChatGPT用の画面に、違いだけを重ねる。画面の操作は `uiCall` 1つにまとめ、AIの道具一覧には出さない | `src/claude-host.js`・`src/widget-claude.js` |
| `/ai/<鍵>` | 学習画面が出ないAI | サーバーが「画面の文章＋番号の選択肢」を作り、AIは番号を返すだけ | `src/text-host.js`・`src/text-view.js` |

- 鍵は `hostKey(API_TOKEN, 'claude' | 'ai')`。`/app` の鍵とも主のトークンとも別で、互いに使えない。`/mcp` の鍵は主のトークンそのものなので、誰にも渡さない。
- 接続URLは `scripts/print-host-urls.mjs` で、手元の端末にだけ出す。GitHub Actions などの記録に出さない。
- PDFの追加には、まだ対応していない。要る資格では理由を示し、AIの確認問題と、ChatGPT版からの引継ぎを案内する。
- `src/widget.js` の文を変えて `widget-claude.js` の置き換え先が見つからなくなると、組み立ての時点でエラーになる（`test/host-entries.test.js` で気づける）。
- `/ai` の画面の控えは `textview/<番号>` に26時間置く。60分以上たった返事は、引継ぎと同じ手順で開き直してから扱う。
- 試験：`test/host-entries.test.js`。本物の Claude・iPhone・Duet・Muse では未確認。

## 合格条件との対応（設計計画 82_T1 §7）

| 条件 | 確かめているテスト |
|---|---|
| 5. 24時間以内は取り直さない | `test/cache-ingest.test.js`「24時間以内の2回目は…」 |
| 5. 期限後は取り直す | 同「24時間を過ぎたら…」「期限後に公式PDFが差し替わっていたら…」 |
| 5. 差し替えられた公式PDFの問は出題しない | 同「引継ぎで再開したとき…」「24時間の控えの間に…」「指定のSHA-256と違う…」 |
| 6. 問番号・本文・正答の誤結合なし | `test/engine-worker.test.js`「出題中と違う問番号の回答は採点しない」 |
| 6. 採点済みを採点保留へ戻さない | 同「採点済みの問に再回答しても…」 |
| 6. 通常採点で再検索しない | 同「経路B：…保存データを読み直さない」（採点中の読み出しがセッション1件だけであることを確認） |

```bash
cd engine && npm install && npm test   # Google のライブラリを入れてから実行
```

経路B（分解サーバー）まで通しで確かめるとき（任意）：

```bash
PORT=8090 PARSER_TOKEN=pt python3 -m qlp_parser.server &          # parser/ で実行
NO_PROXY=127.0.0.1 QLP_PARSER_URL=http://127.0.0.1:8090 QLP_PARSER_TOKEN=pt \
  QLP_REAL_ADAPTER=surveyor QLP_REAL_QID=q063 QLP_REAL_YEAR=2026 QLP_REAL_Q=Q.pdf QLP_REAL_A=A.pdf \
  node --test engine/test/route-b-real.test.js
```

**分かっている課題：** OCRが要る測量士補は、分解サーバーの処理に約45秒かかり、その間エンジンの1回の呼び出しも待たされる
（手元の確認で約50秒）。AIアプリ側の待ち時間の上限に掛かるおそれがあるので、T2（AIアプリでの検証）で確かめる。

本物の分解結果で通しで確かめるとき（任意）：

```bash
python3 -m qlp_parser.cli --adapter surveyor --year 2026 --section main \
  --question-pdf Q.pdf --question-url https://... --answer-pdf A.pdf --answer-url https://... \
  --assets-dir out/ > out.json        # parser/ で実行
QLP_REAL_JSON=out.json QLP_REAL_ASSETS=out QLP_REAL_Q=Q.pdf QLP_REAL_A=A.pdf node --test engine/test/real-result.test.js
```

## 仕組み

- **24時間保存**（`src/cache.js`・`src/gcp-store.js`）：分解結果・図のPNG・公式PDFのSHA-256の控えを保存する。
  期限はプログラムが判定し、Firestore の TTL（`expireAt`、26時間）とバケットのライフサイクル（2日で削除）は掃除用。
  図は Firestore の1件1MiBの上限を超えることがある（測量士補R8問21の航空写真で約2.1MB）ため Cloud Storage に置く。キーに利用者IDは入れない。PDF本体は保存しない。
- **取り込み**（`src/ingest.js`）：公式PDFを取得 → SHA-256 → 保存があれば使う → 無ければ分解 → 検査 → 保存。
  1回の呼び出しで時間の許す分だけ進め（既定15秒）、20秒を過ぎると利用者向けの案内文を付ける。
  1つのPDFが失敗しても、ほかは続ける。届いた分解結果は経路を問わず検査し、形の崩れた問はその問だけ外す。
- **分解の経路**（`src/parser-client.js`）
  - 経路A：`PARSER_URL` が無いとき。アプリが分解して `POST /v1/jobs/:qid/sources/:index/result` で送る。
    エンジンは公式PDFのSHA-256と照合してから受け取る。
  - 経路B：`PARSER_URL` があるとき。Cloud Run の分解サーバー（T5）に公式PDFを渡す。
- **出題・採点**（`src/engine.js`）：出題時に正答と出典を控え、採点はその控えだけで行う。出題に正答は入れない。
  OCRで読んだ問には「読み違いがある場合がある・原本は公式PDF」の案内を付ける。
- **引継ぎ**（`src/handoff.js`）：問題本文を入れない `qlp-handoff-v1`。再開時に公式PDFのSHA-256を照合し、
  差し替え・削除された問は出題せず理由を返す。

## API（`src/app.js`、Cloud Run の入口は `src/server.js`）

図の取得以外は `Authorization: Bearer <API_TOKEN>` が必要。

| メソッド・パス | 内容 |
|---|---|
| `GET /p` 以下 | プロンプトだけで使う方式（トークン不要）。AIアプリが開く学習画面。仕組みは `../83_プロンプトだけで使う方式.md` |
| `POST /v1/sessions` | `{qualificationId, sources:[{adapter, year, section, questionUrl, answerUrl}], plan}` 取り込み開始・セッション作成 |
| `POST /v1/sessions/:id/next` | 次の問（`status`: question / waiting / finished） |
| `POST /v1/sessions/:id/answer` | `{questionId, value, confidence}` 採点 |
| `GET /v1/sessions/:id/handoff` | 引継ぎデータ |
| `POST /v1/handoff/import` | `{handoff, sources}` 引継ぎから再開 |
| `GET /v1/jobs/:qid` | 取り込みの状況（進める） |
| `POST /v1/jobs/:qid/sources/:index/result` | 経路A：分解結果 `{result, assets:{file: base64}}` |
| `GET /v1/figure/:qsha/:pv/:file` | 図のPNG（トークン不要） |
| `POST /mcp`（または `/mcp/<API_TOKEN>`） | MCP の入口（Claude・Perplexity などのカスタムコネクタ用）。ツールは startSession など6つ（`src/mcp.js`）、接続版プロンプトを instructions として渡す |

公式PDFは https だけ受け付け、取り込み元は1回40件まで。

## 公開の手順（未実施）

東京リージョン（asia-northeast1）の例。トークンは Secret Manager に入れ、チャットや Git には書かない。

1. Firestore（ネイティブモード）のデータベースを作り、コレクション `qlp` のフィールド `expireAt` に TTL ポリシーを付ける
2. 図用のバケットを作り、ライフサイクルで「作成から2日で削除」を付ける
3. `API_TOKEN` を Secret Manager に登録する
4. `gcloud run deploy qlp-engine --source engine --region asia-northeast1 --max-instances 3 \
   --set-env-vars FIGURE_BUCKET=<バケット名>,PUBLIC_BASE_URL=<サービスのURL> --set-secrets API_TOKEN=<シークレット名>:latest`
5. 予算アラート（例：月3,000円）を設定する

費用の見込み（2026年10月15日、公式料金ページで確認・使用量は推測）：50人・毎日で月0〜1,500円程度。
Firestore の無料枠は1日に書き込み2万回・読み取り5万回、Cloud Run は月200万リクエストまで無料。
費用の大半は Cloud Run での PDF 分解で、最悪（全員が別々の資格を毎日分解）でも月5,000円前後。
使わない月は、保管しているコンテナイメージ等の数円〜数十円だけ。
