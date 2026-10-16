import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {rulerMeasurement,resizeWorldNode} from '../src/ruler.js';
const node=(extra={})=>({id:'box',type:'box',name:'Box',size:[20,30,10],position:[10,20,5],rotation:[0,0,0],segments:64,...extra});
function mesh(n){const o=new THREE.Mesh(n.mesh?new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(n.mesh.vertices,3)):new THREE.BoxGeometry(1,1,1));o.position.fromArray(n.position);o.scale.fromArray(n.size);o.rotation.set(...n.rotation.map(v=>v*Math.PI/180),'ZYX');o.updateMatrixWorld(true);return o;}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
test('ruler endpoints and midpoint use signed distances from a movable origin',()=>{const b=new THREE.Box3(new THREE.Vector3(-10,-20,5),new THREE.Vector3(30,40,15));assert.deepEqual(rulerMeasurement(b,[5,10,2],'min').offset,[-15,-30,3]);assert.deepEqual(rulerMeasurement(b,[5,10,2],'center').offset,[5,0,8]);assert.deepEqual(rulerMeasurement(b,[5,10,2],'max').offset,[25,30,13]);assert.deepEqual(rulerMeasurement(b,[0,0,0]).size,[40,60,10]);});
test('world dimension resizing on a rotated object preserves the chosen anchor',()=>{
  for(const reference of ['min','center','max']){const n=node({rotation:[21,37,54]}),o=mesh(n),b=new THREE.Box3().setFromObject(o,true),m=rulerMeasurement(b,[0,0,0],reference);const result=resizeWorldNode(n,o.geometry,m.anchor.toArray(),[2,1,1]);const after=rulerMeasurement(new THREE.Box3().setFromObject(mesh(result),true),[0,0,0],reference);after.anchor.toArray().forEach((v,i)=>near(v,m.anchor.getComponent(i)));after.size.forEach((v,i)=>near(v,m.size[i]*(i===0?2:1)));}
});
test('selection resizing scales each object and its spacing around one shared anchor',()=>{const a=node(),b=node({id:'b',position:[50,40,10]}),oa=mesh(a),ob=mesh(b),box=new THREE.Box3().setFromObject(oa,true).union(new THREE.Box3().setFromObject(ob,true));const origin=box.min.toArray();const next=[resizeWorldNode(a,oa.geometry,origin,[.5,2,1]),resizeWorldNode(b,ob.geometry,origin,[.5,2,1])];const after=new THREE.Box3();for(const n of next)after.union(new THREE.Box3().setFromObject(mesh(n),true));after.getSize(new THREE.Vector3()).toArray().forEach((v,i)=>near(v,box.getSize(new THREE.Vector3()).getComponent(i)*[.5,2,1][i]));});
test('invalid world dimensions fail without mutating the source node',()=>{const n=node(),before=structuredClone(n);assert.throws(()=>resizeWorldNode(n,mesh(n).geometry,[0,0,0],[0,1,1]));assert.throws(()=>resizeWorldNode(n,mesh(n).geometry,[0,0,0],[1000,1,1]));assert.deepEqual(n,before);});

test('axis gaps distinguish separation, touching, overlap and containment',async()=>{
  const {rulerGapMeasurement}=await import('../src/ruler.js');
  const target=new THREE.Box3(new THREE.Vector3(0,0,0),new THREE.Vector3(20,20,20));
  for(const [min,max,expected,direction]of [[25,35,5,1],[-15,-5,5,-1],[20,30,0,1],[15,25,-5,1],[5,15,-15,1]]){
    const box=new THREE.Box3(new THREE.Vector3(min,5,0),new THREE.Vector3(max,15,10)),gap=rulerGapMeasurement(box,target)[0];
    assert.equal(gap.value,expected);assert.equal(gap.direction,direction);
    const delta=gap.direction*(7-gap.value);box.translate(new THREE.Vector3(delta,0,0));
    near(rulerGapMeasurement(box,target)[0].value,7);
  }
});
test('measurement segments follow a single world axis and the actual chosen reference',async()=>{
  const {rulerSegment}=await import('../src/ruler.js');
  const box=new THREE.Box3(new THREE.Vector3(10,20,5),new THREE.Vector3(30,60,15));
  for(const reference of ['min','center','max'])for(const kind of ['Size','Offset'])for(let axis=0;axis<3;axis++){
    const {a,b}=rulerSegment(box,[3,4,2],reference,kind,axis);
    for(let other=0;other<3;other++)if(other!==axis)near(a.getComponent(other),b.getComponent(other));
    const measure=rulerMeasurement(box,[3,4,2],reference);
    near(b.getComponent(axis)-a.getComponent(axis),measure[kind==='Size'?'size':'offset'][axis]);
  }
});

test('ruler resizing preserves curve resolution for unrotated, axis-aligned and proportional primitives',()=>{
  for(const [rotation,factors]of [[[0,0,0],[2,1,1]],[[0,0,90],[2,1,1]],[[21,37,54],[2,2,2]]]){
    const n=node({type:'cylinder',rotation}),geometry=new THREE.CylinderGeometry(.5,.5,1,24).rotateX(Math.PI/2);
    const result=resizeWorldNode(n,geometry,[0,0,0],factors);
    assert.equal(result.type,'cylinder');assert.equal(result.mesh,undefined);assert.equal(result.segments,n.segments);
  }
});
