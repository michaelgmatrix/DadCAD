import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
await mkdir('test-results',{recursive:true});
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--use-angle=metal','--ignore-gpu-blocklist']});
try{
 const context=await browser.newContext({viewport:{width:1440,height:960}});await context.setOffline(true);const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(process.cwd()+'/dist/DadCAD.html').href);await page.waitForFunction(()=>window.DadCAD?.ready);
 const idle=()=>page.waitForFunction(()=>document.getElementById('busy').hidden);
 assert.equal(await page.locator('body').evaluate(e=>e.classList.contains('workspace-layout')),true);
 assert.equal(await page.locator('#palette').isVisible(),false);
 const collapsed=await page.locator('#canvasHost').boundingBox();
 await page.click('#workspaceToggleShapes');assert.equal(await page.locator('#palette').isVisible(),true);const expanded=await page.locator('#canvasHost').boundingBox();assert.equal(collapsed.height-expanded.height,100);
 await page.locator('.shape').first().click();await idle();await page.waitForFunction(()=>window.DadCAD.getProject().nodes.length===1);
 await page.locator('.shape').nth(1).click();await idle();await page.waitForFunction(()=>window.DadCAD.getProject().nodes.length===2);
 await page.click('[aria-label="Collapse Shapes"]');await page.click('#workspaceFocus');
 for(const selector of ['#palette','.leftpanel','.rightpanel','.toolbar'])assert.equal(await page.locator(selector).isVisible(),false,selector);
 await page.screenshot({path:'test-results/dadcad-focus.png'});
 await page.click('#workspaceFocus');assert.equal(await page.locator('.rightpanel').isVisible(),true);
 await page.click('#workspaceToggleObjects');assert.equal(await page.locator('.leftpanel').isVisible(),false);await page.click('#workspaceToggleObjects');await page.locator('.objectrow').first().click();
 await page.click('#workspaceToggleInspector');assert.equal(await page.locator('.rightpanel').isVisible(),false);
 await page.click('#rulerToggle');assert.equal(await page.locator('.rightpanel').isVisible(),true);
 await page.getByRole('spinbutton',{name:'Width X',exact:true}).fill('35');await page.getByRole('spinbutton',{name:'Width X',exact:true}).press('Enter');await idle();await page.waitForFunction(()=>Math.abs(window.DadCAD.getProject().nodes[0].size[0]-35)<.001);
 await page.click('#rulerRemove');await page.click('#undo');await idle();await page.waitForFunction(()=>Math.abs(window.DadCAD.getProject().nodes[0].size[0]-35)>.001);
 const model=await page.evaluate(()=>JSON.stringify(window.DadCAD.getProject().nodes));
 await page.click('#workspaceLayoutToggle');assert.equal(await page.locator('#palette').isVisible(),true);assert.equal(await page.locator('.leftpanel #palette').count(),1);assert.equal(await page.locator('.workspace-rail').count(),0);assert.equal(await page.evaluate(()=>JSON.stringify(window.DadCAD.getProject().nodes)),model);
 await page.click('#workspaceLayoutToggle');assert.equal(await page.locator('.workspace-tray #palette').count(),1);assert.equal(await page.evaluate(()=>JSON.stringify(window.DadCAD.getProject().nodes)),model);
 await page.click('#workspaceToggleShapes');await page.screenshot({path:'test-results/dadcad-workspace.png'});
 await page.click('#workspaceToggleShapes');await page.click('#workspaceToggleInspector');await page.click('#workspaceToggleTools');
 page.on('dialog',dialog=>dialog.accept());await page.reload();await page.waitForFunction(()=>window.DadCAD?.ready);if(await page.locator('#confirmDialog').isVisible().catch(()=>false)){const cancel=page.getByRole('button',{name:'Cancel',exact:true});if(await cancel.count())await cancel.click();}
 assert.equal(await page.locator('#palette').isVisible(),false);assert.equal(await page.locator('.toolbar').isVisible(),false);assert.equal(await page.locator('.rightpanel').isVisible(),false);
 await page.click('#workspaceToggleTools');await page.click('#workspaceToggleShapes');await page.setViewportSize({width:1024,height:768});await page.screenshot({path:'test-results/dadcad-workspace-small.png'});
 assert.equal(await page.locator('#workspaceToggleShapes').isVisible(),true);assert.equal(await page.locator('.shape').first().isVisible(),true);
 assert.deepEqual(errors,[]);console.log('PASS: collapsed default, all panel toggles, Focus/Restore, 100px canvas expansion, shape creation, selection, ruler auto-open, exact size edit and undo, classic-layout rollback preserving model, persistent panels, 1024px layout, offline startup, no browser errors.');
}finally{await browser.close();}
