import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
await mkdir('test-results',{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--use-angle=metal','--ignore-gpu-blocklist']});
try{
 const context=await browser.newContext({viewport:{width:1440,height:960}});await context.setOffline(true);const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(process.cwd()+'/dist/DadCAD.html').href);await page.waitForFunction(()=>window.DadCAD?.ready);
 const idle=()=>page.waitForFunction(()=>document.getElementById('busy').hidden);
 await page.click('#workspaceToggleShapes');await page.locator('[data-shape="box"]').click();await idle();await page.click('#rulerToggle');
 const path=()=>page.locator('.ruler-origin-axes').getAttribute('d');
 const checkEdges=async(half=100)=>{
  await page.waitForFunction(()=>document.querySelector('.ruler-origin-axes')?.getAttribute('d')?.length>0);
  const expected=await page.evaluate(half=>{const r=document.querySelector('canvas').getBoundingClientRect(),q=p=>{const s=window.DadCAD.projectPoint(p);return [s.x-r.left,s.y-r.top].map(v=>v.toFixed(2)).join(' ');};return [0,1].map(axis=>{const a=[-half,-half,0],b=[...a];b[axis]=half;return `M ${q(a)} L ${q(b)}`;});},half);
  const d=await path();for(const segment of expected)assert.ok(d.includes(segment),'ruler lies on workplane edge');
 };
 await checkEdges();const original=await path();
 assert.equal(await page.locator('.ruler-origin,#rulerPlace,#rulerReset,#rulerOrigin').count(),0);
 const empty=await page.evaluate(()=>window.DadCAD.projectPoint([-60,-30,0]));await page.mouse.click(empty.x,empty.y);await page.waitForTimeout(80);assert.equal(await path(),original);
 await page.locator('.objectrow > span:nth-child(2)').first().click();await page.keyboard.press('ArrowRight');await idle();assert.equal(await path(),original);
 await page.click('#rulerToggle');assert.equal(await page.locator('.ruler-overlay').isVisible(),false);await page.click('#rulerToggle');assert.equal(await path(),original);
 for(const view of ['top','front','right','iso']){await page.click(`[data-view="${view}"]`);await page.waitForTimeout(80);await checkEdges();}
 await page.selectOption('#bedSize','300');await page.waitForTimeout(80);await checkEdges(150);
 await page.screenshot({path:'test-results/ruler-fixed-edges.png'});
 const saved=await page.evaluate(()=>window.DadCAD.getProject());saved.ruler.origin=[73,-26,19];await page.evaluate(p=>localStorage.setItem('dadcad.recovery.v1',JSON.stringify(p)),saved);
 page.on('dialog',d=>d.accept());await page.reload();await page.waitForFunction(()=>window.DadCAD?.ready);await idle();await page.waitForFunction(()=>window.DadCAD.getProject().nodes.length===1);await checkEdges(150);
 assert.deepEqual(await page.evaluate(()=>window.DadCAD.getProject().ruler.origin),[0,0,0]);assert.deepEqual(errors,[]);
 console.log('PASS fixed two edges, no origin controls, empty clicks, selection, object movement, toggle, four camera views, resized bed, old-origin recovery, no page errors.');
}finally{await browser.close();}
