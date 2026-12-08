import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { MemoryStore } from '../src/store.js';
import { descriptiveView } from '../src/descriptive.js';

const T0 = Date.parse('2026-10-24T07:20:00Z');
const SID = '11111111-2222-4333-8444-555555555555';
const Q1 = 'land_surveyor:2025:午前の部:11';
const Q2 = 'land_surveyor:2025:午後の部:21';
const Q3 = 'land_surveyor:2025:午後の部:22';
const Q2022 = 'land_surveyor:2022:午前の部:11';
const Q2018 = 'land_surveyor:2018:午前の部:11';
const landExplanation='## 問1：条件と根拠\n'+ '原本を確認し通常解法の座標法・三角関数を示す。'.repeat(19) +
  '\n## 問2：面積と検算\n'+ '通常解法で結果を求め、根拠を照合し、検算する。'.repeat(18) +
  '\nS=Abs(Imag(A*Conjg(B)+B*Conjg(G)+G*Conjg(E)+E*Conjg(A)))/2';
const buildingExplanation='## 問1：建物の認定\n'+ '原本で確認できる要件と法的根拠を順番に整理する。未確認の図面数値は推測しない。'.repeat(6) +
  '\n## 問2：登記手続\n'+ '登記の要件と申請書類を検討し、原本で未確認の項目は未確認と明示する。'.repeat(6);
const base = 'https://engine.example';
const env = () => ({ STORE:new MemoryStore(), API_TOKEN:'test-token', clock:()=>T0 });
async function send(e, method, route, payload){
  const res = await handle(new Request(base+route,{method,
    headers:{authorization:'Bearer test-token','content-type':'application/json'},
    ...(payload===undefined?{}:{body:JSON.stringify(payload)})}),e);
  return { status:res.status, body:await res.json() };
}
async function store(e, questionId, shownAt, revealedAt){
  await e.STORE.put('ses/'+SID, JSON.stringify({savedAt:T0,
    state:{ qualificationId:'land_surveyor',
      descriptiveCurrent:{ questionId,year:Number(questionId.split(':')[1]),
        section:questionId.includes('午前')?'午前の部':'午後の部',
        number:Number(questionId.match(/:(\d+)$/)?.[1]),shownAt,revealedAt,
        text:'公式原本の内容を保持',pageNumbers:[14],
        pages:[{page:14,url:'https://moj.example/p14.png'}],
        layout:[{kind:'text',text:'第11問の公式本文'}] }
      } }));
}
test('解説前には操作メニューを返さず、現在問だけ解説後の短い操作パネルを返す',async()=>{
  const e=env();await store(e,Q1,T0,null);
  const uri='/v1/sessions/'+SID+'/descriptive/actions?questionId=';
  const verify='/v1/sessions/'+SID+'/descriptive/status?questionId=';
  assert.equal((await send(e,'GET',verify+encodeURIComponent(Q1)+'&shownAt='+T0)).status,200,'未学習開始でも現在問だけは照合可能');
  assert.equal((await send(e,'GET',verify+encodeURIComponent(Q2)+'&shownAt='+T0)).status,409,'旧問や別問からの誤操作を拒否');
  assert.equal((await send(e,'GET',verify+encodeURIComponent(Q1)+'&shownAt='+(T0-1))).status,409,'同じ問題でも古い表示を拒否');

  assert.equal((await send(e,'GET',uri+encodeURIComponent(Q1))).status,409);
  // 既存のモデル公開nextQuestionが新しい操作パネルツールを代替できる。
  const route='/v1/sessions/'+SID+'/next';
  const special='記述式解説後の操作メニュー:';
  assert.equal((await send(e,'POST',route,{question:special+Q1})).status,409,'解説前は出せない');
  assert.equal((await send(e,'POST',route,{question:special+Q2})).status,409,'現在問以外は出せない');

  assert.equal((await send(e,'POST','/v1/sessions/'+SID+'/descriptive/reveal',{questionId:Q2})).status,409);
  const shown=await send(e,'POST','/v1/sessions/'+SID+'/descriptive/reveal',{questionId:Q1});
  assert.equal(shown.status,200);
  assert.equal(shown.body.status,'descriptiveReveal');
  assert.equal((await send(e,'GET',uri+encodeURIComponent(Q1))).status,409,'解説の未登録段階ではボタンを単独表示しない');
  assert.equal((await send(e,'POST',route,{question:special+Q1})).status,409,'旧経路でも解説なしボタンは禁止');
  assert.equal((await send(e,'POST','/v1/sessions/'+SID+'/descriptive/actions',
    {questionId:Q1,shownAt:T0,explanationMarkdown:landExplanation})).status,200);
  const controls=await send(e,'GET',uri+encodeURIComponent(Q1));
  assert.equal(controls.status,200);
  assert.equal(controls.body.status,'descriptiveActions');
  assert.equal(controls.body.question.questionId,Q1);
  assert.equal(controls.body.question.shownAt,T0);
  assert.equal(controls.body.question.layout,undefined,'元の問題・表・図を返さない');
  assert.equal(controls.body.grade,undefined,'自動採点しない');
  const fallback=await send(e,'POST',route,{question:special+Q1});
  assert.equal(fallback.status,200);
  assert.equal(fallback.body.status,'descriptiveActions','既存nextQuestion経由で画面を開ける');
  assert.equal(fallback.body.question.questionId,Q1,'現在問のみに固定');
  assert.equal(fallback.body.question.text,undefined,'既存ツールでも原本文を再表示しない');
  assert.equal(fallback.body.grade,undefined,'学習履歴と自動採点は変更しない');

  assert.equal((await send(e,'GET',uri+encodeURIComponent(Q2))).status,409);
  await store(e,Q2,T0+1000,T0+1500);
  assert.equal((await send(e,'GET',uri+encodeURIComponent(Q1))).status,409,'次問移動後の旧パネルは無効');
  assert.equal((await send(e,'POST',route,{question:special+Q1})).status,409,'既存ツールも旧問題IDを拒否');
  assert.equal((await send(e,'POST',route,{question:special+Q2})).status,409,'次問でも解説の登録前は拒否');
  assert.equal((await send(e,'POST','/v1/sessions/'+SID+'/descriptive/actions',
    {questionId:Q2,shownAt:T0+1000,explanationMarkdown:landExplanation})).status,200);
  assert.equal((await send(e,'POST',route,{question:special+Q2})).status,200);

  assert.equal((await send(e,'GET',uri+encodeURIComponent(Q2))).status,200);
});
test('モデルの操作パネル取得ツールは本文を再掲せずMCPのUIメタデータを伴う',async()=>{
  const e=env();await store(e,Q1,T0,T0+1);
  const post=(method,params)=>send(e,'POST','/mcp',{jsonrpc:'2.0',id:1,method,params});
  const list=await post('tools/list',{});
  const tool=list.body.result.tools.find(t=>t.name==='showDescriptiveActions');
  assert.equal(tool?._meta?.['openai/outputTemplate'], undefined, '記述式の操作メニュー登録では新しい枠を増やさない');
  const response=await post('tools/call',{name:'showDescriptiveActions',arguments:{sessionId:SID,questionId:Q1,shownAt:T0,explanationMarkdown:landExplanation}});
  assert.equal(response.status,200);
  assert.equal(response.body.result.structuredContent.status,'descriptiveActions');
  assert.equal(response.body.result._meta.qlp.question.text,undefined,'モデルと画面のどちらにも原本は再送しない');
  assert.equal(response.body.result._meta.qlp.question.questionId,Q1);
});

