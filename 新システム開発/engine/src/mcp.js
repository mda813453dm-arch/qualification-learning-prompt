import { explainHow, OFFICIAL_GRADE_POLICY } from './explain.js';
/**
 * MCP の入口（Claude・Perplexity・Gemini などの「カスタムコネクタ」から呼ばれる）。
 * Streamable HTTP の最小構成：POST /mcp に JSON-RPC を受け、JSON で返す（セッションは持たない）。
 * ツール名は ChatGPT の GPT 用 API 定義（openapi.yaml）の operationId と同じにして、同じプロンプトで動くようにしている。
 */
import { INSTRUCTIONS } from './instructions.js';
import { WIDGET_URI, WIDGET_MIME, WIDGET_VERSION, widgetHtml } from './widget-current.js';
import { widgetHtml as stable205Html, WIDGET_URI as stable205Uri, WIDGET_VERSION as stable205Version } from './widget-v205.js';
import { WIDGET_URI as STABLE_206_URI, WIDGET_VERSION as STABLE_206_VERSION, widgetHtml as stable206Html } from './widget-v206.js';
import { WIDGET_URI as STABLE_211_URI, WIDGET_VERSION as STABLE_211_VERSION, widgetHtml as stable211Html } from './widget-v211.js';
import { WIDGET_URI as STABLE_210_URI, WIDGET_VERSION as STABLE_210_VERSION, widgetHtml as stable210Html } from './widget-v210.js';
import { WIDGET_URI as STABLE_209_URI, WIDGET_VERSION as STABLE_209_VERSION, widgetHtml as stable209Html } from './widget-v209.js';
import { WIDGET_URI as STABLE_207_URI, WIDGET_VERSION as STABLE_207_VERSION, widgetHtml as stable207Html } from './widget-v207.js';
import { WIDGET_URI as STABLE_208_URI, WIDGET_VERSION as STABLE_208_VERSION, widgetHtml as stable208Html } from './widget-v208.js';
import { widgetHtml as stable204Html } from './widget-v204.js';
import { widgetHtml as stable203Html } from './widget-v203.js';
import { widgetHtml as stable202Html } from './widget-v202.js';
import { widgetHtml as stable201Html } from './widget-v201.js';
import { widgetHtml as stable200Html } from './widget-v200.js';
import { widgetHtml as stable199Html } from './widget-v199.js';
import { widgetHtml as stable198Html } from './widget-v198.js';
import { widgetHtml as stable197Html } from './widget-v197.js';
import { widgetHtml as stable196Html } from './widget-v196.js';
import { widgetHtml as stable195Html } from './widget-v195.js';
import { widgetHtml as stable194Html } from './widget-v194.js';
import { widgetHtml as stable193Html } from './widget-v193.js';
import { widgetHtml as stable192Html } from './widget-v192.js';
import { widgetHtml as stable191Html } from './widget-v191.js';
import { widgetHtml as stable190Html } from './widget-v190.js';
import { widgetHtml as stable189Html } from './widget-v189.js';
import { widgetHtml as stable188Html } from './widget-v188.js';
import { widgetHtml as stable187Html } from './widget-v187.js';
import { widgetHtml as stable186Html } from './widget-v186.js';
import { widgetHtml as stable185Html } from './widget-v185.js';
import { widgetHtml as stable184Html } from './widget-v184.js';
import { widgetHtml as stable183Html } from './widget-v183.js';
import { widgetHtml as stable182Html } from './widget-v182.js';
import { widgetHtml as stable181Html } from './widget-v181.js';
import { widgetHtml as stable180Html } from './widget-v180.js';
import { widgetHtml as stable179Html } from './widget-v179.js';
import { widgetHtml as stable178Html } from './widget-v178.js';
import { widgetHtml as stable177Html } from './widget-v177.js';
import { widgetHtml as stable176Html } from './widget-v176.js';
import { widgetHtml as stable175Html } from './widget-v175.js';
import { widgetHtml as stable174Html } from './widget-v174.js';
import { widgetHtml as stable173Html } from './widget-v173.js';
import { widgetHtml as stable172Html } from './widget-v172.js';
import { widgetHtml as stable171Html } from './widget-v171.js';
import { widgetHtml as stableAndroid170Html } from './widget-v170.js';
import { widgetHtml as stableLegacyHtml } from './widget-v168.js';
import { widgetHtml as stableAndroid169Html } from './widget-v169.js';
import { FIXED_UI_CHOICES } from './fixed-ui.js';

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'qlp-engine', title: '資格学習エンジン', version: '0.1.0' };

const source = {
  type: 'object',
  required: ['adapter', 'year', 'section', 'questionUrl'],
  properties: {
    adapter: { type: 'string', enum: ['takken', 'surveyor', 'chintai', 'fp2', 'fp3', 'itpass', 'gyosei', 'shindan', 'mankan'], description: 'takken＝宅建、surveyor＝測量士補、chintai＝賃管、fp2＝FP2級学科、fp3＝FP3級学科、itpass＝ITパスポート、gyosei＝行政書士、shindan＝中小企業診断士（第1次試験。区分は科目名）、mankan＝マンション管理士' },
    year: { type: 'integer', description: '西暦の試験年度' },
    section: { type: 'string', description: '区分。分からなければ main' },
    questionUrl: { type: 'string', description: '公式の問題PDFのURL（https）' },
    answerUrl: { type: ['string', 'null'], description: '同じ年度の公式の正答PDFのURL。問題PDFに正答が入っていれば null' },
  },
};
const sessionId = { type: 'string', description: 'startSession / importHandoff で受け取った sessionId' };
const UI_DIAG_STAGES = ['android_scroll_diag', 'restore_guard_skip', 'render_skipped_same_view', 'descriptive_verify_shownat_adopted', 'descriptive_verify_snapshot_moved', 'descriptive_verify_snapshot_failed', 'descriptive_verify_failed', 'descriptive_verify_mismatch', 'startup_snapshot_retry', 'place_at_view'];
const UI_STAGES = ['bridge_ready', 'legacy_ready', 'render_onboarding', 'render_question', 'render_other', 'descriptive_open_failed', ...UI_DIAG_STAGES];
// Android実機のスクロール診断値（集計値のみ）。識別子・学習内容は受け付けない。
const DIAG_KEY = /^[A-Za-z][A-Za-z0-9]{0,15}$/;
const DIAG_MAX_KEYS = 64;
function sanitizeScrollDiag(d) {
  if (d === undefined) return undefined;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const keys = Object.keys(d);
  if (keys.length > DIAG_MAX_KEYS) return null;
  const out = {};
  for (const k of keys) {
    if (!DIAG_KEY.test(k)) return null;
    const v = d[k];
    if (typeof v === 'number') { if (!Number.isFinite(v)) return null; out[k] = v; }
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') { if (v.length > 160) return null; out[k] = v; }
    else return null;
  }
  return out;
}

const ACCEPTED_WIDGET_VERSIONS = [WIDGET_VERSION, '2026-11-05.186', '2026-11-05.185', '2026-11-05.184', '2026-11-04.183', '2026-11-04.182', '2026-11-04.181', '2026-11-04.180', '2026-11-04.179', '2026-11-03.178', '2026-11-03.177', '2026-11-03.176', '2026-11-03.175', '2026-11-03.174', '2026-11-02.173', '2026-11-02.172', '2026-11-02.171', '2026-11-02.170', '2026-11-01.168', '2026-11-01.169'];

ACCEPTED_WIDGET_VERSIONS.push('2026-11-08.187');
// 公開済みの旧版画面が自分の版で表示状況を報告できるようにする（v190切替時の登録漏れを修正）。
ACCEPTED_WIDGET_VERSIONS.push('2026-11-08.188', '2026-11-11.189');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-11.190');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-12.191');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-12.192');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-14.193');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-15.194');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-16.195');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-16.196');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-17.197');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-17.198');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-17.199');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-18.200');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-19.201');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-20.202');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-20.203');
ACCEPTED_WIDGET_VERSIONS.push('2026-11-20.204', stable205Version);
ACCEPTED_WIDGET_VERSIONS.push(STABLE_206_VERSION);
ACCEPTED_WIDGET_VERSIONS.push(STABLE_207_VERSION);
ACCEPTED_WIDGET_VERSIONS.push(STABLE_208_VERSION);
ACCEPTED_WIDGET_VERSIONS.push(STABLE_209_VERSION);
ACCEPTED_WIDGET_VERSIONS.push(STABLE_210_VERSION, STABLE_211_VERSION);

