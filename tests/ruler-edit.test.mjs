import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import {rulerMeasurement,rulerGapMeasurement,resizeWorldNode} from '../src/ruler.js';
import {exactWorldBounds} from '../src/world-bounds.js';
const source=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const binding=source.slice(source.indexOf('ruler=new Ruler('),source.indexOf('edgeEditor=new EdgeEditor'));
test('actual ruler gap edit moves all selected parts together and leaves the reference fixed',()=>{
  const nodes=[{id:'a',name:'A',position:[30,0,10]},{id:'b',name:'B',position:[45,0,10]},{id:'ref',name:'Reference',position:[0,0,10]}],selected=new Set(['a','b']),objects=new Map();
  for(const n of nodes){const mesh=new THREE.Mesh(new THREE.BoxGeometry(10,10,20));mesh.position.fromArray(n.position);objects.set(n.id,mesh);}
  const selection=()=>nodes.filter(n=>selected.has(n.id)),bounds=()=>{const box=new THREE.Box3();for(const n of selection())box.union(exactWorldBounds(objects.get(n.id)));return box;};
  const context={THREE,rulerMeasurement,rulerGapMeasurement,resizeWorldNode,exactWorldBounds,nodes,objects,selected,selection,bounds,busy:false,camera:{},renderer:{domElement:{}},orbit:{},invalidate(){},changed(){},$:()=>({value:'1'}),task:(_label,fn)=>fn(),commit:fn=>fn(),Ruler:class{constructor(options){Object.assign(this,options);this.origin=[0,0,0];this.reference='min';}targetBounds(){return exactWorldBounds(objects.get('ref'));}}};
  vm.createContext(context);vm.runInContext(binding,context);context.ruler.onEdit('Gap',0,7);
  assert.equal(nodes[0].position[0],17);assert.equal(nodes[1].position[0],32);assert.equal(nodes[2].position[0],0);
  assert.equal(nodes[1].position[0]-nodes[0].position[0],15);
  assert.deepEqual(nodes.map(n=>n.position[2]),[10,10,10]);
});
