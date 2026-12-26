import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import { appKey, handle } from '../src/app.js';
import { SRC, T0, assetsB64, fakeParser, fakeWeb, pdf } from './helpers.js';

const TOKEN = 'resume-flow-token';
const SOURCE = { adapter: SRC.adapter, year: SRC.year, section: SRC.section, questionUrl: SRC.questionUrl, answerUrl: SRC.answerUrl };

function makeEnv() {
  const web = fakeWeb({ [SRC.questionUrl]: pdf('q-v1'), [SRC.answerUrl]: pdf('a-v1') });
  const parse = fakeParser(web);
  const env = { STORE: new MemoryStore(), API_TOKEN: TOKEN, fetchPdf: web.fetchPdf, now: T0, PARSER_URL: 'https://parser.example' };
  env.clock = () => (env.now += 1000);
  env.parserFetch = async (url, init) => {
    const b = JSON.parse(init.body);
    const bytes = (x) => Uint8Array.from(atob(x.base64), (c) => c.charCodeAt(0));
    const r = await parse({ question: { bytes: bytes(b.question) }, answer: { bytes: bytes(b.answer) } });
    return new Response(JSON.stringify({ result: r.result, assets: assetsB64(r.assets) }));
  };
  return env;
}
async function call(env, method, path, body, chat = 'chat-A') {
  const res = await handle(new Request(`https://engine.example${path}`, {
    method, headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}`, 'x-qlp-host-chat': chat },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, body: type.startsWith('application/json') ? await res.json() : null };
}

const J=(x)=>JSON.stringify(x);
async function mut(env,id,f){const r=await env.STORE.get('ses/'+id,'json');f(r.state);await env.STORE.put('ses/'+id,J(r));await env.STORE.put('lrnstate/'+r.state.learnerId,J(r.state));}
const desc=(env)=>({questionId:'d:2016:pm:21',qualificationId:SRC.qualificationId,year:2016,section:'pm',number:21,shownAt:env.clock(),revealedAt:null,text:'記述式の本文',pages:[],layout:[],sourceUrl:'https://example.test/q.pdf'});
// 実際の操作（出題・採点・解説登録・引継ぎ）を通した再開。記録を手で作らず、最後に見た画面が出るかを見る。
async function run(steps){
  const env=makeEnv();
  const s=(await call(env,'POST','/v1/sessions',{qualificationId:SRC.qualificationId,sources:[SOURCE]})).body;
  await call(env,'POST','/v1/study/start',{qualificationName:SRC.qualificationId,learnerId:s.learnerId});
  let q;
  for(const st of steps){
    if(st==='desc') { const d=desc(env); await mut(env,s.sessionId,x=>{x.descriptiveCurrent=d;}); }
    if(st==='back'){ const b=(await call(env,'POST',`/v1/sessions/${s.sessionId}/next`,{question:'択一式に戻る'})).body; q=b.question; assert.ok(q?.questionId,J(b).slice(0,200)); }
    if(st==='direct'){ q=(await call(env,'POST',`/v1/sessions/${s.sessionId}/next`,{question:`${SRC.year}年 問1`})).body.question; assert.ok(q?.questionId); }
    if(st==='next'){ q=(await call(env,'POST',`/v1/sessions/${s.sessionId}/next`)).body.question; assert.ok(q?.questionId,'next'); }
    if(st==='answer'){ const g=(await call(env,'POST',`/v1/sessions/${s.sessionId}/answer`,{questionId:q.questionId,value:1})).body; assert.ok(g.grade,J(g).slice(0,200)); }
    if(st==='explain'){ await env.STORE.put('eref/E-AAAAAAAAAAAAAAAA',J({sessionId:s.sessionId,questionId:q.questionId}));
      const r=await call(env,'POST','/v1/explanation-ref/E-AAAAAAAAAAAAAAAA/publish',{body:'解説の本文です。'.repeat(40)}); assert.equal(r.status,200,J(r.body).slice(0,300)); }
  }
  // 画面が最後の問を描いた通知
  const ref=(await env.STORE.get('ses/'+s.sessionId,'json')).state.current?.shownRef;
  if(ref && ['next','back','direct'].includes(steps.at(-1))) await handle(new Request(`https://engine.example/app/${appKey(TOKEN)}`,{method:'POST',headers:{'content-type':'application/json'},
    body:J({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'nextQuestion',arguments:{sessionId:s.sessionId,question:'shown:'+ref}}})}),env);
  const st0=(await env.STORE.get('ses/'+s.sessionId,'json')).state;
  const handoff=(await call(env,'GET',`/v1/sessions/${s.sessionId}/handoff`)).body.handoff;
  const imp=(await call(env,'POST','/v1/handoff/import',{handoff},'chat-B')).body;
  await call(env,'POST','/v1/study/start',{qualificationName:SRC.qualificationId,learnerId:imp.learnerId},'chat-B');
  const st1=(await env.STORE.get('ses/'+imp.sessionId,'json')).state;
  const v=(await call(env,'GET',`/v1/sessions/${imp.sessionId}/restore?resumeLast=1`,undefined,'chat-B')).body;
  return {status:v.status, body: !!v.menu?.body, descBefore:!!st0.descriptiveCurrent, descAfter:!!st1.descriptiveCurrent, pubKeys:Object.keys(st1.publishedExplanation??{}), curKeys:Object.keys(st1.current??{}).filter(k=>/At$/.test(k))};
}
const cases=[
 ['問題を表示して終了',['next'],'question'],
 ['採点して終了',['next','answer'],'restoredGrade'],
 ['AI解説まで見て終了',['next','answer','explain'],'menu'],
 ['記述式→択一の問題を表示して終了',['desc','back'],'question'],
 ['記述式→択一を採点して終了',['desc','back','answer'],'restoredGrade'],
 ['記述式→採点→AI解説で終了',['desc','back','answer','explain'],'menu'],
 ['記述式を残して択一を直接開いて終了',['desc','direct'],'question'],
 ['記述式を残して択一を直接開き採点して終了',['desc','direct','answer'],'restoredGrade'],
 ['記述式を残して択一の解説まで見て終了',['desc','direct','answer','explain'],'menu'],
 ['択一を採点→記述式で終了',['next','answer','desc'],'descriptiveQuestion'],
];
for (const [n, s, want] of cases) test(n, async()=>{ const r=await run(s); assert.equal(r.status,want); });