/** name, description, inputSchema, そのツールが呼ぶ API（method, path, body） */
export const TOOLS = [
  {
    name: 'reportUiEvent',
    appOnly: true,
    uiOnly: true,
    description: '画面の通信と描画の到達点だけを記録する。学習データを送らず、画面も変更しない。',
    inputSchema: { type: 'object', required: ['stage', 'version'], additionalProperties: false, properties: { stage: { type: 'string', enum: UI_STAGES }, version: { type: 'string', enum: ACCEPTED_WIDGET_VERSIONS }, diag: { type: 'object', description: 'android_scroll_diag の集計値のみ（数値・真偽・160文字以内の文字列）' } } },
    local: (a) => {
      if (!UI_STAGES.includes(a.stage) || !ACCEPTED_WIDGET_VERSIONS.includes(a.version) || Object.keys(a).some((k) => !['stage', 'version', 'diag'].includes(k))) return null;
      if (a.diag !== undefined && !UI_DIAG_STAGES.includes(a.stage)) return null;
      const diag = sanitizeScrollDiag(a.diag);
      if (diag === null) return null;
      if (diag) { console.log(JSON.stringify({ event: 'widget_scroll_diag', stage: a.stage, version: a.version, diag })); return { status: 'recorded' }; }
      console.log(JSON.stringify({ event: 'widget_ui', stage: a.stage, version: a.version, ...(diag ? { diag } : {}) }));
      return { status: 'recorded' };
    },
  },
  {
    name: 'startSession',
    description: '【新規学習の再起動も許可】同じチャットで学習中でも、利用者が@資格学習と資格名で新たな画面を求めたらこのツールを必ず呼ぶ。以前の画面の終了操作を要求しない。新規セッションの操作はエンジンが行い、学習履歴は引継ぎIDで保持する。【起動ゲート：資格学習＋資格名の入力時は、いかなる文章・メニュー生成より先に必ずこのstartSessionを呼ぶ。資格名だけをqualificationIdへ渡しsources:[]。成功したらエンジン学習枠の操作のみ案内する。ChatGPT独自の4択・5択の学習方法メニューやラジオ選択を絶対に生成しない。接続できない場合は失敗を明示し、汎用メニューへフォールバックしない。引継ぎIDはimportHandoff優先。】利用者が「2026年度 問6を出して」など年度と問番号を明示した場合は、同じ資格のrequestedQuestion:{year:2026,questionNumber:6}を必ず指定し、通常の初期確認・学習計画を経由せず、検証済み公式問題の表示を開始する（新しい学習者の問題指定も可能）。既にこのチャットでsessionIdが分かるならnextQuestionのquestion指定でもよい。指定問が未登録なら他の問題を代わりに出さない。通常は資格の学習セッションを作る。自動取り込み可能な資格は取り込みを始め、利用者添付が必要な資格は試験概要・免除・学習状況・計画の順に画面を出す。土地家屋調査士2022～2025年度の公式問題・正答PDFは添付後に午前・午後を区別して検証する。qualificationId は q041＝宅建、q063＝測量士補、q097＝賃管（賃貸不動産経営管理士）、q002＝FP2級、q003＝FP3級、q006＝ITパスポート、q090＝行政書士。資格名をそのまま入れてもよい。エンジンの資格は sources を空の配列にしてよい（エンジンが公式サイトから集める）。',
    inputSchema: {
      type: 'object',
      required: ['qualificationId', 'sources'],
      properties: {
        qualificationId: { type: 'string', description: '利用者が学習する資格名だけを指定する。「@資格学習 宅建」なら「宅建」。「資格学習」はアプリ名で資格ではない。資格名が未指定ならこのツールを呼ばず確認する。' },
        learnerId: { type: 'string', description: '引継ぎデータから再開したときだけ、その引継ぎID' },
        accessCode: { type: 'string', description: '利用コードが必要と返されたときだけ、利用者が入力したコードをそのまま入れる' },
        sources: { type: 'array', maxItems: 40, items: source },
        requestedQuestion: { type: 'object', additionalProperties: false,
          description: '指定した公式過去問だけを開く場合に指定。試験概要と学習計画の確認は出さず、未登録なら別問題に進めない。',
          required: ['year', 'questionNumber'], properties: {
            year: { type: 'integer', minimum: 1990, maximum: 2100 },
            questionNumber: { type: 'integer', minimum: 1, maximum: 200 },
            section: { type: 'string', maxLength: 40, description: '同年度に区分が複数ある場合のみ、正式な区分名を指定する' },
          } },
        plan: { type: 'object', properties: { examDate: { type: 'string', description: 'YYYY-MM-DD' } } },
      },
    },
    api: (a) => ['POST', '/v1/sessions', { qualificationId: a.qualificationId, learnerId: a.learnerId, sources: a.sources, plan: a.plan, accessCode: a.accessCode, requestedQuestion: a.requestedQuestion }],
  },
  {
    name: 'startStudy',
    description: '学習の開始を記録する（開始時刻はエンジンが取る）。学習計画を利用者が承認したとき（再開なら『始めます』と答えたとき）に呼び、display をそのまま表示する。資格名を聞いた時点では呼ばない。',
    inputSchema: {
      type: 'object',
      required: ['qualificationName'],
      properties: {
        qualificationName: { type: 'string' },
        learnerId: { type: 'string', description: 'startSession の learnerId、または貼られた引継ぎデータの引継ぎID' },
        sessionId: { type: 'string', description: '利用者が承認した学習計画のセッションID（画面からの開始では必ず指定する）' },
      },
    },
    api: (a) => ['POST', '/v1/study/start', { qualificationName: a.qualificationName, learnerId: a.learnerId, sessionId: a.sessionId }],
  },
  {
    name: 'endStudy',
    description: '学習の終了。終了時刻・学習時間・累計をエンジンが確定し、終了ログと引継ぎデータの全文（display）を返す。display をそのまま表示する。',
    inputSchema: {
      type: 'object',
      required: ['studyId'],
      properties: {
        studyId: { type: 'string' },
        sessionId: { type: 'string' },
        area: { type: 'string' },
        item: { type: 'string' },
        purpose: { type: 'string' },
        studiedAreas: { type: 'array', items: { type: 'string' } },
        contents: { type: 'array', items: { type: 'string' } },
        results: { type: 'object' },
        weaknesses: { type: 'array', items: { type: 'string' } },
        review: { type: 'array', items: { type: 'string' } },
        progress: { type: 'object' },
        nextPriority: { type: 'array', items: { type: 'string' } },
        nextPurpose: { type: 'array', items: { type: 'string' } },
        qualification: { type: 'object' },
        plan: { type: 'array', items: { type: 'string' } },
        skippedTopics: { type: 'array', items: { type: 'string' } },
      },
    },
    api: ({ studyId, ...rest }) => ['POST', `/v1/study/${encodeURIComponent(studyId)}/end`, rest],
  },
  {
    name: 'nextQuestion',
    description: '次の問題を受け取る。未回答の問題があれば同じ問題を返す。status は question / waiting / finished。利用者が問題や分野を指定したとき（「問13を出して」「応用測量に移りたい」など）は question にその言葉を入れる。【記述式AI参考解説の後のみ】もしshowDescriptiveActionsがモデル側で呼び出せない場合、既存のnextQuestion({sessionId:現在の実セッションID,question:「記述式解説後の操作メニュー:」+現在のquestionId})で現在問の操作画面を読取専用取得できる。解説が完了してからだけ実行する。この特殊なquestionは問題を進めない。解説完了前・別問IDでは無効。解説が登録できない場合は学習枠への登録未完了を伝え、チャット本文に解説や番号選択肢を代替表示しない。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId, question: { type: 'string', description: '利用者が指定した問題または分野（例：「2025年度 問13」「応用測量」）。再開のとき「新しい問題から」を選ばれたら「新しい問題」。指定が無ければ省く' }, fieldName: { type: 'string', description: '学習画面の分野選択で選んだ正式な分野名（questionとの併用不可）' }, topic: { type: 'string', description: '利用者が自由入力した学習したい分野または論点（正式な分野名と違っても本文に該当する検証済み過去問だけ検索）。fieldNameおよびquestionとの併用不可。指定後は次問にも継続する' }, clearTopic: { type: 'boolean', description: '利用者が「おまかせ」「間違えた問題の復習」に明示的に切り替えた場合だけtrueを指定し、以前の自由入力論点を解除する' } } },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/next`, {
      ...(a.fieldName ? { fieldName: a.fieldName } : a.topic ? { topic: a.topic } : a.question ? { question: a.question } : {}),
      ...(a.clearTopic === true ? { clearTopic: true } : {}),
    }],
  },
  {
    name: 'openDescriptiveQuestion',
    description: '土地家屋調査士の記述式を公式原本から出題する。午前11、午後21（土地）・22（建物）、2022〜2025年度。採点せず、択一の正答率や学習計画を変更しない。',
    inputSchema: { type: 'object', required: ['sessionId', 'year', 'section', 'number'], properties: {
      sessionId, year: { type: 'integer' }, section: { type: 'string', enum: ['午前の部','午後の部'] },
      number: { type: 'integer', enum: [11,21,22] },
    } },
    api: a => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/descriptive`,
      { year: a.year, section: a.section, number: a.number }],
  },
  {
    name: 'verifyCurrentDescriptive',
    appOnly: true, uiOnly: true,
    description: '古い記述式問題の画面からの誤操作を防ぐため、今開いている同一問題IDと表示時刻を読取専用で照合する。本文・図・表は返さない。',
    inputSchema: { type: 'object', required: ['sessionId','questionId','shownAt'],
      additionalProperties: false, properties: {
        sessionId, questionId: { type: 'string' }, shownAt: { type: 'number' },
      } },
    api: a => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/descriptive/status?questionId=${encodeURIComponent(a.questionId)}&shownAt=${encodeURIComponent(a.shownAt)}`],
  },
  {
    name: 'revealDescriptiveAnswer',
    appOnly: true, uiOnly: true,
    description: '公式の記述式問題を開いた後に、採点せず参考解答を確認する操作を記録する。公式の模範解答は生成しない。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId,
      questionId: { type: 'string', description: '現在表示している記述式の問題ID（旧画面の誤操作防止）' } } },
    api: a => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/descriptive/reveal`,
      a.questionId ? { questionId: a.questionId } : {}],
  },
  {
    name: 'getDescriptiveContext',
    description: '記述式の参考解答を作成する場合だけ、現在の同一セッションに登録した公式問題文・年度・部・出典・ページ番号を読み取る。公式模範解答は未確認。自動採点しない。providedReferenceがある午前問11は、2013〜2019年度の中山祐介講師の年度別解説、または2022年度の利用者提供アガルート答案（ともに非公式）に基づいて各小問の数値と照合する。記事内の作図省略、2018年度の小問見出し誤記も含め原本で検証し、出典URLを示す。矛盾する参考解説は登録できない。土地家屋調査士の土地（午前問11・午後問21）の座標計算と面積計算を要する小問は、原本で数値・方位・見取図・丸め規則を検証し、通常の座標法と関数電卓の複素数計算を両方解説する。面積も省略せずConjg/ConjとImagを使う。例：外周A→B→G→Eの面積=Abs(Imag(A*Conjg(B)+B*Conjg(G)+G*Conjg(E)+E*Conjg(A)))/2、対角線AGとBEの場合=Abs(Imag((A-G)*Conjg(B-E)))/2。点名を保存した変数を使い未丸め値から計算、最後に原本指定どおりに丸め、結果を照合する。Canon F-789SGとCASIO fx-JPシリーズを想定するが、機種別の固定キー順や非対応メモリー動作は発明しない。建物（午後問22）には不要な座標計算を追加しない。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId } },
    api: a => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/descriptive/context`],
  },
  {
    name: 'showDescriptiveActions',
    description: '【チャットへの解答一覧・解説の先出し禁止】各小問の結論（数値・座標・登記内容、未確認は未確認）をanswerSummaryの{number,answer}配列に、全小問の詳細をexplanationMarkdownにまとめて同時登録する。枠内先頭の解答一覧→詳細解説→操作ボタンの順に表示する。解答一覧や数値はチャット本文に出力しない。公式模範解答と称さず採点しない。解答と解説が食い違わないよう原本を照合する。【完成した全文のみ登録・省略不可】getDescriptiveContextで資料を確認し、通常と複素数による詳しい解説を内部で完成させたら、その全文をexplanationMarkdownに渡す。AI解説と「次の記述式へ／年度・問題を選び直す／択一式に戻る／学習終了」のボタンを同じ学習画面に連続表示する。解説本文を先にチャットへ出さない。sessionId・questionId・shownAtは直前のgetDescriptiveContextが返した現在の同一セッション・同一問題の値を使う。古い画面や過去の会話にあったIDを流用しない。409 DESCRIPTIVE_ACTIONS_STALEの場合、推測で再送せず現在のセッションのgetDescriptiveContextを再取得し、利用者が指定した年度・部・問と一致するか照合する。一致しなければopenDescriptiveQuestionで指定問題を開き直し、解答表示を行ってから登録する。採点しない。成功後はチャットに解説を重複出力しない。一部の計算法だけで登録するとサーバーが422で拒否する。全小問を『## 問1』『## 問2』のように見出し分けし、目的・根拠・通常解法・必要な計算・検算を解説した後、面積がある場合にConjg/Imagを使う電卓の別解を加える。未確認はその小問に明示し、全文を省略しない。422なら不足分を補って全文を再送し、ボタンのみの旧経路へ逃げない。ツールが使えない場合もチャット本文に解説や番号選択肢を代替表示しない。学習枠への登録未完了を簡潔に伝える。',
    inputSchema: { type: 'object', required: ['sessionId', 'questionId', 'explanationMarkdown'],
      additionalProperties: false, properties: { sessionId, questionId: { type: 'string' }, shownAt: { type: 'number', description: 'getDescriptiveContextから取得した現在画面の表示時刻（古い問の登録防止）' },
        explanationMarkdown: { type: 'string', minLength: 160, maxLength: 40000,
          description: '原本と照合して完成したAI参考解説の全文。Markdownの見出し・リスト・表が使用できる。表示ボタンの直前に描画される。モデルからの呼び出しでは必ず指定する。' },
        answerSummary: { type: 'array', minItems: 1, maxItems: 15,
          description: '学習枠の先頭に表示する各小問のAI参考解答。解説中の「## 問N」見出しすべての番号と答えを登録。未確定は「未確認」。チャット本文には出さない。',
          items: { type: 'object', additionalProperties: false, required: ['number','answer'],
            properties: { number: { type: 'integer', minimum: 1, maximum: 30 }, answer: { type: 'string', minLength: 1, maxLength: 300 } } } } } },
    api: a => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/descriptive/actions`,
      { questionId: a.questionId, ...(a.shownAt == null ? {} : { shownAt: a.shownAt }), explanationMarkdown: a.explanationMarkdown, answerSummary: a.answerSummary }],
  },
  {
    name: 'getDescriptiveActions',
    appOnly: true, uiOnly: true,
    description: '旧画面の復元専用。現在の記述式の解説・操作ボタンを読取専用で表示する。AIからの参考解説登録には使用しない。',
    inputSchema: { type: 'object', required: ['sessionId','questionId'],
      additionalProperties: false, properties: { sessionId, questionId: { type: 'string' } } },
    api: a => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/descriptive/actions?questionId=${encodeURIComponent(a.questionId)}`],
  },
  {
    name: 'saveStudyPlan',
    appOnly: true,
    uiOnly: true,
    description: '学習者が変更内容を再確認し、学習開始を明示承認した場合のみ、計画の分野順・方法・復習間隔を保存する。',
    inputSchema: { type: 'object', required: ['sessionId', 'orderedFields', 'methodChoice', 'reviewPreset'],
      properties: {
        sessionId,
        orderedFields: { type: 'array', items: { type: 'string' } },
        methodChoice: { type: 'string', enum: ['explain','check','practice','balanced'] },
        reviewPreset: { type: 'string', enum: ['focus','standard','slow','ai','custom'] },
        reviewIntervalsMinutes: { type: 'array', items: { type: 'integer', minimum: 1 } },
        methodDistribution: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 100 } },
        otherNote: { type: 'string', maxLength: 300 },
        startMode: { type: 'string', enum: ['standard','descriptive'] },
        questionPreference: { type: 'string', enum: ['any','multiple_choice','descriptive'] },
    formatDistribution: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 100 } },
        questionPreferenceScope: { type: 'string', enum: ['new','all'] },
      },
    },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/plan`,
      { orderedFields: a.orderedFields, methodChoice: a.methodChoice,
        reviewPreset: a.reviewPreset, reviewIntervalsMinutes: a.reviewIntervalsMinutes, methodDistribution: a.methodDistribution, otherNote: a.otherNote, startMode: a.startMode,
    questionPreference: a.questionPreference, questionPreferenceScope: a.questionPreferenceScope, formatDistribution: a.formatDistribution }],
  },
  {
    name: 'redisplayQuestion',
    appOnly: true,
    uiOnly: true,
    description: '表示失敗時に、出題中の同じ公式問題だけを読み取り直す。次の問題への進行・採点・記録変更は行わない。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId } },
    api: (a) => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/redisplay`],
  },
  {
    name: 'restoreStudyView',
    appOnly: true,
    uiOnly: true,
    description: '互換用の読取専用復元。新しい画面枠は生成しない。通常の進行・解説後には呼ばず、同一枠の再描画にはgetStudySnapshotを使用する。引継ぎ時に新しい会話で画面を開く場合だけopenHandoffViewを使う。出題・採点・履歴は変更しない。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId } },
    api: (a) => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/restore`],
  },
  {
    name: 'openHandoffView',
    appOnly: true,
    uiOnly: true,
    description: '引継ぎID・引継ぎデータのimportHandoff成功直後にだけ1回呼ぶ。新しい会話で操作可能な学習枠を明示的に開く。既存の学習枠がある通常進行・解説登録・確認問題中には呼ばない。保存済み状態を読むだけで出題・採点は変更しない。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId } },
    api: (a) => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/restore`],
  },
  {
    name: 'reopenMissingWidget',
    appOnly: true,
    description: '【学習枠そのものが見えないと利用者が明示した場合だけ】同じ資格学習セッションの学習枠を1回再表示する。ボタンが見えているが押しても反応しない・任意入力が進まないという報告では絶対に呼ばない。モデルが画面を勝手に「学習再開」へ切り替えてはいけない。実sessionIdが分かれば指定し、不明なら引数なし（旧定義のみcurrent-chat）。新規startSession/startStudy・採点・次問を呼ばず保存済み記録を読取専用で取得する。',
    inputSchema: { type: 'object', properties: { sessionId } },
    // ChatGPT が旧スキーマ（sessionId 必須）をキャッシュしていても復旧できる。
    api: (a) => ['GET', !a.sessionId || a.sessionId === 'current-chat'
      ? '/v1/chat-study/restore' : `/v1/sessions/${encodeURIComponent(a.sessionId)}/restore`],
  },
  {
    name: 'getStudySnapshot',
    appOnly: true,
    uiOnly: true,
    description: '既存の学習枠の内部更新専用。現在の保存済み表示を読取専用で取得する。新しい学習枠を生成しない。モデルからの明示的な引継ぎ画面開始はopenHandoffViewを使う。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId, resumeLast: { type: 'boolean', description: 'After startStudy on a handover resume, return the last screen the learner actually saw instead of the plan head.' }, publishedExplanationOnly: { type: 'boolean', description: '現在の枠と同じセッションに保存済みのAI詳説だけを読取照合する。別セッション・引継ぎへの切替はしない。' } } },
    api: (a) => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/restore${(() => { const q = []; if (a.resumeLast === true) q.push('resumeLast=1'); if (a.publishedExplanationOnly === true) q.push('publishedExplanationOnly=1'); return q.length ? '?' + q.join('&') : ''; })()}`],
  },
  {
    name: 'registerConfirmationQuestion',
    appOnly: false,
    description: '解説あり／確認問題からを選んだ通常の同一分野3問に使う。AIが作った各問の本文・全選択肢・正答・簡易解説explanationを出題前に登録する。旧版の互換性のためexplanationはAPI上は省略可能だが、新規問題では必ず付ける。エンジンが1/3から問数と進捗バーを表示し、採点・3問完了時の実践問題への移動を画面で行う。チャットに問題や選択肢を直接書かない。3連続誤答による強制補強にはregisterRemediationQuestionを使う。 照会番号：C-… が依頼文にある場合は confirmationRef にその番号を入れ、sessionId は省略してよい。',
    inputSchema: { type: 'object', required: ['question', 'choices', 'correctAnswer'], properties: {
      sessionId, question: { type: 'string', minLength: 10, maxLength: 2000 },
    confirmationRef: { type: 'string', pattern: '^C-[A-Za-z0-9_-]{16}$', description: '確認問題の照会番号（C-…）。依頼文に「照会番号：C-…」がある場合はこれを指定し、sessionId は省略してよい。' },
      choices: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'string' } },
      correctAnswer: { type: 'integer', description: '出題前に確定した正答の選択肢番号（1から）' },
       explanation: { type: 'string', minLength: 12, maxLength: 2500, description: '回答直後に表示する簡易解説。正答の根拠と紛らわしい選択肢の違いを2〜5文で説明し、出題前に正答と整合を確認する。' }, prepared: {type:'boolean', description:'事前検証済みの確認問題を画面から登録したときにtrue。AI作成問題のときは省略する。'},
    } },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/confirmation/register`,
      { question: a.question, choices: a.choices, correctAnswer: a.correctAnswer, explanation: a.explanation, prepared:a.prepared===true }],
  },
  {
    name: 'answerConfirmationQuestion',
    appOnly: true, uiOnly: true,
    description: '通常のAI作成確認問題の画面で押された番号を、保存済みの正答と採点する。',
    inputSchema: { type: 'object', required: ['sessionId', 'challengeId', 'selected'], properties: {
      sessionId, challengeId: { type: 'string' }, selected: { type: 'string' },
    } },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/confirmation/answer`,
      { challengeId: a.challengeId, selected: a.selected }],
  },
  {
    name: 'registerRemediationQuestion',
    appOnly: true,
    description: '【同じ分野で公式過去問3連続不正解の後だけ】AI作成の完全な確認問題を出題する前に、その本文・選択肢・正答番号をエンジンへ1回登録し、正答を固定する。AI作成と表示し、返ったremediation_questionの画面で回答してもらう。既に出題中ならその同じ問題が返る。出題の前に必ず呼び、確認問題本文をチャットに直接生成しない。',
    inputSchema: {
      type: 'object',
      required: ['sessionId', 'question', 'choices', 'correctAnswer'],
      properties: {
        sessionId,
        question: { type: 'string', minLength: 10, maxLength: 2000 },
        choices: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'string' } },
        correctAnswer: { type: 'integer', description: '出題時に固定する正答の選択肢番号（1から）' },
        explanation: { type:'string', description:'解答後にだけ表示する正答根拠（省略可）' },
        prepared: { type:'boolean', description:'事前検証済みAI作成の確認問題を学習枠から直接登録する場合true' },
      },
    },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/remediation/register`,
      { question: a.question, choices: a.choices, correctAnswer: a.correctAnswer,
        ...(a.explanation ? { explanation:a.explanation } : {}),
        ...(a.prepared === true ? { prepared:true } : {}) }],
  },
  {
    name: 'completeRemediation',
    appOnly: true,
    uiOnly: true,
    description: '登録済みのAI作成確認問題への利用者回答をエンジンが採点する。正答番号を引数に含めず、保存済みの正答で検証する。正解時だけ公式実践問題の停止を解除する。',
    inputSchema: {
      type: 'object',
      required: ['sessionId', 'challengeId', 'selected'],
      properties: {
        sessionId,
        challengeId: { type: 'string' },
        selected: { type: 'string', description: '実際に利用者が選んだ番号' },
      },
    },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/remediation/complete`,
      { challengeId: a.challengeId, selected: a.selected }],
  },
  {
    name: 'submitAnswer',
    description: '回答を採点する。questionId は出題時に受け取ったものをそのまま渡す。',
    inputSchema: {
      type: 'object',
      required: ['sessionId', 'questionId', 'value'],
      properties: {
        sessionId,
        questionId: { type: 'string' },
        value: { type: 'string', description: '利用者が選んだ選択肢の番号' },
        confidence: { type: 'string', enum: ['sure', 'guess'], description: '勘で選んだと言われたら guess' },
      },
    },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/answer`, { questionId: a.questionId, value: a.value, confidence: a.confidence }],
  },
  {
    name: 'getOfficialLibrary',
    // PDF添付直後のモデルからも照会できる。本文や利用者専用データの詳細はforModelで除外する。
    // 画面を増やさないため、ここにはoutputTemplateを付けない。
    description: '【PDF登録状況の照会：読取専用】attachPdfBatch／attachPdfで受領した直後に同じsessionIdで呼ぶ。利用者本人の年度別登録結果（出題可能・解析中・正答確認待ち・失敗）のみを返す。PDF本文・公式正答・内部保存情報を返さず、出題や採点を行わない。受付済みPDFの再添付は要求しない。解析が進行中の場合は学習枠の自動監視に任せ、完了扱いにはしない。',
    meta: { ui: { visibility: ['model', 'app'] }, 'openai/widgetAccessible': true },
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId } },
    api: (a) => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/official-library`],
  },
  {
    name: 'confirmUploadRights',
    appOnly: true,
    uiOnly: true,
    description: '権利者の許諾が必要な資格だけ。ユーザーが添付予定のすべてのPDFの保存・解析許諾を確認したとチェックした場合のみ記録する。year=0 は最大10ファイルの一括許諾で、従来の年度指定も利用できる。PDFはこの操作では取得も保存もしない。',
    inputSchema: {
      type: 'object',
      required: ['sessionId', 'year', 'confirmed'],
      properties: {
        sessionId,
        year: { type: 'integer', description: '0なら最大10件の一括確認。正の年度なら従来の年度別確認' },
        confirmed: { type: 'boolean', const: true },
      },
    },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/upload-permission`, { year: a.year, confirmed: a.confirmed }],
  },
  {
    name: 'attachPdf',
    // ChatGPTでPDFを送信した通常の会話ターンからも呼べる必要がある。
    // appOnlyを付けるとwidget=falseのtools/listから除外され、登録処理が呼べない。
    appOnly: false,
    description: '添付ターンで直ちに呼び出す。AIが会話文で外部送信の「はい」を別ターンに求めてから、このツールを呼ぶのは禁止（別ターンでは添付参照が渡らない）。ChatGPTの許可ダイアログで送信許可を処理する。利用者が現在のチャットで実際に新規添付した公式の問題PDFと正答PDFだけをエンジンへ渡す。既に共通保存されている部は再添付しない。行政書士は問題PDFのみで、正答は同年度の公式HTMLを使用する。許諾済みPDFだけを本人専用で保存する。複数添付はattachPdfBatchを優先する。受信・queuedは登録完了ではない。呼び出し成功後、必ずgetOfficialLibrary(sessionId)を呼び、年度別状態を確認する。importingYearsが残る間は「残り年度も添付してください」と案内して会話を終えず、10秒程度あけて再確認し、各年度がready・failed・pending answerのいずれかに確定するまで追跡する。既に添付されたPDFの再送は求めない。failedだけ理由を示し、他年度の結果を保持する。行政書士など区分が一つだけの資格ではsectionを省略してよい（エンジンが年度共通などの区分を確定する）。利用者本人が一括確認（最大10PDF）または年度別確認を済ませた場合のみ添付を受け付け、その本人に限って保存する。土地家屋調査士は午前・午後を明示し、正答PDFも必要。許諾未確認エラーを試験区分エラーと言い換えず、画面上の許諾確認操作を案内する。添付のないファイルを検索・取得したと報告しない。PDF本文をAIが写して出題・採点しない。',
    meta: { 'openai/fileParams': ['questionPdf', 'answerPdf'] },
    inputSchema: {
      type: 'object',
      required: ['sessionId', 'year', 'questionPdf'],
      properties: {
        sessionId,
        year: { type: 'integer', description: '添付PDFの実施年度（西暦）' },
        section: { type: 'string', maxLength: 50, description: '試験区分。例：午前の部、午後の部、main、年度共通。共通解析では必須。' },
        genericMcq: { type: 'boolean', description: 'true の場合は資格別解析器を使わず、公式問題画像・明記された正答番号による共通択一解析を試す。検証できない問は出題しない。' },
        questionPdf: { type: 'object', description: '添付された問題PDF', properties: { download_url: { type: 'string' }, file_id: { type: 'string' }, file_name: { type: 'string' }, mime_type: { type: 'string' } }, required: ['download_url', 'file_id'] },
        answerPdf: { type: 'object', description: '添付された正答PDF（問題PDFに正答が入っていれば省く）', properties: { download_url: { type: 'string' }, file_id: { type: 'string' }, file_name: { type: 'string' }, mime_type: { type: 'string' } }, required: ['download_url', 'file_id'] },
      },
    },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/attach`, { year: a.year, section: a.section, genericMcq: a.genericMcq, question: a.questionPdf, answer: a.answerPdf }],
  },
  {
    name: 'attachPdfBatch',
    appOnly: false,
    description: '【複数PDFが同じチャットに添付されたとき優先】添付ターンで直ちに呼び出す。AIが会話文で外部送信の「はい」を別ターンに求めてから、このツールを呼ぶのは禁止（別ターンでは添付参照が渡らない）。ChatGPTの許可ダイアログで送信許可を処理する。利用者がいま送った最大10個の問題PDFを1回の呼び出しですべて登録依頼する。全ファイルをquestionPdfs配列に入れる。行政書士は同年度の公式HTML正答を使い本人専用で保存する。R2/R7/H30/2025等から年度を判定し、年度選択を求めない。受信・queuedは完了ではない。呼び出し成功後は必ずgetOfficialLibrary(sessionId)で年度別状態を確認し、importingYearsが残る間は10秒程度あけて再確認する。各年度がready・failed・pending answerに確定するまで会話を終了せず、「残り年度も添付」と案内しない。再添付を求めない。結果queuedは解析開始、existingは既存登録、pendingOfficialAnswerは正答待ち、failedは未登録。許諾確認後だけ実行する。配列を渡せない場合のみattachPdfを使う。未添付ファイルを探したと装わない。',
    meta: { 'openai/fileParams': ['questionPdfs', 'answerPdfs'] },
    inputSchema: {
      type:'object', required:['sessionId','questionPdfs'],
      properties:{
        sessionId,
        questionPdfs: { type:'array', minItems:1, maxItems:10,
          items: { type:'object',
            properties:{ download_url:{type:'string'}, file_id:{type:'string'}, file_name:{type:'string'}, mime_type:{type:'string'} },
            required:['download_url','file_id'], additionalProperties:false } },
        answerPdfs: { type:'array', maxItems:10,
          items: { type:'object',
            properties:{ download_url:{type:'string'}, file_id:{type:'string'}, file_name:{type:'string'}, mime_type:{type:'string'} },
            required:['download_url','file_id'], additionalProperties:false } },
        years: { type:'array', maxItems:10, items:{type:'integer',minimum:1900,maximum:2200},
          description:'ファイル名に年度が含まれない問題PDFに対応する実施年度（西暦）。ファイル名と矛盾すれば拒否する。' },
        sections: { type:'array', maxItems:10, items:{type:'string',maxLength:50},
          description:'問題PDFごとの試験区分。ファイル名で区別できない場合だけ補足する。' },
        answerYears: { type:'array', maxItems:10, items:{type:'integer',minimum:1900,maximum:2200},
          description:'正答PDFに年度の表記がない場合の実施年度（西暦）。' },
        answerSections: { type:'array', maxItems:10, items:{type:'string',maxLength:50},
          description:'正答PDFごとの試験区分。異なる科目・午前午後の正答を混ぜない。' },
      },
    },
    api: (a) => ['POST', '/v1/sessions/' + encodeURIComponent(a.sessionId) + '/attach-batch',
      { questionPdfs:a.questionPdfs, answerPdfs:a.answerPdfs, years:a.years,
        sections:a.sections, answerYears:a.answerYears, answerSections:a.answerSections }],
  },
  {
    name: 'importLandSurveyorArchive',
    appOnly: true, uiOnly: true,
    description: '土地家屋調査士の学習画面で利用者が過去問追加を選んだ場合だけ、SHAと公式正答列と全問解析を事前検証した旧年度の問題資料を段階的に取り込む。現在問・回答履歴を保持し、検証待ち年度は採点しない。',
    inputSchema: { type:'object',required:['sessionId'],additionalProperties:false,properties:{sessionId} },
    api: a => ['POST','/v1/sessions/'+encodeURIComponent(a.sessionId)+'/import-land-surveyor-archive'],
  },
  {
    name: 'importOfficialCustoms2025',
    appOnly: true, uiOnly: true,
    description: '学習画面で利用者が明示操作した場合だけ、税関が公開した2025年度通関士の問題3科目・通関実務別冊・公式正答を固定公式URLから直接取り込む。過去のチャット添付の再送は不要。解析成功と出題可能を混同しない。',
    inputSchema: {type:'object',required:['sessionId'],additionalProperties:false,properties:{sessionId}},
    api: a => ['POST', '/v1/sessions/'+encodeURIComponent(a.sessionId)+'/import-customs-2025'],
  },
  {
    name: 'getHandoff',
    description: '次のチャットへ引き継ぐデータ（問題本文は含まない）を受け取る。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId } },
    api: (a) => ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/handoff`],
  },
  {
    name: 'importHandoff',
    description: '【引継ぎの一回完結】引継ぎIDまたは引継ぎデータを受けたらこのツールを最初に呼ぶ。成功したimportHandoff応答自体に「学習を再開する」ボタン付き学習画面が表示されるので、通常はopenHandoffViewを続けて呼ばない。画面が見えないと利用者が明示した場合だけopenHandoffViewを1回試す。試験概要・免除・学習計画をやり直さず、startSession/startStudy/nextQuestionを勝手に呼ばない。',
    inputSchema: {
      type: 'object',
      required: ['handoff'],
      properties: { handoff: { type: 'string' }, accessCode: { type: 'string', description: '利用コードが必要と返されたときだけ、利用者が入力したコード' }, sources: { type: 'array', maxItems: 40, items: source } },
    },
    api: (a) => ['POST', '/v1/handoff/import', { handoff: a.handoff, sources: a.sources, accessCode: a.accessCode }],
  },
  {
    name: 'getJob',
    description: '過去問の取り込みの状況を確かめる（呼ぶたびに少しずつ進む）。',
    inputSchema: { type: 'object', required: ['qualificationId'], properties: { qualificationId: { type: 'string' } } },
    api: (a) => ['GET', `/v1/jobs/${encodeURIComponent(a.qualificationId)}`],
  },
  {
    name: 'renderPdfPages',
    description: '公式PDFのページを画像にして返し、表を文字で読み取って tables（マークダウン）で返す（エンジンが対応していない資格の図や表を見せるため）。tables は問題文のあとにそのまま表示する。find に見出し（例：第11問）を渡すと、その見出しのあるページから span ページ分（既定2）を返す。find を使わないときは pages（PDFの先頭を1ページ目とした番号、最大4つ）。',
    inputSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        url: { type: 'string' },
        find: { type: 'string', maxLength: 30 },
        span: { type: 'integer', minimum: 1, maximum: 4 },
        pages: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'integer', minimum: 1 } },
      },
    },
    api: (a) => ['POST', '/v1/pdf-pages', { url: a.url, find: a.find, span: a.span, pages: a.pages }],
  },
  {
    name: 'showMenu',
    appOnly: true,
    description: '【画面専用】解説とボタンを同じ学習枠に表示する。新規学習時の免除・学習状況・学習計画・進め方の選択はstartSessionが返す学習枠が直接処理するため、showMenu(kind=exempt/status/plan/item)を呼んではならない。ChatGPT標準のラジオ・選択フォーム・独自の学習計画ボタンも作らない。旧版の互換性のためexempt/status/plan/itemは残してあるが新規開始には使わない。【重要：基礎解説の照会番号L-英数字16文字が届いたら、モデルは解説を生成してshowMenu({kind:"lesson",lessonRef:照会番号,body:Markdown全文})を直ちに呼ぶ。sessionId・fieldNameを尋ねない。開始を宣言する文章を返信して終わらない。】showMenuは主にkind=lesson（分野の基礎解説）、review（採点後の短い理由）、next（詳しい解説後の操作）、resume（旧画面の再開）で使用する。呼んだら、画面のボタンが押されるまで返事を待つ（選択肢をチャットに書かない）。【解説・答え合わせの文章は body に入れる】チャットに書いてからこのツールを呼ぶと、ChatGPTの画面ではボタンが文章の上に出てしまい、利用者が見つけられない。解説・答え合わせ・理由の文章（Markdown。表・箇条書き可）は、チャットには書かず、このツールの body に入れる。body にはMarkdownの文章・表だけを渡す。生のSVG・HTML・XMLタグやコードで作った図を絶対に入れない（学習画面ではタグが文字で表示される）。body は、ボタンと同じ枠のボタンの上に表示される。照会番号のある基礎解説はlessonRefとbodyだけで登録できる。body を入れたら、チャットには何も書かない。学習中のメニュー（next/review/check/lesson）には startStudy で返された studyId と learnerId、および startSession の sessionId を引数に含め、終了ボタンが直接エンジンから引継ぎデータを取得できるようにする。',
    inputSchema: { type: 'object', required: ['kind'], properties: { kind: { type: 'string', enum: ['exempt', 'status', 'plan', 'item', 'resume', 'next', 'review', 'check', 'lesson'] }, body: { type: 'string', maxLength: 16000, description: 'ボタンの上に出す解説・答え合わせの全文（Markdown）。kind=lessonでは必須。' }, fieldName: { type: 'string', maxLength: 120, description: '旧方式kind=lessonで必須。照会番号lessonRef指定時は省略できる' }, lessonRef: { type: 'string', pattern: '^L-[A-Za-z0-9_-]{16}$', description: '基礎解説の依頼文にある照会番号。kind=lessonの場合これとbodyだけで同じ学習枠に登録できる' }, prepared: {type:'boolean',description:'事前登録された基礎整理教材を元の学習枠に保存する画面専用フラグ'}, enhance: {type:'boolean',description:'既に表示済みの基礎整理へ個別AI解説を一度だけ追記する。利用者がAIで詳しくを選んだ場合のみtrue'}, explanationRef: { type:'string', description:'公式過去問の解説は照合番号E-...を指定。本文と操作ボタンの同時表示・保存に使う。' }, sessionId: { type: 'string', description: '学習中のセッションID。終了操作のため必ず渡す' }, studyId: { type: 'string', description: 'startStudyで受け取った学習ID。終了操作のため必ず渡す' }, learnerId: { type: 'string', description: 'startStudyで受け取った引継ぎID' } } },
    local: (a) => {
      const menu = APP_MENUS[a.kind];
      const NEXT = { exempt: ' 初期設定はエンジンの同じ画面で進みます。AIは次の質問を作りません。', status: ' 学習計画もエンジンの画面内に表示します。AIは新たな計画やラジオ式の質問を作りません。', plan: ' 学習開始はエンジンの学習計画画面のボタンから行います。' };
      // 旧指示でAIが生のSVGを返しても、図形コードを利用者の画面に表示しない。
      const body = typeof a.body === 'string' && a.body.trim()
        ? a.body.replace(/<svg\b[\s\S]*?(?:<\/svg\s*>|$)/gi, '\n※図解はこの画面では表示できません。説明と表を参照してください。\n').slice(0, 16000)
        : null;
      if (a.kind === 'lesson' && (!body || (!(typeof a.lessonRef === 'string' && /^L-[A-Za-z0-9_-]{16}$/.test(a.lessonRef)) && (typeof a.fieldName !== 'string' || !a.fieldName.trim())))) return null;
      const readyMenu = menu && a.kind === 'next' && body
        ? { ...menu, choices: ['次の問題へ', '今日はここまで（学習を終了）'], actions: ['next', 'end'] }
        : menu;
      return readyMenu ? { status: 'menu', menu: { ...readyMenu, ...(body ? { body } : {}), ...(a.fieldName ? { fieldName: a.fieldName } : {}), ...(a.sessionId ? { sessionId: a.sessionId } : {}), ...(a.studyId ? { studyId: a.studyId } : {}), ...(a.learnerId ? { learnerId: a.learnerId } : {}) }, howToProceed: `選択肢は画面のボタンに出ている。チャットには書かず、ボタンが押されるまで返事を待つ。${NEXT[a.kind] ?? ''}` } : null;
    },
  },
  {
    name: 'explainSpec',
    // ChatGPT /app接続ではモデルとアプリの両方に公開。通常MCPのAPI定義は変更しない。
    appOnly: true,
    uiOnly: false,
    meta: { ui: { visibility: ['model', 'app'] } },
    description: '【最優先・AI詳細解説を表示しない不具合の再発防止】ユーザーからE-照合番号付きの「正解理由と選択した誤答の理由を簡潔に解説」依頼が来たら、空の応答・無言で終了・「画面を確認してください」だけの返答を禁止。まずexplainSpecで公式問と正答を取得し、公式問題と採点結果を照合後、公式の採点上の扱いと確認できる理由を中心に約200〜500文字の簡潔なMarkdownで生成する。必要な法令条件・計算手順・検算は省略しない。全選択肢の詳細は追加依頼時だけ作成し、必ずshowMenu({kind:"next",body:解説全文,explanationRef:E-照合番号,sessionId:取得値,studyId:取得値,learnerId:取得値})へ登録する。showMenu成功後のみ短く終了。ツールがアクセス許可待ちなら許可を待ち、拒否なら失敗を明示する。ChatGPT本文に解説を表示して終わらない。】【公式過去問の照合用・読取専用】E-照合番号付きの解説依頼では、既に利用可能なnextQuestion({sessionId:E-照合番号})の読取専用経路をまず使用する。初回失敗・ツール利用不可なら、利用者へ再操作を求める前にexplainSpec({explanationRef:E-照合番号})で同じ保存済み公式問題と正答を自動再照合する。どちらも出題・採点は変更しない。戻り値のquestion・全choices・保存済みgrade・詳説指示・学習状況を照合し、公式の採点上の扱いと確認できる理由を中心に簡潔に説明する。資料から確認できない理由は未確認と記し、法令条件や計算が不可欠な問は必要な手順・検算を省略しない。全選択肢の詳細は追加希望時に示す。公式正答・正誤・選択肢原文の一覧は採点ボタンで既に表示済みなので、採点上の特例を説明するため必要な場合を除き、AI本文には再掲せず、理由・計算過程・学習のコツを中心にする。**解説本文・生JSON・MCP app contextをチャットに表示せず**、完成したMarkdown全文をshowMenu({kind=next,body:解説全文,explanationRef:照合番号,sessionId:このツールで取得した値,studyId:取得した値,learnerId:取得した値})に渡す。解説と『次の問題へ／終了』ボタンを同じ学習画面に縦に表示し、画面の復元でも保持する。showMenu成功後は文章を繰り返さない。再採点や次問への自動遷移は禁止。参照番号がない旧会話では確実に分かるsessionIdで取得する。値を推測してはいけない。初回失敗時は別の読取専用経路でも同じE-照合番号を照合する。両方で失敗した場合だけ未検証の解説をせず元の学習画面から再試行するよう案内する。図表の画像が読み取れない場合は読めない部分を推測しない。' + OFFICIAL_GRADE_POLICY,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        explanationRef: { type: 'string', description: '画面に表示された照合番号をそのまま渡す' },
        sessionId: { type: 'string', description: '旧会話で正確に分かる場合だけ利用する' },
        questionId: { type: 'string', description: '旧会話で正確に分かる場合だけ利用する' },
      },
    },
    api: (a) => {
      // ChatGPT側が旧版ツール定義を保持していても、参照番号を既存sessionId欄へ渡して復旧可能。
      const ref = a.explanationRef || (/^E-[A-Za-z0-9_-]{16}$/.test(String(a.sessionId || '')) ? a.sessionId : null);
      return ref ? ['GET', `/v1/explanation-ref/${encodeURIComponent(ref)}`]
        : ['GET', `/v1/sessions/${encodeURIComponent(a.sessionId)}/explanation${a.questionId ? `?questionId=${encodeURIComponent(a.questionId)}` : ''}`];
    },

  },
  {
    name: 'saveProfile',
    appOnly: true,
    uiOnly: true,
    description: '学習準備の確認（免除の適用状況・学習段階）の答えを控える。問題の画面だけが呼ぶ。',
    inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId, exemption: { type: 'string', enum: ['confirmed', 'no', 'pending'] }, stage: { type: 'integer', minimum: 1, maximum: 4 } } },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/profile`, { exemption: a.exemption, stage: a.stage }],
  },
  {
    name: 'chooseItem',
    appOnly: true,
    uiOnly: true,
    description: '学習する分野と進め方（explain＝解説あり／check＝確認問題から／practice＝実践問題から）を控える。問題の画面だけが呼ぶ。',
    inputSchema: { type: 'object', required: ['sessionId', 'fieldName', 'mode'], properties: { sessionId, fieldName: { type: 'string' }, mode: { type: 'string', enum: ['explain', 'check', 'practice'] } } },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/item`, { fieldName: a.fieldName, mode: a.mode }],
  },
  {
    name: 'diagStep',
    appOnly: true,
    uiOnly: true,
    description: '初期診断。previewは出題せず問題数表示、startは明示承認後の開始、answerは採点、resultは集計表示、applyは結果で計画を組み直す。画面だけが呼ぶ。',
    inputSchema: { type: 'object', required: ['sessionId', 'action'], properties: { sessionId, action: { type: 'string', enum: ['preview', 'start', 'answer', 'result', 'apply'] }, value: { type: 'string' }, questionId: { type: 'string' }, confidence: { type: 'string', enum: ['sure', 'unsure', 'guess'] } } },
    api: (a) => ['POST', `/v1/sessions/${encodeURIComponent(a.sessionId)}/diag`, { action: a.action, questionId: a.questionId, value: a.value, confidence: a.confidence }],
  },
];

