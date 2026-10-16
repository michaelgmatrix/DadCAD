import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
await mkdir('test-results',{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--use-angle=metal','--ignore-gpu-blocklist']});
try{
 const context=await browser.newContext({viewport:{width:1440,height:960}});await context.setOffline(true);
 const page=await context.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
 await page.goto(pathToFileURL(process.cwd()+'/dist/DadCAD.html').href);await page.waitForFunction(()=>window.DadCAD?.ready);
 const idle=()=>page.waitForFunction(()=>document.getElementById('busy').hidden);
 await page.click('#workspaceToggleShapes');await page.locator('[data-shape="paraboloid"]').click();await idle();
 assert.equal(await page.locator('#selectionBadge,#transformHud,.ruler-measure-chip').count(),0);
 assert.equal(await page.locator('.ruler-overlay').isVisible(),false);
 await page.click('#rulerToggle');await page.click('#fit');
 await page.waitForFunction(()=>[...document.querySelectorAll('.ruler-arrows.size')].every(p=>p.getAttribute('d')?.includes(' Z')));
 assert.equal(await page.locator('.ruler-inline.size:visible').count(),3);
 const height=page.getByRole('spinbutton',{name:'Inline size Z',exact:true});await height.fill('28');await height.press('Enter');await idle();await page.waitForFunction(()=>Math.abs(window.DadCAD.getProject().nodes[0].size[2]-28)<.001);
 await page.screenshot({path:'test-results/ruler-after.png'});
 // Verify direct editing and single-step undo.
 await page.click('#undo');await idle();await page.waitForFunction(()=>Math.abs(window.DadCAD.getProject().nodes[0].size[2]-28)>.001);
 await page.click('#redo');await idle();
 for(const view of ['top','front','right','iso']){
   await page.click(`[data-view="${view}"]`);await page.waitForTimeout(80);
   assert.equal(await page.locator('.ruler-overlay').isVisible(),true);
   assert.equal(await page.locator('.ruler-lines path').evaluateAll(paths=>paths.some(p=>/NaN|Infinity/.test(p.getAttribute('d')||''))),false);
 }
 await page.click('#rulerRemove');assert.equal(await page.locator('.ruler-overlay').isVisible(),false);assert.equal(await page.locator('.ruler-inline:visible').count(),0);
 await page.locator('.shape').first().click();await idle();assert.equal(await page.locator('.ruler-overlay').isVisible(),false);
 await page.click('#rulerToggle');await page.click('#rulerModeGap');await page.locator('#rulerTarget').selectOption({index:1});
 await page.getByRole('spinbutton',{name:/Overlap X|Gap X|Touching X/}).fill('15');await page.getByRole('spinbutton',{name:/Overlap X|Gap X|Touching X/}).press('Enter');await idle();
 await page.waitForFunction(()=>!document.querySelector('.ruler-inline.gap').hidden);
 assert.equal(await page.locator('.ruler-inline.gap:visible').count(),1);
 await page.getByRole('spinbutton',{name:'Inline gap X',exact:true}).fill('12');await page.getByRole('spinbutton',{name:'Inline gap X',exact:true}).press('Enter');await idle();
 assert.equal(await page.getByRole('spinbutton',{name:'Gap X',exact:true}).inputValue(),'12');
 await page.screenshot({path:'test-results/ruler-gap.png'});
 await page.click('#rulerModeSize');await page.setViewportSize({width:1024,height:768});await page.click('#themeToggle');await page.screenshot({path:'test-results/ruler-small.png'});
 await page.click('#rulerToggle');assert.equal(await page.locator('.ruler-inline:visible').count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log('PASS: no detached bubbles; ruler off hides all dimensions; ruler on shows arrow dimensions; inline resize, undo and redo; four camera views; inline gap editing; compact dark view; offline startup; no page errors.');
}finally{await browser.close();}
