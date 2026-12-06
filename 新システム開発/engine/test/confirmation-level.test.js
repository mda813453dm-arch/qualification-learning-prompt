import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { confirmationLevel } from '../src/confirmation-level.js';
import { MemoryStore } from '../src/store.js';
import { appInstructions } from '../src/mcp.js';
import { T0 } from './helpers.js';
import { CATALOG } from '../src/catalog.js';

const q = { question:'縮尺1/1000で図上3 cmのとき、水平距離は何mか。', choices:['3 m','30 m','300 m','3000 m'], correctAnswer:2, explanation:'3 cm×1000＝3000 cm＝30 mです。mへの単位換算が必要です。' };
const field = 's6';
const trials = (arr,id=field) => Object.fromEntries(arr.map((result,i)=>[id+i,{fieldId:id,result,gradedAt:i+1}]));
const strong = Array(5).fill('confident_correct');
const row = (history,count=0,correct=0) => confirmationLevel(history,{fieldId:field,count,correct});
test('少ない履歴・他分野・推測正解では難度を過大評価しない', () => {
  for(const history of [{}, trials(strong.slice(0,2)), trials(strong,'s1'), trials(Array(5).fill('guess_correct'))]) assert.equal(row(history).level,'基礎');
  assert.equal(row(trials(strong,'s1')).readiness,'limitedEvidence');
});
test('同じ分野の最近5件のみで基礎・標準・応用を分ける', () => {
  assert.equal(row(trials(strong)).level,'応用');
  assert.equal(row(trials(['wrong','confident_correct','confident_correct'])).level,'標準');
  assert.equal(row(trials([...strong,...Array(5).fill('recall_failure')])).level,'基礎');
});
test('2問は相当、3問目のみ少し上。誤答が続くと足場を残す', () => {
  for (const history of [{},trials(strong)]) {
    assert.deepEqual([0,1,2].map(i=>row(history,i,i).target),['match','match','stretch']);
    assert.match(row(history,2,2).task,/1つだけ/);
    assert.match(row(history,2,0).task,/手がかり.*正答は示さない/);
  }
});
async function setup(mode='check',mod={}) {
  const env={STORE:new MemoryStore(),API_TOKEN:'confirmation-local',clock:()=>T0};
  let sequence=0;
  const rpc=async(method,params)=>{
    const resp=await handle(new Request('https://test.example/app',{method:'POST',
      headers:{authorization:'Bearer confirmation-local','content-type':'application/json',accept:'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:++sequence,method,params})}),env);
    return (await resp.json()).result;
  };
  const call=(name,args)=>rpc('tools/call',{name,arguments:args});
  const id=(await call('startSession',{qualificationId:'測量士補',sources:[]})).structuredContent.sessionId;
  assert.ok(id);
  const fieldName=CATALOG.surveyor.fields[field];
  const selected=await call('chooseItem',{sessionId:id,fieldName,mode});
  assert.equal(selected.structuredContent.mode,mode);
  const key='ses/'+id;
  if(Object.keys(mod).length){const v=JSON.parse(await env.STORE.get(key));Object.assign(v.state,mod);await env.STORE.put(key,JSON.stringify(v));}
  return {env,call,id,rpc,key,fieldName};
}
test('実アプリ入口：難易度照会から3問の出題・固定正答採点まで。再照会は副作用なし', async()=>{
  const {env,call,id,rpc,key,fieldName}=await setup();
  const tools=(await rpc('tools/list',{})).tools;
  assert.ok(tools.some(t=>t.name==='getConfirmationContext' && !t._meta?.ui?.resourceUri));
  for (let i=1;i<=3;i++) {
    const past=await env.STORE.get(key);
    const ctx=(await call('getConfirmationContext',{sessionId:id})).structuredContent;
    assert.equal(ctx.status,'confirmation_context');assert.equal(ctx.position,i);
    assert.equal(ctx.fieldName,fieldName);assert.equal(ctx.qualificationId,'q063');assert.equal(ctx.target,i===3?'stretch':'match');
    assert.equal(await env.STORE.get(key),past);
    const request={sessionId:id,fieldId:ctx.fieldId,position:ctx.position,contextRef:ctx.contextRef,...q};
    const reg=await call('registerConfirmationQuestion',request);
    const view=reg._meta.qlp;
    assert.equal(view.position,i);assert.equal(view.correctAnswer,undefined);
    assert.equal((await call('getConfirmationContext',{sessionId:id})).structuredContent.status,'confirmation_already_registered');
    assert.equal((await call('registerConfirmationQuestion',{...request,correctAnswer:1}))._meta.qlp.challengeId,view.challengeId);
    const answer=(await call('answerConfirmationQuestion',{sessionId:id,challengeId:view.challengeId,selected:'2'})).structuredContent;
    assert.equal(answer.correct,true);assert.equal(answer.correctAnswer,2);assert.equal(answer.complete,i===3);
    assert.deepEqual(JSON.parse(await env.STORE.get(key)).state.history,{});
    if(i<3) assert.equal((await call('registerConfirmationQuestion',request)).structuredContent.error,'CONFIRMATION_CONTEXT_MISMATCH');
  }
  assert.equal((await call('getConfirmationContext',{sessionId:id})).structuredContent.error,'CONFIRMATION_NOT_ACTIVE');
});
test('別分野・存在しないセッションを受け入れず、旧版と固定教材は従来の入力で登録可', async()=>{
  for(const prepared of [false,true]){
    const {call,id,env,key}=await setup();
    const saved=await env.STORE.get(key);
    assert.equal((await call('getConfirmationContext',{sessionId:'not-a-session'})).structuredContent.error,'SESSION_NOT_FOUND');
    assert.equal((await call('registerConfirmationQuestion',{sessionId:id,position:1,fieldId:'s1',...q})).structuredContent.error,'CONFIRMATION_CONTEXT_MISMATCH');
    assert.equal(await env.STORE.get(key),saved);
    assert.equal((await call('registerConfirmationQuestion',{sessionId:id,prepared,...q}))._meta.qlp.prepared,prepared);
  }
});
test('通常の確認問題を選ぶまでは照会できない。公式実践・必須補強は対象外', async()=>{
  for(const [mode,mod] of [['practice',{}],['explain',{}],['check',{remediation:{required:true,fieldId:field}}]]) {
    const {call,id}=await setup(mode,mod);
    assert.equal((await call('getConfirmationContext',{sessionId:id})).structuredContent.error,'CONFIRMATION_NOT_ACTIVE');
  }
});
test('モデルへの指示は原問の転載、出典の創作、回答前の正答公開を許さない',()=>{
  const text=appInstructions();
  assert.match(text,/過去問は転載せず、年度・問番号・出典を捏造しない/);
  assert.match(text,/正答が1つに定まることを確かめ/);
  assert.match(text,/AIが採点したり、問題を会話に直接書いたりしない/);
});

test('同一分野に戻った場合でも前の出題枠から遅れて届く登録は拒否する',async()=>{
  const {call,id,fieldName}=await setup();
  const first=(await call('getConfirmationContext',{sessionId:id})).structuredContent;
  await call('chooseItem',{sessionId:id,fieldName,mode:'practice'});
  await call('chooseItem',{sessionId:id,fieldName,mode:'check'});
  const second=(await call('getConfirmationContext',{sessionId:id})).structuredContent;
  assert.equal(second.position,first.position); assert.notEqual(second.contextRef,first.contextRef);
  const args={sessionId:id,position:1,fieldId:field,...q};
  assert.equal((await call('registerConfirmationQuestion',{...args,contextRef:first.contextRef})).structuredContent.error,'CONFIRMATION_CONTEXT_MISMATCH');
  assert.equal((await call('registerConfirmationQuestion',{...args,contextRef:second.contextRef}))._meta.qlp.status,'confirmation_question');
});

test('旧形式と正規の資格IDで同じ分野の確認問題を表示・採点できる', async()=>{
  for(const qualificationId of ['surveyor','q063']){
    const {call,id,fieldName}=await setup('check',{qualificationId,history:trials(strong)});
    const ctx=(await call('getConfirmationContext',{sessionId:id})).structuredContent;
    assert.equal(ctx.status,'confirmation_context',JSON.stringify(ctx));
    assert.equal(ctx.qualificationId,'q063');
    assert.equal(ctx.fieldName,fieldName);
    assert.equal(ctx.level,'応用');
    const common={sessionId:id,position:ctx.position,contextRef:ctx.contextRef,...q};
    assert.equal((await call('registerConfirmationQuestion',{...common,fieldId:'s1'})).structuredContent.error,'CONFIRMATION_CONTEXT_MISMATCH');
    const view=(await call('registerConfirmationQuestion',{...common,fieldId:ctx.fieldId}))._meta.qlp;
    assert.equal(view.status,'confirmation_question'); assert.equal(view.correctAnswer,undefined);
    const answer=(await call('answerConfirmationQuestion',{sessionId:id,challengeId:view.challengeId,selected:'2'})).structuredContent;
    assert.equal(answer.correct,true); assert.equal(answer.position,1);
  }
});

test('未知の資格IDや現資格にない分野の確認問題は作らない', async()=>{
  for(const mod of [{qualificationId:'unknown-qualification'},{qualificationId:'constructor'},
    {confirmation:{fieldId:'not-a-survey-field',count:0,correct:0,challenge:null}},
    {confirmation:{fieldId:'constructor',count:0,correct:0,challenge:null}}]){
    const {call,id,env,key}=await setup('check',mod);
    const before=await env.STORE.get(key);
    assert.equal((await call('getConfirmationContext',{sessionId:id})).structuredContent.error,'CONFIRMATION_NOT_ACTIVE');
    assert.equal(await env.STORE.get(key),before);
  }
});