const REVIEW_ORDER = '【順番】①なぜその答えになるのかの簡単な理由を2〜3文でまとめる（正解でも不正解でも。図は新しく出さない・探さない）。②その文章はチャットに書かず、showMenu（kind=review）の body に入れて呼ぶ。チャットには何も書かず、ボタンが押されるまで待つ（選択肢をチャットに書かない）。③「詳しい解説」が押されたら、法的根拠（条文・判例など）を示した詳しい解説を、explainHow の書き方でまとめ、チャットには書かず showMenu（kind=next）の body に入れて呼ぶ。④「次の問題へ」が押されたら nextQuestion を呼ぶ。';

const APP_MENUS = {
  exempt: { kind: 'exempt', prompt: FIXED_UI_CHOICES.EXEMPTION_USE_CONFIRM.prompt, choices: [...FIXED_UI_CHOICES.EXEMPTION_USE_CONFIRM.choices] },
  status: { kind: 'status', prompt: '現在の学習状況を選んでください。', choices: ['未着手', '基礎学習中', '応用学習中', '過去問演習中'] },
  plan: { kind: 'plan', prompt: '学習計画をこのまま始めますか？', choices: ['この学習計画で始める', '学習計画を見直す'] },
  item: { kind: 'item', prompt: 'この項目はどう進めますか？', choices: ['解説あり（解説→確認問題→実践問題）', '確認問題から（解説なし）', '実践問題から（解説も確認問題もなし）'], notice: '以後も同じにするときは「2 以後も」のように入力してください。' },
  resume: { kind: 'resume', prompt: '続きから始めますか？', choices: ['始めます'] },
  review: { kind: 'review', prompt: 'この問題はどうしますか？', choices: ['詳しい解説（法的根拠つき）', '次の問題へ'] },
  check: { kind: 'check', prompt: '同じ分野で3問続けて間違えました。弱点を確かめる確認問題を出しますか？', choices: ['確認問題で基本を確かめる', '次の問題へ'] },
  lesson: { kind: 'lesson', prompt: '解説の次は、この分野の確認問題（全3問）へ進みます。', choices: ['確認問題へ進む', '今日はここまで（学習を終了）'], actions: ['check', 'end'] },
  next: { kind: 'next', prompt: '次はどうしますか？', choices: ['次の問題へ', '解説を見る', '今日はここまで（学習を終了）'], actions: ['next', 'explain', 'end'] },
};

