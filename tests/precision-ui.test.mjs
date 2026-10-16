import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {EdgeEditor,edgeSignature,treatmentBase} from '../src/edge-editor.js';
import {Ruler} from '../src/ruler.js';
import {initGeometry,primitive,treatEdges} from '../src/geometry.js';
await initGeometry();
// Exercise DOM bindings and async state without starting a browser or GPU process.
class Element{
  constructor(){this.children=[];this.style={};this.events={};this.attributes={};this.dataset={};this.value='';this.classList={add(){},remove(){},toggle(){}};}
  append(...children){this.children.push(...children);}replaceChildren(...children){this.children=[...children];}get firstChild(){return this.children[0];}
  setAttribute(k,v){this.attributes[k]=v;}addEventListener(name,fn){this.events[name]=fn;}
}
function fixture(){const elements=new Map();globalThis.document={activeElement:null,getElementById:id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);},createElement:()=>new Element(),createElementNS:()=>new Element()};const $=document.getElementById;for(const [id,v]of Object.entries({edgeKind:'bevel',edgeAmount:'1',edgeSlider:'1',edgeSegments:'12'}))$(id).value=v;const camera=new THREE.OrthographicCamera(-50,50,50,-50,.1,1000);camera.up.set(0,0,1);camera.position.set(70,-90,80);camera.lookAt(0,0,10);camera.updateMatrixWorld();const canvas={style:{},clientWidth:600,clientHeight:600,setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0,width:600,height:600})};return {$,camera,canvas};}
const node=()=>({id:'box',type:'box',name:'Box',size:[20,20,20],position:[0,0,10],rotation:[0,0,0],segments:64,hole:false,color:'#e6a06b'});
test('transform inspector starts collapsed and contains all nine numeric fields',()=>{const html=fs.readFileSync(new URL('../src/index.html',import.meta.url),'utf8');const detail=html.match(/<details id="transformPanel"([^>]*)>([\s\S]*?)<\/details>/);assert.ok(detail);assert.ok(!/\bopen\b/.test(detail[1]));for(const id of ['sizeFields','positionFields','rotationFields'])assert.ok(detail[2].includes(id));const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);});
test('ruler renders editable measurements, converts inch input, and restores saved settings',()=>{const {$,camera,canvas}=fixture(),edits=[],box=new THREE.Box3(new THREE.Vector3(-10,0,0),new THREE.Vector3(10,20,20));const ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>box,onEdit:(...args)=>edits.push(args),invalidate(){},setOrbit(){},snap:()=>1});ruler.toggle(true);ruler.render();assert.equal(ruler.inputs.Offset0.value,'-10');assert.deepEqual(ruler.origin,[0,0,0]);assert.equal(ruler.mode,'Size');assert.equal(ruler.inputs.Size0.value,'20');assert.equal(ruler.names.Size0.textContent,'Width X');assert.equal(Object.values(ruler.inline).filter(f=>!f.label.hidden).length,6);assert.ok(Object.entries(ruler.inlinePaths).filter(([key])=>!key.startsWith('Gap')).every(([,p])=>p.attributes.d&&!p.attributes.d.includes('NaN')));assert.ok(ruler.paths.every(p=>!p.attributes.d.includes('NaN')));ruler.unit=25.4;ruler.edit('Size',0,'2');assert.deepEqual(edits[0],['Size',0,50.8]);ruler.reference='center';const state=ruler.getState();ruler.toggle(false);ruler.loadState(state);assert.deepEqual(ruler.getState(),state);ruler.loadState({...state,reference:'invalid'});assert.equal(ruler.reference,'min');ruler.render();assert.equal($('rulerPanel').hidden,false);ruler.loadState({origin:[NaN,0,0]});assert.equal(ruler.enabled,false);});
test('edge panel previews, adjusts, and applies only its current result',async()=>{const {$,camera,canvas}=fixture(),n=node(),raw=primitive('box'),source=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial()),applied=[];const editor=new EdgeEditor({scene:new THREE.Scene(),camera,canvas,engine:async(op,...args)=>treatEdges(...args),invalidate(){},onApply:(...args)=>applied.push(args),onActive(){}});editor.open(n,source,raw);assert.equal(editor.edges.length,12);editor.ids.add(0);editor.schedule();clearTimeout(editor.timer);editor.timer=null;await editor.calculate();assert.ok(editor.result);assert.equal($('edgeApply').disabled,false);const originalVolume=editor.result.volume;$('edgeAmount').value='2';editor.schedule();assert.equal($('edgeApply').disabled,true);$('edgeApply').onclick();assert.equal(applied.length,0);clearTimeout(editor.timer);editor.timer=null;await editor.calculate();assert.ok(editor.result.volume<originalVolume);$('edgeApply').onclick();assert.equal(applied.length,1);assert.equal(applied[0][2].amount,2);assert.equal(editor.active,false);assert.equal(source.visible,true);assert.equal(editor.group.children.length,0);});
test('closing edge editor discards in-flight preview and frees its scene objects',async()=>{const {camera,canvas}=fixture();let finish;const promise=new Promise(resolve=>finish=resolve),n=node(),source=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());const editor=new EdgeEditor({scene:new THREE.Scene(),camera,canvas,engine:()=>promise,invalidate(){},onApply(){},onActive(){}});editor.open(n,source,primitive('box'));editor.ids.add(0);clearTimeout(editor.timer);editor.timer=null;const pending=editor.calculate();editor.close();finish(treatEdges(n,[0],'bevel',1));await pending;assert.equal(editor.group.children.length,0);assert.equal(editor.result,null);assert.equal(source.visible,true);});
test('saved edge settings can be reopened after moving, rotating, and scaling',()=>{const original=node(),r=treatEdges(original,[0],'bevel',1),n={...original,type:'mesh',mesh:r.mesh,size:r.size,position:r.center};n.edgeTreatment={base:original,edges:[0],kind:'bevel',amount:1,segments:12,frame:{size:[...n.size],position:[...n.position],rotation:[...n.rotation]},signature:edgeSignature(n)};n.position=[20,-40,30];n.rotation=[10,20,30];n.size=n.size.map(v=>v*2);const prepared=treatmentBase(JSON.parse(JSON.stringify(n)),primitive('box'));assert.ok(prepared.saved);const adjusted=treatEdges(prepared.base,[0],'bevel',2);assert.ok(Math.abs(adjusted.volume-r.volume*8)<.01);});