test('AI解説全文を同じ画面でボタンの前に返し、別問への遅延解説や空本文は拒否する',async()=>{
  const e=env();await store(e,Q1,T0,T0+1);
  const route='/v1/sessions/'+SID+'/descriptive/actions';
  const explanationMarkdown='## 問1：状況整理\n\n'+ '原本の土地の条件を確認し、根拠と通常解法を座標法・三角関数で整理する。'.repeat(12) +
    '\n\n## 問2：地積計算\n\n'+ '通常解法は座標法で行い、各点の座標から検算する。'.repeat(12) +
    '\n\nS=Abs(Imag(A*Conjg(B)+B*Conjg(G)+G*Conjg(E)+E*Conjg(A)))/2';
  const res=await send(e,'POST',route,{questionId:Q1,explanationMarkdown});
  assert.equal(res.status,200);
  assert.equal(res.body.status,'descriptiveActions');
  assert.equal(res.body.explanationMarkdown,explanationMarkdown,'省略せずモデルの解説を表示する');
  assert.equal(res.body.question.layout,undefined,'長い原本問題は再添付しない');
  assert.equal(res.body.grade,undefined,'採点しない');
  const fragment=await send(e,'POST',route,{questionId:Q1,explanationMarkdown:'## 電卓による面積計算\nS=Abs(Imag(A*Conjg(B)))/2'});
  assert.equal(fragment.status,422,'電卓だけの短い解説は登録できない');
  const invalid=await send(e,'POST',route,{questionId:Q1,explanationMarkdown:'  '});
  assert.equal(invalid.status,400);
  const wrong=await send(e,'POST',route,{questionId:Q2,explanationMarkdown});
  assert.equal(wrong.status,409);
  await store(e,Q2,T0+1000,T0+1500);
  assert.equal((await send(e,'POST',route,{questionId:Q1,explanationMarkdown})).status,409,
    '画面切替後に前の問へ解説を混入させない');

  const post=(method,params)=>send(e,'POST','/mcp',{jsonrpc:'2.0',id:1,method,params});
  const tool=(await post('tools/list',{})).body.result.tools.find(t=>t.name==='showDescriptiveActions');
  assert.ok(tool.inputSchema.properties.explanationMarkdown,'同一カード用の引数をモデルへ公開');
  const mcp=await post('tools/call',{name:'showDescriptiveActions',
    arguments:{sessionId:SID,questionId:Q2,explanationMarkdown}});
  assert.equal(mcp.status,200);
  assert.equal(mcp.body.result._meta.qlp.explanationMarkdown,explanationMarkdown,
    '学習画面に解説全文を渡す');
  assert.equal(mcp.body.result.structuredContent.explanationMarkdown,undefined,
    'チャットへ同じ解説を二重出力しない');
});

