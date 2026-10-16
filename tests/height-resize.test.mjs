import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {prepareHeightResize,resizeHeightFromStart} from '../src/height-resize.js';
const rad=Math.PI/180;
function matrix(n){return new THREE.Matrix4().compose(new THREE.Vector3(...n.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.rotation.map(v=>v*rad),'ZYX')),new THREE.Vector3(...n.size));}
function points(n,g){const m=matrix(n);return Array.from({length:g.attributes.position.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(g.attributes.position,i).applyMatrix4(m));}
function geometry(n,original){if(!n.mesh)return original;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(n.mesh.vertices,3));g.setIndex(n.mesh.triangles);return g;}
function near(a,b){assert.ok(Math.abs(a-b)<1e-5,`${a} must equal ${b}`);}

test('top handle stretches strictly upward after rotation, keeping all X/Y coordinates and the bottom fixed',()=>{
  for(const rotation of [[0,0,0],[0,0,37],[90,0,0],[25,43,17],[180,0,10]]){
    const original=new THREE.BoxGeometry(1,1,1);
    const node={type:'box',size:[14,22,8],position:[7,-11,15],rotation};
    const before=structuredClone(node),oldPoints=points(node,original),b=new THREE.Box3().setFromPoints(oldPoints);
    const start={min:b.min,size:b.getSize(new THREE.Vector3()),center:b.getCenter(new THREE.Vector3())};
    const prepared=prepareHeightResize(node,original)||node;
    const resized={...prepared,...resizeHeightFromStart(prepared,start,start.size.z*1.5)};
    const afterPoints=points(resized,geometry(resized,original));
    for(let i=0;i<oldPoints.length;i++){
      near(afterPoints[i].x,oldPoints[i].x);near(afterPoints[i].y,oldPoints[i].y);
      near(afterPoints[i].z,b.min.z+(oldPoints[i].z-b.min.z)*1.5);
    }
    const after=new THREE.Box3().setFromPoints(afterPoints);
    near(after.min.z,b.min.z);near(after.max.z,b.min.z+start.size.z*1.5);
    assert.deepEqual(node,before,'undo source must remain unchanged');
  }
});
test('baked rotated groups retain the correct transform for their ungrouped source parts',()=>{
  const original=new THREE.BoxGeometry(1,1,1);
  const node={type:'group',size:[14,22,8],position:[7,-11,15],rotation:[25,43,17],sourceSize:[10,20,6],sourceCenter:[3,4,5],sources:[{id:'source'}]};
  const oldParent=matrix(node).multiply(new THREE.Matrix4().makeScale(...node.sourceSize.map(v=>1/v))).multiply(new THREE.Matrix4().makeTranslation(...node.sourceCenter.map(v=>-v)));
  const prepared=prepareHeightResize(node,original),b=new THREE.Box3().setFromPoints(points(node,original));
  const start={min:b.min,size:b.getSize(new THREE.Vector3()),center:b.getCenter(new THREE.Vector3())};
  const resized={...prepared,...resizeHeightFromStart(prepared,start,start.size.z*2)};
  const parent=matrix(resized).multiply(new THREE.Matrix4().makeScale(...resized.sourceSize.map(v=>1/v))).multiply(new THREE.Matrix4().makeTranslation(...resized.sourceCenter.map(v=>-v))).multiply(new THREE.Matrix4().fromArray(resized.sourceTransform));
  for(const point of [[0,0,0],[2,5,7],[-10,8,-3]]){
    const before=new THREE.Vector3(...point).applyMatrix4(oldParent),after=new THREE.Vector3(...point).applyMatrix4(parent);
    near(after.x,before.x);near(after.y,before.y);near(after.z,b.min.z+(before.z-b.min.z)*2);
  }
});
test('small dimensions keep precision and Shift scales all axes from the same fixed base',()=>{
  const initial={size:[.015,.02,.015],position:[0,0,.0075]};
  const bounds={min:new THREE.Vector3(-.0075,-.01,0),size:new THREE.Vector3(.015,.02,.015),center:new THREE.Vector3(0,0,.0075)};
  const result=resizeHeightFromStart(initial,bounds,.0225,true);
  near(result.size[0],.0225);near(result.size[1],.03);near(result.position[2]-.5*result.size[2],0);
});
