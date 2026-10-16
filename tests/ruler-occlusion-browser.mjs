import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const {PNG}=await import(process.env.PNG_MODULE||'pngjs');
await mkdir('test-results',{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--use-angle=metal','--ignore-gpu-blocklist']});
try{
 const context=await browser.newContext({viewport:{width:1440,height:960}});await context.setOffline(true);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(process.cwd()+'/dist/DadCAD.html').href);await page.waitForFunction(()=>window.DadCAD?.ready);
 const project={format:'dadcad',version:1,units:'mm',name:'Ruler occlusion regression',bed:200,nodes:[{id:'solid',type:'box',name:'Solid box',size:[40,40,40],position:[-100,-100,20],rotation:[0,0,0],segments:64,hole:false,color:'#e6a06b'}],ruler:{enabled:true,origin:[0,-30,0],reference:'min',unit:1,mode:'Size',targetId:''}};
 await page.setInputFiles('#projectFile',{name:'occlusion.dadcad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
 await page.waitForFunction(()=>window.DadCAD.getProject().nodes.length===1&&document.getElementById('busy').hidden);
 await page.locator('.objectrow > span:nth-child(2)').click();await page.waitForTimeout(100);
 const point=await page.evaluate(()=>window.DadCAD.projectPoint([-100,-95,0]));
 const clip={x:Math.floor(point.x)-6,y:Math.floor(point.y)-6,width:13,height:13};
 const sample=async()=>PNG.sync.read(await page.screenshot({clip})).data;
 const masked=await sample();
 await page.locator('.ruler-lines').evaluate(svg=>svg.style.visibility='hidden');const baseline=await sample();
 assert.deepEqual(masked,baseline,'ruler pixels behind the solid must match the object with ruler lines hidden');
 await page.locator('.ruler-lines').evaluate(svg=>{svg.style.visibility='';svg.querySelector('g').removeAttribute('mask');});const unmasked=await sample();
 assert.notDeepEqual(unmasked,baseline,'the same image check must detect the original missing-mask bug');
 await page.locator('.ruler-lines > g').evaluate(g=>g.setAttribute('mask','url(#ruler-object-mask)'));
 await page.screenshot({path:'test-results/ruler-occlusion.png'});
 assert.deepEqual(errors,[]);console.log('PASS actual rendered pixels: ruler hidden behind the object; removing the mask reproduces visible ruler pixels over the solid.');
}finally{await browser.close();}
