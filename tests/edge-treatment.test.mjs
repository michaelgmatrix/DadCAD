import test from 'node:test';
import assert from 'node:assert/strict';
import {initGeometry,primitive,treatEdges,combine,validateProject} from '../src/geometry.js';
import {worldMesh,sharpEdges} from '../src/edge-treatment.js';
await initGeometry();
const node=(extra={})=>({id:'box',name:'Box',type:'box',size:[20,20,20],position:[0,0,10],rotation:[0,0,0],segments:64,color:'#e6a06b',hole:false,...extra});
const near=(a,b,t=.002)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const toNode=r=>node({type:'mesh',mesh:r.mesh,size:r.size,position:r.center});
test('only the 12 real box edges are selectable, not triangulation diagonals',()=>{assert.equal(sharpEdges(worldMesh(node(),primitive('box'))).length,12)});
test('one chamfer removes a triangular prism of the entered face width',()=>{
  for(const width of [.1,1,2,7]){const r=treatEdges(node(),[0],'chamfer',width);near(r.volume,8000-width*width/2*20);const n=toNode(r);validateProject({format:'dadcad',version:1,units:'mm',nodes:[n]});near(combine([n]).stats.volume,r.volume);}
});
test('rounded bevel uses the entered radius with increasing resolution',()=>{
  for(const radius of [.5,2,5]){const r=treatEdges(node(),[0],'bevel',radius,32);const expected=8000-(radius*radius-Math.PI*radius*radius/4)*20;near(r.volume,expected,radius*radius*.01);assert.ok(r.volume>treatEdges(node(),[0],'chamfer',radius).volume);combine([toNode(r)],'stl');}
});
test('multiple selected edges and arbitrary rotations export closed geometry',()=>{
  for(const kind of ['bevel','chamfer']){const n=node({rotation:[27,43,19],size:[30,20,10],position:[13,-22,9]});const before=structuredClone(n),r=treatEdges(n,[0,1,3],kind,.5,12);assert.ok(r.volume>5500&&r.volume<6000);combine([toNode(r)],'stl');assert.deepEqual(n,before);}
});
test('edge treatments reject oversize amounts and invalid parameters',()=>{
  assert.throws(()=>treatEdges(node(),[0],'chamfer',20),/another edge/);assert.throws(()=>treatEdges(node(),[0],'bevel',NaN),/positive/);assert.throws(()=>treatEdges(node(),[],'bevel',1),/Choose/);assert.throws(()=>treatEdges(node(),[999],'bevel',1),/available/);assert.throws(()=>treatEdges(node(),[0],'bevel',1,100),/smoothness/);
});
test('flat chamfers differ from round bevels and later adjustments recalculate from original',()=>{const n=node(),before=JSON.stringify(n);const a=treatEdges(n,[0],'bevel',1),b=treatEdges(n,[0],'bevel',3),c=treatEdges(n,[0],'bevel',1);assert.ok(b.volume<a.volume);assert.deepEqual(a,c);assert.equal(JSON.stringify(n),before);});