// ファイルライブラリの明示選択後、学習枠が同じ添付APIを利用する専用入口。
 // モデル向けの fileParams 経路とは分離し、学習枠以外では呼べず、新しい枠も生成しない。
const modelBatchTool = TOOLS.find((t) => t.name === 'attachPdfBatch');
TOOLS.push({
  name: 'attachPdfBatchFromPicker',
  appOnly: true, uiOnly: true,
  // 読取専用と偽らない。本人のPDFを保存する書込操作としてホストの許可を尊重する。
  // outputTemplateやfileParamsは付けず、操作中に新しい学習枠を生成しない。
  meta: { ui: { visibility: ['app'] }, 'openai/widgetAccessible': true, 'openai/visibility': 'private' },
  description: 'ChatGPTのファイルライブラリで利用者が明示的に選択・許可したPDFだけを、既存の本人用取込みへ送る。取込み結果は学習枠内に返す。モデルには非公開。',
  inputSchema: modelBatchTool.inputSchema,
  api: modelBatchTool.api,
});

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** ChatGPT アプリ（/app/<トークン>）で、問題をエンジンの画面に出すツール */
const LEGACY_WIDGET_URIS = ['ui://qlp/question-v1.html', 'ui://qlp/question-v2.html', 'ui://qlp/question-v3.html', 'ui://qlp/question-v4.html', 'ui://qlp/question-v5.html', 'ui://qlp/question-v6.html', 'ui://qlp/question-v7.html', 'ui://qlp/question-v8.html', 'ui://qlp/question-v9.html', 'ui://qlp/question-v10.html', 'ui://qlp/question-v11.html', 'ui://qlp/question-v12.html', 'ui://qlp/question-v13.html', 'ui://qlp/question-v14.html', 'ui://qlp/question-v15.html', 'ui://qlp/question-v16.html', 'ui://qlp/question-v17.html', 'ui://qlp/question-v18.html', 'ui://qlp/question-v19.html', 'ui://qlp/question-v20.html', 'ui://qlp/question-v21.html', 'ui://qlp/question-v22.html', 'ui://qlp/question-v23.html', 'ui://qlp/question-v24.html', 'ui://qlp/question-v25.html', 'ui://qlp/question-v26.html', 'ui://qlp/question-v27.html', 'ui://qlp/question-v28.html', 'ui://qlp/question-v29.html', 'ui://qlp/question-v30.html', 'ui://qlp/question-v31.html', 'ui://qlp/question-v32.html', 'ui://qlp/question-v33.html', 'ui://qlp/question-v34.html', 'ui://qlp/question-v35.html', 'ui://qlp/question-v36.html', 'ui://qlp/question-v37.html', 'ui://qlp/question-v38.html', 'ui://qlp/question-v39.html', 'ui://qlp/question-v40.html', 'ui://qlp/question-v41.html', 'ui://qlp/question-v42.html'];
LEGACY_WIDGET_URIS.push('ui://qlp/question-v43.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v44.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v45.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v46.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v47.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v48.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v49.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v50.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v51.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v52.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v53.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v54.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v55.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v56.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v57.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v58.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v59.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v60.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v61.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v62.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v63.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v64.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v65.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v66.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v67.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v68.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v69.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v70.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v71.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v72.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v73.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v74.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v75.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v76.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v77.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v78.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v79.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v80.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v81.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v82.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v83.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v84.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v85.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v86.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v94.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v97.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v98.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v99.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v100.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v101.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v102.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v103.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v104.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v105.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v106.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v107.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v108.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v109.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v110.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v111.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v112.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v117.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v118.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v119.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v123.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v120.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v121.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v122.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v124.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v125.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v128.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v130.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v131.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v132.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v133.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v134.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v140.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v141.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v142.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v143.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v144.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v145.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v146.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v147.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v148.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v149.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v150.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v151.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v152.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v153.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v154.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v155.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v156.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v157.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v158.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v159.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v160.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v161.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v162.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v163.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v164.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v165.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v166.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v167.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v168.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v169.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v170.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v171.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v172.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v173.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v174.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v175.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v176.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v177.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v178.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v179.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v180.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v181.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v182.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v183.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v184.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v185.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v186.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v187.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v188.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v189.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v190.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v191.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v192.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v193.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v194.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v195.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v196.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v197.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v198.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v199.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v200.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v201.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v202.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v203.html');
LEGACY_WIDGET_URIS.push('ui://qlp/question-v204.html', stable205Uri);
LEGACY_WIDGET_URIS.push(STABLE_206_URI);
LEGACY_WIDGET_URIS.push(STABLE_207_URI);
LEGACY_WIDGET_URIS.push(STABLE_208_URI);
LEGACY_WIDGET_URIS.push(STABLE_209_URI);
LEGACY_WIDGET_URIS.push(STABLE_210_URI, STABLE_211_URI);
LEGACY_WIDGET_URIS.push('ui://qlp/question-v9212.html');
const LEGACY_WIDGET_URI = LEGACY_WIDGET_URIS[0];
const WIDGET_TOOLS = new Set(['importHandoff', 'attachPdfBatch', 'attachPdf', 'showDescriptiveActions', 'getDescriptiveActions', 'openDescriptiveQuestion', 'revealDescriptiveAnswer', 'startSession', 'nextQuestion', 'submitAnswer', 'showMenu', 'endStudy', 'startStudy', 'registerRemediationQuestion', 'registerConfirmationQuestion', 'restoreStudyView', 'openHandoffView', 'reopenMissingWidget']);
const ANDROID_UI_FALLBACK = 'iPhone・Android版ChatGPTアプリで学習枠そのものが見えないと利用者が明示した場合だけ、reopenMissingWidgetを最大1回呼ぶ。ボタンが見えているが反応しないときは別枠の復元を呼ばず、元の枠と学習状態を保持し、ボタン直下の通信・失敗表示を確認してもらう。利用者の「反応しません」を「新しい学習を再開して」と解釈しない。実sessionIdが不明な画面消失に限り引数なし（旧定義ならcurrent-chat）。枠が消失したままならブラウザ https://chatgpt.com/ で同じ会話を開く案内をする。新規startSessionは禁止。サーバー応答だけで実機操作成功を断定しない。';
const BROWSER_FALLBACK = { reason: 'CHATGPT_ANDROID_WIDGET_NOT_RENDERED', url: 'https://chatgpt.com/', instruction: 'Android版ChatGPTアプリで学習画面が表示されない場合は、ブラウザのChatGPTで同じ会話を開いて操作してください。新規セッションを作り直す必要はありません。' };
const WIDGET_HOW = '問題文・図・選択肢は、この下の問題の画面にエンジンが表示している。チャットに問題文・図・選択肢を書き直したり、別の図を探したり描いたりしない。画面のあとのチャットの文は1行まで（「画面の選択肢を押して答えてください」だけ）。長く書くと画面が上に押し出されて見えなくなる。利用者が番号をチャットに書いたら submitAnswer を呼ぶ。question の stem と choices は解説を頼まれたときのためのもの。';

