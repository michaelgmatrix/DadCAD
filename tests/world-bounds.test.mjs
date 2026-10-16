import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {exactWorldBounds} from '../src/world-bounds.js';
import {createTinkercadGizmo,updateTinkercadGizmo} from '../src/controls.js';
function verify(mesh){
  const expected=new THREE.Box3().setFromObject(mesh,true),actual=exactWorldBounds(mesh);
  assert.ok(actual.min.distanceTo(expected.min)<1e-9);
  assert.ok(actual.max.distanceTo(expected.max)<1e-9);
}
test('precise bounds survive translations, rotation, scale, vertex edits and replacement',()=>{
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,48,24));
  mesh.rotation.set(.3,.7,.2);mesh.scale.set(10,20,30);verify(mesh);
  for(let i=0;i<20;i++){mesh.position.set(i*3,-i*7,i/2);verify(mesh);}
  mesh.rotation.y+=.4;verify(mesh);mesh.scale.z=50;verify(mesh);
  mesh.geometry.attributes.position.setXYZ(0,3,4,5);mesh.geometry.attributes.position.needsUpdate=true;verify(mesh);
  mesh.geometry=new THREE.ConeGeometry(2,5,12);verify(mesh);
});
test('translations reuse cached bounds without scanning vertices',()=>{
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,128,64));
  exactWorldBounds(mesh);
  mesh.getVertexPosition=()=>{throw Error('Unexpected vertex scan during translation');};
  for(let i=0;i<100;i++){mesh.position.x=i;const b=exactWorldBounds(mesh);assert.equal(b.min.x,i-1);assert.equal(b.max.x,i+1);}
});
test('moving selection reuses outline geometry and GPU attributes',()=>{
  const gizmo=createTinkercadGizmo(),box=new THREE.Box3(new THREE.Vector3(-1,-2,0),new THREE.Vector3(1,2,3));
  updateTinkercadGizmo(gizmo,box);
  const geometry=gizmo.getObjectByName('dashedLines').geometry,position=geometry.attributes.position,distance=geometry.attributes.lineDistance;
  box.translate(new THREE.Vector3(10,20,30));updateTinkercadGizmo(gizmo,box);
  assert.equal(gizmo.getObjectByName('dashedLines').geometry,geometry);
  assert.equal(geometry.attributes.position,position);assert.equal(geometry.attributes.lineDistance,distance);
  assert.deepEqual(Array.from(distance.array),[0,2,2,6,6,8,8,12]);
  assert.equal(position.getX(0),9);
});
