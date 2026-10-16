import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {layLowestFaceOnBed} from '../src/surface.js';

function worldVertices(n,g){const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.rotation.map(v=>v*Math.PI/180),'ZYX'));const m=new THREE.Matrix4().compose(new THREE.Vector3(...n.position),q,new THREE.Vector3(...n.size));return Array.from({length:g.attributes.position.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(g.attributes.position,i).applyMatrix4(m));}
test('Lay flat rotates tilted boxes onto a full face without penetration or size changes',()=>{
  const geometry=new THREE.BoxGeometry(1,1,1);
  for(const rotation of [[25,35,17],[0,0,40],[120,15,-40],[0,90,0]]){
    const original={position:[14,-8,35],size:[12,20,8],rotation};
    const saved=structuredClone(original),placed={...original,...layLowestFaceOnBed(original,geometry)},vertices=worldVertices(placed,geometry);
    assert.deepEqual(original,saved,'calculation must not mutate source/undo state');
    assert.ok(Math.abs(Math.min(...vertices.map(v=>v.z)))<1e-7);
    assert.ok(vertices.filter(v=>Math.abs(v.z)<1e-7).length>=4,'a full box face must contact the bed');
    assert.deepEqual(placed.size,original.size);
    assert.equal(placed.position[0],14);assert.equal(placed.position[1],-8);
  }
});
test('Lay flat uses actual mesh vertices and supports non-indexed imported geometry',()=>{
  const geometry=new THREE.CylinderGeometry(.5,.5,1,12).toNonIndexed();
  const original={position:[-4,3,-5],size:[8,20,10],rotation:[43,16,29]};
  const placed={...original,...layLowestFaceOnBed(original,geometry)};
  const vertices=worldVertices(placed,geometry);
  assert.ok(vertices.every(v=>v.z>=-1e-7));
  assert.ok(vertices.filter(v=>Math.abs(v.z)<1e-7).length>=3);
});

function assertBottomFace(placed,axis,sign){
  const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...placed.rotation.map(v=>v*Math.PI/180),'ZYX'));
  const normal=new THREE.Vector3().setComponent(axis,sign).applyQuaternion(q);
  assert.ok(normal.distanceTo(new THREE.Vector3(0,0,-1))<1e-7,`local face ${axis}/${sign} should be on the bed`);
}
test('Lay flat ranks complete faces, not the lowest triangle in a tilted box',()=>{
  for(const segments of [1,2,5]){
    const geometry=new THREE.BoxGeometry(1,1,1,segments,segments,segments);
    for(const rotation of [[10,25,0],[20,20,0]]){
      const node={position:[4,-8,35],size:[12,20,8],rotation};
      assertBottomFace(layLowestFaceOnBed(node,geometry),2,-1);
    }
  }
});
test('rotating an already flattened object recalculates which face goes on the plate',()=>{
  const geometry=new THREE.BoxGeometry(1,1,1);
  const node={position:[4,-8,35],size:[12,20,8],rotation:[10,25,0]};
  Object.assign(node,layLowestFaceOnBed(node,geometry));
  assertBottomFace(node,2,-1);
  node.rotation=[0,65,0];
  Object.assign(node,layLowestFaceOnBed(node,geometry));
  assertBottomFace(node,0,1);
  node.rotation=[0,-65,0];
  Object.assign(node,layLowestFaceOnBed(node,geometry));
  assertBottomFace(node,0,-1);
  node.rotation=[10,25,0];
  Object.assign(node,layLowestFaceOnBed(node,geometry));
  assertBottomFace(node,2,-1);
  assert.ok(Math.abs(Math.min(...worldVertices(node,geometry).map(v=>v.z)))<1e-7);
});
test('face choice does not depend on mesh triangle diagonals or object translation',()=>{
  const geometry=new THREE.BoxGeometry(1,1,1);
  const indices=[];
  for(let start=0;start<24;start+=4)indices.push(start,start+2,start+3,start,start+3,start+1);
  geometry.setIndex(indices);
  for(const position of [[0,0,35],[90000,-70000,5000]]){
    const node={position,size:[12,20,8],rotation:[10,25,17]};
    assertBottomFace(layLowestFaceOnBed(node,geometry),2,-1);
  }
});

