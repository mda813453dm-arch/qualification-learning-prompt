import test from 'node:test';
import assert from 'node:assert/strict';
import { descriptiveSpec, descriptiveYearSupported, requestedDescriptive, descriptiveView, validateDescriptiveExplanation,
  descriptiveProvidedReference, validateDescriptiveProvidedReference,
  cleanDescriptivePageFolios, cleanDescriptiveLayout, SCANNED_DESCRIPTIVE_FILES } from '../src/descriptive.js';
import { LAND_SURVEYOR_AM_REFERENCES } from '../src/land-surveyor-am-references.js';
import { CATALOG } from '../src/catalog.js';
import { renderDescriptive } from '../src/parser-client.js';
import { forModel } from '../src/mcp.js';
import archiveManifest from '../data/land-surveyor-archive-source-manifest.json' with { type: 'json' };
import { PNG } from './helpers.js';

const pins = CATALOG.land_surveyor.officialPdfPins;

test('講師の午前解説21記事から2013〜2019の択一70答・記述式小問を年度別に照合登録', () => {
  const expected = {
    2013: [3,1,5,5,3,1,4,1,2,2], 2014: [2,1,3,3,2,2,1,3,3,3],
    2015: [4,4,4,4,3,2,1,3,1,3], 2016: [4,3,3,4,2,5,2,5,1,1],
    2017: [2,4,4,4,2,3,5,4,5,4], 2018: [3,4,2,2,4,4,4,5,3,2],
    2019: [2,3,4,5,5,5,1,2,1,4],
  };
  for (const [year, choices] of Object.entries(expected)) {
    const ref = descriptiveProvidedReference({year:Number(year),section:'午前の部',number:11});
    assert.deepEqual(ref.choices, choices);
    assert.deepEqual(ref.choices,LAND_SURVEYOR_AM_REFERENCES[year].choices);
    assert.equal(ref.choicesSources.length,2);
    assert.match(ref.sourceUrl, /nakayama-am_kaisetu_.*_11\/$/);
    assert.match(ref.choicesAnswerPdf,/^https:\/\/izuki\.net\//);
    assert.equal(ref.answers[0].number,1);
    assert.equal(ref.answers.at(-1).tokens.length,0,'記事で省略された作図を正答捏造しない');
    assert.match(ref.source,/公式模範解答ではない/);
  }
  assert.match(descriptiveProvidedReference({year:2018,section:'午前の部',number:11}).note,/小問2/);
  assert.equal(descriptiveProvidedReference({year:2018,section:'午後の部',number:21}),null);
  assert.equal(descriptiveProvidedReference({year:2020,section:'午前の部',number:11}),null);
});

test('2013〜2019午前の講師参考解答と異なるAI答案は登録禁止、全小問一致のみ許可', () => {
  for (const year of [2013,2014,2015,2016,2017,2018,2019]) {
    const question = {year,section:'午前の部',number:11};
    const reference = descriptiveProvidedReference(question);
    const summary = reference.answers.map(({number,answer}) => ({number,answer}));
    const markdown = reference.answers.map(({number,answer}) =>
      `## 問${number}：解答の照合\n${answer}。原本で検証する。`).join('\n');
    assert.deepEqual(validateDescriptiveProvidedReference(markdown,summary,question),{ok:true},`${year} positive`);
    const first = reference.answers[0];
    const badSummary = summary.map(x=>x.number===first.number?{...x,answer:'誤答 999.99'}:x);
    assert.equal(validateDescriptiveProvidedReference(markdown,badSummary,question).code,
      'DESCRIPTIVE_REFERENCE_ANSWER_MISMATCH',`${year} mismatched summary`);
    const badMarkdown = markdown.replace(first.answer,'誤答 999.99');
    assert.equal(validateDescriptiveProvidedReference(badMarkdown,summary,question).code,
      'DESCRIPTIVE_REFERENCE_ANSWER_MISMATCH',`${year} mismatched explanation`);
  }
});

test('保存済みの旧PDF文字データにも印刷ページ番号を表示しない（表と図は維持）', () => {
  const input='第11問 正しい本文\n（ ）12\n面積の条件\n(13)\n測点の関係。() 14';
  const cleaned=cleanDescriptivePageFolios(input);
  assert.equal(cleaned,'第11問 正しい本文\n面積の条件\n測点の関係。');
  const blocks=[
    {kind:'text',text:'原本の数値\n( ) 12'},
    {kind:'table',rows:[['12','正しい表の数値']]},
    {kind:'figure',src:'https://example.test/figure.png'},
  ];
  const result=cleanDescriptiveLayout(blocks);
  assert.equal(result[0].text,'原本の数値');
  assert.deepEqual(result[1],blocks[1]);
  assert.deepEqual(result[2],blocks[2]);
  const saved={questionId:'land_surveyor:2022:午前の部:11',year:2022,section:'午前の部',number:11,
    text:input,layout:blocks,sourceUrl:'https://www.moj.go.jp/content/001383834.pdf'};
  const view=descriptiveView(saved,'session',false);
  assert.equal(view.question.text,cleaned);
  assert.deepEqual(view.question.layout,result);
});

test('記述式はSHA確認済み2015〜2025年度の午前11・午後21/22だけ受け、原本SHAを保持する', () => {
  for (const year of [2015,2016,2017,2018,2019,2020,2021,2022,2023,2024,2025]) {
    for (const [section,number] of [['午前の部',11], ['午後の部',21], ['午後の部',22]]) {
      const spec = descriptiveSpec(year,section,number,pins);
      assert.equal(spec?.sha, pins[year][section]);
      if (year >= 2022) assert.match(spec?.url, /^https:\/\/www\.moj\.go\.jp\/content\/\d+\.pdf$/);
      else assert.match(spec?.url, /^https:\/\/izuki\.net\/wp-content\/uploads\/c_(?:h|r)\d+(?:am|pm)_q\.pdf$/);
      assert.equal(spec.questionId, `land_surveyor:${year}:${section}:${number}`);
    }
  }
  assert.equal(descriptiveSpec(2025,'午前の部',21,pins), null);
  assert.equal(descriptiveSpec(2025,'午後の部',11,pins), null);
  assert.equal(descriptiveSpec(2026,'午後の部',21,pins), null);
  assert.equal(descriptiveSpec(2025,'午前の部',10,pins), null);
});

test('2007〜2014年はSHA固定の原本画像専用記述式24問を出題でき、択一採点へは混入しない', () => {
  for (let year=2007;year<=2014;year++) {
    const archive=archiveManifest.years.find(x=>x.year===year);
    assert.ok(archive);
    for (const [section,number] of [['午前の部',11],['午後の部',21],['午後の部',22]]) {
      const spec=descriptiveSpec(year,section,number,pins);
      assert.ok(spec);
      assert.equal(spec.sha,archive.questionSources[section].sha256);
      assert.equal(spec.url,archive.questionSources[section].url);
      assert.equal(spec.questionId,`land_surveyor:${year}:${section}:${number}`);
    }
    assert.equal(CATALOG.land_surveyor.archivedImportSources.some(x=>x.year===year),false);
    assert.equal(CATALOG.land_surveyor.validatedUploadYears.includes(year),false);
    assert.equal(descriptiveSpec(year,'午前の部',21,pins),null);
  }
  for (const year of [2007,2008]) {
    assert.match(SCANNED_DESCRIPTIVE_FILES[year]['午前の部'][0],/pm_q\.pdf$/);
    assert.match(SCANNED_DESCRIPTIVE_FILES[year]['午後の部'][0],/am_q\.pdf$/);
  }
});

test('第11問と問11、令和7年、午前午後の組合せを誤認しない', () => {
  assert.deepEqual(requestedDescriptive('2025年度 午前の部 第11問を出題'), { year:2025,section:'午前の部',number:11,yearExplicit:true });
  assert.deepEqual(requestedDescriptive('令和7年度 午後の部 問21を表示'), { year:2025,section:'午後の部',number:21,yearExplicit:true });
  assert.deepEqual(requestedDescriptive('2024年度 午後の部 第22問'), { year:2024,section:'午後の部',number:22,yearExplicit:true });
  assert.deepEqual(requestedDescriptive('平成28年度 午前の部 第11問'), { year:2016,section:'午前の部',number:11,yearExplicit:true });
  assert.deepEqual(requestedDescriptive('令和2年度 午後の部 第22問'), { year:2020,section:'午後の部',number:22,yearExplicit:true });
  assert.deepEqual(requestedDescriptive('平成19年度 午前の部 第11問'), { year:2007,section:'午前の部',number:11,yearExplicit:true });
  assert.deepEqual(requestedDescriptive('2008年度 午後の部 第22問'), { year:2008,section:'午後の部',number:22,yearExplicit:true });
  assert.equal(requestedDescriptive('2025年度 午前の部 第21問'), null);
  assert.equal(requestedDescriptive('2025年度 午後の部 第11問'), null);
  assert.equal(requestedDescriptive('2025年度 問10'), null);
});

test('明示した2026年度・令和8年度などを2025年度に置き換えない（Issue #5）', () => {
  for (const text of ['2026年度 午後の部 第21問', '令和8年度 午後の部 問21', '２０２６年度 午後の部 第２１問'])
    assert.deepEqual(requestedDescriptive(text), { year:2026,section:'午後の部',number:21,yearExplicit:true }, text);
  assert.equal(requestedDescriptive('令和9年度 午前の部 第11問').year, 2027);
  assert.equal(requestedDescriptive('2030年度 午後の部 第22問').year, 2030);
  assert.equal(requestedDescriptive('2006年度 午後の部 第22問').year, 2006);
  assert.deepEqual(requestedDescriptive('平成31年度 午前の部 第11問'), { year:2019,section:'午前の部',number:11,yearExplicit:true });
  // 年度を書かないときだけ従来どおり2025年度（明示ではない印を付ける）
  assert.deepEqual(requestedDescriptive('午後の部 第21問'), { year:2025,section:'午後の部',number:21,yearExplicit:false });
  // 原本が無い年度は出題対象にならない（別の年度に読み替えない）
  for (const year of [2006, 2026, 2027]) {
    assert.equal(descriptiveSpec(year,'午後の部',21,pins), null);
    assert.equal(descriptiveYearSupported(year), false);
  }
  assert.equal(descriptiveYearSupported(2019), true);
  assert.equal(descriptiveYearSupported(2007), true);
});

test('年度の数字を一部だけ読まず、読めない・食い違う年度は推測しない（Issue #5 ChatGPTレビュー条件）', () => {
  // 令和100年度を令和10年度（2028）と読まない
  assert.equal(requestedDescriptive('令和100年度 午後の部 第21問').year, 2118);
  assert.equal(requestedDescriptive('R10年度 午後の部 第21問').year, 2028);
  assert.equal(requestedDescriptive('2100年度 午後の部 第21問').year, 2100);
  assert.equal(requestedDescriptive('平成18年度 午後の部 第21問').year, 2006);
  // 年号と西暦が同じ年なら受け付け、食い違えばどちらも選ばない
  assert.equal(requestedDescriptive('2026年度（令和8年度） 午後の部 第21問').year, 2026);
  for (const text of ['2026年度（令和7年度） 午後の部 第21問', '2024年度と2025年度 午後の部 第21問']) {
    const r = requestedDescriptive(text);
    assert.equal(r.year, null, text);
    assert.equal(r.yearIssue, 'ambiguous', text);
    assert.equal(r.yearExplicit, true, text);
  }
  // 年度を書いたのに有効な年度として読めない
  for (const text of ['令和0年度 午後の部 第21問', '平成32年度 午後の部 第21問', '26年度 午後の部 第21問', '昭和60年度 午後の部 第21問', '令和年度 午後の部 第21問']) {
    const r = requestedDescriptive(text);
    assert.equal(r.year, null, text);
    assert.equal(r.yearIssue, 'unreadable', text);
  }
  // 読める年と読めない年が混ざっていても、読める方を推測で選ばない（48986a4 再レビュー）
  for (const text of ['2025年度か26年度 午後 問21', '2025年度か元年度 午後の部 第21問', '26年度か2025年度 午後の部 第21問']) {
    const r = requestedDescriptive(text);
    assert.equal(r.year, null, text);
    assert.equal(r.yearIssue, 'unreadable', text);
  }
  // 年号付き・西暦4桁だけなら従来どおり読む
  assert.equal(requestedDescriptive('令和元年度 午前の部 第11問').year, 2019);
  assert.equal(requestedDescriptive('R7年度 午後の部 問21').year, 2025);
  assert.equal(requestedDescriptive('2026年度（令和8年度） 午後の部 第21問').year, 2026);
  // 問番号は数字を最後まで読む（問210を問21、問221を問22、問111を問11と読まない）
  for (const text of ['2025年度 午後の部 問210', '2025年度 午後の部 問221', '2025年度 午前の部 問111', '2025年度 午後の部 問２１０',
    '2025年度 午後の部 第210問', '2025年度 午後の部 問2', '2025年度 午後の部 第2問', '2025年度 午後の部 問1'])
    assert.equal(requestedDescriptive(text), null, text);
  for (const [text, number] of [['2025年度 午後の部 問21', 21], ['2025年度 午後の部 問 21', 21], ['2025年度 午後の部 問21を出して', 21],
    ['2025年度 午後の部 問２２', 22], ['2025年度 午前の部 第11問', 11], ['2025年度 午後の部 第 22 問', 22]])
    assert.equal(requestedDescriptive(text)?.number, number, text);
  // 「記述式」と書いて11・21・22以外の問番号を指定したら、択一に流さず未対応の問番号として返す
  for (const text of ['記述式 2025年度 午後 問210', '記述式 2025年度 午後 問２１０', '記述式 2025年度 午後の部 第210問', '記述式 問2'])
    assert.equal(requestedDescriptive(text)?.numberIssue, 'unsupported', text);
  assert.equal(requestedDescriptive('記述式 2025年度 午後 問21').number, 21);
  // 「築26年」は年度ではない。年度の付かない「26年」だけのときは推測しない
  assert.deepEqual(requestedDescriptive('2025年度 午後 問21（築26年の建物）'), { year:2025,section:'午後の部',number:21,yearExplicit:true });
  assert.equal(requestedDescriptive('問21（築26年の建物）').year, 2025);
  assert.equal(requestedDescriptive('26年 午後 問21').yearIssue, 'unreadable');
  assert.equal(requestedDescriptive('2025年度か令和 午後 問21').yearIssue, 'unreadable');
  assert.equal(requestedDescriptive('2025年 午後 問21').year, 2025);
  // 英字の一部（PDFのHなど）を平成・令和と読まない
  assert.deepEqual(requestedDescriptive('SHA 午後の部 第21問'), { year:2025,section:'午後の部',number:21,yearExplicit:false });
});

test('記述式の画面・解答表示には正答番号・正誤・自動採点が存在しない', () => {
  const spec = descriptiveSpec(2025,'午後の部',21,pins);
  const saved = { ...spec, text:'公式の問題条件と登記情報',
    sourceUrl:spec.url, pages:[{ page:24,url:'https://example.test/p24.png' }] };
  for (const revealed of [false,true]) {
    const result = descriptiveView(saved,'study-session',revealed);
    assert.equal(result.question.gradingMode,'none');
    assert.equal(result.question.kind,'descriptive');
    assert.equal(result.question.correctAnswer,undefined);
    assert.equal(result.grade,undefined);
    assert.equal(result.question.choices,undefined);
    assert.equal(result.status,revealed?'descriptiveReveal':'descriptiveQuestion');
    if (revealed) {
      assert.equal(result.question.text,undefined);
      assert.equal(result.question.pages,undefined);
      assert.equal(result.question.layout,undefined);
    }
  }
});

test('OCR仮読取の旧記述式は採点せず、原本画像との照合を促す', () => {
  const spec=descriptiveSpec(2014,'午後の部',22,pins);
  const view=descriptiveView({ ...spec,text:'第22問 原本画像',
    pages:[{page:31,url:'https://example.test/original.png'}],layout:[] },'session');
  assert.equal(view.question.gradingMode,'none');
  assert.equal(view.question.correctAnswer,undefined);
  assert.match(view.notice,/OCRによる本文の仮読取と原本画像/);
});

test('記述式のAI解説では原本を再掲せず三角関数・複素数を指示する', () => {
  const spec = descriptiveSpec(2025,'午前の部',11,pins);
  const full = descriptiveView({ ...spec, text:'原本本文・観測成果の表',
    pages:[{page:14,url:'https://example.test/original.png'}] }, 'session', true);
  const context = forModel(full);
  assert.equal(context.gradingMode, 'none');
  assert.equal(context.question, undefined);
  assert.match(context.howToProceed, /三角関数と複素数/);
  assert.match(context.howToProceed, /再掲せず/);
  assert.doesNotMatch(JSON.stringify(context), /原本本文・観測成果の表/);
});

test('記述式パーサーが返す本文・出典SHA・画像枚数を検証し、偽パケットは拒否する', async () => {
  const fake = async () => new Response(JSON.stringify({
    status:'ready',kind:'descriptive',year:2025,section:'午前の部',number:11,
    questionSha256:'wrong',pageNumbers:[14],pages:{'p14.png':'aGVsbG8='},
    text:'偽問題',gradingMode:'none',
  }), { status:200,headers:{'content-type':'application/json'} });
  await assert.rejects(
    renderDescriptive({ endpoint:'https://parser.example', fetch:fake,
      bytes:new Uint8Array([37,80,68,70,45]),sha256:'0'.repeat(64),
      year:2025,section:'午前の部',number:11 }),
    /ASSETS_INVALID|DESCRIPTIVE_PARSER_RESULT_UNVERIFIED/);
});

test('画像の旧記述式はページ・図の証拠を確認して取り込み、採点情報なしで渡す', async () => {
  const spec=descriptiveSpec(2007,'午前の部',11,pins);
  const png=Buffer.from(PNG).toString('base64');
  const original={status:'ready',kind:'descriptive',year:2007,section:'午前の部',number:11,
    questionSha256:spec.sha,pageNumbers:[11,12],
    pages:{'p11.png':png,'p12.png':png},diagrams:{'f1.png':png,'f2.png':png},
    layout:[{kind:'text',text:'第11問 原本画像'},
      {kind:'text',text:'採点せず原本の図表を閲覧します。'},
      {kind:'figure',page:11,file:'f1.png'},
      {kind:'figure',page:12,file:'f2.png'}],
    text:'第11問 原本PDFページ',textComplete:false,gradingMode:'none',solutionAvailable:false};
  const parsed=await renderDescriptive({endpoint:'https://parser.example',
    fetch:async()=>new Response(JSON.stringify(original),{status:200}),
    bytes:new TextEncoder().encode('%PDF-1.7'),sha256:spec.sha,
    year:2007,section:'午前の部',number:11});
  assert.deepEqual(Object.keys(parsed.pages),['p11.png','p12.png']);
  assert.deepEqual(Object.keys(parsed.diagrams),['f1.png','f2.png']);
  assert.equal(parsed.gradingMode,'none');
  assert.equal(parsed.correctAnswer,undefined);
});


test('土地の解説は複素数の公式だけでは受け付けず、通常解法と各小問の解説を確認する', () => {
  const current = { number:11, text:'土地の地積と面積を求めよ。' };
  const calculatorOnly = '## 関数電卓による計算\n' + 'S=Abs(Imag(A*Conjg(B)+B*Conjg(C)))/2\n'.repeat(35);
  assert.equal(validateDescriptiveExplanation(calculatorOnly,current).code,'DESCRIPTIVE_SUBQUESTIONS_MISSING');
  const short = '## 問1：通常解法\n根拠：座標法で計算。\n## 問2：関数電卓\nConjgとImagを使う。';
  assert.equal(validateDescriptiveExplanation(short,current).code,'DESCRIPTIVE_EXPLANATION_TOO_SHORT');
  const normal = '原本の表を確認し、座標法・三角関数の通常解法を行う。根拠を確認し、検算と丸め方を説明する。'.repeat(12);
  const full = '## 問1：土地の整理\n' + normal + '\n## 問2：地積\n' +
    '通常解法は座標法で行う。\nS=Abs(Imag(A*Conjg(B)+B*Conjg(G)+G*Conjg(E)+E*Conjg(A)))/2\n' +
    normal;
  assert.equal(validateDescriptiveExplanation(full,current).ok,true);
  assert.equal(validateDescriptiveExplanation(full.replace(/Conjg/g,'Complex'),current).code,'DESCRIPTIVE_AREA_CALCULATOR_MISSING');
  assert.equal(validateDescriptiveExplanation('## 問1\n' + normal + '\n## 問2\n' + normal,
    {number:21,text:'地積面積の計算をしない問題'}).code,'DESCRIPTIVE_AREA_CALCULATOR_MISSING');
  assert.equal(validateDescriptiveExplanation('建物の用途と登記申請の要件を確認した参考解説です。'.repeat(8),
    {number:22,text:'建物の登記'}).ok,true);
});

test('完成した記述式の解説を復元すると操作ボタンと同じ画面へ戻す', () => {
  const spec=descriptiveSpec(2025,'午前の部',11,pins);
  const saved={...spec, explanationMarkdown:'## 問1\n通常解法\n## 問2\n座標法',
    text:'原本記述式の問題文',shownAt:123,pages:[{page:1,url:'https://example.test/p1.png'}]};
  const restored=descriptiveView(saved,'study-session',true);
  assert.equal(restored.status,'descriptiveActions');
  assert.equal(restored.explanationMarkdown,saved.explanationMarkdown);
  assert.equal(restored.question.questionId,spec.questionId);
  assert.equal(restored.question.text,undefined);
  assert.equal(restored.question.pages,undefined);
  assert.equal(descriptiveView(saved,'study-session',false).status,'descriptiveQuestion');
  assert.equal(descriptiveView(saved,'study-session',false).explanationMarkdown,undefined);
});

test('否定された「記述式」は指定として扱わず、明示した択一は問11・21・22でも記述式にしない（Issue #5 v3レビュー）', () => {
  for (const s of ['記述式ではなく択一の問3', '記述式ではなく択一の問21', '記述式じゃなくて択一の第22問', '記述式以外の択一 午前 問11',
    '択一の問21', '2025年度 択一 午後の部 問21', '記述式ではなく問21']) assert.equal(requestedDescriptive(s), null, s);
  // 択一を否定して記述式を明示したときは、従来どおり記述式として読む（未対応の問番号は拒否）
  assert.equal(requestedDescriptive('択一ではなく記述式の問21')?.number, 21);
  assert.equal(requestedDescriptive('択一ではなく記述式の問210')?.numberIssue, 'unsupported');
  // 否定のない記述式の指定は変わらない
  assert.equal(requestedDescriptive('記述式 問210')?.numberIssue, 'unsupported');
  assert.equal(requestedDescriptive('記述式 2025年度 午後 問21（築26年の建物）')?.year, 2025);
});

test('「記述式は不要」は記述式の否定、記述式と択一の両方の指定は ambiguous（Issue #5 v4レビュー）', () => {
  for (const s of ['2025年度 午後の部 択一の問21（記述式は不要）', '択一 問22 記述式いらない', '記述式なし 問21'])
    assert.equal(requestedDescriptive(s), null, s);
  for (const s of ['記述式と択一の問21', '択一と記述式 第22問', '記述式・択一 午前 問11'])
    assert.equal(requestedDescriptive(s)?.formIssue, 'ambiguous', s);
  // 問番号のない話題（「記述式と択一を学びたい」）は出題指定ではないので従来どおり
  assert.equal(requestedDescriptive('記述式と択一を学びたい'), null);
});

test('記述式の複数指定は省略表記でも拒否し、小問の空白・別表記や年度は大問と混同しない', () => {
  for (const suffix of ['問21・22', '第21問・22', '問21か問22', '第21問、22、23', '問２１／２２'])
    assert.equal(requestedDescriptive('記述式 2025年度 午後 '+suffix)?.numberIssue,'ambiguous',suffix);
  for (const suffix of ['第21問 小問2','第21問 小 問2','第21問 小第2問','問21・第21問','問21、2025年度'])
    assert.equal(requestedDescriptive('記述式 2025年度 午後 '+suffix)?.number,21,suffix);
  assert.equal(requestedDescriptive('記述式 2025年度 午後 小 問21'),null);
  assert.equal(requestedDescriptive('記述式 2025年度 午前か午後 問21')?.sectionIssue,'conflict');
});

test('dash page folios are removed from descriptive text', () => {
  const input = 'Question body\n\u2015\uff08 \uff09\u201529\nMore body\n\u2015(13)\nLast line\n(14)\u2015';
  assert.equal(cleanDescriptivePageFolios(input), 'Question body\nMore body\nLast line');
});

test('symbols, blanks, formulas, bare numbers and question numbers are kept', () => {
  const input = '\uff08\u30a2\uff09 choice\n\uff08\u3000\u3000\uff09 blank\nX\uff1d\u221229.31\n29\n\u7b2c29\u554f';
  assert.equal(cleanDescriptivePageFolios(input), input);
});

test('dash folio is removed from text blocks but tables and figures are kept', () => {
  const blocks = [
    { kind: 'text', text: 'Body\n\u2015\uff08 \uff09\u201529' },
    { kind: 'table', rows: [['29', 'table value']] },
    { kind: 'figure', src: 'https://example.test/figure.png' },
  ];
  const result = cleanDescriptiveLayout(blocks);
  assert.equal(result[0].text, 'Body');
  assert.deepEqual(result[1], blocks[1]);
  assert.deepEqual(result[2], blocks[2]);
});
