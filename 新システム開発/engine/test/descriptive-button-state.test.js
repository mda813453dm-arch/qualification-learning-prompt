import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../src/app.js';
import {MemoryStore} from '../src/store.js';

const T=Date.parse('2026-10-24T07:20:00Z');
const L='testlearn2', S='11111111-2222-4333-8444-555555555555';
const study='66666666-2222-4333-8444-555555555555', chat='a'.repeat(64);
const good={year:2025,section:'午後の部',number:21};
const Q='land_surveyor:2025:午後の部:21';

async function setup(frame,opts={}) {
  const STORE=new MemoryStore();
  const state={qualificationId:'land_surveyor',learnerId:L,history:{},
    plan:{questionPreference:opts.mode??'any'},descriptiveCurrent:{questionId:Q,shownAt:T-1000}};
  if(frame!=='study-only') await STORE.put('lrnstate/'+L,JSON.stringify(state));
  if(['live','alias','expired'].includes(frame)){
    await STORE.put('ses/'+S,JSON.stringify({savedAt:T-(frame==='expired'?3_600_000:1000),state}));
    await STORE.put('lrnsess/'+L,S);
  }
  if(frame==='study-only'){
    await STORE.put('lrnstudy/'+L,study);
    await STORE.put('study/'+study,JSON.stringify({learnerId:L,qualificationName:'土地家屋調査士'}));
  }
  if(opts.access) await STORE.put('acc/config',JSON.stringify({required:true}));
  if(opts.active) await STORE.put('chatstudy/'+chat,JSON.stringify({active:true,qualificationId:'q041'}));
  let pdf=0,parser=0;
  const env={STORE,API_TOKEN:'test-token',QLP_WIDGET:opts.widget,clock:()=>T,
    PARSER_URL:opts.noParser?undefined:'https://parser.example',
    fetchPdf:async()=>{pdf++;throw new Error('unexpected fetch');},
    parserFetch:async()=>{parser++;throw new Error('unexpected parser');}};
  const id=frame==='live'?S:L;
  const path='/v1/sessions/'+id+'/descriptive';
  const snapshot=new Map(STORE.map), writes=STORE.writes;
  const request = async (method,route,payload,raw=false)=> {
    const r=await handle(new Request('https://engine.example'+route,{method,
      headers:{authorization:'Bearer test-token','content-type':'application/json',...(opts.active?{'x-qlp-host-chat':chat}:{})},
      ...(payload===undefined?{}:{body:raw?payload:JSON.stringify(payload)})}),env);
    return [r.status,await r.json()];
  };
  const unchanged=()=>{
    assert.equal(STORE.writes,writes);
    assert.deepEqual(STORE.map,snapshot);
    assert.equal(pdf,0);assert.equal(parser,0);
  };
  return {request,path,unchanged};
}

for(const frame of ['live','alias','saved-only','expired','study-only']) {
  test('記述式ボタン：拒否時は保存前に止まる '+frame,async()=>{
    const f=await setup(frame);
    for(const [b,status,error] of [
      [{...good,section:'午前の部'},422,'DESCRIPTIVE_QUESTION_UNSUPPORTED'],
      [{...good,year:2026},422,'DESCRIPTIVE_YEAR_UNSUPPORTED'],
      [{...good,number:'21'},422,'DESCRIPTIVE_QUESTION_UNSUPPORTED'],
      [{...good,qualificationId:'q041'},409,'QUALIFICATION_MISMATCH'],
    ]) {
      const [s,r]=await f.request('POST',f.path,b);
      assert.deepEqual([s,r.error],[status,error],JSON.stringify(r));
      f.unchanged();
    }
    const [s,r]=await f.request('POST',f.path,'{',true);
    assert.deepEqual([s,r.error],[400,'BODY_INVALID']);f.unchanged();
  });
}

for(const [label,opts,status,error] of [
  ['利用権なし',{widget:true,access:true},403,'ACCESS_CODE_REQUIRED'],
  ['別資格の学習中',{active:true},409,'STUDY_ACTIVE_OTHER_QUALIFICATION'],
  ['択一モード',{mode:'multiple_choice'},409,'DESCRIPTIVE_MODE_MISMATCH'],
  ['学習開始前',{widget:true},409,'STUDY_NOT_STARTED'],
  ['パーサ設定なし',{noParser:true},503,'DESCRIPTIVE_PARSER_UNAVAILABLE'],
]){
  test('記述式ボタン：'+label+'で拒否した後も枠が変わらない',async()=>{
    for(const frame of ['live','saved-only','expired']){
      const f=await setup(frame,opts);
      const [s,r]=await f.request('POST',f.path,good);
      assert.deepEqual([s,r.error],[status,error],JSON.stringify(r));
      f.unchanged();
    }
  });
}

for(const frame of ['live','alias','saved-only','expired','study-only']){
  test('現在の記述式照合は読取のみ '+frame,async()=>{
    const f=await setup(frame);
    const prefix=f.path+'/status?questionId='+encodeURIComponent(Q);
    const live=['live','alias'].includes(frame);
    for(const [suffix,status] of [['&shownAt='+(T-1000),live?200:404],['&shownAt='+(T-1001),live?409:404],['',live?409:404]]){
      const [s,r]=await f.request('GET',prefix+suffix);
      assert.equal(s,status,JSON.stringify(r));f.unchanged();
      if(s===200) assert.deepEqual([r.sessionId,r.questionId,r.shownAt],[S,Q,T-1000]);
    }
  });
}

test('MCPのボタン実経路でも不一致の組は拒否して状態不変',async()=>{
  const f=await setup('saved-only');
  const [status,r]=await f.request('POST','/mcp',{jsonrpc:'2.0',id:17,method:'tools/call',
    params:{name:'openDescriptiveQuestion',arguments:{sessionId:L,...good,section:'午前の部'}}});
  assert.equal(status,200);
  assert.equal(r.result.isError,true,JSON.stringify(r));
  assert.match(JSON.stringify(r.result),/DESCRIPTIVE_QUESTION_UNSUPPORTED/);
  f.unchanged();
});
