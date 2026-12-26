/**
 * 文章だけの入口（/ai）で見せる画面の部品。記名：Duet（2026-12-26）
 *
 * 画面版（widget-current.js）と同じ内容・同じ順番を、文章と番号の選択肢にする。通信も保存もしない。
 * 記述式・問題形式の決め方は、画面版の同名の関数と同じ結果になることを試験で確かめている（text-host.test.js）。
 */
import { ANSWER_PROMPT } from './engine.js';
import { instantFeedbackModel } from './instant-feedback.js';

const nfkc = (v) => String(v ?? '').normalize('NFKC');
const https = (u) => (/^https:\/\/[^\s<>"]+$/.test(String(u ?? '')) ? String(u) : null);
const link = (label, url) => (https(url) ? `[${label}](${url})` : null);
export const join = (...lines) => lines.flat(3).filter((x) => x !== null && x !== undefined && x !== false && x !== '').join('\n');
export const paras = (...blocks) => blocks.flat(3).filter(Boolean).join('\n\n');

// ---- 記述式・計画（画面版と同じ決まり） ----
const FIELD_CODES = { l1: '午前の部（測量・択一）', l2: '午前の部（測量・記述）', l3: '午後の部（不動産登記法・民法等の択一）', l4: '午後の部（土地の記述）', l5: '午後の部（建物の記述）', l6: '口述試験対策' };
export function descriptiveScopeNumber(fieldName) {
  const name = FIELD_CODES[fieldName] ?? String(fieldName ?? '');
  if (/午前.*記述/.test(name)) return 11;
  if (/午後.*土地.*記述/.test(name)) return 21;
  if (/午後.*建物.*記述/.test(name)) return 22;
  return null;
}
export function descriptiveTopicNumber(topic) {
  const t = nfkc(topic).replace(/\s+/g, '');
  if (/午前|問11|第11問/.test(t)) return 11;
  if (/問21|第21問|午後.*土地/.test(t)) return 21;
  if (/問22|第22問|午後.*建物/.test(t)) return 22;
  return null;
}
export function descriptiveTopicYear(topic) {
  const m = nfkc(topic).match(/(^|[^0-9])(20(?:0[7-9]|1\d|2[0-5]))(?=$|[^0-9])/);
  return m ? Number(m[2]) : 2025;
}
export function isDescriptiveStartWish(note) {
  const wish = nfkc(note).replace(/\s+/g, '');
  return /(?:記述式|記述)(?:問題|試験)?から(?:(?:始め|開始|スタート)|$)/.test(wish) || /(?:最初|初め)は?(?:記述式|記述)/.test(wish);
}
const isLand = (ov) => !!ov && (ov.qualificationId === 'land_surveyor' || /土地家屋調査士/.test(String(ov.name ?? '')));
export const wantsDescriptiveFirst = (ov, note) => isLand(ov) && isDescriptiveStartWish(note);
export const hasDescriptiveFormat = (ov) => !!ov && (isLand(ov) || (ov.fields ?? []).some((f) => !!descriptiveScopeNumber(f)));
export function effectivePlanFormat(d, ov) {
  d = d ?? {};
  const has = hasDescriptiveFormat(ov);
  let pref = has ? d.questionPreference || 'any' : 'multiple_choice';
  const order = Array.isArray(d.orderedFields) && d.orderedFields.length ? d.orderedFields : ov?.fields ?? [];
  const firstIsDescriptive = has && pref === 'any' && !!descriptiveScopeNumber(order[0]);
  const only = has && (pref === 'descriptive' || (!d.formatExplicit && (d.startMode === 'descriptive' || wantsDescriptiveFirst(ov, d.otherNote))));
  if (only) pref = 'descriptive';
  const descriptiveFirst = only || firstIsDescriptive;
  return { questionPreference: pref, formatDistribution: pref === 'any' ? d.formatDistribution || [50, 50] : null,
    startMode: descriptiveFirst ? 'descriptive' : 'standard', descriptiveFirst };
}
export function planFormatLabel(d) {
  const pref = d?.questionPreference || 'any';
  if (pref === 'multiple_choice') return '択一のみ';
  if (pref === 'descriptive') return '記述のみ';
  const dist = d?.formatDistribution || [50, 50];
  return `択一＋記述のミックス（択一${dist[0]}：記述${dist[1]}${d?.descriptiveFirst ? '、最初は記述式から' : ''}）`;
}
export const DESCRIPTIVE_YEARS = Array.from({ length: 19 }, (_, i) => 2025 - i);
/** 「次の記述式」は、同じ問番号のまま別の年度へ進む */
export function descriptiveNextTarget(current, shown = {}) {
  const number = Number(current?.number);
  if (![11, 21, 22].includes(number)) return null;
  const start = DESCRIPTIVE_YEARS.indexOf(Number(current.year));
  for (let k = 1; k <= DESCRIPTIVE_YEARS.length; k += 1) {
    const year = DESCRIPTIVE_YEARS[(start + k) % DESCRIPTIVE_YEARS.length];
    if (!shown[`${year}-${number}`]) return { year, number };
  }
  return null;
}

// ---- 概要・計画 ----
const yearRange = (years) => (years.length ? (years[0] === years.at(-1) ? `${years[0]}年度` : `${years[0]}〜${years.at(-1)}年度`) : null);
export function libraryText(lib) {
  if (!Array.isArray(lib?.supportedYears)) return null;
  const years = [...new Set((lib.stored ?? []).map((v) => v.year))].sort((a, b) => a - b);
  const w = lib.descriptive?.gradingMode === 'none' ? lib.descriptive : null;
  const detail = [...years].reverse().map((y) => `${y}年度 ${lib.stored.filter((v) => v.year === y)
    .map((v) => `${v.section === '年度共通' ? '本試験' : v.section}${Number(v.questions) + (w ? 0 : Number(v.writtenQuestions || 0))}問`).join('・')}`);
  return join('【公式過去問の利用状況】',
    `${w ? '択一式（採点あり）' : '利用可能年度'}：${yearRange(years) ?? 'まだありません'}`,
    detail.length ? `内訳：${detail.join(' ／ ')}` : null,
    w ? `記述式（採点なし）：${yearRange([...(w.years ?? [])].sort((a, b) => a - b)) ?? '未確認'}・計${w.totalQuestions}問` : null);
}
export const overviewText = (ov) => (ov ? paras(ov.title, join(ov.lines ?? []), libraryText(ov.sharedLibrary), link('公式ページ', ov.source)) : null);
const METHOD = { explain: '解説重視', check: '確認問題重視', practice: '公式過去問重視', balanced: 'バランス型' };
export function planText(ov, d, got = [], exempted = false) {
  const order = d.orderedFields.length ? d.orderedFields : ov.fields ?? [];
  return paras('■学習計画', got.filter(Boolean).join('／'),
    exempted ? '免除を適用する計画として、免除される分野を除いています。' : null,
    ov.diagResult?.length ? join('【初期診断の結果（暫定評価）】', ov.diagResult.map((t) => `・${t}`)) : null,
    join('【学習する分野の順】（一番上から始まります）', order.map((f, i) => `${i + 1}位　${f}`)),
    join(`学習方法：${METHOD[d.methodChoice] ?? d.methodChoice}${d.methodDistribution ? `（解説・確認・実践 ${d.methodDistribution.join('：')}%）` : ''}`,
      `復習：${d.reviewLabel}`, hasDescriptiveFormat(ov) ? `問題形式：${planFormatLabel(effectivePlanFormat(d, ov))}` : null,
      d.otherNote ? `その他の希望：${d.otherNote}` : null),
    '「この学習計画で始める」を選ぶまで、計画は確定しません。');
}

// ---- 問題と採点 ----
export const qLabel = (q) => `${q.year ? `${q.year}年度 ` : ''}${q.section === '午前の部' || q.section === '午後の部' ? `${q.section} ` : ''}問${q.questionNumber ?? q.number}`;
const progressText = (p) => (p && Number.isInteger(p.total) && p.total > 0 ? join(
  p.fieldQuestion && p.fieldQuestionTotal ? `この分野 ${p.fieldQuestion} / ${p.fieldQuestionTotal}問目　全体の解答済み ${p.done} / ${p.total}問${p.review ? '（復習中）' : ''}` : null) : null);
const choicesText = (choices) => (choices ?? []).map((c, i) => `${i + 1}　${c}`).join('\n\n');
const figuresText = (q) => (q.figureUrls ?? []).map((u, i) => link(`図${q.figureUrls.length > 1 ? i + 1 : ''}を開く（公式PDFの図）`, u));
const pdfLink = (q) => (String(q.questionPdfUrl ?? '').includes('/v1/private-source/') ? null : link('公式の問題PDF', q.questionPdfUrl));
/** 本人用に預かったPDFの原本リンクは、画面版と同じく出さない */
const withoutSvg = (t) => t.replace(/<svg[\s\S]*?<\/svg>\s*/g, '').replace(/が見えにくいときは：/g, '：');
const withoutPrivate = (t) => t.split('\n').filter((l) => !l.includes('/v1/private-source/')).join('\n').trim();
export function questionText(data) {
  const q = data.question;
  const review = q.kind === 'review' || q.progress?.review === true;
  // エンジンの文章版（問題文・図のリンク・選択肢・原本）をそのまま使い、答え方の行だけ外す
  const body = typeof q.screen === 'string' && q.screen ? withoutPrivate(withoutSvg(q.screen.replace(ANSWER_PROMPT, '')))
    : paras(join(`📍${q.fieldName ?? ''}`, `■${qLabel(q)}`), q.stem, join(figuresText(q)), choicesText(q.choices), pdfLink(q), join(q.notices ?? []));
  return paras(progressText(q.progress), data.fieldNotice,
    q.kind === 'reinforce' ? '補強確認：この分野を続けて間違えたので、同じ分野の過去問でもう一度確かめます。' : null,
    review ? '復習・再想起：思い出してから答えてください。正答や前の解説は、回答するまで表示しません。' : null, body);
}
export function diagQuestionText(q) {
  return paras(join(`■${q.label}`, `📍${q.fieldName}　${q.year ? `${q.year}年度 ` : ''}問${q.questionNumber}`), join(q.notices ?? []), q.stem, join(figuresText(q)), choicesText(q.choices), pdfLink(q));
}
const sourceName = (g) => ({ secondary_web_answer: '掲載サイトの解答表（非公式）', archived_official_pdf_copy: '法務省公表の正答PDF（掲載サイト転載）' }[g.answerSourceType] ?? '公式の正答PDF');
const noCorrectOption = (g) => /^正解(?:肢)?(?:が)?(?:ない|なし|無し)(?:$|[ (])/.test(nfkc(g.correctAnswerLabel).replace(/\s+/g, ''));
export function gradeText(q, g) {
  const f = instantFeedbackModel(q, g);
  const none = noCorrectOption(g);
  const answer = g.correctAnswerLabel || g.correctAnswer;
  const correct = f.status === 'ready' && !none ? f.correctChoices.map((c) => `・正答 ${c.number}　${c.text}`) : [];
  const chosen = f.status === 'ready' && f.selected && !g.correct ? `・あなたの答え ${f.selected.number}　${f.selected.text}` : null;
  const head = g.dontKnow ? `${qLabel(q)}：分からない（採点には数えません）\n正答：${answer}`
    : `${g.correct ? (none ? '✓ 採点上の正解' : '✓ 正解！') : '✕ 不正解'}　${qLabel(q)}\nあなたの答え：${g.selected}　正答：${answer}`;
  return paras(head, none ? '公式発表：正解肢なし。全解答を採点上正解として扱います。' : null, join(correct, chosen),
    link(`正答番号の出典：${sourceName(g)}`, g.answerPdfUrl),
    g.dontKnow ? 'この問題は復習に登録しました。' : null,
    g.checkSuggested ? '同じ分野で3問続けて間違えました。確認問題（AIが作った短い問題）で基本を確かめます。' : null,
    g.reinforceNext ? 'この分野を続けて間違えたので、次は同じ分野の過去問で補強します。' : null);
}

// ---- 確認問題・診断・記述式・終了 ----
export const checkText = (d, title) => paras(join(`■${title}`, d.fieldName ? `📍${d.fieldName}` : null), 'AIが作った練習問題です（公式過去問ではありません）。', d.question, choicesText(d.choices));
export const guideText = (lesson, field) => paras(`■${field}｜基礎解説（内蔵教材）`, join(lesson.intro), `【具体例】\n${lesson.example}`, `【間違えやすい点】\n${lesson.pitfall}`);
export function diagResultText(d) {
  const rows = (d.diagResult ?? []).map((r) => `・${r.name}：${r.answered}問中${r.correct}問正解／誤答率 ${r.wrongRate == null ? '未診断' : `${Math.round(r.wrongRate * 100)}%`}${r.confidenceCount ? `／迷い・勘 ${r.uncertaintyCount}/${r.confidenceCount}` : ''}`);
  return paras('■初期診断の結果（暫定評価）', d.note, join(rows), `学習する分野の順：${(d.order ?? []).join(' → ')}`,
    d.rankingReasons?.length ? `順位の根拠：${d.rankingReasons.map((r) => `${r.fields.join('・')}：${r.reason}`).join('／')}` : null);
}
const cell = (v) => String(v ?? '').replace(/\|/g, '｜').replace(/\s*\n\s*/g, ' ');
function blockText(b) {
  if (b?.kind === 'text') return b.text;
  if (b?.kind === 'figure') return link(b.caption || (b.sourceOnly ? 'このページの原本画像' : '図を開く（公式PDFの図）'), b.url);
  if (b?.kind !== 'table') return null;
  if (!b.rows?.length) return '（表を確認できません。原本を見てください）';
  const row = (r) => `| ${r.map(cell).join(' | ')} |`;
  return join(b.caption, row(b.rows[0]), `|${b.rows[0].map(() => '---').join('|')}|`, b.rows.slice(1).map(row));
}
export function descriptiveText(q) {
  const url = String(q.sourceUrl ?? '').includes('/v1/private-source/') ? null : q.sourceUrl;
  return paras(`■${qLabel(q)}（記述式・採点なし）`, (q.layout ?? []).map(blockText),
    link(/izuki\.net\//.test(String(url)) ? '過去問保存版PDFを開く' : '公式の問題PDFを開く', url),
    '公式の模範解答は確認できていません。AIの参考解答は採点に使いません。');
}
export const summaryText = (rows) => (rows?.length ? join('【各問の参考解答一覧（AI作成）】', rows.map((r) => `・問${r.number}：${r.answer}`)) : null);
export const handoffId = (text) => /(?:^|\n)引継ぎID：[ \t]*([A-Za-z0-9]{1,40})/.exec(String(text ?? ''))?.[1] ?? null;
