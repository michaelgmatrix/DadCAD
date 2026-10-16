import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
await mkdir('test-results',{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--use-angle=metal','--ignore-gpu-blocklist']});
try{
 const context=await browser.newContext({viewport:{width:1440,height:960}});await context.setOffline(true);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(process.env.RULER_APP||process.cwd()+'/dist/DadCAD.html').href);await page.waitForFunction(()=>window.DadCAD?.ready);
 const idle=()=>page.waitForFunction(()=>document.getElementById('busy').hidden);
 await page.click('#workspaceToggleShapes');await page.locator('[data-shape="cylinder"]').click();await idle();await page.locator('[data-shape="wedge"]').click();await idle();
 await page.click('#rulerToggle');await page.click('#rulerModeGap');await page.selectOption('#rulerTarget',{index:1});
 await page.locator('.objectrow > span:nth-child(2)').first().click();await page.keyboard.press('ControlOrMeta+a');await page.click('#group');await idle();
 await page.waitForFunction(()=>window.DadCAD.getProject().nodes.length===1&&window.DadCAD.getProject().nodes[0].type==='group');
 const saved=await page.evaluate(()=>window.DadCAD.getProject());assert.equal(saved.ruler.mode,'Gap');assert.equal(saved.ruler.enabled,true);
 await page.evaluate(p=>localStorage.setItem('dadcad.recovery.v1',JSON.stringify(p)),saved);
 page.on('dialog',d=>d.accept());await page.reload();await page.waitForFunction(()=>window.DadCAD?.ready);await idle();await page.waitForFunction(()=>window.DadCAD.getProject().nodes.length===1);
 await page.locator('.objectrow > span:nth-child(2)').first().click();await page.waitForTimeout(150);
 assert.equal(await page.evaluate(()=>window.DadCAD.getProject().nodes[0].hidden===true),false,'model remains visible');
 console.log('Recovered state',await page.evaluate(()=>window.DadCAD.getProject().ruler));
 console.log('Visible size labels:',await page.locator('.ruler-inline.size:visible').count());
 await page.screenshot({path:'test-results/ruler-recovered.png'});
 assert.equal(await page.locator('.ruler-inline.size:visible').count(),3,'Recovered grouped model must show dimensions even if the saved gap reference no longer exists');
 assert.equal(await page.locator('.ruler-arrows.size').evaluateAll(paths=>paths.filter(p=>p.getAttribute('d')?.includes(' Z')).length),3);
 await page.click('#rulerToggle');assert.equal(await page.locator('.ruler-inline:visible').count(),0);
 await page.click('#rulerToggle');assert.equal(await page.locator('.ruler-inline.size:visible').count(),3);
 assert.deepEqual(errors,[]);console.log('PASS recovered grouped model, missing gap target, arrows and editable dimensions, ruler off/on, no browser errors');
}finally{await browser.close();}