test('clicking projected visible edges selects them and enables a calculated preview',async()=>{
  const {$,camera,canvas}=fixture(),source=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
  const editor=new EdgeEditor({scene:new THREE.Scene(),camera,canvas,engine:async(op,...args)=>treatEdges(...args),invalidate(){},onApply(){},onActive(){}});
  editor.open(node(),source,primitive('box'));
  const edge=editor.edges.find(e=>e.normals.some(n=>new THREE.Vector3(...n).dot(camera.getWorldDirection(new THREE.Vector3()))<0));
  const middle=new THREE.Vector3(...edge.a).lerp(new THREE.Vector3(...edge.b),.5).project(camera);
  const event={clientX:(middle.x+1)*300,clientY:(1-middle.y)*300};
  editor.hover(event);assert.equal(canvas.style.cursor,'pointer');
  editor.pick(event);assert.equal(editor.ids.size,1);assert.ok(editor.ids.has(edge.id));
  clearTimeout(editor.timer);editor.timer=null;await editor.calculate();assert.ok(editor.result);assert.equal($('edgeApply').disabled,false);
  editor.close();
});
test('edge controls precede the inspector and ruler labels suspend during edge picking',()=>{
  const html=fs.readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
  assert.ok(html.indexOf('id="edgePanel"')<html.indexOf('id="inspector"'));
  const {camera,canvas}=fixture(),ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>new THREE.Box3(),onEdit(){},invalidate(){},setOrbit(){},snap:()=>1});
  ruler.toggle(true);ruler.suspend(true);assert.equal(ruler.overlay.hidden,true);
  assert.equal(ruler.pointerDown(new THREE.Ray(new THREE.Vector3(0,0,10),new THREE.Vector3(0,0,-1)),{}),false);
  ruler.suspend(false);assert.equal(ruler.overlay.hidden,false);
});

