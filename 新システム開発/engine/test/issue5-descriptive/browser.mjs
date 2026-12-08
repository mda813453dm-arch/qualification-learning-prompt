import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {fixture,uri,oldUri,S,L} from './offline.mjs';
import {CATALOG} from '../../src/catalog.js';
const require=createRequire(import.meta.url);
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const cases=[
 ['morning21','2025年度 午前の部 記述式 問21',/午前.*午後.*確認/],
 ['afternoon11','2025年度 午後の部 記述式 第11問',/午前.*午後.*確認/],
 ['both-sections','2025年度 午前か午後の部 記述式 問21',/午前.*午後.*確認/],
 ['two','2025年度 午後の部 記述式 問21か問22',/問題番号を一つだけ/],
 ['two-short','2025年度 午後の部 記述式 問21・22',/問題番号を一つだけ/],
 ['partial','2025年度 午後の部 記述式 問210',/記述式は午前/],
 ['unsupported','2026年度 午後の部 記述式 問21',/未対応です/],
 ['unreadable','26年度 午後の部 記述式 問21',/年度が読み取れません/],
 /* ['morning','2025年度 午前の部 記述式 第11問',{year:2025,number:11,section:'午前の部'}],
 ['afternoon','2025年度 午後の部 記述式 問21（第21問・小問3）',{year:2025,number:21,section:'午後の部'}],
 ['fullwidth','２０２５年度 午後の部 記述式 第２２問',{year:2025,number:22,section:'午後の部'}],
 ['menu',null,{year:2023,number:22,section:'午後の部'}], */
 ['explicit','２０２５年度 午後の部 記述式 第２１問',{year:2025,number:21,section:'午後の部'}],
];
const coverage=process.env.ISSUE5_PDF_COVERAGE || 'all';
assert.ok(['all','no-pdf','pinned-pdf'].includes(coverage),'Unknown PDF coverage mode');
assert.ok([undefined,'Chromium','WebKit'].includes(process.env.ENGINE),'Unknown browser');
const usesPdf=key=>key==='morning21'||key==='explicit';
const selected=cases.filter(([key])=>coverage==='all'||usesPdf(key)===(coverage==='pinned-pdf'));
assert.equal(selected.length,{all:9,'no-pdf':7,'pinned-pdf':2}[coverage]);
const overview={name:'土地家屋調査士',qualificationId:'land_surveyor',title:'土地家屋調査士',fields:Object.values(CATALOG.land_surveyor.fields)};
let fails=0,passes=0;
for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]]){
 if(process.env.ENGINE && process.env.ENGINE!==name) continue;
 const executablePath=name==='WebKit'?process.env.WEBKIT_EXECUTABLE:process.env.CHROMIUM_EXECUTABLE;
 const browser=await engine.launch({headless:true,...(executablePath?{executablePath}:{})});
 try{
 for(const mode of ['first','resume']) for(const [key,topic,expect] of selected){
  const context=await browser.newContext({viewport:{width:375,height:670},isMobile:true,hasTouch:true});
  const page=await context.newPage();page.setDefaultTimeout(3500);
  const errors=[], unexpected=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',route=>{unexpected.push(route.request().url());return route.abort()});
  const env=await fixture(mode,{allowPdf:usesPdf(key)}), before=new Map(env.STORE.map), writes=env.STORE.writes;
  const html=(await env.rpc('resources/read',{uri})).result.contents[0].text;
  const result=mode==='first'?{status:'needPlan',planReady:true,learnerId:L,sessionId:S,overview,plan:{fields:overview.fields}}:{status:'resumeReady',learnerId:L,sessionId:S,qualificationName:overview.name,answeredCount:3,fields:overview.fields,startMode:'descriptive'};
  const rpcErrors=[];
  try {
   await page.exposeFunction('offlineCall', async (name,args)=>{
     try{const r=await env.call(name,args); if(r.isError)rpcErrors.push([name,r.content]); return r;}
     catch(e){rpcErrors.push([name,String(e)]);throw e;}
   });
   await page.setContent('<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">');
   await page.evaluate(({html,result})=>{
    window.calls=[]; const f=document.createElement('iframe');f.id='widget';f.style.cssText='width:100%;height:600px;border:0';
    addEventListener('message',event=>{
     const m=event.data;if(event.source!==f.contentWindow||!m?.method)return;
     const send=(x)=>f.contentWindow.postMessage({jsonrpc:'2.0',...x},'*');
     const reply=(r)=>send({id:m.id,result:r});
     if(m.method==='ui/initialize'){reply({protocolVersion:'2026-01-26',hostCapabilities:{}});return;}
     if(m.method==='ui/notifications/initialized'){
      send({method:'ui/notifications/tool-result',params:{_meta:{qlp:result},structuredContent:{status:result.status}}});return;
     }
     if(m.method!=='tools/call') return;
     const {name,arguments:a}=m.params;window.calls.push([name,a]);
     if(['reportUiEvent','restoreView'].includes(name)){reply({structuredContent:{status:'recorded'}});return;}
     window.offlineCall(name,a).then(reply,err=>send({id:m.id,error:{code:-32000,message:String(err)}}));
    });
    f.srcdoc=html;document.body.append(f);
   },{html,result});
   const ui=page.frameLocator('#widget');
   if(mode==='first'){
    await ui.getByRole('button',{name:/学習計画を見直す/}).click();
    await ui.getByRole('button',{name:'4 その他'}).click();
    await ui.locator('#otherText').fill('記述式から始める');
    await ui.getByRole('button',{name:/希望を確定して開始確認へ/}).click();
    if(topic===null)await ui.getByRole('button',{name:/この希望で学習を開始し記述式の年度・問題を選ぶ/}).click();
    else{await ui.getByRole('button',{name:/学習計画に戻る/}).click();await ui.getByRole('button',{name:/特定の分野・間違えた問題から始める/}).click();}
   }else{
    await ui.getByRole('button',{name:'学習を再開する'}).click();
    if(topic===null){await ui.locator('#studyScopeChoices').selectOption('0');await ui.getByRole('button',{name:'選択した内容で学習する'}).click();}
   }
   if(topic!==null){await ui.locator('#studyScopeFreeField').fill(topic);await ui.locator('#studyScopeFreeStart').click();}
   if(expect instanceof RegExp){
    await ui.getByText(expect).first().waitFor({timeout:800});
    assert.equal(await ui.locator('#studyScopeFreeField').inputValue({timeout:800}),topic);
    const calls=(await page.evaluate(()=>window.calls)).map(x=>x[0]).filter(x=>!['reportUiEvent','restoreView'].includes(x));
    assert.deepEqual(calls,[]);assert.deepEqual(env.STORE.map,before);assert.equal(env.STORE.writes,writes);assert.deepEqual(env.stats(),[0,0]);
    if(key==='morning21'){
      await ui.locator('#studyScopeFreeField').fill('2025年度 午後の部 記述式 問21');
      await ui.locator('#studyScopeFreeStart').click();
      await ui.getByRole('heading',{name:'土地家屋調査士｜記述式問題'}).waitFor();
      assert.equal(await ui.locator('#descriptiveYear').inputValue(),'2025');
      await ui.locator('button[data-desc="21"]').click();
      await page.waitForFunction(()=>window.calls.some(x=>x[0]==='openDescriptiveQuestion'));
      const actions=(await page.evaluate(()=>window.calls)).filter(x=>['nextQuestion','openDescriptiveQuestion','startStudy','saveStudyPlan'].includes(x[0]));
      assert.deepEqual(actions.map(x=>x[0]),mode==='first'?['saveStudyPlan','startStudy','openDescriptiveQuestion']:['startStudy','openDescriptiveQuestion']);
      assert.deepEqual(actions.at(-1)[1],{sessionId:S,year:2025,section:'午後の部',number:21});
    }
   }else{
    await ui.getByRole('heading',{name:'土地家屋調査士｜記述式問題'}).waitFor();
    if(topic===null)await ui.locator('#descriptiveYear').selectOption(String(expect.year));
    assert.equal(await ui.locator('#descriptiveYear').inputValue(),String(expect.year));
    assert.equal(await page.evaluate(()=>window.calls.filter(x=>x[0]==='openDescriptiveQuestion').length),0);
    await ui.locator('button[data-desc="'+expect.number+'"]').click();
    await page.waitForFunction(()=>window.calls.some(x=>x[0]==='openDescriptiveQuestion'));
    const calls=(await page.evaluate(()=>window.calls)).filter(x=>['nextQuestion','openDescriptiveQuestion','startStudy','saveStudyPlan'].includes(x[0]));
    assert.deepEqual(calls.map(x=>x[0]),mode==='first'?['saveStudyPlan','startStudy','openDescriptiveQuestion']:['startStudy','openDescriptiveQuestion']);
    const {year,section,number}=calls.at(-1)[1];assert.deepEqual({year,section,number},expect);
   }
   if(usesPdf(key)){
    await ui.getByText('第21問 テスト用の組版',{exact:false}).first().waitFor();
    assert.deepEqual(env.stats(),[1,1]);
    const saved=await env.STORE.get('lrnstate/'+L,'json');
    assert.equal(saved.descriptiveCurrent.questionId,'land_surveyor:2025:午後の部:21');
    assert.deepEqual(saved.history,env.history);
   }
   assert.deepEqual(rpcErrors,[]);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
   passes++;console.log('PASS',name,mode,key);
  }catch(e){
   fails++;
   console.log('FAIL',name,mode,key,JSON.stringify(await page.evaluate(()=>window.calls)),String(e.message).split('\n')[0]);
  }finally{await context.close();}
 }
 }finally{await browser.close();}
}
const expected=selected.length*2*(process.env.ENGINE?1:2);
console.log({coverage,passes,fails,expected});
if(fails||passes!==expected)process.exitCode=1;