test('問21から問22へ再取得後、reveal通知が欠けても現行問22だけ登録・復元できる',async()=>{
  const e=env();
  const route='/v1/sessions/'+SID+'/descriptive/actions';
  await store(e,Q2,T0,T0+1);
  assert.equal((await send(e,'POST',route,{questionId:Q2,shownAt:T0,explanationMarkdown:landExplanation})).status,200);
  await store(e,Q3,T0+2000,null);
  assert.equal((await send(e,'POST',route,{questionId:Q2,shownAt:T0,explanationMarkdown:landExplanation})).status,409,
    '遅延した問21の登録を問22へ混入させない');
  assert.equal((await send(e,'POST',route,{questionId:Q3,shownAt:T0,explanationMarkdown:buildingExplanation})).status,409,
    '問22を再取得した後の古い表示時刻は拒否');
  const current=await send(e,'GET','/v1/sessions/'+SID+'/descriptive/context');
  assert.equal(current.body.questionId,Q3);
  assert.equal(current.body.shownAt,T0+2000);
  assert.equal(current.body.revealed,false);
  const saved=await send(e,'POST',route,{questionId:Q3,shownAt:current.body.shownAt,
    explanationMarkdown:buildingExplanation});
  assert.equal(saved.status,200);
  assert.equal(saved.body.status,'descriptiveActions');
  assert.equal(saved.body.explanationMarkdown,buildingExplanation);
  assert.equal(saved.body.question.number,22);
  assert.equal(saved.body.grade,undefined,'採点は一切行わない');
  const restored=await send(e,'GET',route+'?questionId='+encodeURIComponent(Q3));
  assert.equal(restored.status,200);
  assert.equal(restored.body.explanationMarkdown,buildingExplanation,'同じ問22の解説全文を読み取れる');
  const again=await send(e,'POST','/v1/sessions/'+SID+'/descriptive/reveal',{questionId:Q3});
  assert.equal(again.body.status,'descriptiveActions','再表示操作でも保存済み解説が消えない');
});

test('土地の座標計算だけ機種非依存の関数電卓ガイドを返す',async()=>{
  const e=env();
  const target='/v1/sessions/'+SID+'/descriptive/context';
  for(const questionId of [Q1,Q2]){
    await store(e,questionId,T0,T0+1);
    const answer=await send(e,'GET',target);
    assert.equal(answer.status,200);
    assert.equal(answer.body.shownAt,T0,'現在の出題世代をAIへ返す');
    assert.deepEqual(answer.body.coordinateExplanationMethods,
      ['trigonometry','complex_numbers','scientific_calculator']);
    const calc=answer.body.calculatorExplanation;
    assert.ok(calc && calc.format.includes('generic-function-names'));
    assert.deepEqual(calc.assumedModels,['Canon F-789SG','CASIO fx-JP series']);
    const names=calc.functions.join(' ');
    for(const f of ['arg','Abs','Conjg','Real','Imag','r∠θ','a+bi','STO','RCL','M'])
      assert.ok(names.includes(f),'calculator function '+f);
    assert.ok(calc.settings.some(x=>x.includes('DEG')));
    assert.ok(calc.examples.some(x=>x.includes('Δz')));
    const area=answer.body.areaExplanation;
    assert.ok(area && area.when.includes('面積'), 'land area method must be explicit');
    assert.ok(area.polygon.includes('Conjg(B)'), 'point-name polygon formula');
    assert.ok(area.polygon.includes('Imag('), 'extract imaginary part');
    assert.ok(area.polygon.includes('/2'), 'halve the doubled signed area');
    assert.ok(area.diagonals.includes('(A-G)*Conjg(B-E)'), 'diagonal area alternative');
    assert.ok(area.triangle.includes('Conjg(C-A)'), 'triangle subdivision alternative');
    assert.deepEqual(area.vertexOrderExample,['A','B','G','E']);
    assert.equal(area.memoryExample['点G'],'変数C');
    assert.match(area.caution,/未丸め/);
    assert.ok(calc.examples.some(x=>x.includes('A*Conjg(B)')));
    assert.ok(calc.examples.some(x=>x.includes('(A-G)*Conjg(B-E)')));
    assert.ok(calc.notes.some(x=>x.includes('ConjgとImag')));
    assert.match(answer.body.coordinateExplanationGuidance,/面積計算/);

    assert.ok(calc.notes.some(x=>x.includes('M+/M-')));
    assert.match(answer.body.coordinateExplanationGuidance,/途中丸め/);
  }
  await store(e,'land_surveyor:2025:午後の部:22',T0,T0+1);
  const building=await send(e,'GET',target);
  assert.equal(building.status,200);
  assert.equal(building.body.number,22);
  assert.deepEqual(building.body.coordinateExplanationMethods,[]);
  assert.equal(building.body.calculatorExplanation,null);
  assert.equal(building.body.areaExplanation,null,'建物には土地の面積計算ガイドを付けない');
  assert.match(building.body.coordinateExplanationGuidance,/建物記述式/);
});