test('ruler displays all six editable dimensions and offsets together',()=>{
  const {$,camera,canvas}=fixture(),box=new THREE.Box3(new THREE.Vector3(-10,0,5),new THREE.Vector3(10,20,25));
  const ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>box,onEdit(){},invalidate(){},setOrbit(){},snap:()=>1});
  ruler.toggle(true);
  ruler.setMode('Offset');ruler.activeAxis=2;ruler.render();
  assert.equal($('rulerSize').hidden,false);assert.equal($('rulerOffset').hidden,false);assert.equal($('rulerGap').hidden,true);
  assert.equal(ruler.names.Offset2.textContent,'Bottom Z');assert.equal(ruler.inputs.Offset2.value,'5');
  assert.equal(Object.values(ruler.inline).filter(f=>!f.label.hidden).length,6);assert.ok(Object.entries(ruler.inlinePaths).filter(([key])=>!key.startsWith('Gap')).every(([,p])=>p.attributes.d&&!p.attributes.d.includes('NaN')));
  ruler.loadState({...ruler.getState(),reference:'invalid'});ruler.render();assert.equal(ruler.reference,'min');assert.equal(ruler.names.Offset2.textContent,'Bottom Z');assert.equal(ruler.inputs.Offset2.value,'5');
  ruler.loadState({...ruler.getState(),reference:'center'});ruler.render();assert.equal(ruler.reference,'center');assert.equal(ruler.names.Offset2.textContent,'Center Z');assert.equal(ruler.inputs.Offset2.value,'15');
  ruler.setMode('Gap');ruler.render();assert.equal(ruler.inputs.Gap0.disabled,true);assert.ok([0,1,2].every(axis=>ruler.inline['Gap'+axis].label.hidden));
});
test('picking a gap reference preserves selection, reports overlap and handles removed targets',()=>{
  const {$,camera,canvas}=fixture(),box=new THREE.Box3(new THREE.Vector3(25,-5,0),new THREE.Vector3(35,5,10)),target=new THREE.Mesh(new THREE.BoxGeometry(20,20,20));target.position.set(0,0,10);
  let targets=[{id:'reference',name:'Reference box',object:target}];const edits=[];
  const ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>box,getTargets:()=>targets,onEdit:(...args)=>edits.push(args),invalidate(){},setOrbit(){},snap:()=>1});
  ruler.toggle(true);ruler.setMode('Gap');$('rulerPick').onclick();
  const ray=new THREE.Ray(new THREE.Vector3(0,0,100),new THREE.Vector3(0,0,-1));assert.equal(ruler.pointerDown(ray,{}),true);assert.equal(ruler.targetId,'reference');assert.equal(ruler.picking,false);
  ruler.render();assert.equal(ruler.inputs.Gap0.value,'15');assert.equal(ruler.names.Gap1.textContent,'Overlap Y');assert.equal(ruler.inputs.Gap1.value,'-15');assert.ok(ruler.faces.every(p=>p.attributes.d&& !p.attributes.d.includes('NaN')));
  ruler.unit=25.4;ruler.edit('Gap',0,'0.5');assert.deepEqual(edits,[['Gap',0,12.7]]);
  ruler.edit('Gap',0,'-1');assert.equal(edits.length,1);
  const state=ruler.getState();ruler.loadState(state);assert.equal(ruler.mode,'Gap');assert.equal(ruler.targetId,'reference');
  targets=[];ruler.render();assert.equal(ruler.inputs.Gap0.disabled,true);assert.ok([0,1,2].every(axis=>ruler.inline['Gap'+axis].label.hidden));
});
test('ruler stays on workplane edges and never consumes ordinary selection clicks',()=>{
  const {camera,canvas}=fixture();let bedSize=200;
  const box=new THREE.Box3(new THREE.Vector3(-10,0,5),new THREE.Vector3(10,20,25));
  const ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>box,getBedSize:()=>bedSize,onEdit(){},invalidate(){},setOrbit(){},snap:()=>1});
  ruler.toggle(true);ruler.render();const path=ruler.originAxes.attributes.d;
  const project=p=>{const v=p.project(camera);return [(v.x+1)*300,(1-v.y)*300].map(v=>v.toFixed(2)).join(' ');};
  assert.ok(path.startsWith('M '+project(new THREE.Vector3(-100,-100,0))+' L '+project(new THREE.Vector3(100,-100,0))));
  assert.ok(path.includes('M '+project(new THREE.Vector3(-100,-100,0))+' L '+project(new THREE.Vector3(-100,100,0))));
  assert.equal(ruler.pointerDown(new THREE.Ray(new THREE.Vector3(12,-7,100),new THREE.Vector3(0,0,-1)),{}),false);
  box.translate(new THREE.Vector3(20,10,5));ruler.render();assert.equal(ruler.originAxes.attributes.d,path);
  ruler.loadState({...ruler.getState(),origin:[55,33,7]});ruler.render();assert.deepEqual(ruler.origin,[0,0,0]);assert.equal(ruler.originAxes.attributes.d,path);
  ruler.toggle(false);ruler.toggle(true);ruler.render();assert.equal(ruler.originAxes.attributes.d,path);
  bedSize=300;ruler.render();assert.ok(ruler.originAxes.attributes.d.startsWith('M '+project(new THREE.Vector3(-150,-150,0))));
  assert.ok(!ruler.overlay.children.some(e=>e.className==='ruler-origin'));
});