/** AIに渡す結果からは、画面に出した図・表示文を外す（AIが問題を書き直さないように）。全文は _meta.qlp で画面だけに渡す。 */
export function forModel(body) {
  if (!body || typeof body !== 'object') return body;
  // 学習の終了：終了ログと引継ぎデータの全文は画面に出す（AIに要約・省略させない）
  if (typeof body.handoff === 'string' && typeof body.display === 'string') {
    const id = body.handoff.match(/引[継き]ぎ\s*ID\**\s*[：:]\s*\**\s*([A-Za-z0-9]+)/)?.[1];
    return { minutes: body.minutes, totalMinutes: body.totalMinutes, ...(id ? { handoffId: id } : {}), howToShow: '終了ログと引継ぎデータの全文は、この下の画面に表示している。チャットに書き直したり、要約したり、省いたりしない。「引継ぎデータは画面のコピーボタンでコピーできます。新しいチャットでは@メニューから資格学習アプリを選択して、引継ぎデータか引継ぎIDを貼り付けてください」とだけ伝える。' };
  }
  // 強制補強はAIが出題前にエンジンに正答を固定する。問題文・選択肢の再掲はせず画面へ渡す。
  if (body.status === 'confirmation_question') {
    return { status: 'confirmation_question', sessionId: body.sessionId, position: body.position, total: body.total,
      howToProceed: 'AI作成確認問題は登録済み。最初の学習枠が保存済み問題を読み込んで表示する。新しい枠を開くためのrestoreStudyViewは呼ばない。チャットに問題を書き直さず、画面の回答を待つ。採点・次問はエンジンが行う。' };
  }
  if (body.status === 'remediation_question') {
    return { status: 'remediation_question', sessionId: body.sessionId,
      challengeId: body.challengeId, repeated: !!body.repeated,
      howToProceed: 'AI作成確認問題はこの下の学習画面にすべて表示済み。チャットで問題文や選択肢を書き直さず、画面での解答を待つ。採点・再試行は画面とエンジンが行う。' };
  }
  if (body.status === 'menu' && body.menu?.body)
    return { status:'menu', sessionId:body.sessionId, howToProceed:body.menu.kind === 'lesson'
      ? '分野の基礎解説全文と「確認問題へ進む／学習終了」ボタンは同一の学習枠内に表示済み。チャットに解説を再掲せず、確認問題の第1問は利用者がボタンを押すまで作成・登録しない。'
      : 'AIの詳しい解説と次問・終了ボタンは元の学習枠へ更新するために保存済み。チャットに解説や内部JSONを重複表示せず、操作を待つ。' };
  if (body.status === 'descriptiveActions') {
    return { status: 'descriptiveActions', sessionId: body.sessionId,
      questionId: body.question?.questionId, gradingMode: 'none',
      howToProceed: body.explanationMarkdown
        ? 'AI参考解説の全文を現在問に登録しました。学習画面が同じ枠へ解説と直下の操作ボタンを再取得します。画面の表示完了は未確認なので断定せず、解説をチャットに重複出力しない。'
        : '解説の登録完了は未確認。ボタンだけを表示済みと呼ばない。' };
  }
  if (body.status === 'descriptiveQuestion' || body.status === 'descriptiveReveal') {
    return { status: body.status, sessionId: body.sessionId,
      year: body.question?.year, section: body.question?.section,
      number: body.question?.number, gradingMode: 'none',
      howToProceed: body.status === 'descriptiveReveal'
        ? '利用者が「解答・解説を表示」を押した。AIが参考解答を提示する場合、先にgetDescriptiveContextで当該原本問題を読み、公式模範解答と呼ばず、図表・数値を確認できない場合は推測で補わない。土地（午前問11・午後問21）の座標計算・面積計算が必要な小問では三角関数と複素数（通常の座標法も含み、方位・座標・頂点順序を原本照合）の両方を解説する。面積は省略せずConjgとImagを使い、A→B→G→EならAbs(Imag(A*Conjg(B)+B*Conjg(G)+G*Conjg(E)+E*Conjg(A)))/2、対角線AGとBEならAbs(Imag((A-G)*Conjg(B-E)))/2で計算する。複素数は関数電卓で再現できるようArg/Abs/Conjg/Real/Imag・r∠θ・a+bi・STO/RCL/M等から必要な機能名と実際の入力式・途中結果を示し、最後に計算を照合する。DEG設定と角度象限・丸めを明示し、機種ごとの固定キー操作は発明しない。建物（午後問22）には不要な座標計算を追加しない。問題文・表・図を再掲せず、AI参考解説の全文をMarkdownで内部作成し、チャット本文に先出しせずshowDescriptiveActions({sessionId,questionId,shownAt,explanationMarkdown:解説全文,answerSummary:[{number:1,answer:問1の結論},…全小問]})を呼ぶ。解答一覧はチャットに書かず学習枠内の先頭に表示し、未確認の小問には「未確認」と明記する。これにより解説と操作ボタンが同一画面内で縦に連続表示され、次の問題を開くとボタンも消える。成功後は解説をチャットに二重表示しない。土地の全年度の午前11・午後21では、問1から最後の小問まで各設問を省略せず、目的→原本数値・条件→根拠→通常解法（座標法・三角関数など）→該当する場合だけ複素数・関数電卓による別解→検算・丸めの順に解説する。複素数だけの解説は禁止。見出しは『## 問1』など、数式は本文から独立した行、座標はMarkdown表、途中計算は適度に改行し、長文一段落にしない。『公式模範解答ではない』の注意は冒頭1回のみ。回答できない小問は推測せず未確認と明記する。公式模範解答と称さず採点しない。ツールが呼べない・失敗した場合も解説本文と番号選択肢をチャットに代替表示しない。現在の学習枠への登録は未完了だと伝える。'
        : '公式原本の記述式問題を学習画面へ送った。画面が切り替わらなければ知らせてほしいと利用者に伝える。択一式の番号回答や採点は行わず、解答・解説を表示ボタンの押下を待つ。',
    };
  }
  if (body.status === 'sourceUnavailable') {
    return { status: 'sourceUnavailable', sessionId: body.sessionId,
      howToProceed: '公式過去問の利用状況と、必要な場合のPDF登録・AI確認問題ボタンは学習枠内に表示済み。保存方式や内部件数・共有方式は利用者に見せない。添付された実際のPDFが届くまで勝手に取り込みを進めない。' };
  }
  if (body.status === 'attachedBatch' || body.status === 'attached') {
    return { status:body.status, sessionId:body.sessionId,
      ...(body.status === 'attachedBatch' ?
        { queued:body.queued, existing:body.existing, failed:body.failed, pendingOfficialAnswer:body.pendingOfficialAnswer } :
        { year:body.year }),
      howToProceed:'PDFの登録依頼は完了ではありません。受領・queuedのまま「登録済み」と報告せず、今すぐgetOfficialLibrary({sessionId})を呼び、年度別のready/importing/failed/pendingAnswerを確認してください。importingが残る場合は再確認を続け、全年度の状態が確定するまで会話を終えず、追加PDFの添付も求めないでください。画面は自動更新されます。出題可能な年度ができたら公式過去問の操作を案内し、失敗年度だけ理由を伝えてください。' };
  }
  if (body.status === 'officialLibrary') {
    if (body.permissionedUpload) {
      const ready = Array.isArray(body.readyYearDetails) ? body.readyYearDetails : [];
      const importing = Array.isArray(body.importingYears) ? body.importingYears : [];
      const pending = Array.isArray(body.pendingOfficialAnswerYears) ? body.pendingOfficialAnswerYears : [];
      const failed = Array.isArray(body.failedYears) ? body.failedYears : [];
      return { status:'officialLibrary', sessionId:body.sessionId,
        readyYears:ready, importingYears:importing, pendingAnswerYears:pending, failedYears:failed,
        nextChoices: ready.length ? ['公式過去問を解く'] : [],
        howToProceed:ready.length
          ? '検証済みの公式過去問が使えます。本人専用PDF登録画面の「公式過去問を解く」を案内し、利用者の選択を待ってください。'
          : importing.length || pending.length ? '未完了の過去問を登録済みと報告しないでください。本人専用PDF登録画面の自動更新で処理状況を確認してください。確認問題へのボタンはこの画面に表示しません。' :
          '出題可能な公式過去問はありません。登録失敗した年度と理由を明確に伝えてください。確認問題へのボタンはこの画面に表示しません。' };
    }
    return { status: 'officialLibrary', sessionId: body.sessionId,
      howToProceed: '利用可能な年度と試験区分は学習画面に表示済み。内部の保存方式は説明せず、操作ボタンの選択を待つ。' };
  }
  // 学習の始め：免除・学習状況は問題の画面のボタンで聞いている（AIは聞かない）
  if (body.status === 'resumeReady') {
    return {
      status: 'resumeReady', sessionId: body.sessionId, learnerId: body.learnerId,
      qualificationId: body.qualificationId, qualificationName: body.qualificationName, answeredCount: body.answeredCount,
      wrongCount: body.wrongCount, pendingQuestion: body.pendingQuestion, browserFallback: BROWSER_FALLBACK,
      howToProceed: '引継ぎ済みの記録と、再開用の操作ボタンを画面へ送信しました。初回の試験概要や学習条件は聞かず、利用者の操作を待ってください。' + ANDROID_UI_FALLBACK,
    };
  }
  if (Array.isArray(body.onboarding)) {
    // iOSアプリが _meta をウィジェットへ転送しない場合でも、必須の初期質問を表示できる。
    // 公式概要と質問項目は秘匿情報ではない。AIはツールの案内に従い自分で質問を作らない。
    const { planMenu, howToProceed, screen, ...rest } = body; // eslint-disable-line no-unused-vars
    return { ...rest, browserFallback: BROWSER_FALLBACK, howToProceed: '免除（ある資格だけ）と学習状況は学習画面へ送信済み。正常に見えている場合は画面のボタンで選んでもらい、AIは同じ質問や別のフォームを作らない。iPhone・Androidで学習枠が表示されないと報告された場合、sessionIdでreopenMissingWidgetを一度だけ呼び、失敗したらブラウザで同じChatGPT会話を開く案内をする。学習計画・初期診断・開始・進め方の選択はエンジン学習枠で進む。AIは独自メニューを作らず、showMenu も nextQuestion も呼ばない。画面表示はサーバー応答だけでは確認できない。' + ANDROID_UI_FALLBACK };
  }
  const slim = (v) => {
    if (!v?.question) return v;
    const { display, screen, figures, figureUrls, howToShow, shownRef, ...q } = v.question; // eslint-disable-line no-unused-vars
    return { ...v, question: { ...q, figureCount: (figureUrls ?? figures ?? []).length, howToShow: WIDGET_HOW } };
  };
  const out = slim(body);
  return out.next ? { ...out, next: slim(out.next) } : out;
}