test('複素数Conjgの多角形周回式と対角線式は同じ面積を返す',()=>{
  // Imag(z*Conjg(w)) = y_z*x_w - x_z*y_w。外周A,B,G,Eの対角線式と一致する。
  const imagProductConjg=(z,w)=>z[1]*w[0]-z[0]*w[1];
  const A=[0,0],B=[4,0],G=[3,2],E=[0,2];
  const vertices=[A,B,G,E];
  const polygon=Math.abs(vertices.reduce((total,v,i)=>
    total+imagProductConjg(v,vertices[(i+1)%vertices.length]),0))/2;
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
  const diagonal=Math.abs(imagProductConjg(sub(A,G),sub(B,E)))/2;
  assert.equal(polygon,7);
  assert.equal(diagonal,7);
  assert.equal(polygon,diagonal);
  // 三角形へ分割しても面積は一致する。
  const triangle=(a,b,c)=>Math.abs(imagProductConjg(sub(b,a),sub(c,a)))/2;
  assert.equal(triangle(A,B,G)+triangle(A,G,E),7);
});

test('表示用に丸めたG座標では面積が変わるため最終丸めに注意',()=>{
  const imagProductConjg=(z,w)=>z[1]*w[0]-z[0]*w[1];
  const vertices=[[205.41,204.33],[206.13,213.40],[197.06,214.29],[196.11,202.38]];
  const area=Math.abs(vertices.reduce((sum,z,i)=>sum+
    imagProductConjg(z,vertices[(i+1)%4]),0))/2;
  assert.ok(Math.abs(area-95.9081)<1e-8,'rounded G source gives area 95.9081');
  assert.notEqual(Math.floor(area*100)/100,95.92,
    'do not falsely assert that rounded point yields the reference solution');
});

test('記述式の各小問の参考解答を解説と同時登録し、再表示でも保持する',async()=>{
  const e=env();await store(e,Q1,T0,T0+1);
  const path='/v1/sessions/'+SID+'/descriptive/actions';
  const summary=[{number:1,answer:'188°40′、6.93m'},{number:2,answer:'未確認（原本照合が必要）'}];
  const saved=await send(e,'POST',path,{questionId:Q1,shownAt:T0,
    explanationMarkdown:landExplanation,answerSummary:summary});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  assert.deepEqual(saved.body.answerSummary,summary);
  const restored=await send(e,'GET',path+'?questionId='+encodeURIComponent(Q1));
  assert.deepEqual(restored.body.answerSummary,summary);
  // restore API requires an actual started study. Validate its shared
  // descriptiveView contract against persisted state without faking a started user.
  const stored=await e.STORE.get('ses/'+SID,'json');
  const view=descriptiveView(stored.state.descriptiveCurrent,SID,true);
  assert.deepEqual(view.answerSummary,summary);
  assert.equal(view.grade,undefined,'記述式の採点は追加しない');
  const stale=await send(e,'POST',path,{questionId:Q2,explanationMarkdown:landExplanation,answerSummary:summary});
  assert.equal(stale.status,409);
  const absent=await send(e,'POST',path,{questionId:Q1,shownAt:T0,explanationMarkdown:landExplanation,
    answerSummary:[{number:1,answer:'数値が不明'}]});
  assert.equal(absent.status,422,'小問2の要約欠落は拒否');
  const mismatched=await send(e,'POST',path,{questionId:Q1,shownAt:T0,explanationMarkdown:landExplanation,
    answerSummary:[{number:1,answer:'未確認'},{number:99,answer:'架空の問'}]});
  assert.equal(mismatched.status,422,'存在しない小問番号は拒否');
});

test('2022午前11の誤数値解説は登録拒否し、保存済みの旧誤解説も復元表示しない',async()=>{
  const e=env();await store(e,Q2022,T0,T0+1);
  const route='/v1/sessions/'+SID+'/descriptive/actions';
  const explanatory=(values)=>values.map((v,i)=>
    '## 問'+(i+1)+'：通常解法・座標法・三角関数による計算と検算\n'+
    '原本の方位角と測点の方向に従い数値を照合する。'.repeat(18)+
    '\n求めた結果は'+v+'。複素数のConjgとImagを使う別解でも向きと結果を検算する。'
  ).join('\n');
  const bad=explanatory(['B点(-16.49,8.33)','水平角80°31′、距離28.58m','F点(1.51,1.40)','95.98㎡']);
  const badSummary=[{number:1,answer:'-16.49,8.33'},{number:2,answer:'80°31′、28.58m'},
    {number:3,answer:'1.51,1.40'},{number:4,answer:'95.98㎡'}];
  const failed=await send(e,'POST',route,{questionId:Q2022,shownAt:T0,
    explanationMarkdown:bad,answerSummary:badSummary});
  assert.equal(failed.status,422);
  assert.equal(failed.body.error,'DESCRIPTIVE_REFERENCE_ANSWER_MISMATCH');
  const saved=JSON.parse(await e.STORE.get('ses/'+SID));
  saved.state.descriptiveCurrent.explanationMarkdown=bad;
  saved.state.descriptiveCurrent.answerSummary=badSummary;
  await e.STORE.put('ses/'+SID,JSON.stringify(saved));
  const unsafe=await send(e,'GET',route+'?questionId='+encodeURIComponent(Q2022));
  assert.equal(unsafe.status,409,'旧画面を再取得しても誤解説を再公開しない');
  const hidden=descriptiveView(saved.state.descriptiveCurrent,SID,true);
  assert.equal(hidden.status,'descriptiveReveal');
  assert.equal(hidden.explanationMarkdown,undefined);
  assert.equal(hidden.referenceCorrectionRequired,true);
  assert.equal(hidden.providedReference.answers[3].answer,'土地面積321.87㎡');
  const context=await send(e,'GET','/v1/sessions/'+SID+'/descriptive/context');
  assert.equal(context.status,200);
  assert.match(context.body.providedReference.source,/利用者提供/);
  assert.equal(context.body.officialModelAnswerVerified,false);

  const correct=explanatory(['B点(-26.27,-6.84)','水平角279°29′、距離28.58m',
    'F点(1.51,1.40)','321.87㎡']);
  const correctSummary=[{number:1,answer:'B点(-26.27,-6.84)'},
    {number:2,answer:'279°29′、28.58m'},{number:3,answer:'1.51、1.40'},
    {number:4,answer:'321.87㎡'}];
  const ok=await send(e,'POST',route,{questionId:Q2022,shownAt:T0,
    explanationMarkdown:correct,answerSummary:correctSummary});
  assert.equal(ok.status,200,JSON.stringify(ok.body));
  assert.equal(ok.body.status,'descriptiveActions');
  const published=await send(e,'GET',route+'?questionId='+encodeURIComponent(Q2022));
  assert.equal(published.status,200);
  assert.deepEqual(published.body.answerSummary,correctSummary);
});

