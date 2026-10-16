import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {edgeSignature} from '../src/edge-editor.js';

// Execute the actual app button binding, not a substitute EdgeEditor call.
const source=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const binding=source.slice(source.indexOf("$('edgeTool').onclick=async()=>{"),source.indexOf('const shapeSVG='));
function setup(n){
  const button={},opened=[],errors=[],requested=[],raw={vertices:[],triangles:[]},object={};
  const context={$:()=>button,edgeEditor:{active:false,open:(...args)=>opened.push(args)},busy:false,selected:new Set([n.id]),selection:()=>[n],edgeSignature,objects:new Map([[n.id,object]]),engine:async(...args)=>{requested.push(args);return raw;},toast:(...args)=>errors.push(args),updateButtons:()=>{button.disabled=false;}};
  vm.runInNewContext(binding,context);
  return {button,opened,errors,requested,raw,object};
}
test('Edges button opens a new primitive with no existing edge-treatment metadata',async()=>{
  const n={id:'new-box',type:'box',segments:64};
  assert.equal(edgeSignature(n),undefined);
  const f=setup(n);await f.button.onclick();
  assert.equal(f.opened.length,1);assert.equal(f.opened[0][0],n);assert.equal(f.opened[0][1],f.object);assert.equal(f.opened[0][2],f.raw);
  assert.deepEqual(f.requested,[['primitive','box',64]]);assert.deepEqual(f.errors,[]);assert.equal(f.button.textContent,'Edges');assert.equal(f.button.disabled,false);
});
test('Edges button opens imported meshes without treatment metadata',async()=>{
  const n={id:'mesh',type:'mesh',mesh:{vertices:[],triangles:[]}};const f=setup(n);await f.button.onclick();
  assert.equal(f.opened.length,1);assert.equal(f.opened[0][2],n.mesh);assert.equal(f.requested.length,0);assert.deepEqual(f.errors,[]);
});
test('Edges button reopens the original source for an existing treatment',async()=>{
  const n={id:'treated',type:'mesh',mesh:{vertices:[],triangles:[]}};
  n.edgeTreatment={signature:edgeSignature(n),base:{type:'box',segments:24}};
  const f=setup(n);await f.button.onclick();assert.equal(f.opened.length,1);assert.deepEqual(f.requested,[['primitive','box',24]]);assert.deepEqual(f.errors,[]);
});