/** ChatGPT アプリには、GPTのような指示文を置く場所がない。AIが必ず読むツールの説明に、学習の始め方の順番を入れる（2026-10-18 アプリで試験概要・学習状況の聴取が飛ばされた） */
/** アプリ用の指示文：GPTの指示文と同じ仕様。問題の表示だけ「問題の画面」に差し替える */
export function appInstructions() {
  const activeStudyRule = '【最優先：既存の学習枠を勝手に切り替えない】「入力したがボタンが反応しません」「学習が始まりません」等の報告は不具合報告であり、新しい枠の起動・復元・学習開始・次問への移動指示ではない。学習枠が表示されている限りreopenMissingWidget、openHandoffView、startSession、startStudy、nextQuestionを呼ばず、元の枠と学習状態を維持する。枠内の操作受付・通信状況やエラー表示を確認するよう短く案内する。利用者が明示的に「学習枠自体が表示されない」と言ったときだけreopenMissingWidgetを1回使用する。【新しい学習起動は必ず新規セッション】利用者が@資格学習と資格名を入力して新しい学習画面を求めた場合は、同じチャットで学習中であってもstartSessionを呼び、新規画面・新規セッションを作る。同じ資格にも別資格にも適用する。前の画面は失効し、学習履歴・正誤・復習状況は引継ぎID別に保持する。最終利用者操作から60分経過したセッションは失効する。\n';
  const a = INSTRUCTIONS.indexOf('2. 表示：');
  const b = INSTRUCTIONS.indexOf('3. 利用者が番号を答えたら');
  if (a < 0 || b < 0) return activeStudyRule + INSTRUCTIONS;
  const display = '2. 表示：**問題文・図・選択肢は、エンジンが「問題の画面」に表示する。チャットには書かない（書き直さない・省かない・別の図を探したり描いたりしない）。** 画面の選択肢を押して答えてもらう（番号をチャットに書かれたら `submitAnswer` を呼ぶ）。前置きは短くし、出題の区切りの文（「📍分野」など）は画面に入っている。`status: waiting` のときだけ `screen` をそのまま出す。\n';
  const noInvent = '\n**強制補強：同一分野の公式実践3問連続誤答後は、短い補強説明のあとAI作成確認問題を1問作る。必ず登録前に本文・全選択肢・正答番号を固定し、registerRemediationQuestion を呼ぶ。返った画面が出題するので、AIは問題をチャットへ書き直さない。採点・誤答時の再出題・正解時の公式問題再開は画面とエンジンが制御する。未登録の確認問題で実践問題へ進まない。**\n**仕様に書かれていない選択肢（資格の一覧、独自の「1〜4」の選択肢など）を作らない。** 初回の試験概要→免除・学習状況→学習計画→学習開始→項目の進め方は、startSessionが返すエンジン学習枠内でだけ番号ボタンを表示して直接制御する。ChatGPT側で学習状況のラジオ式フォームや独自の学習計画の承認ボタンを作成してはいけない。showMenu(kind=status/plan/item/exempt)も呼ばない。解説・詳しい説明などAI本文と操作を同枠に入れる必要がある場面だけshowMenu(kind=lesson/next/review)を使う。**前の会話で聞いた免除・学習状況を覚えていても、「前回と同じ条件で進めますか」などと聞いたり、答えを決めたりしない。免除・学習状況は、startSession のあとに nextQuestion を呼べば、エンジンが試験概要の直下にボタンで聞く（AIは聞かない）。ChatGPT標準の質問・選択肢の画面は使わない。**\n**質問の範囲：利用者の質問は、選んだ資格の試験範囲の学習に関することだけ受け付ける。** 試験に関係のない話（このアプリ・システムの開発や運用、他の資格、雑談など）には「学習に関係のないご質問にはお答えできません。試験の学習に関することをご質問ください。」とだけ答え、続きは出題・学習に戻す。言葉の意味があいまいなとき（例：「開発許可」）は、必ず選んだ資格の試験科目での意味（宅建なら都市計画法の開発許可）として答え、聞き返さない。\n**利用者が過去問のPDFを2個以上まとめて添付した場合は、受領報告や確認質問より先に `attachPdfBatch` を1回実行する。1個のみの場合は `attachPdf` を使用する。複数PDFは各年度のファイルごとに処理する。行政書士は本人専用保存であり、正答は公式HTMLを使用するため、正答PDFや共有確認は不要。登録ツールが未実行なら『登録済み』と表示しない。** PDFの中身をAIが書き写して出題・採点しない。';
  // U01：資格名の質問はマスタープロンプトの文言（GPTの指示文は運営者が貼り直すまで変えない）
  const confirmationFlow = '\n【通常の確認問題】「確認問題から」の場合は直ちに第1問を登録。「解説あり」の場合は解説をshowMenu(kind=lesson)へ表示し、利用者が「確認問題へ進む」を押した後にだけ第1問を登録する。同じ分野のAI作成問題を必ず1問ずつ、正答の理由と誤答との違いを説明する簡易解説explanationを付けてregisterConfirmationQuestionに登録する。採点直後は正誤・正答・保存済み簡易解説を同時表示する。画面が第1問から全体の学習位置と確認問題1/3を別々のプログレスバーで表示し、正答を保存して採点する。答えをAIが採点したり、問題を会話に直接書いたりしない。第3問の後は画面で同じ分野の実践問題を選べる。学習結果の選択肢をAIが独自に作らない。解説の開始時には分野の学習画面に全体の進捗を表示する。\n';
  const lessonFlow = '\n【既に固定基礎整理が枠内に表示されていて、利用者がAIによる詳しい補足を明示的に押した場合】「照会番号：L-...」と「追加解説」という依頼に対して、選択資格の分野と理解度に合わせた具体例・誤答しやすい点を作り、必ずshowMenu({kind:lesson,lessonRef:照会番号,body:追加解説Markdown全文,enhance:true})で保存する。AI補足の登録に失敗しても既存の基礎整理・確認問題を消さない。基礎整理の時点では勝手に確認問題を始めない。\n【基礎解説は必ず学習枠内｜解説生成後の唯一の完了条件：showMenu登録の成功】利用者が「○○の基礎解説を作成して学習画面に登録してください。照会番号：L-...」と送ったら、学習段階に合うその分野の基礎解説全文を内部でまとめ、照会番号があれば必ずshowMenu({kind:lesson,lessonRef:照会番号,body:解説全文})で学習画面に表示する。旧画面で照会番号がない場合だけsessionIdとfieldNameを指定する。ChatGPTのチャット本文には解説を一切書かない。確認問題はここでは作らず、「確認問題へ進む」ボタンが押されて「○○の確認問題・第1問へ進む」が届いたときだけregisterConfirmationQuestionを呼び、全3問の第1問を出す。依頼文に「照会番号：C-…」がある場合は registerConfirmationQuestion の confirmationRef にその番号を入れ、sessionId は省略してよい。元の学習枠を優先し、通信が切れた場合もその枠の再取得・再依頼ボタンを維持する。解説を登録できない状態で解説が表示されたと宣言しない。生成した文章をユーザーに直接回答して完了扱いにしない。解説を生成した直後の次の動作は必ずshowMenu(kind=lesson,lessonRef=照会番号,body=全文)の呼出しとし、ツールの戻り値がstatus=menuかつmenu.kind=lessonであることを確認する。登録エラー時はエラーに応じて同じ解説を最大1回だけ再登録し、失敗した場合に限り、生成済みの基礎解説全文をチャットにMarkdownで提示して『学習画面の「AIの解説がチャット側に表示された場合」から、この解説を登録してください』と案内する（画面への登録成功とは言わない）。ツールを試さずチャットに解説を出すことは禁止。成功前に確認問題・次問・学習終了へ勝手に進めない。基礎解説の後にkind=nextを呼ばない。解説を先にチャットへ出してしまう経路は使用しない。\n';
  const explanationFlow = '\n【採点後のAI解説：必ず参照照合】画面から「照合番号：E-...」を含む解説依頼が届いたら、モデルに既に公開されているnextQuestion({sessionId: 照合番号})で採点済み問題の解説資料を読み取る。この番号を渡すときに限り読取専用であり、通常の次問処理を実行しない。両経路とも同じ公式問題・正答と学習履歴を取得する。問題文・全選択肢・公式正答・理解度・苦手履歴を同一セッションから取得し、戻り値のquestion.questionId === grade.questionIdを確認する。正答番号・年度・問番号を推測しない。取得した根拠に基づき、初回は公式の採点上の扱いと確認できる理由に絞った短いMarkdown（通常200〜500文字程度、登録の最小文字数120以上）を作成する。法律問題は必要な条件と条文根拠、計算問題は必要な式・途中値・検算を削らず、根拠未確認の内容を推測しない。全選択肢の詳細は明示希望がある場合に追加する。採点上の特例を説明するため必要な場合を除き、採点時に表示済みの正誤・公式正答番号・選択肢原文一覧は繰り返さず、AIの詳しい解説部分だけをshowMenu(kind=next,body=全文,explanationRef=照合番号,sessionId=取得した値,studyId,learnerId)へ渡す。チャットに解説やJSONを貼らない。最初の取得が失敗した場合、利用者に再操作を求める前に必ず同じE-照合番号をexplainSpec({explanationRef:E-照合番号})で再照合する。両経路とも失敗なら直前会話や隠し文脈だけで解説せず、画面の「解説を再表示」を案内する。E-照合番号を渡す読取専用nextQuestionだけは解説資料の取得時に使用する。実セッションIDで次問へ進むnextQuestion・submitAnswer・startSessionは解説中に呼ばない。完成時にshowMenu(kind=next,body=全文,explanationRef=照合番号)を1回呼ぶ。次問・終了操作は元の学習画面のボタンが管理する。公式図表が必要で画像を確認できない場合は推測で内容を補わない。\n' + OFFICIAL_GRADE_POLICY + '\n';
  const descriptiveFlow = '\n【土地家屋調査士の記述式参考解答】解答依頼を受けたらgetDescriptiveContextで現在の同一問題の原本資料を取得する。長い問題文・表・図は画面で閲覧済みなのでチャットへ再掲せず、解答と途中計算・根拠はチャットには書かず、showDescriptiveActionsのexplanationMarkdownに全て渡す。answerSummaryには各小問の結論を全件登録して枠内先頭へ表示する。土地（午前問11・午後問21）の座標計算・面積計算を必要とする小問では原本の図表・頂点順・丸めを確認し、通常の計算と複素数計算の両方で解く。面積だけ座標法で終わらず、ConjgとImagを用いてA→B→G→EならAbs(Imag(A*Conjg(B)+B*Conjg(G)+G*Conjg(E)+E*Conjg(A)))/2、対角線AGとBEならAbs(Imag((A-G)*Conjg(B-E)))/2の関数電卓入力式と計算過程・検算を必ず示す。点名の座標を変数に登録し未丸め値で計算後、指定どおりに面積を処理する。複素数では、関数電卓の機能名（Arg/Abs/Conjg/Real/Imag・極形式r∠θ・直交形式a+bi・STO/RCL/M等）を用いた入力式、途中値、結果と照合を示す。原本の点T1、T2、Aなどは各点の複素数座標を最初に電卓の変数へ登録し、以降はarg(T2-T1)、arg(A-T1)、Abs(A-T1)のように点名変数を使う。直接arg(-12.99-7.50i)のような差分数値だけの式を主形式にしない。電卓の変数名が点名と違う場合は対応表を示す。複素数全体を保存できない機種では実部と虚部を別々に保存する。機種別のキー順は不要。建物（午後問22）に座標計算を追加しない。図や表の読めない値を推測して正答と称さない.公式模範解答ではないと明示し、採点はしない。土地の全年度の午前11・午後21では、各小問の目的・根拠・途中計算・検算・丸めを丁寧に示し、複素数で解ける小問は関数電卓の入力式と通常解法をともに示す。AI参考解説全文をMarkdown形式で内部作成したら、解説をチャットに先出しせずshowDescriptiveActions({sessionId:原本のセッションID,questionId:原本の問題ID,explanationMarkdown:全文})を呼ぶ。学習画面が解説の直下にボタンを描画し、次の問題へ移る際は画面全体を置き換える。成功後は本文をチャットに繰り返さない。これが使えないときもチャットに解説や番号選択肢を代替表示せず、学習枠への登録未完了を伝える。\n';
  const sharingFlow = '\n【公式過去問の共有保存】共有キャッシュで確認できた実際の年度と資格ごとの試験区分（宅建は本試験、2020・2021年度は10月／12月等）だけを学習画面で表示する。資格と関係のない午前／午後などの区分を追加しない。対応年度であっても未保存なら保存済みと言わない。ほかの利用者が保存済みの部は、その共通データを再利用し、PDF再添付を求めない。未保存の部だけ案内する。以前の会話に添付されたPDFを、現在の学習画面のPDFとして自動取り込んだと推測しない。本人からこの会話へ実際に新しいPDFが添付されたときだけ、原本と正答の同一性を照合する。PDFが1個ならattachPdf、2〜10個ならattachPdfBatchを優先して使う。PDF添付の選択ボタンだけではファイル検索・取り込み・会話メッセージの作成を始めない。利用者向け画面では共有・キャッシュ・URL台帳件数・未登録保存キーなどの内部情報を表示しない。年度と利用可能問題数、公式PDF登録の案内だけ出す。\n【内部処理の非表示】PDFの検索履歴・照合手順・取り込みツール名・保存キー・内部ログ・解析器の事情・AIへの命令文を利用者の会話に書かない。必要な利用者向け案内は学習画面内で簡潔に出す。添付がないときに以前のファイルを探したり、見つかったと報告して処理を続けたりしない。\n';
  const redisplayFlow = '\n【問題の初回表示失敗】利用者が「出てません」「問題が表示されない」「1回で出ない」と報告した場合は、既存の学習枠がある場合は、その枠の再表示・復元ボタンによるgetStudySnapshotの読取専用更新を優先する。モデルはrestoreStudyViewを呼ばない。既存枠が完全に失われ、利用者が明示的に新しい枠で再開を求めた場合だけopenHandoffViewを使用する。問題IDを維持し、勝手に次問へ進めない。成功応答を確認するまでは表示成功と言わない。\n';
  const handoffFlow = '\n【引継ぎからの再開・一回完結】引継ぎIDや引継ぎデータを受け取ったら、startSessionを呼ばずimportHandoffを呼ぶ。この応答自体に画面テンプレートがあり「学習を再開する」ボタンを表示するため、通常はopenHandoffViewを重複して呼ばない。利用者が画面自体が表示されないと明示した場合だけ、返されたsessionIdでopenHandoffViewを1回試す。免除・試験概要・学習状況・計画を聞き直さず、本人が再開ボタンを押すまで待つ。\n';
  const readableEquationRule = '\n【数式を読みやすく表示】学習枠へ登録する数学・測量の解説は、利用者にLaTeX命令（バックスラッシュ付きtimes、approx、frac、cdot等）を見せない。乗算は「×」、概数は「≈」または「約」、分数は「1/2」や「（分子）÷（分母）」、角度は「°」、平方メートルは「m²」を使い、日本語で途中計算を示す。数式の後で値を変えたり丸めを省略したりしない。\n';
  return activeStudyRule + (INSTRUCTIONS.slice(0, a) + display + INSTRUCTIONS.slice(b) + noInvent + confirmationFlow + lessonFlow + explanationFlow + descriptiveFlow + readableEquationRule + sharingFlow + redisplayFlow + handoffFlow).replace('「学習したい資格名を入力してください。（例：宅建、測量士補）」', '「受験する資格名を教えてください。」');
}

// アプリでは、資格の一覧をツールの説明に書かない（ChatGPTが資格の選択肢を勝手に作ったため）。資格名は利用者が自由に入力する
const APP_START_DESC = '【新規学習画面の起動】利用者が@資格学習と資格名を指定したら、同じチャットでの既存学習の有無にかかわらずstartSessionで新規セッションを発行する。旧画面の終了操作は要求しない。セッションは最終利用者操作から60分で失効し、学習履歴は保持する。【表示不能の復旧】この会話でiPhone・Androidの画面が表示されないと利用者が明示した場合、実sessionIdが分かれば指定し、分からなければ引数なしで、旧定義がsessionId必須ならcurrent-chatを指定してreopenMissingWidgetを1度だけ呼ぶ。新規startSessionやshowMenuで代替画面を増やさない。復旧できない場合はブラウザのChatGPTで同じ会話を開くよう案内する。初回の正常表示時は復旧ツールを呼ばない。\n利用者から「2026年度 問6」のような指定があれば、資格名とrequestedQuestionを指定して公式問題を直接開く。指定問が未登録なら別の問を出さない。通常は資格の学習準備を始める。資格台帳には103資格を統合済み（「看護師」「愛玩動物看護師」「医師」「獣医師」なども登録済み）。ただし追加した公式URLの記録は出題・採点可能な問題原本ではなく、原本と公式正答が未検証ならPDF添付やAI作成確認問題を案内する。公式PDFは自動取得できる資格だけ裏で取り込む。qualificationId には、利用者が入力した資格名をそのまま入れる（例：「測量士補」「宅建」「看護師」）。sources は空の配列 [] にする（取得可能ならエンジンが公式サイトから集め、必要な資格は後から本人添付を案内する）。ユーザー入力が「@資格学習 看護師」の場合は qualificationId に必ず「看護師」のみを指定する。「資格学習」はアプリ名であり資格名ではない。資格名が読み取れないときは、このツールを呼ばず、「受験する資格名を教えてください。」とだけ聞く（資格の選択肢を自分で作らない）。';