test('2018午前11の参照解答は学習セッションに提供され、誤答の登録と表示を防ぐ',async()=>{
  const e=env();await store(e,Q2018,T0,T0+1);
  const prefix='/v1/sessions/'+SID+'/descriptive';
  const ctx=await send(e,'GET',prefix+'/context');
  assert.equal(ctx.status,200);
  assert.equal(ctx.body.providedReference.choices.length,10);
  assert.equal(ctx.body.providedReference.answers[3].answer,'土地面積330.34㎡');
  assert.match(ctx.body.providedReference.sourceUrl,/h30_11\/$/);
  assert.match(ctx.body.providedReference.note,/小問2/);
  assert.equal(ctx.body.officialModelAnswerVerified,false);
  const wrong=ctx.body.providedReference.answers.map(({number,answer})=>({number,answer}));
  wrong[3]={number:4,answer:'土地面積330.43㎡'};
  const prose=ctx.body.providedReference.answers.map(({number,answer})=>
    `## 問${number}：座標法と検算\n${'原本と数値を照合する。'.repeat(25)}\n${answer}`
  ).join('\n')+'\nS=Abs(Imag(A*Conjg(B)+B*Conjg(C)))/2';
  const bad=await send(e,'POST',prefix+'/actions',{
    questionId:Q2018,shownAt:T0,explanationMarkdown:prose,answerSummary:wrong });
  assert.equal(bad.status,422);
  assert.equal(bad.body.error,'DESCRIPTIVE_REFERENCE_ANSWER_MISMATCH');
  const correct=await send(e,'POST',prefix+'/actions',{
    questionId:Q2018,shownAt:T0,explanationMarkdown:prose,
    answerSummary:ctx.body.providedReference.answers.map(({number,answer})=>({number,answer})) });
  assert.equal(correct.status,200,JSON.stringify(correct.body));
  assert.equal(correct.body.status,'descriptiveActions');
});

test('明示した2026年度の記述式は422で未対応を返し、別年度を出さず現在の問も変えない（Issue #5）',async()=>{
  const e=env();await store(e,Q2,T0,null);
  const before=JSON.parse(await e.STORE.get('ses/'+SID)).state;
  const route='/v1/sessions/'+SID+'/next';
  for (const question of ['2026年度 午後の部 第21問','令和8年度 午後の部 問22','２０２６年度 午前の部 第１１問']) {
    const r=await send(e,'POST',route,{question});
    assert.equal(r.status,422,question);
    assert.equal(r.body.error,'DESCRIPTIVE_YEAR_UNSUPPORTED',question);
    assert.match(r.body.hint,/指定年度は未対応/);
    assert.match(r.body.hint,/2026年度/);
    assert.match(r.body.hint,/別年度の問題は取得しません/);
  }
  // 令和100年度（令和10年度と読まない）・食い違い・読めない年度も、別年度を出さずに拒否する
  for (const [question, error] of [['令和100年度 午後の部 第21問','DESCRIPTIVE_YEAR_UNSUPPORTED'],
    ['2026年度（令和7年度） 午後の部 第21問','DESCRIPTIVE_YEAR_UNREADABLE'], ['26年度 午後の部 第21問','DESCRIPTIVE_YEAR_UNREADABLE']]) {
    const r=await send(e,'POST',route,{question});
    assert.equal(r.status,422,question);
    assert.equal(r.body.error,error,question);
    assert.match(r.body.hint,/別年度の問題は取得しません/,question);
  }
  const saved=JSON.parse(await e.STORE.get('ses/'+SID));
  assert.equal(saved.state.descriptiveCurrent.questionId,Q2,'現在の問はそのまま');
  assert.deepEqual(saved.state,before,'拒否しても学習状態（現在の問・履歴）は変わらない');
  assert.equal((await send(e,'GET','/v1/sessions/'+SID+'/descriptive/status?questionId='+encodeURIComponent(Q2)+'&shownAt='+T0)).status,200);
  // 対応年度の明示は年度の判定を通り、次の段階（原本の分解）へ進む
  const ok=await send(e,'POST',route,{question:'2025年度 午後の部 第21問'});
  assert.equal(ok.status,503);
  assert.equal(ok.body.error,'DESCRIPTIVE_PARSER_UNAVAILABLE');
});

