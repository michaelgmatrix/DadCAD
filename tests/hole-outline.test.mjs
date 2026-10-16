import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createHoleOutline} from '../src/hole-outline.js';

function cameraAt(x,y,z){const camera=new THREE.OrthographicCamera(-100,100,100,-100,.1,1000);camera.up.set(0,0,1);camera.position.set(x,y,z);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);return camera;}
function outlinePoints(outline){return Array.from(outline.geometry.attributes.instanceStart.data.array.slice(0,outline.geometry.instanceCount*6));}
test('smooth spherical holes have a silhouette even when sharp-edge extraction is empty',()=>{
  const sphere=new THREE.SphereGeometry(.5,64,32);
  const sharp=new THREE.EdgesGeometry(sphere,25);
  assert.equal(sharp.attributes.position.count,0);
  const source=new THREE.Mesh(sphere,new THREE.MeshStandardMaterial());
  const outline=createHoleOutline(source),camera=cameraAt(180,-230,210);
  outline.userData.update(camera,false,false);
  assert.ok(outline.geometry.instanceCount>0,'smooth shape must have a visible contour');
  const first=outlinePoints(outline);
  camera.position.set(-140,90,50);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
  outline.userData.update(camera,false,false);
  assert.ok(outline.geometry.instanceCount>0);
  assert.notDeepEqual(outlinePoints(outline),first,'contour must follow the new viewpoint');
  outline.geometry.dispose();outline.material.dispose();sharp.dispose();sphere.dispose();source.material.dispose();
});
test('hole outline keeps screen-space thickness, follows transforms, and does not change model bounds',()=>{
  const source=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial());
  source.position.set(12,-6,18);source.scale.set(20,8,30);source.rotation.set(.3,.4,.1);
  const before=new THREE.Box3().setFromObject(source,true),outline=createHoleOutline(source),camera=cameraAt(180,-230,210);
  outline.userData.update(camera,false,false);
  assert.equal(outline.material.worldUnits,false);assert.equal(outline.material.linewidth,1.0);
  assert.equal(outline.material.depthTest,true);assert.equal(outline.geometry.instanceCount,12);
  assert.deepEqual(outline.matrix.elements,source.matrixWorld.elements);
  assert.deepEqual(new THREE.Box3().setFromObject(source,true),before);
  camera.zoom=8;camera.updateProjectionMatrix();outline.userData.update(camera,true,true);
  assert.equal(outline.material.linewidth,1.4);assert.equal(outline.material.color.getHex(),0xff91a8);
  const version=outline.geometry.attributes.instanceStart.data.version;
  outline.userData.update(camera,true,true);
  assert.equal(outline.geometry.attributes.instanceStart.data.version,version,'unchanged view must not re-upload contour data');
  outline.geometry.dispose();outline.material.dispose();source.geometry.dispose();source.material.dispose();
});
test('hole outline edges are less solid when obscured or inside an object',()=>{
  const source=new THREE.Mesh(new THREE.BoxGeometry(20,20,20),new THREE.MeshStandardMaterial());
  const outline=createHoleOutline(source),camera=cameraAt(0,-50,50);
  outline.userData.update(camera,false,false);

  // Unobscured / visible pass uses LessEqualDepth and full opacity
  assert.equal(outline.material.depthTest,true);
  assert.equal(outline.material.depthFunc,THREE.LessEqualDepth);
  assert.equal(outline.material.opacity,1);

  // Obscured base pass provides continuous, anti-aliased reduced opacity ("less solid")
  const obscured=outline.userData.obscuredLine;
  assert.ok(obscured,'obscured line segment pass must exist');
  assert.equal(obscured.geometry,outline.geometry,'geometry must be shared between passes');
  assert.ok(obscured.material.opacity<outline.material.opacity,'obscured edges must be less solid than unobscured edges');
  assert.equal(obscured.material.opacity,0.25);
  assert.equal(obscured.material.linewidth,1.0);

  // Both passes track selection and theme with crisp thin styling
  outline.userData.update(camera,true,true);
  assert.equal(outline.material.linewidth,1.4);
  assert.equal(obscured.material.linewidth,1.4);
  assert.equal(outline.material.color.getHex(),0xff91a8);
  assert.equal(obscured.material.color.getHex(),0xff91a8);

  // Disposing cleans up both materials
  let frontDisposed=false,obscuredDisposed=false;
  outline.material.addEventListener('dispose',()=>{frontDisposed=true;});
  obscured.material.addEventListener('dispose',()=>{obscuredDisposed=true;});
  outline.geometry.dispose();outline.material.dispose();
  assert.ok(frontDisposed,'front material was disposed');
  assert.ok(obscuredDisposed,'obscured material was disposed');
  source.geometry.dispose();source.material.dispose();
});
test('hole outline color matches the solid object color',()=>{
  const source=new THREE.Mesh(new THREE.BoxGeometry(10,10,10),new THREE.MeshStandardMaterial());
  source.userData.color='#e6a06b';
  const outline=createHoleOutline(source,'#e6a06b'),camera=cameraAt(0,-50,50);
  outline.userData.update(camera,false,false);
  assert.equal(outline.material.color.getHexString(),'e6a06b');
  assert.equal(outline.userData.obscuredMaterial.color.getHexString(),'e6a06b');
  outline.geometry.dispose();outline.material.dispose();source.geometry.dispose();source.material.dispose();
});