const APP_FLOW = {
  showMenu: '【基礎解説登録の必須処理】画面から「照会番号：L-英数字16文字」を含む解説依頼が来たら、現在の分野と理解度に合わせた基礎解説全文を作成し、通常のチャット回答の前にshowMenu({kind:"lesson",lessonRef:照会番号,body:解説Markdown全文})を呼ぶ。sessionId・fieldName・studyIdを推測したり利用者に質問したりしない。照会番号からエンジンが元の学習枠を解決する。ツール登録完了を確認し、確認問題は画面のボタンまで始めない。',
  importHandoff: '引継ぎデータやIDから再開するときは必ずimportHandoffを先に呼ぶ。成功した応答自身に操作可能な学習枠が付くので、通常はopenHandoffViewを続けて呼ばない。画面が見えないと利用者が明示した場合だけopenHandoffViewを一度呼ぶ。復元した画面の「学習を再開する」まで待ち、初回概要やstartSessionに戻らない。',
  reopenMissingWidget: '学習枠の表示不能を利用者が明示したときに限り、実sessionIdが分かれば指定し、不明なら引数なし（旧定義が必須ならcurrent-chat）で同じ会話の保存済み画面を1回だけ新しい枠へ復元。モデルは新規資格学習を開始しない。ホスト側で見えない場合、再試行は1回で停止し、同じ会話をWebで開く手順を案内する。',
  nextQuestion: '【公式過去問の直接指定】既存sessionIdがあり、利用者が「2026年度 問6」のように問を指定したらquestionにそのまま指定内容を渡す。学習計画の途中でも明示指定だけは直接出題する。未登録・別区分なら別の問にすり替えない。sessionIdが不明ならstartSessionのrequestedQuestionを使用する。【記述式AI参考解説の後のみ】もしshowDescriptiveActionsがモデル側で呼び出せない場合、既存のnextQuestion({sessionId:現在の実セッションID,question:「記述式解説後の操作メニュー:」+現在のquestionId})で現在問の操作画面を読取専用取得できる。解説が完了してからだけ実行する。この特殊なquestionは問題を進めない。解説完了前・別問IDでは無効。解説が登録できない場合は学習枠への登録未完了を伝え、チャット本文に解説や番号選択肢を代替表示しない。【公式解説資料の安全な取得】学習画面から「照合番号：E-英数字16文字」が届いた場合、説明する前に、モデルから既に利用可能なnextQuestion({sessionId:照合番号})をまず呼ぶ。E-番号のときは読取専用で次問へ進まない。初回に失敗してもそこで諦めず、同じ番号をexplainSpec({explanationRef:照合番号})へ渡して自動再照合する。戻り値のstatusがexplanationContextでquestion.questionIdとgrade.questionIdが一致したら、各選択肢の根拠と計算をMarkdownの全文にまとめ、showMenu(kind=next,body=全文,explanationRef=照合番号,sessionId=取得した値,studyId,learnerId)で解説とその下のボタンを表示する。チャットへ直接解説を書かない。データが読めなければ推測しない。解説資料の再取得にexplainSpecがモデル側で利用可能なら、その読取専用ツールを使ってもよい。照合番号で資料を読むときは、実セッションIDの入力やユーザーへの問題文の再添付を要求しない。【通常の出題】【順番：通常のAI作成確認問題はregisterConfirmationQuestionへ登録して画面で採点する。3問終了後の「同じ分野の実践問題へ」は画面が直接処理する。公式問題は解説を見せる前に次の問題へ進めない】公式過去問の解説依頼にはE-照合番号で読取専用nextQuestion({sessionId:E-照合番号})を先に呼び、失敗したらexplainSpec({explanationRef:E-照合番号})を試し、サーバーの採点済み問題に基づいてMarkdown全文を作り、showMenu(kind=next,body=全文,explanationRef=照合番号)に送ってボタンと一緒に表示する。内部JSONや解説をチャットに書かない。非表示文脈だけで採点や解説をしない。次問・終了ボタンは画面で管理する。利用者が「次の問題へ」と答えたときに、このツールを呼ぶ。【画面から送られる短い文】利用者が「○○の基礎解説を作成して学習画面に登録してください。」と送ってきたら、その分野の学習段階に合った基礎解説全文をMarkdownで内部作成し、本文は一文字もチャットに書かず、照会番号L-...があれば必ず showMenu({kind:lesson,lessonRef:照会番号,body:解説全文}) を呼ぶ。旧画面で照会番号が無い場合だけsessionIdとfieldNameを渡す。学習画面には解説と「確認問題へ進む／学習終了」を同じ枠の中に表示する。AIは次の確認問題を自動作成しない。利用者が画面の「確認問題へ進む」を押すと「○○の確認問題・第1問へ進む」が送られるので、そのときだけ registerConfirmationQuestion に本文・全選択肢・固定正答を登録し、3問中第1問の画面を出す。解説のチャット表示、解説のないボタン表示、解説と別枠の確認問題の自動連続生成を禁止する。「○○を確認問題から始めます。」または「○○の確認問題・第1問へ進む」と送ってきたら、解説を再表示せず、registerConfirmationQuestion で同分野の第1問を出す。以後は画面の「次の確認問題へ」が押されたときだけ同じ分野の第2問、第3問を同ツールへ登録する。問数・全体の位置はエンジンの画面が第1問から表示する。3問の採点後は画面に「同じ分野の実践問題へ」などの選択肢が出る。AIは独自の結果メニューやプログレスバーを作らず、次の分野へ自動で進めない。「○○を実践問題から始めます。」「次の問題へ」と送ってきたら、このツールを呼んで過去問を登録する。学習画面は最初の枠が保存状態を読んで更新する。新しい学習枠を作るためにrestoreStudyViewを呼ばない。AIはその前後に長い文を書かない。「今日はここまで。学習を終了します。」と送ってきたら、すぐ endStudy を呼ぶ（studyId は startStudy の結果の値、sessionId は今の学習の sessionId）。終了ログと引継ぎデータは画面に出るので、チャットに書き直さない。通常の3問の確認問題は画面が採点するため、AIはshowMenu(kind=next)を呼ばない。公式過去問の詳しい解説は検証済みexplainSpecの全データに基づき作成し、showMenu({kind=next,body:解説全文,explanationRef:照合番号,sessionId:取得したID,studyId,learnerId})を呼んで解説本文の直下に次問・終了ボタンを新しく表示する。生JSONや内部指示、解説本文をチャットに表示しない。',
  startSession: '【新規起動の扱い】同じ会話に既存学習があっても、利用者が@資格学習や新規起動を指示したらstartSessionを呼ぶ。新しいセッションを生成して古い画面を無効化する。画面復元だけの依頼ならreopenMissingWidgetを使う。【起動ゲート：資格学習＋資格名の入力時は、いかなる文章・メニュー生成より先に必ずこのstartSessionを呼ぶ。資格名だけをqualificationIdへ渡しsources:[]。成功したらエンジン学習枠の操作のみ案内する。ChatGPT独自の4択・5択の学習方法メニューやラジオ選択を絶対に生成しない。接続できない場合は失敗を明示し、汎用メニューへフォールバックしない。引継ぎIDはimportHandoff優先。】【指定問の直接出題が優先】利用者が「2026年度 問6を出して」のように過去問番号を指定した場合は、startSession({qualificationId:会話で既知の資格名,sources:[],requestedQuestion:{year:2026,questionNumber:6}})を直接呼んで問題を出す。引継ぎIDを伴う場合はlearnerIdも渡し、学習記録を維持する。セッションIDが不明でも「出題できません」と答えず、この呼び出しを行う。結果がquestionUnavailableなら指定した問の未登録・取得待ちだけを案内し、他の問題を推測して出さない。通常の初期学習だけは次の順序を守る。【引継ぎIDがある場合はimportHandoffを優先する。startSessionは初回用】初回学習の【利用コード】エンジンが ACCESS_CODE_REQUIRED を返したら、「noteの記事に書かれた利用コードを入力してください」とだけ伝えて入力を待ち、入力されたコードをそのまま accessCode に入れて、もう一度呼ぶ。コードを推測・補完・提案しない。DAILY_LIMIT なら hint をそのまま伝えて終える。【学習の始め方：この順で進め、飛ばさない。資格名が入力されていたら、まずこのツールを呼ぶ】①このツールは必ず試験概要と学習条件の画面を先に出す。公式サイトから自動取り込みできる資格だけ裏で取得する。PDFの利用者添付が必要な資格は、承認後の問題画面で添付方法を案内する。「セッション」など内部用語は利用者に見せない。②試験概要はエンジンが画面に出すので、AIは概要を書かず、学習の案内と過去問の取得状況だけ短く伝える。③このツールの結果として、エンジンが画面に試験概要を出し、その直下に免除（制度がある資格だけ）と学習状況のボタンを出す（nextQuestion は呼ばない）。AIは showMenu（kind=exempt / status）を呼ばず、ChatGPT標準の質問・選択肢の画面も使わず、押されるまで待つ。④学習状況を選んだらエンジンが保存し、同じ枠に学習計画と固定の4ボタン「この学習計画で始める／学習計画を見直す／初期診断で苦手分野を調べる／今は学習しない」を表示する。AIは別の学習計画を書かず、showMenu(kind=status/plan/item/exempt)を呼ばず、ChatGPT標準のラジオ選択や独自の承認メニューを作らない。⑤学習計画の見直し・承認・分野開始も枠内のエンジンが処理する。既存の枠が残る場合は枠内の再取得（getStudySnapshot）を使い、通常進行でrestoreStudyViewを呼ばない。既存枠が失われたときだけ、利用者が「画面が表示されない」と明示した場合は現在のsessionIdでreopenMissingWidgetを1回だけ使う。出題・採点・学習開始をやり直さない。openHandoffViewは引継ぎデータ取込み直後の新会話に限定する。',
  startStudy: '通常は学習計画の「この学習計画で始める」ボタンがエンジンから呼び出す。新規学習の承認や分野の進め方は枠内で完結するため、AIはshowMenu(kind=item)や別の質問フォームを追加しない。明示された再開時でも既存の学習状態を尊重する。',
};

function legacyWidgetHtml(uri) {
  // ChatGPT mobile may cache a resource URI across deployments. Preserve
  // stable HTML for that URI rather than delivering newer Android code under
  // an old URI. The latest v170 remains the default for refreshed connections.
  if (uri === WIDGET_URI) return widgetHtml();
 if (uri === 'ui://qlp/question-v9212.html') return widgetHtml();
  if (uri === stable205Uri) return stable205Html();
  if (uri === STABLE_206_URI) return stable206Html();
  if (uri === STABLE_209_URI) return stable209Html();
  if (uri === STABLE_210_URI) return stable210Html();
  if (uri === STABLE_211_URI) return stable211Html();
  if (uri === STABLE_207_URI) return stable207Html();
  if (uri === STABLE_208_URI) return stable208Html();
  if (uri.endsWith('/question-v204.html')) return stable204Html();
  if (uri.endsWith('/question-v203.html')) return stable203Html();
  if (uri.endsWith('/question-v202.html')) return stable202Html();
  if (uri.endsWith('/question-v201.html')) return stable201Html();
  if (uri.endsWith('/question-v200.html')) return stable200Html();
  if (uri.endsWith('/question-v199.html')) return stable199Html();
  if (uri.endsWith('/question-v198.html')) return stable198Html();
  if (uri.endsWith('/question-v197.html')) return stable197Html();
  if (uri.endsWith('/question-v196.html')) return stable196Html();
  if (uri.endsWith('/question-v195.html')) return stable195Html();
  if (uri.endsWith('/question-v194.html')) return stable194Html();
  if (uri.endsWith('/question-v193.html')) return stable193Html();
  if (uri.endsWith('/question-v192.html')) return stable192Html();
  if (uri.endsWith('/question-v191.html')) return stable191Html();
  if (uri.endsWith('/question-v190.html')) return stable190Html();
  if (uri.endsWith('/question-v189.html')) return stable189Html();
  if (uri.endsWith('/question-v188.html')) return stable188Html();
  if (uri.endsWith('/question-v187.html')) return stable187Html();
  if (uri.endsWith('/question-v186.html')) return stable186Html();
  if (uri.endsWith('/question-v185.html')) return stable185Html();
  if (uri.endsWith('/question-v184.html')) return stable184Html();
  if (uri.endsWith('/question-v183.html')) return stable183Html();
  if (uri.endsWith('/question-v182.html')) return stable182Html();
  if (uri.endsWith('/question-v181.html')) return stable181Html();
  if (uri.endsWith('/question-v180.html')) return stable180Html();
  if (uri.endsWith('/question-v179.html')) return stable179Html();
  if (uri.endsWith('/question-v178.html')) return stable178Html();
  if (uri.endsWith('/question-v177.html')) return stable177Html();
  if (uri.endsWith('/question-v176.html')) return stable176Html();
  if (uri.endsWith('/question-v175.html')) return stable175Html();
  if (uri.endsWith('/question-v174.html')) return stable174Html();
  if (uri.endsWith('/question-v173.html')) return stable173Html();
  if (uri.endsWith('/question-v172.html')) return stable172Html();
  if (uri.endsWith('/question-v171.html')) return stable171Html();
  if (uri.endsWith('/question-v170.html')) return stableAndroid170Html();
  if (uri.endsWith('/question-v169.html')) return stableAndroid169Html();
  return stableLegacyHtml();
}
function widgetResource(baseUrl, uri = WIDGET_URI) {
  const origin = (() => { try { return new URL(baseUrl).origin; } catch { return null; } })();
  const csp = { connectDomains: origin ? [origin] : [], resourceDomains: origin ? [origin] : [] };
  return {
    uri,
    mimeType: WIDGET_MIME,
    text: legacyWidgetHtml(uri),
    _meta: {
      ui: { prefersBorder: true, ...(origin ? { domain: origin } : {}), csp },
      'openai/widgetPrefersBorder': true,
      ...(origin ? { 'openai/widgetDomain': origin } : {}),
      'openai/widgetCSP': { connect_domains: csp.connectDomains, resource_domains: csp.resourceDomains },
      'openai/widgetDescription': '過去問の問題文・公式PDFの図・選択肢を表示し、選択肢を押すと採点する画面。',
    },
  };
}
const WIDGET_TOOL_META = { ui: { resourceUri: WIDGET_URI }, 'openai/outputTemplate': WIDGET_URI, 'openai/widgetAccessible': true };
// showMenuはAIが作成した本文の受け渡し先。モデル非公開だと学習方法保存後に解説が永遠に届かない。
// 初回起動と明示的な引継ぎ復元だけが学習枠を生成する。
// 確認問題の登録・次問・採点・解説登録はデータ専用。テンプレートを付けると毎回新しい学習枠が生成される。
// 最初のstartSession枠はgetStudySnapshotで保存済み解説・問題を読取更新する。
const LESSON_PUBLISH_META = { ui: { visibility: ['model', 'app'] }, 'openai/widgetAccessible': true };
/**
 * 読取専用の公式解説参照は、KV反映直後やCloud Run初回接続の一時的失敗を
 * 利用者へ返す前に最大3回まで自動再照合する。
 * 同じ照合番号でのみGETし、出題・採点・セッション状態には触らない。
 */
async function readConfirmationRef(callApi, ref) {
  const res = await callApi('GET', `/v1/confirmation-ref/${encodeURIComponent(ref)}`);
  if (!res || res.status >= 400 || !res.body?.sessionId) return null;
  return res.body;
}

async function readExplanationRef(callApi, ref) {
  const path = '/v1/explanation-ref/' + encodeURIComponent(ref);
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await callApi('GET', path);
      last = result;
      if (result?.status < 400) {
        if (attempt > 0) console.info(JSON.stringify({ event:'explanation_ref_recovered', attempts:attempt + 1 }));
        return result;
      }
      const code = result?.body?.error;
      const transient = [404, 408, 409, 425, 429, 500, 502, 503, 504].includes(result?.status) &&
        (result?.status !== 409 || code === 'NO_GRADED_EXPLANATION' || code === 'EXPLANATION_SOURCE_MISMATCH') &&
        (result?.status !== 404 || code === 'EXPLANATION_REF_EXPIRED' || code === 'EXPLANATION_QUESTION_NOT_FOUND');
      if (!transient) break;
    } catch (error) {
      last = { status:503, body:{ error:'EXPLANATION_LOOKUP_TEMPORARY' } };
    }
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, attempt ? 240 : 90));
  }
  // 照合番号や個人情報はログに残さない。
  console.warn(JSON.stringify({event:'explanation_ref_read_failed',
    status:last?.status ?? 503, code:String(last?.body?.error ?? 'UNKNOWN').slice(0,80)}));
  return last ?? { status:503, body:{error:'EXPLANATION_LOOKUP_TEMPORARY'} };
}

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/**
 * JSON-RPC の1件を処理する。callApi(method, path, body) は認証済みで API を呼び、{status, body} を返す。
 * 通知（id が無いもの）は null を返す。
 */