test('学習開始前に出題できない記述式を指定しても、学習開始記録・開始時刻・セッションを一切作らない（Issue #5 再レビュー）',async()=>{
  const LID='learner-issue5';
  const fresh=async()=>{
    const e=env();
    e.pdfFetches=0; e.fetchPdf=async()=>{ e.pdfFetches+=1; throw new Error('PDF must not be fetched'); };
    await e.STORE.put('ses/'+SID, JSON.stringify({savedAt:T0, state:{ qualificationId:'land_surveyor', learnerId:LID, history:{} }}));
    return e;
  };
  const snapshot=(e)=>JSON.stringify([...e.STORE.map.entries()].sort());
  const route='/v1/sessions/'+SID+'/next';
  for (const [question,error] of [['2026年度 午後の部 第21問','DESCRIPTIVE_YEAR_UNSUPPORTED'],
    ['令和8年度 午後の部 問22','DESCRIPTIVE_YEAR_UNSUPPORTED'],['2025年度か26年度 午後 問21','DESCRIPTIVE_YEAR_UNREADABLE'],
    ['2026年度（令和7年度） 午後の部 第21問','DESCRIPTIVE_YEAR_UNREADABLE'],['2025年度か令和 午後 問21','DESCRIPTIVE_YEAR_UNREADABLE'],
    ['記述式 2025年度 午後 問210','DESCRIPTIVE_NUMBER_UNSUPPORTED'],['記述式 2025年度 午後 問２１０','DESCRIPTIVE_NUMBER_UNSUPPORTED'],
    ['記述式 2025年度 午後の部 第210問','DESCRIPTIVE_NUMBER_UNSUPPORTED']]) {
    const e=await fresh();const before=snapshot(e);
    const r=await send(e,'POST',route,{question});
    assert.equal(r.status,422,question);
    assert.equal(r.body.error,error,question);
    assert.match(r.body.hint,/別年度の問題は取得しません|別の問題は出題しません/,question);
    assert.equal(snapshot(e),before,question+'：保存データは何も変わらない');
    assert.equal(await e.STORE.get('lrnstart/'+LID),null,question+'：開始時刻を作らない');
    assert.equal(e.pdfFetches,0,question+'：PDFを取りに行かない');
  }
  // 対応済みの年度と、年度を省略した指定は従来どおり判定を通り、原本の分解の段階（503）まで進む
  for (const question of ['2025年度 午後の部 第21問','令和元年度 午前の部 第11問','午後の部 第21問','2025年度 午後 問21（築26年の建物）','記述式 2025年度 午後 問21']) {
    const e=await fresh();
    const r=await send(e,'POST',route,{question});
    assert.equal(r.status,503,question);
    assert.equal(r.body.error,'DESCRIPTIVE_PARSER_UNAVAILABLE',question);
  }
});

test('「問210」を記述式の問21として出さない（Issue #5 問番号の部分一致）',async()=>{
  const route='/v1/sessions/'+SID+'/next';
  for (const question of ['2025年度 午後の部 問210','2025年度 午後の部 問221','2025年度 午前の部 問111']) {
    const e=env();
    await e.STORE.put('ses/'+SID, JSON.stringify({savedAt:T0, state:{ qualificationId:'land_surveyor', learnerId:'learner-q210', history:{} }}));
    const r=await send(e,'POST',route,{question});
    assert.notEqual(r.status,503,question+'：記述式の原本の分解へ進まない');
    assert.doesNotMatch(String(r.body.error ?? ''),/^DESCRIPTIVE_/,question);
    assert.equal(JSON.parse(await e.STORE.get('ses/'+SID)).state.descriptiveCurrent ?? null,null,question+'：記述式の問を開かない');
  }
  // 境界の正常系：問21・第22問は従来どおり記述式として判定を通る
  for (const question of ['2025年度 午後の部 問21','2025年度 午後の部 第22問']) {
    const e=env();
    await e.STORE.put('ses/'+SID, JSON.stringify({savedAt:T0, state:{ qualificationId:'land_surveyor', learnerId:'learner-q210', history:{} }}));
    const r=await send(e,'POST',route,{question});
    assert.equal(r.status,503,question);
    assert.equal(r.body.error,'DESCRIPTIVE_PARSER_UNAVAILABLE',question);
  }
});