test('ruler dimensions stay with arrow spans and disappear when the ruler is off',()=>{
  const {camera,canvas}=fixture(),viewport=new Element(),box=new THREE.Box3(new THREE.Vector3(-10,0,5),new THREE.Vector3(10,20,25));
  const ruler=new Ruler({viewport,canvas,camera,getBounds:()=>box,onEdit(){},invalidate(){},setOrbit(){},snap:()=>1});
  ruler.render();assert.equal(ruler.overlay.hidden,true);
  ruler.toggle(true);ruler.render();assert.equal(ruler.overlay.hidden,false);
  const labels=Object.entries(ruler.inline).filter(([,field])=>!field.label.hidden);
  assert.equal(labels.length,6);
  for(const [key,field] of labels){
    const position=[parseFloat(field.label.style.left),parseFloat(field.label.style.top)];
    const path=ruler.inlinePaths[key].attributes.d;
    const coordinates=path.match(/-?\d+(?:\.\d+)?/g).map(Number);
    const mid=[(coordinates[2]+coordinates[4])/2,(coordinates[3]+coordinates[5])/2];
    assert.ok(Math.abs(Math.hypot(position[0]-mid[0],position[1]-mid[1])-26)<.02,'label stays beside its own span');
    if(Math.hypot(coordinates[4]-coordinates[2],coordinates[5]-coordinates[3])>=8)assert.ok(ruler.inlineArrows[key].attributes.d.includes(' Z'),'arrowheads present for nonzero spans');
    else assert.equal(ruler.inlineArrows[key].attributes.d,'','zero distances have no false arrow span');
    for(const [otherKey,other]of labels)if(otherKey!==key){
      assert.ok(Math.abs(position[0]-parseFloat(other.label.style.left))>=86||Math.abs(position[1]-parseFloat(other.label.style.top))>=38,'labels do not overlap');
    }
  }
  assert.ok(!ruler.overlay.children.some(e=>e.className==='ruler-measure-chip'));
  ruler.toggle(false);ruler.render();assert.equal(ruler.overlay.hidden,true);
  ruler.loadState({...ruler.getState(),enabled:false});ruler.render();assert.equal(ruler.overlay.hidden,true);
});

test('workspace contains no detached selection or transform measurement bubbles',()=>{
  const html=fs.readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
  assert.doesNotMatch(html,/id="(?:selectionBadge|transformHud)"/);
});

