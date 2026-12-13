import { createRequire } from 'node:module';
import { widgetHtml } from '../src/widget.js';
const require = createRequire(import.meta.url);
const chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright').chromium;
const sid = 'double-start-test';const mode = process.env.DESC_SHOWNAT_MODE || 'request';
const menu0 = { status: 'formatUnavailable', sessionId: sid,
questionPreference: 'descriptive', descriptiveAvailable: true, notice: 'desc menu' };
const widget = widgetHtml().replace('<script>',

'<script>window.openai={toolOutput:' + JSON.stringify(menu0) +
',toolInput:{sessionId:' + JSON.stringify(sid) + '}};</script><script>');
const hostHtml = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0">
<div style="height:700px">chat above</div>

<iframe id="study" src="https://widget.test/w.html"
style="width:100%;height:400px;border:0;display:block"></iframe>
<div style="height:900px">chat below</div>
<script>
const SID = ${JSON.stringify(sid)};
const MODE = ${JSON.stringify(mode)};
const BOOT = ${JSON.stringify(menu0)};
const F = document.getElementById('study');
const rep=(i,r)=>F.contentWindow.postMessage({jsonrpc:'2.0',id:i,result:r},'*');
window.deliver=v=>F.contentWindow.postMessage({jsonrpc:'2.0',
method:'ui/notifications/tool-result',params:{_meta:{qlp:v}}},'*');
const cnt=()=>{const v=parseInt(localStorage.getItem('c')||'0',10)+1;
localStorage.setItem('c',String(v));return v;};
const pay=(n,s)=>{const q={kind:'descriptive',gradingMode:'none'};
q.questionId='desc-2025-'+n;q.year=2025;q.section=n===11?'am':'pm';
q.number=n;q.questionNumber=n;q.shownAt=s;
q.text='QUESTION-'+n+'-BODY';q.pages=[1];
q.layout=[{kind:'text',text:'QUESTION-'+n+'-BODY'}];
q.sourceUrl='https://example.test/q'+n;q.drawingAutoGraded=false;
const v={status:'descriptiveQuestion',sessionId:SID,question:q};
v.questionId=q.questionId;v.questionNumber=n;v.shownAt=s;return v;};
window.addEventListener('message', e => {
if (e.source !== F.contentWindow || !e.data || e.data.jsonrpc !== '2.0') return;
const m = e.data;
if(m.method==='ui/notifications/size-changed'&&m.params&&m.params.height)
F.style.height=Math.ceil(m.params.height)+'px';
else if(m.method==='ui/initialize')
rep(m.id,{protocolVersion:'2026-01-26',hostCapabilities:{}});
else if(m.method==='ui/notifications/initialized')window.deliver(BOOT);
else if(m.method==='tools/call'){
const a=m.params.arguments||{};
if(m.params.name==='openDescriptiveQuestion'){
const n=a.number;const delay=n===21?600:80;let shownAt=null;
if(MODE==='request')shownAt=cnt();
setTimeout(()=>{
if(MODE==='finish')shownAt=cnt();
const p=pay(n,shownAt);
localStorage.setItem('L',JSON.stringify(p));
rep(m.id,{structuredContent:p});
},delay);
}else if(m.params.name==='getStudySnapshot'){
const l=JSON.parse(localStorage.getItem('L')||'null');
rep(m.id,{structuredContent:l||{status:'idle',sessionId:SID}});
}else if(m.params.name==='verifyCurrentDescriptive'){
const l=JSON.parse(localStorage.getItem('L')||'null');
rep(m.id,{structuredContent:{status:'ok',sessionId:SID,current:l}});
}else if(m.params.name==='getDescriptiveActions'){
const l=JSON.parse(localStorage.getItem('L')||'null');
const act=l?{status:'descriptiveActions',sessionId:SID,
questionId:l.questionId,shownAt:l.shownAt,explanation:'EXPLANATION',
actions:[{label:'next',kind:'next'}]}:{status:'ok',sessionId:SID};
rep(m.id,{structuredContent:act});
}else rep(m.id,{structuredContent:{status:'recorded'}});
}
});
</script>
</body></html>`;
const browser=await chromium.launch();
async function np(ctx){
const p=await ctx.newPage();
await p.route('https://host.test/**',
r=>r.fulfill({contentType:'text/html; charset=utf-8',body:hostHtml}));
await p.route('https://widget.test/**',
r=>r.fulfill({contentType:'text/html; charset=utf-8',body:widget}));
await p.goto('https://host.test/');return p;
}
async function st(p){
const u=p.frameLocator('#study');
const b=await u.locator('body').innerText().catch(()=> '');
const f=p.frame({url:'https://widget.test/w.html'});
const mk=f?await f.evaluate(
()=>localStorage.getItem('qlp_current_descriptive_double-start-test')):null;
const ro=await u.locator('#reopenStudy').count();
const rot=ro?await u.locator('#reopenStudy').innerText():'';
const rod=ro?await u.locator('#reopenStudy').isDisabled():false;
const sol=await u.locator('.old-screen').count()>0;
return {q11:b.includes('QUESTION-11-BODY'),q21:b.includes('QUESTION-21-BODY'),
stale:sol,staleText:b.includes('以前の表示'),ro,roText:rot,roDis:rod,marker:mk,body:b.slice(0,300)};
}
const fail=[];
function ck(c,m){if(!c){fail.push(m);console.log('FAIL',m);}else console.log('ok',m);}
async function menu(p){
const u=p.frameLocator('#study');
await u.locator('#openRequestedDescriptive').waitFor({timeout:10000});
await u.locator('#openRequestedDescriptive').click();
await u.locator('button[data-desc="21"]').waitFor({timeout:5000});
}
const c2=await browser.newContext({viewport:{width:390,height:844}});
const p1=await np(c2);await menu(p1);
const u1=p1.frameLocator('#study');
await u1.locator('button[data-desc="21"]').click();
await p1.waitForTimeout(150);
await u1.locator('button[data-desc="11"]').click();
await p1.waitForTimeout(1300);
const s2=await st(p1);console.log('CASE2',JSON.stringify(s2));
if(mode==='request'){ck(!s2.stale,'case2 request: frame not stale');
ck(s2.q11||s2.q21,'case2 request: a question is shown');}
else{ck(!s2.stale,'case2 finish: frame not stale');
ck(s2.q21,'case2 finish: Q21 shown');}
if(s2.stale&&s2.ro){
await u1.locator('#reopenStudy').click();
await p1.waitForTimeout(300);console.log('CASE2-R300',JSON.stringify(await st(p1)));
await p1.waitForTimeout(1200);const r2=await st(p1);
console.log('CASE2-R1500',JSON.stringify(r2));
ck(!r2.stale&&(r2.q11||r2.q21),'case2 restore: completes to a working screen');
}
const c1=await browser.newContext({viewport:{width:390,height:844}});
const pA=await np(c1);await menu(pA);
await pA.frameLocator('#study').locator('button[data-desc="21"]').click();
await pA.waitForTimeout(1000);
const sA=await st(pA);console.log('CASE1-CURRENT-Q21',JSON.stringify(sA));
ck(sA.q21&&!sA.stale,'case1: current frame shows Q21');
const pB=await np(c1);
await pB.waitForTimeout(1500);
const sB=await st(pB);console.log('CASE1-OLD',JSON.stringify(sB));
ck(sB.stale,'case1: second frame for same session locks (by design)');
ck(sB.ro>0,'case1: locked frame offers reopen');
if(sB.stale&&sB.ro){
await pB.frameLocator('#study').locator('#reopenStudy').click();
await pB.waitForTimeout(300);console.log('CASE1-R300',JSON.stringify(await st(pB)));
await pB.waitForTimeout(1200);const rB=await st(pB);
console.log('CASE1-R1500',JSON.stringify(rB));
ck(!rB.stale&&(rB.q11||rB.q21),'case1 restore: completes to a working screen');
}
await browser.close();
if(fail.length){console.log('FAILURES',fail.length,fail);process.exitCode=1;}
else console.log('ALL OK');