test('「記述式ではなく択一の問3／問21」は明示した択一として、直接の択一指定と同じ処理に進む（Issue #5 v3レビュー）',async()=>{
  const route='/v1/sessions/'+SID+'/next';
  const run=async(question)=>{
    const e=env();
    e.pdfFetches=0; e.fetchPdf=async()=>{ e.pdfFetches+=1; throw new Error('descriptive PDF must not be fetched'); };
    await e.STORE.put('ses/'+SID, JSON.stringify({savedAt:T0, state:{ qualificationId:'land_surveyor', learnerId:'learner-choice', history:{} }}));
    const r=await send(e,'POST',route,{question});
    // 学習記録のIDは毎回の乱数なので、比較のときだけ伏せる
    const snapshot=JSON.stringify([...e.STORE.map.entries()].sort()).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,'(id)');
    return { e, r, snapshot };
  };
  for (const [negated,direct] of [['記述式ではなく択一の問3','択一の問3'],['記述式ではなく択一の問21','択一の問21'],
    ['2025年度 記述式ではなく択一の午後の部 問21','2025年度 択一の午後の部 問21']]) {
    const a=await run(negated), b=await run(direct);
    assert.equal(a.r.status,b.r.status,negated);
    assert.deepEqual(a.r.body,b.r.body,negated+'：直接の択一指定と同じ応答');
    assert.equal(a.snapshot,b.snapshot,negated+'：直接の択一指定と同じ保存データ');
    for (const { e, r } of [a,b]) {
      assert.doesNotMatch(String(r.body.error ?? ''),/^DESCRIPTIVE_/,negated);
      assert.doesNotMatch(String(r.body.status ?? ''),/^descriptive/,negated+'：記述式の表示に進まない');
      assert.equal(e.pdfFetches,0,negated+'：記述式のPDFを取りに行かない');
      assert.equal(JSON.parse(await e.STORE.get('ses/'+SID)).state.descriptiveCurrent ?? null,null,negated+'：記述式の問を開かない');
    }
  }
  // 否定ではなく明示した記述式は、従来どおり記述式として扱う
  for (const question of ['択一ではなく記述式の2025年度 午後の部 問21']) {
    const { r }=await run(question);
    assert.equal(r.status,503,question);
    assert.equal(r.body.error,'DESCRIPTIVE_PARSER_UNAVAILABLE',question);
  }
  const { r }=await run('択一ではなく記述式の2025年度 午後の部 問210');
  assert.equal(r.status,422);
  assert.equal(r.body.error,'DESCRIPTIVE_NUMBER_UNSUPPORTED');
});

test('「択一の問21（記述式は不要）」は括弧なしの択一指定と同じ処理、記述式と択一の両方の指定は推測で出さずに案内する（Issue #5 v4レビュー）',async()=>{
  const route='/v1/sessions/'+SID+'/next';
  const mask=(e)=>JSON.stringify([...e.STORE.map.entries()].sort()).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,'(id)');
  const run=async(question,state)=>{
    const e=env();
    e.pdfFetches=0; e.fetchPdf=async()=>{ e.pdfFetches+=1; throw new Error('PDF must not be fetched'); };
    await e.STORE.put('ses/'+SID, JSON.stringify({savedAt:T0, state:state ?? { qualificationId:'land_surveyor', learnerId:'learner-form', history:{} }}));
    const before=mask(e);
    const r=await send(e,'POST',route,{question});
    return { e, r, before, after:mask(e) };
  };
  // (1) 「記述式は不要」と括弧で添えても、括弧なしの同じ択一指定と同じ応答・同じ保存データ
  const a=await run('2025年度 午後の部 択一の問21（記述式は不要）'), b=await run('2025年度 午後の部 択一の問21');
  assert.equal(a.r.status,b.r.status);
  assert.deepEqual(a.r.body,b.r.body,'括弧なしの択一指定と同じ応答');
  assert.equal(a.after,b.after,'括弧なしの択一指定と同じ保存データ');
  assert.doesNotMatch(String(a.r.body.error ?? ''),/^DESCRIPTIVE_|^QUESTION_FORM_/);
  assert.equal(a.e.pdfFetches,0,'記述式のPDFを取りに行かない');
  assert.equal(JSON.parse(await a.e.STORE.get('ses/'+SID)).state.descriptiveCurrent ?? null,null,'記述式の問を開かない');
  // (2) 両方の指定：学習開始前でも、出題中・履歴ありでも、422で一方の指定を求め、何も変えない
  const midStudy={ qualificationId:'land_surveyor', learnerId:'learner-form',
    history:{ 'land_surveyor:2025:午後の部:3':{ attempts:1, correct:1 } },
    current:{ questionId:'land_surveyor:2025:午後の部:3', kind:'new', choiceCount:5, correctAnswer:2 } };
  for (const question of ['記述式と択一の問21','2025年度 午後の部 記述式と択一の第21問','択一と記述式 問22']) {
    for (const state of [undefined, midStudy]) {
      const { e, r, before, after }=await run(question,state);
      const label=question+(state?'（出題中）':'（学習開始前）');
      assert.equal(r.status,422,label);
      assert.equal(r.body.error,'QUESTION_FORM_AMBIGUOUS',label);
      assert.match(r.body.hint,/どちらか一方を指定してください/,label);
      assert.equal(after,before,label+'：学習開始記録・現在問・履歴を含め保存データは何も変わらない');
      assert.equal(await e.STORE.get('lrnstart/learner-form'),null,label+'：開始時刻を作らない');
      assert.equal(e.pdfFetches,0,label+'：PDFを取りに行かない');
    }
  }
});

