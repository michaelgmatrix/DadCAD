import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import {findDuplicatePlacement} from '../src/placement.js';
import {getDuplicateName} from '../src/geometry.js';
const source=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const binding=source.slice(source.indexOf("$('duplicate').onclick="),source.indexOf("$('delete').onclick="));
test('duplicate handler keeps a multi-selection together and preserves height',()=>{
  const nodes=[{id:'a',name:'Box',position:[75,70,10]},{id:'b',name:'Box 2',position:[75,85,35]}];
  const button={},context={THREE,crypto,findDuplicatePlacement,getDuplicateName,nodes,selected:new Set(['a','b']),clone:structuredClone,
    $:id=>id==='duplicate'?button:{value:id==='bedSize'?'200':'1'},
    bounds:()=>new THREE.Box3(new THREE.Vector3(65,60,0),new THREE.Vector3(85,95,45)),
    placementObstacles:()=>[{min:[65,60,0],max:[85,95,45]}],task:(_label,fn)=>fn(),commit:fn=>fn()};
  context.selection=()=>context.nodes.filter(n=>context.selected.has(n.id));
  vm.runInNewContext(binding,context);button.onclick();
  const [a,b]=context.nodes.slice(2);
  assert.equal(a.position[0],b.position[0]);
  assert.equal(b.position[1]-a.position[1],15);
  assert.equal(a.position[2],10);assert.equal(b.position[2],35);
  for(const n of [a,b])assert.ok(Math.abs(n.position[0])<=90&&Math.abs(n.position[1])<=90);
  assert.equal(context.selected.size,2);
});