test('a long side closer by its center does not overturn a nearly flat bottom face',()=>{
  const geometry=new THREE.BoxGeometry(1,1,1);
  for(const size of [[120,20,8],[8,20,120],[20,20,20]]){
    for(const degrees of [5,10,25,44]){
      const node={position:[0,0,100],size,rotation:[0,degrees,0]};
      const placed=layLowestFaceOnBed(node,geometry);
      assertBottomFace(placed,2,-1);
    }
    for(const degrees of [46,65,85]){
      const node={position:[0,0,100],size,rotation:[0,degrees,0]};
      assertBottomFace(layLowestFaceOnBed(node,geometry),0,1);
    }
  }
});
test('the most downward-facing side is chosen again after each new rotation',()=>{
  const geometry=new THREE.BoxGeometry(1,1,1);
  const node={position:[0,0,100],size:[120,20,8],rotation:[0,0,0]};
  for(const [rotation,axis,sign] of [[[0,10,0],2,-1],[[0,80,0],0,1],[[80,0,0],1,-1],[[170,0,0],2,1],[[0,-80,0],0,-1],[[0,5,0],2,-1]]){
    node.rotation=rotation;
    Object.assign(node,layLowestFaceOnBed(node,geometry));
    assertBottomFace(node,axis,sign);
  }
});

test('studio surface preview offers expanded material choices and applies shaders and parameters per preset',async()=>{
  const {SURFACE_PRESETS,createStudioPreview}=await import('../src/studio-preview.js');
  assert.ok(SURFACE_PRESETS.length>=10);
  class El{constructor(){this.children=[];this.attributes={};}append(...c){this.children.push(...c);}prepend(...c){this.children.unshift(...c);}setAttribute(k,v){this.attributes[k]=v;}}
  const viewbuttons=new El();
  globalThis.document={createElement:()=>new El(),querySelector:s=>s==='.viewbuttons'?viewbuttons:null};
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(10,10,10),new THREE.MeshStandardMaterial({roughness:.67,metalness:.03}));
  const hemi=new THREE.HemisphereLight(0xffffff,0x000000,2.6);
  const scene=new THREE.Scene();scene.add(hemi);
  const keyLight=new THREE.DirectionalLight(0xffffff,3.2),fillLight=new THREE.DirectionalLight(0xffffff,1);
  const renderer={toneMapping:THREE.NoToneMapping,toneMappingExposure:1,shadowMap:{enabled:false}};
  const preview=createStudioPreview({renderer,scene,keyLight,fillLight,getMeshes:()=>[mesh],getBed:()=>null,invalidate(){}});
  const select=viewbuttons.children[0].children[0];
  assert.equal(select.children.length,SURFACE_PRESETS.length);
  for(const [id,,cfg] of SURFACE_PRESETS){
    preview.setMode(id);
    assert.equal(preview.getMode(),id);
    if(cfg){
      assert.equal(mesh.material.roughness,cfg.roughness);
      assert.equal(mesh.material.metalness,cfg.metalness);
      assert.equal(mesh.material.customProgramCacheKey(),'dadcad-studio-'+id+'-v1');
      const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <roughnessmap_fragment>\n#include <normal_fragment_maps>'};
      mesh.material.onBeforeCompile(shader);
      assert.ok(shader.uniforms.studioGrain.value.isDataTexture);
      assert.ok(shader.fragmentShader.includes('studioGrain'));
    }else{
      assert.equal(mesh.material.roughness,.67);
      assert.equal(mesh.material.metalness,.03);
    }
  }
});

