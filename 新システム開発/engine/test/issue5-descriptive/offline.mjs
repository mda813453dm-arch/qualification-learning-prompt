import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {handle} from '../../src/app.js';
import {pathToFileURL} from 'node:url';
import {MemoryStore,sha256Hex} from '../../src/store.js';
export const S='11111111-2222-4333-8444-555555555555', L='testlearn2', T=1792826400000;
export const uri='ui://qlp/question-v9212.html',oldUri='ui://qlp/question-v211.html';
const sha='928c94f3d183788302bf7f9b7e70fb4d3ef40762761fa5e3d3f261a913920a6c';
let officialPdfPromise;
async function loadOfficialPdf(){
 officialPdfPromise ??= (async()=>{
  const bytes=await readFile(process.env.ISSUE5_OFFICIAL_FIXTURE || new URL('./fixtures/001450011.pdf',import.meta.url));
  assert.equal(await sha256Hex(bytes),sha,'Official PDF digest mismatch');
  return bytes;
 })();
 return officialPdfPromise;
}
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQZ0AAAAASUVORK5CYII=';
export async function fixture(mode='first',{allowPdf=true}={}){
 const realPdf=allowPdf?await loadOfficialPdf():null;
 const STORE=new MemoryStore();
 const history=mode==='resume'?{'old-question':{correct:true}}:{};
 const st={learnerId:L,qualificationId:'land_surveyor',history,plan:{startMode:mode==='resume'?'descriptive':'standard'}, ...(mode==='resume'?{resumePending:true}:{})};
 await STORE.put('ses/'+S,JSON.stringify({savedAt:T-1000,state:st}));await STORE.put('lrnstate/'+L,JSON.stringify(st));await STORE.put('lrnsess/'+L,S);
 let fetches=0,parses=0;
 const env={STORE,API_TOKEN:'test-token',clock:()=>T,PARSER_URL:'https://parser.example',
  fetchPdf:async url=>{assert.equal(String(url),'https://www.moj.go.jp/content/001450011.pdf');fetches++;assert.ok(allowPdf,'Unexpected PDF fetch in no-PDF coverage');return realPdf;},
  parserFetch:async (u,o)=>{assert.equal(String(u),'https://parser.example/v1/descriptive');parses++;assert.ok(allowPdf,'Unexpected parser call in no-PDF coverage');const x=JSON.parse(o.body);
  assert.deepEqual([x.year,x.section,x.number,x.pdf.sha256],[2025,'午後の部',21,sha]);
  assert.equal(await sha256Hex(Buffer.from(x.pdf.base64,'base64')),sha);
  return Response.json({kind:'descriptive',status:'ready',year:x.year,section:x.section,number:x.number,
    questionSha256:sha,gradingMode:'none',pageNumbers:[24],pages:{'p24.png':png},diagrams:{},text:'第21問 テスト用の組版',
    layout:[{kind:'text',text:'第21問 テスト用の組版'},{kind:'text',text:'テスト条件'}]});}
 };
 let seq=0;
 const rpc=async(method,params,fn=handle,path='/app')=>{
   const res=await fn(new Request('https://engine.example'+path,{method:'POST',headers:{authorization:'Bearer test-token','content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++seq,method,params})}),env);
   assert.equal(res.status,200);return await res.json();
 };
 const call=async(name,args)=>{const r=await rpc('tools/call',{name,arguments:args});assert.ok(r.result,JSON.stringify(r));return r.result};
 return {STORE,history,rpc,call,stats:()=>[fetches,parses]};
}
const digest=x=>createHash('sha256').update(x).digest('hex');
export async function compatibility(){
 const {handle:baseline}=await import(pathToFileURL(process.env.ISSUE5_BASELINE_APP).href);
 const {rpc,call,STORE,stats}=await fixture();
 const pre=new Map(STORE.map),w=STORE.writes;
 const br=(await rpc('resources/list',{},baseline)).result.resources,cr=(await rpc('resources/list',{})).result.resources;
 assert.equal(cr[0].uri,uri);assert.equal(new Set(cr.map(z=>z.uri)).size,cr.length);
 assert.deepEqual(cr.slice(1).map(z=>z.uri).sort(),br.map(z=>z.uri).sort());
 const x=await rpc('resources/read',{uri},baseline);assert.equal(x.error?.code,-32602);
 const nonApp=await rpc('resources/read',{uri},handle,'/mcp');assert.equal(nonApp.error?.code,-32601);
 const c=(await rpc('resources/read',{uri})).result.contents[0];assert.match(c.text,/2026-12-06\.9213/); const cur=(await rpc('resources/read',{uri:'ui://qlp/question-v9213.html'})).result.contents[0]; assert.equal(c.text,cur.text);
 assert.match(c.text,/function descriptiveTopicTarget/);
 for(const {uri:u} of br){
   const a=(await rpc('resources/read',{uri:u},baseline)).result.contents[0];
   const b=(await rpc('resources/read',{uri:u})).result.contents[0];
   assert.equal(digest(a.text),digest(b.text),u);assert.deepEqual(a._meta,b._meta,u);
 }
 const listed=(await rpc('tools/list',{})).result.tools;
 for(const n of ['startSession','importHandoff'])assert.equal(listed.find(t=>t.name===n)._meta.ui.resourceUri,uri);
 assert.equal(listed.find(t=>t.name==='openDescriptiveQuestion')._meta.ui.resourceUri,undefined);
 const bad=await call('openDescriptiveQuestion',{sessionId:S,year:2025,section:'午前の部',number:21});
 assert.ok(bad.isError);assert.deepEqual(stats(),[0,0]);assert.deepEqual(STORE.map,pre);assert.equal(STORE.writes,w);
 console.log('COMPAT exact previous resource HTML + metadata',br.length,'candidate',digest(c.text));
 return c.text;
}