/** openDescriptiveQuestion の呼び出し元をログ用に整える。問題文・個人情報は入れない（Issue #5、記名：Duet）。 */
export function openDescriptiveCaller(args, params, widget, res) {
  const str = (v, n = 40) => (typeof v === 'string' ? v.slice(0, n) : null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const o = args && typeof args.origin === 'object' && args.origin !== null ? args.origin : null;
  const origin = o ? {
    via: str(o.via, 16), frame: str(o.frame, 16), frameAgeSec: num(o.frameAgeSec), seq: num(o.seq),
    action: str(o.action, 24), trusted: typeof o.trusted === 'boolean' ? o.trusted : null, pointer: str(o.pointer, 12),
    msSinceTap: num(o.msSinceTap), shownQuestionId: str(o.shownQuestionId, 80),
    callers: Array.isArray(o.callers) ? o.callers.filter((c) => typeof c === 'string').slice(0, 4).map((c) => c.slice(0, 40)) : [],
    bridge: str(o.bridge, 12),
  } : null;
  const meta = params && typeof params._meta === 'object' && params._meta !== null ? params._meta : {};
  return {
    sessionId: str(args?.sessionId, 64), year: num(args?.year), number: num(args?.number),
    // 午後の部の問21は土地、問22は建物（ログを読みやすくするための見出し）
    area: args?.number === 21 ? '土地' : args?.number === 22 ? '建物' : null,
    widgetConnection: !!widget, hasOrigin: !!origin, origin,
    // _meta は値に利用者の地域などが入りうるので、キー名だけ残す。
    metaKeys: Object.keys(meta).filter((k) => typeof k === 'string').slice(0, 20).map((k) => k.slice(0, 60)),
    status: res?.body?.status ?? null,
    questionId: res?.body?.question?.questionId ?? res?.body?.questionId ?? null,
  };
}

export async function handleRpc(msg, callApi, { widget = false, baseUrl = '' } = {}) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid Request');
  const isNotification = msg.id === undefined;
  if (isNotification) return null;
  const { id, method, params = {} } = msg;
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return ok(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: widget ? { tools: { listChanged: false }, resources: { listChanged: false } } : { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: widget ? appInstructions() : INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, {
        tools: TOOLS.filter((t) => widget || !t.appOnly).map(({ name, description, inputSchema, uiOnly, meta }) => ({ name, description: widget && name === 'startSession' ? `【この学習アプリの仕様（必ず守る）】\n${appInstructions()}\n\n${APP_FLOW[name]}\n${APP_START_DESC}` : widget && APP_FLOW[name] ? `${APP_FLOW[name]}\n${description}` : description, inputSchema, ...((widget && WIDGET_TOOLS.has(name) || name === 'showDescriptiveActions') ? { _meta: (['startSession','importHandoff','openHandoffView','reopenMissingWidget','attachPdf', 'attachPdfBatch','openDescriptiveQuestion'].includes(name)) ? { ...WIDGET_TOOL_META, ...(meta || {}) } : (meta ? { ...LESSON_PUBLISH_META, ...meta } : LESSON_PUBLISH_META) } : meta ? { _meta: meta } : uiOnly ? { _meta: { ui: { visibility: ['app'] }, 'openai/widgetAccessible': true, 'openai/visibility': 'private' }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } } : {}) })),
      });
    case 'resources/list':
      if (!widget) return fail(id, -32601, `Method not found: ${method}`);
      return ok(id, { resources: [{ uri: WIDGET_URI, name: '問題の画面', mimeType: WIDGET_MIME }, ...LEGACY_WIDGET_URIS.map((u) => ({ uri: u, name: '旧版互換の問題の画面', mimeType: WIDGET_MIME }))] });
    case 'resources/templates/list':
      if (!widget) return fail(id, -32601, `Method not found: ${method}`);
      return ok(id, { resourceTemplates: [] });
    case 'resources/read':
      if (widget && (params.uri === WIDGET_URI || LEGACY_WIDGET_URIS.includes(params.uri))) console.info(JSON.stringify({ event: 'widget_resource_read', version: WIDGET_VERSION, legacy: params.uri !== WIDGET_URI, requestedVersion: Number(params.uri.match(/question-v(\d+)\.html$/)?.[1] ?? 0) }));
      if (!widget) return fail(id, -32601, `Method not found: ${method}`);
      if (params.uri !== WIDGET_URI && !LEGACY_WIDGET_URIS.includes(params.uri)) return fail(id, -32602, `Unknown resource: ${params.uri}`);
      return ok(id, { contents: [widgetResource(baseUrl, params.uri)] });
    case 'tools/call': {
      const tool = BY_NAME.get(params.name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${params.name}`);
      const args = params.arguments ?? {};
      if (widget && tool.name === 'startSession') console.info(JSON.stringify({ event: 'widget_session_start_called', version: WIDGET_VERSION }));
      for (const k of tool.inputSchema.required ?? []) {
        if (args[k] === undefined || args[k] === null || args[k] === '') {
          return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'ARGUMENT_REQUIRED', argument: k }) }] });
        }
      }
      if (tool.appOnly && !widget) return fail(id, -32602, `Unknown tool: ${params.name}`);
      // 「shown:番号」は画面専用（出した問の控え）。引数を増やすと、ChatGPT側の古いツール一覧で落とされるおそれがあるため question を使う。
      // 画面以外からの指定や、ほかの指定との併用は、何も変えずに断る。
      if (tool.name === 'nextQuestion' && String(args.question).startsWith('shown:')) {
        const alone = widget && Object.keys(args).every((k) => k === 'sessionId' || k === 'question');
        const { status, body } = alone ? await callApi('POST', `/v1/shown/${encodeURIComponent(args.sessionId)}`, { shownRef: String(args.question).slice(6) })
          : { status: 400, body: { error: 'SHOWN_REF_INVALID' } };
        return ok(id, { isError: status >= 400, content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body });
      }
      // 既存のモデル公開ツールからも一時照合番号を利用できるようにする。
      // 新規ツールがChatGPTの登録済み一覧にまだ反映されない場合の読取専用経路。
      if (tool.name === 'nextQuestion' && /^E-[A-Za-z0-9_-]{16}$/.test(String(args.sessionId || ''))) {
        const result = await readExplanationRef(callApi, args.sessionId);
        if (result.status >= 400) return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify(result.body) }], structuredContent: result.body });
        const { question, grade } = result.body ?? {};
        if (!question?.questionId || question.questionId !== grade?.questionId) {
          const error = { error: 'EXPLANATION_BINDING_MISMATCH' };
          return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }], structuredContent: error });
        }
        return ok(id, { isError: false, content: [{ type: 'text', text: JSON.stringify(result.body) }], structuredContent: result.body });
      }
      if (tool.name === 'explainSpec' && !args.explanationRef && !args.sessionId) {
        return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'EXPLANATION_REFERENCE_REQUIRED' }) }], structuredContent: { error: 'EXPLANATION_REFERENCE_REQUIRED' } });
      }
      // 「解説あり」の基礎解説を保存してから表示。画面復帰時に確認問題が割り込まない。
      if (widget && tool.name === 'showMenu' && args.kind === 'lesson' && !args.sessionId && !args.lessonRef) {
        const error = { error: 'LESSON_SESSION_REQUIRED' };
        return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }], structuredContent: error });
      }
      if (widget && tool.name === 'showMenu' && args.kind === 'lesson' && (args.lessonRef || args.sessionId)) {
        const prepared = tool.local(args);
        if (!prepared?.menu?.body) {
          const error = { error: 'LESSON_BODY_REQUIRED' };
          return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }], structuredContent: error });
        }
        const posted = await callApi('POST', args.lessonRef
          ? '/v1/lesson-requests/' + encodeURIComponent(args.lessonRef) + '/publish'
          : '/v1/sessions/' + encodeURIComponent(args.sessionId) + '/lesson',
          { fieldName: args.fieldName, body: prepared.menu.body, prepared:args.prepared===true, enhance:args.enhance===true });
        // 個人情報・解説本文を出さず、画面登録の成否だけを残す。
        console.info(JSON.stringify({event:'lesson_publish_outcome',status:posted.status,
          code:posted.status>=400?String(posted.body?.error||'UNKNOWN').slice(0,80):'OK'}));
        if (posted.status >= 400) return ok(id, { isError: true,
          content: [{ type: 'text', text: JSON.stringify(posted.body) }], structuredContent: posted.body });
        const visible = forModel(posted.body);
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(visible) }],
          structuredContent: visible, _meta: { qlp: { ...posted.body, at: Date.now() } } });
      }
      if (widget && tool.name === 'showMenu' && args.kind === 'next' && args.explanationRef) {
        const posted = await callApi('POST',
          `/v1/explanation-ref/${encodeURIComponent(args.explanationRef)}/publish`, { body:args.body });
        if (posted.status >= 400) return ok(id, {isError:true,content:[{type:'text',text:JSON.stringify(posted.body)}],structuredContent:posted.body});
        const visible = forModel(posted.body);
        return ok(id, { content:[{type:'text',text:JSON.stringify(visible)}], structuredContent:visible,
          _meta:{qlp:{...posted.body,at:Date.now()}} });
      }
      if (tool.local && !(tool.name === 'explainSpec' && (args.sessionId || args.explanationRef))) {
        let out = tool.local(args);
        if (tool.name === 'showMenu' && args.kind === 'next' && args.sessionId && out) {
          // 分野の切替はサーバーに保存された採点済みの問と先取りした次問だけから確定する。
          const context = await callApi('GET', `/v1/sessions/${encodeURIComponent(args.sessionId)}/explanation`);
          if (context.status < 400 && context.body?.nextChoice) {
            const change = context.body.nextChoice.fieldChange;
            const alreadyExplained = !!out.menu.body;
            const menu = { ...out.menu,
              choices: [change ? '次の分野の問題へ' : '次の問題へ',
                ...(!alreadyExplained ? ['解説を見る'] : []),
                ...(change ? ['この分野の実践問題を続ける', '総復習（間違えた問題）'] : []), '今日はここまで（学習を終了）'],
              actions: ['next', ...(!alreadyExplained ? ['explain'] : []),
                ...(change ? ['continueField', 'review'] : []), 'end'],
              ...(context.body.journey ? { journey: context.body.journey } : {}),
              ...(context.body.fieldJump ? { fieldJump: context.body.fieldJump } : {}),
              ...(change && context.body.nextChoice.nextFieldName ? { nextFieldName: context.body.nextChoice.nextFieldName } : {}) };
            out = { ...out, menu };
          }
        }
        if (!out) return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'ARGUMENT_INVALID', argument: tool.uiOnly ? 'stage/version' : 'kind' }) }] });
        if (tool.uiOnly) return ok(id, { content: [], structuredContent: out });
        // 解説方針はAIが使用する。showMenuと同じUI専用メタデータに隠してはいけない。
        if (tool.name === 'explainSpec') return ok(id, { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out });
        return ok(id, { content: [{ type: 'text', text: JSON.stringify({ status: out.status, howToProceed: out.howToProceed }) }], structuredContent: { status: out.status, howToProceed: out.howToProceed }, _meta: { qlp: { ...out, at: Date.now() } } });
      }
        if (tool.name === 'registerConfirmationQuestion' && !args.sessionId && args.confirmationRef) {
    const resolvedConfirmation = await readConfirmationRef(callApi, args.confirmationRef);
    if (!resolvedConfirmation?.sessionId) return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'CONFIRMATION_REFERENCE_NOT_FOUND' }) }], structuredContent: { error: 'CONFIRMATION_REFERENCE_NOT_FOUND' } });
    args.sessionId = resolvedConfirmation.sessionId;
  }
  if (tool.name === 'registerConfirmationQuestion' && !args.sessionId && !args.confirmationRef) return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'CONFIRMATION_SESSION_REQUIRED' }) }], structuredContent: { error: 'CONFIRMATION_SESSION_REQUIRED' } });
const [m, path, body] = tool.api(args);
      const res = m === 'GET' && /^\/v1\/explanation-ref\/E-[A-Za-z0-9_-]{16}$/.test(path)
        ? await readExplanationRef(callApi, decodeURIComponent(path.split('/').at(-1)))
        : await callApi(m, path, body);
  if (tool.name === 'openDescriptiveQuestion') {
    // 問題文は含めず、引数（年・部・問）と応答の状態だけを記録する。
    const diagramBlocks = Array.isArray(res.body?.question?.layout)
      ? res.body.question.layout.filter((block) => block?.kind === 'figure')
      : [];
    const diagramHttpsCount = diagramBlocks.filter((block) => typeof block?.url === 'string' && block.url.startsWith('https://')).length;
    console.log('[issue5-log]', 'open-descriptive-question', JSON.stringify({
      year: args.year ?? null,
      section: args.section ?? null,
      number: args.number ?? null,
      status: res.body?.status ?? null,
      questionId: res.body?.question?.questionId ?? res.body?.questionId ?? null,
      diagramBlockCount: diagramBlocks.length,
      diagramHttpsCount,
      diagramUrlsAbsolute: diagramBlocks.length > 0 && diagramHttpsCount === diagramBlocks.length,
    }));
    // 誰が開いたか（画面の枠・押されたボタン・呼び出し元）。origin が無ければAIの呼び出しか、ホストが引数を落とした。
    console.log('[issue5-log]', 'open-descriptive-caller', JSON.stringify(openDescriptiveCaller(args, params, widget, res)));
  }
      // 明示指定の公式問は初期画面を経由しない。出題成功・対象問未登録の双方を同じ問題画面へ返す。
      if (widget && tool.name === 'startSession' && args.requestedQuestion &&
          res.status < 400 && res.body?.sessionId) {
        const view = forModel(res.body);
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(view) }],
          structuredContent: view, _meta: { qlp: { ...res.body, at: Date.now() } } });
      }
      if (widget && tool.name === 'importHandoff') console.info(JSON.stringify({event:'widget_handoff_import_called',version:WIDGET_VERSION,status:res.status,successful:res.status < 400}));
  if (widget && tool.name === 'importHandoff') { try { const _hb = typeof res.body === 'string' ? JSON.parse(res.body) : res.body; console.log('[issue5-log]', 'handoff-import', JSON.stringify({ sessionId: _hb?.sessionId ?? null, learnerId: _hb?.learnerId ?? null, qualificationName: _hb?.qualificationName ?? null, hasHandoff: typeof args?.handoff === 'string' && args.handoff.length > 0, status: res.status, successful: res.status < 400 })); } catch (e) {} }
      // アプリでは、資格名を受けたらすぐ試験概要と免除・学習状況のボタンを画面に出す（AIが次に nextQuestion を呼ぶのに頼らない）
      if (widget && tool.name === 'startSession' && res.status < 400 && res.body?.sessionId && res.body.status !== 'resumeReady') {
        // 現行エンジンは最初の応答へ導入画面を含める。余分な nextQuestion を呼ばず1回で表示する。
        let merged = res.body;
        if (!Array.isArray(merged.onboarding) || !merged.onboarding.length) {
          // 旧サーバーとの互換。ただし取得失敗時は空の学習終了画面へ進めない。
          const nx = await callApi('POST', `/v1/sessions/${encodeURIComponent(res.body.sessionId)}/next`, undefined);
          if (nx.status >= 400 || !Array.isArray(nx.body?.onboarding) || !nx.body.onboarding.length) {
            return ok(id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'ONBOARDING_UNAVAILABLE' }) }],
              structuredContent: { status: 'toolError', error: 'ONBOARDING_UNAVAILABLE', sessionId: res.body.sessionId, learnerId: res.body.learnerId } });
          }
          merged = { ...nx.body, sessionId: res.body.sessionId, learnerId: res.body.learnerId ?? nx.body.learnerId, job: res.body.job };
        }
        const view = forModel(merged);
        console.info(JSON.stringify({ event: 'widget_session_start_responded', version: WIDGET_VERSION, status: merged.status ?? 'unknown', onboarding: merged.onboarding.length }));
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(view) }], structuredContent: view, _meta: { qlp: { ...merged, at: Date.now() } } });
      }
      if ((widget && WIDGET_TOOLS.has(tool.name) || tool.name === 'showDescriptiveActions') && res.status < 400) {
        const view = forModel(res.body);
        return ok(id, { ...(tool.name === 'importHandoff' ? { isError: false } : {}), ...(tool.name === 'attachPdf' ? { isError: false } : {}), content: [{ type: 'text', text: JSON.stringify(view) }], structuredContent: view, _meta: { qlp: { ...res.body, at: Date.now() } } });
      }
      // 状況照会は新しい学習画面を生成しないデータ専用処理。
      // ウィジェットには完全な年度別情報を渡し、AIの通常応答には公開しない。
      if (tool.name === 'getOfficialLibrary' && res.status < 400) {
        const view = forModel(res.body);
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(view) }],
          structuredContent: view,
          ...(widget ? { _meta: { qlp: { ...res.body, at: Date.now() } } } : {}) });
      }
      // 出した問の番号は画面（_meta）だけに渡し、AIが読む2つの欄からは除く
      const text = JSON.stringify(res.body, (k, v) => (k === 'shownRef' ? undefined : v));
      return ok(id, {
        isError: res.status >= 400,
        content: [{ type: 'text', text }],
        structuredContent: JSON.parse(text),
        ...(widget && text !== JSON.stringify(res.body) ? { _meta: { qlp: res.body } } : {}),
      });
    }
    default:
      return fail(id, -32601, `Method not found: ${method}`);
  }
}
