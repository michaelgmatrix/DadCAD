import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import fs from 'node:fs';
import {CutPreview} from '../src/cut-preview.js';
import {createHoleMaterial,markSolidSurface,SOLID_BIT,CUT_BIT,CUT_COUNT_MASK,SHADED_BITS} from '../src/hole-material.js';

function fixture(count=1) {
  const nodes=[{id:'solid',hole:false}],objects=new Map();
  objects.set('solid',new THREE.Mesh(new THREE.BoxGeometry(20,20,20),markSolidSurface(new THREE.MeshStandardMaterial())));
  for(let i=0;i<count;i++){
    const id='hole'+i;nodes.push({id,hole:true});
    objects.set(id,new THREE.Mesh(new THREE.BoxGeometry(20,20,20),createHoleMaterial()));
  }
  const scene=new THREE.Scene();for(const object of objects.values())scene.add(object);
  const preview=new CutPreview({scene,getNodes:()=>nodes,getObjects:()=>objects,invalidate(){}});
  preview.rebuild();return {nodes,objects,preview,scene};
}
// Apply the actual material stencil settings to a sample, using ray/triangle
// intersections to determine front/back fragments and their depth tests.
function stencilPass(value,material,depthPass=true){
  const ref=material.stencilRef&material.stencilFuncMask,current=value&material.stencilFuncMask;
  const passed=material.stencilFunc===THREE.AlwaysStencilFunc||material.stencilFunc===THREE.NotEqualStencilFunc&&ref!==current||material.stencilFunc===THREE.EqualStencilFunc&&ref===current;
  const op=!passed?material.stencilFail:depthPass?material.stencilZPass:material.stencilZFail;
  let next=value;
  if(op===THREE.ReplaceStencilOp)next=material.stencilRef;
  if(op===THREE.IncrementWrapStencilOp)next=(value+1)&255;
  if(op===THREE.DecrementWrapStencilOp)next=(value-1)&255;
  return (value&~material.stencilWriteMask)|(next&material.stencilWriteMask);
}
function sample(preview,ray,depth,onSolid=true){
  let stencil=onSolid?SOLID_BIT:0;
  for(const {source} of preview.entries){
    stencil=stencilPass(stencil,preview.clearMaterial);
    source.updateWorldMatrix(true,false);
    const mesh=new THREE.Mesh(source.geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    mesh.matrixAutoUpdate=false;mesh.matrix.copy(source.matrixWorld);mesh.updateMatrixWorld(true);
    const normal=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const hits=ray.intersectObject(mesh,false);
    for(const [side,material] of [['back',preview.backMaterial],['front',preview.frontMaterial]]){
      let previous=-Infinity;
      for(const hit of hits){
        const back=hit.face.normal.clone().applyMatrix3(normal).dot(ray.ray.direction)>0;
        if(back!==(side==='back')||Math.abs(hit.distance-previous)<1e-6)continue;
        previous=hit.distance;stencil=stencilPass(stencil,material,hit.distance<=depth);
      }
    }
    mesh.material.dispose();stencil=stencilPass(stencil,preview.unionMaterial);
  }
  return (stencil&preview.shadeMaterial.stencilFuncMask)===preview.shadeMaterial.stencilRef;
}
test('GPU shading marks only solid surface samples inside the cutter, not everything behind it',()=>{
  const {objects,preview}=fixture();objects.get('hole0').position.set(15,0,0);preview.update();
  for(const [x,z,marked] of [[7,0,true],[2,0,false],[7,30,false],[7,-30,false]]){
    const ray=new THREE.Raycaster(new THREE.Vector3(x,1,50),new THREE.Vector3(0,0,-1));
    assert.equal(sample(preview,ray,50-z),marked,`surface at (${x},1,${z})`);
  }
  assert.equal(sample(preview,new THREE.Raycaster(new THREE.Vector3(7,1,50),new THREE.Vector3(0,0,-1)),50,false),false,'background/grid is not a solid');
  preview.dispose();
});
test('rotated nonuniformly scaled cutters classify the same world points as their local volume',()=>{
  const {objects,preview}=fixture();const hole=objects.get('hole0');
  hole.position.set(12,-9,4);hole.rotation.set(.4,.7,.2);hole.scale.set(2,.7,1.3);preview.update();
  for(const point of [[2,3,4],[11,3,4],[-12,4,1],[0,0,0]]){
    const world=new THREE.Vector3(...point).applyMatrix4(hole.matrixWorld);
    const direction=new THREE.Vector3(.23,-.41,-1).normalize();
    const ray=new THREE.Raycaster(world.clone().addScaledVector(direction,-100),direction);
    assert.equal(sample(preview,ray,100),point.every(v=>Math.abs(v)<10));
  }
  preview.dispose();
});
test('overlapping cutters form one union mask even with 300 overlapping holes',()=>{
  const {preview}=fixture(300);
  const ray=new THREE.Raycaster(new THREE.Vector3(1,2,50),new THREE.Vector3(0,0,-1));
  assert.equal(sample(preview,ray,50),true);
  assert.equal(preview.group.children.filter(m=>m.material===preview.shadeMaterial).length,1,'shade once, never stack opacity');
  assert.equal(preview.unionMaterial.stencilWriteMask,CUT_BIT);
  assert.equal(preview.clearMaterial.stencilWriteMask,CUT_COUNT_MASK);
  assert.equal(preview.shadeMaterial.stencilFuncMask,SHADED_BITS);
  preview.dispose();
});
test('dragging reuses geometry, materials and draw objects with no worker request or timer',()=>{
  const {preview,objects}=fixture();const children=[...preview.group.children];
  const geometry=objects.get('hole0').geometry;
  assert.equal(preview.entries[0].back.geometry,geometry);assert.equal(preview.entries[0].front.geometry,geometry);
  for(let i=0;i<1000;i++){
    objects.get('hole0').position.x=i/10;preview.update();
  }
  assert.deepEqual(preview.group.children,children);
  assert.equal(preview.entries[0].back.matrix.elements[12],99.9);
  assert.equal(preview.entries[0].front.matrix.elements[12],99.9);
  const source=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  assert.ok(!source.includes("engine('previewCuts'"));
  assert.ok(source.includes('stencil:true'));
  assert.ok(!fs.readFileSync(new URL('../src/cut-preview.js',import.meta.url),'utf8').includes('setTimeout'));
  let disposed=false;geometry.addEventListener('dispose',()=>disposed=true);preview.dispose();assert.equal(disposed,false,'borrowed geometry belongs to the model');
});
test('mask passes precede cutter transparency and handles; shading never modifies depth or stencil',()=>{
  const {preview}=fixture();
  assert.equal(preview.group.renderOrder,-10);
  assert.deepEqual(preview.group.children.map(o=>o.renderOrder),[0,1,2,3,4]);
  assert.ok(preview.group.children.every(o=>o.material.transparent&&!o.material.depthWrite));
  assert.equal(preview.shadeMaterial.stencilWriteMask,0);
  assert.equal(preview.backMaterial.colorWrite,false);
  assert.equal(preview.frontMaterial.colorWrite,false);
  preview.setEnabled(false);assert.equal(preview.group.visible,false);
  preview.setEnabled(true);assert.equal(preview.group.visible,true);preview.dispose();
});
test('removing holes removes all mask passes and hole faces stay pickable',()=>{
  const {nodes,objects,preview}=fixture();
  const hole=objects.get('hole0');hole.updateMatrixWorld(true);
  assert.ok(new THREE.Raycaster(new THREE.Vector3(1,2,30),new THREE.Vector3(0,0,-1)).intersectObject(hole,false).length);
  assert.equal(hole.material.stencilFunc,THREE.NotEqualStencilFunc,'light hole bands skip already shaded solid pixels');
  nodes.pop();preview.rebuild();assert.equal(preview.group.children.length,0);assert.equal(preview.group.visible,false);preview.dispose();
});