test('gap mode retains object dimensions when its reference is missing, removed, or restored',()=>{
  const {camera,canvas}=fixture(),box=new THREE.Box3(new THREE.Vector3(-10,0,5),new THREE.Vector3(10,20,25));
  const target=new THREE.Mesh(new THREE.BoxGeometry(10,10,10));target.position.set(-35,0,5);
  let targets=[];
  const ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>box,getTargets:()=>targets,onEdit(){},invalidate(){},setOrbit(){},snap:()=>1});
  const check=()=>{ruler.render();assert.equal(ruler.overlay.hidden,false);for(let axis=0;axis<3;axis++){assert.equal(ruler.inline['Size'+axis].label.hidden,false);assert.equal(ruler.inline['Size'+axis].input.value,'20.00');assert.ok(ruler.inlineArrows['Size'+axis].attributes.d.includes(' Z'));}};
  ruler.toggle(true);ruler.setMode('Gap');check();
  ruler.loadState({...ruler.getState(),targetId:'removed-reference'});check();
  targets=[{id:'removed-reference',name:'Reference',object:target}];check();
  targets=[];check();
  ruler.toggle(false);ruler.render();assert.equal(ruler.overlay.hidden,true);
  ruler.toggle(true);check();
});

test('ruler graphics actually use the object silhouette mask',()=>{
  const {camera,canvas}=fixture(),mesh=new THREE.Mesh(new THREE.BoxGeometry(20,20,20));mesh.position.z=10;
  const ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>new THREE.Box3(new THREE.Vector3(-10,-10,0),new THREE.Vector3(10,10,20)),getOccluders:()=>[mesh],onEdit(){},invalidate(){},setOrbit(){},snap:()=>1});
  ruler.toggle(true);ruler.render();
  const graphics=ruler.svg.children.find(e=>e.attributes.mask==='url(#ruler-object-mask)');
  assert.ok(graphics,'mask is attached to the rendered graphics group');
  assert.ok(graphics.children.includes(ruler.originAxes));
  for(const path of [...Object.values(ruler.inlinePaths),...Object.values(ruler.inlineBands),...Object.values(ruler.inlineArrows)])assert.ok(graphics.children.includes(path));
  assert.ok(ruler.maskObjects.attributes.d.includes(' Z'),'mask contains projected object triangles');
  mesh.visible=false;ruler.render();assert.equal(ruler.maskObjects.attributes.d,'');
});

test('ruler does not draw labels or unmasked lines over UI elements or 3D objects',()=>{
  const {camera,canvas}=fixture(),mesh=new THREE.Mesh(new THREE.BoxGeometry(40,40,40));mesh.position.set(0,0,20);mesh.updateMatrixWorld(true);
  const uiPanel={hidden:false,getBoundingClientRect:()=>({left:420,right:600,top:40,bottom:560,width:180,height:520})};
  globalThis.document.querySelectorAll=()=>[uiPanel];
  const box=new THREE.Box3(new THREE.Vector3(-20,-20,0),new THREE.Vector3(20,20,40));
  const ruler=new Ruler({viewport:new Element(),canvas,camera,getBounds:()=>box,getOccluders:()=>[mesh],onEdit(){},invalidate(){},setOrbit(){},snap:()=>1});
  ruler.toggle(true);ruler.render();
  assert.ok(ruler.maskObjects.attributes.d.includes('M 420.0 40.0 L 600.0 40.0 L 600.0 560.0 L 420.0 560.0 Z'),'UI panel rect is masked out of SVG ruler lines');
  const visibleLabels=Object.values(ruler.inline).filter(f=>!f.label.hidden);
  assert.ok(visibleLabels.length>0);
  for(const field of visibleLabels){
    const cx=parseFloat(field.label.style.left),cy=parseFloat(field.label.style.top);
    const overlapsUI=cx+44>420&&cx-44<600&&cy+18>40&&cy-18<560;
    assert.equal(overlapsUI,false,'inline label never overlaps UI panel');
  }
  delete globalThis.document.querySelectorAll;
});