test('明示した記述式の試験区分・問番号が矛盾するとき、確認だけ返して現在問を保つ',async()=>{
  const cases=[
    ['2025年度 午前の部 記述式の問21','DESCRIPTIVE_SECTION_CONFLICT'],
    ['2025年度 午後の部 記述式の第11問','DESCRIPTIVE_SECTION_CONFLICT'],
    ['2025年度 午前か午後の部 記述式の問21','DESCRIPTIVE_SECTION_CONFLICT'],
    ['2025年度 午後の部 記述式の問21か問22','DESCRIPTIVE_NUMBER_AMBIGUOUS'],
    ['2025年度 午後の部 記述式 第２１０問または第２１問','DESCRIPTIVE_NUMBER_AMBIGUOUS'],
  ];
  const route='/v1/sessions/'+SID+'/next';
  for(const active of [false,true]) {
    const e=env();
    let outbound=0;
    e.fetchPdf=async()=>{ outbound++; throw new Error('unexpected PDF read'); };
    if(active) await store(e,Q2,T0,null);
    else await e.STORE.put('ses/'+SID,JSON.stringify({savedAt:T0-1000,state:{qualificationId:'land_surveyor',learnerId:'learner-qcheck',history:{}}}));
    if(active) {
      const key='ses/'+SID;
      const raw=JSON.parse(await e.STORE.get(key));
      await e.STORE.put(key,JSON.stringify({...raw,savedAt:T0-1000}));
    }
    const before=[...e.STORE.map.entries()];
    for(const [question,error] of cases) {
      const r=await send(e,'POST',route,{question});
      assert.equal(r.status,422,question);
      assert.equal(r.body.error,error,question);
      assert.match(r.body.hint,/推測では出題しません/,question);
      assert.deepEqual([...e.STORE.map.entries()],before,question);
      assert.equal(outbound,0,question);
    }
  }
  for(const question of ['2025年度 午後の部 記述式の問21（第21問）','2025年度 午前の部 記述式の第11問',
    '2025年度 午後の部 記述式の問21（小問3）','2025年度 午後の部 記述式の第22問']) {
    const e=env();
    await e.STORE.put('ses/'+SID,JSON.stringify({savedAt:T0,state:{qualificationId:'land_surveyor',history:{}}}));
    const r=await send(e,'POST',route,{question});
    assert.equal(r.body.error,'DESCRIPTIVE_PARSER_UNAVAILABLE',question);
  }
});

test('記述式の誤指定では引継ぎ・期限切れ・学習番号から学習枠を作り直さない', async()=>{
  const lid='testlearn2', study='22222222-3333-4444-8555-666666666666';
  const invalid=[
    ['2025年度 午前の部 記述式の問21','DESCRIPTIVE_SECTION_CONFLICT'],
    ['2025年度 午後の部 記述式の問21か問22','DESCRIPTIVE_NUMBER_AMBIGUOUS'],
    ['2025年度 午後の部 記述式と択一の問21','QUESTION_FORM_AMBIGUOUS'],
    ['2026年度 午後の部 第21問','DESCRIPTIVE_YEAR_UNSUPPORTED'],
  ];
  for(const path of ['保存履歴のみ','期限切れ','学習番号','学習開始のみ']) {
    const e=env();
    const learner={qualificationId:'land_surveyor',learnerId:lid,history:{}};
    if(path!=='学習開始のみ') await e.STORE.put('lrnstate/'+lid,JSON.stringify(learner));
    if(path==='期限切れ') {
      await e.STORE.put('lrnsess/'+lid,SID);
      await e.STORE.put('ses/'+SID,JSON.stringify({savedAt:T0-3_600_001,state:learner}));
    }
    if(path==='学習番号'||path==='学習開始のみ') {
      await e.STORE.put('lrnstudy/'+lid,study);
      await e.STORE.put('study/'+study,JSON.stringify({qualificationName:'土地家屋調査士',learnerId:lid}));
    }
    const addr=path==='学習番号'?study:lid;
    const route='/v1/sessions/'+addr+'/next';
    const before=[...e.STORE.map.entries()];
    let fetches=0;
    e.fetchPdf=async()=>{fetches++;throw new Error('unexpected PDF fetch');};
    for(const [question,error] of invalid) {
      const r=await send(e,'POST',route,{question});
      assert.equal(r.status,422,path+': '+question);
      assert.equal(r.body.error,error);
      assert.deepEqual([...e.STORE.map.entries()],before,path+': 保存状態は完全に不変');
      assert.equal(fetches,0);
    }
    const mismatch=await send(e,'POST',route,{qualificationId:'q041',question:invalid[0][0]});
    assert.equal(mismatch.body.error,'QUALIFICATION_MISMATCH',path);
    assert.deepEqual([...e.STORE.map.entries()],before);
    const ok=await send(e,'POST',route,{question:'2025年度 午後の部 記述式の問21'});
    assert.equal(ok.body.error,'DESCRIPTIVE_PARSER_UNAVAILABLE',path+': 正常な復元は維持');
    const sid=await e.STORE.get('lrnsess/'+lid);
    assert.match(sid,/^[a-f0-9-]{36}$/);
    assert.notEqual(sid,SID);
    assert.equal(JSON.parse(await e.STORE.get('ses/'+sid)).state.qualificationId,'land_surveyor');
  }
});
