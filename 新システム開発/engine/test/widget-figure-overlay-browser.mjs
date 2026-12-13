import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import { present } from '../src/engine.js';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
import { widgetHtml } from '../src/widget-current.js';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="1200"><rect x="0" y="0" width="400" height="400" fill="#c00"/><text x="200" y="200" font-size="48" fill="#fff" text-anchor="middle">TOP</text><rect x="0" y="400" width="400" height="400" fill="#0a0"/><text x="200" y="600" font-size="48" fill="#fff" text-anchor="middle">MIDDLE</text><rect x="0" y="800" width="400" height="400" fill="#00c"/><text x="200" y="1000" font-size="48" fill="#fff" text-anchor="middle">BOTTOM</text></svg>`;
const server = http.createServer((q,r)=>{ r.writeHead(200,{'content-type':'image/svg+xml'}); r.end(svg); });
await new Promise((z)=>server.listen(0,'127.0.0.1',z));
const figUrl = 'http://127.0.0.1:' + server.address().port + '/fig.svg';
const PACKETS = JSON.parse(fs.readFileSync(new URL('./fixtures/figure-separation-packets.json', import.meta.url)));
const packet = PACKETS.find((p) => p.questionPdfSha256.startsWith('561692b95a4f') && p.questionNumber === 6);
const shown = present({ packet, keyParts: { owner: '_shared', parserVersion: '0.8.2' } }, 'new', 'https://qlp.test/v1/figure');
const question = { ...shown, fieldName: 'afternoon descriptive', figureUrls: [figUrl], figures: [{ url: figUrl, width: 400, height: 1200, sha256: '', role: 'figure' }] };
const initial = { status: 'question', sessionId: 'fig-test-session', learnerId: 'fig-learner-1', at: 1000, question };
async function measure(page, frame) {
  const outer = await page.evaluate(() => {
    const f = document.getElementById('fig');
    const b = f.getBoundingClientRect();
    return { innerH: window.innerHeight, scrollY: Math.round(window.scrollY), frameTop: Math.round(b.top), frameH: Math.round(b.height) };
  });
  const inner = await frame.evaluate(() => {
    const ov = document.querySelector('.fig-overlay');
    const img = ov ? ov.querySelector('img') : null;
    const sc = ov ? ov.querySelector('.fig-scroll') : null;
    const r = (el) => el ? (() => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), height: Math.round(b.height) }; })() : null;
    return { scrollY: Math.round(window.scrollY), overlay: r(ov), img: r(img), scroll: r(sc), scrollTop: sc ? sc.scrollTop : null };
  });
  const ovTopOuter = inner.overlay ? outer.frameTop + inner.overlay.top : null;
  const imgTopOuter = inner.img ? outer.frameTop + inner.img.top : null;
  return { ...outer, ...inner, ovTopOuter, imgTopOuter, ovVisible: ovTopOuter !== null && ovTopOuter < outer.innerH && (ovTopOuter + (inner.overlay ? inner.overlay.height : 0)) > 0 };
}
async function run(kind, host) {
  const browser = await kind.launch();
  const page = await browser.newPage({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
  await page.setContent('<div id="host"></div>');
  await page.evaluate(([html, host, initial]) => {
    window.widgetHtml = html;
    addEventListener('message', (ev) => { const m = ev.data || {}; if (m.id !== undefined) ev.source.postMessage({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? initial : {} }, '*'); });
    if (host === 'outer') { const sp = document.createElement('div'); sp.style.height = '1400px'; document.getElementById('host').appendChild(sp); }
    const f = document.createElement('iframe');
    f.id = 'fig'; f.style.width = '100%'; f.style.border = '0'; f.style.display = 'block';
    f.style.height = host === 'outer' ? '1400px' : '660px';
    document.getElementById('host').appendChild(f);
    const boot = { toolInput: { sessionId: initial.sessionId }, toolOutput: initial, displayMode: 'inline' };
    f.srcdoc = window.widgetHtml.replace('<script>', '<script>window.openai=' + JSON.stringify(boot) + ';</script><script>');
  }, [widgetHtml(), host, initial]);
  const frame = page.frameLocator('#fig');
  await page.waitForTimeout(1200);
  const _dbg = await frame.locator('body').innerText();
  console.log('DIAG', host, await frame.locator('.fig-open').count(), _dbg.slice(0, 400));
  const _det = frame.locator('details.qlp-source summary').first();
  if (await _det.count()) { try { await _det.click(); await page.waitForTimeout(400); } catch (e) {} }
  const btn = frame.locator('.fig-open').first();
  await btn.waitFor({ timeout: 10000 });
  await btn.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await btn.click();
  await page.waitForTimeout(800);
  const m = await measure(page, frame);
  console.log(kind, host, JSON.stringify(m));
  await browser.close();
  return m;
}
for (const host of ['fixed', 'outer']) {
  const m = await run(chromium, host);
  console.log('RESULT', 'chromium', host, 'ovVisible=', m.ovVisible, 'ovTopOuter=', m.ovTopOuter, 'imgTopOuter=', m.imgTopOuter);
}
server.close();
