import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import {findPlacement} from '../src/placement.js';
import {exactWorldBounds} from '../src/world-bounds.js';

const source=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const binding=source.slice(source.indexOf('function placementObstacles()'),source.indexOf('\n\nlet dragState='));
const newNode=source.slice(source.indexOf('function newNode('),source.indexOf('\nconst geometryCache='));
const setRay=source.slice(source.indexOf('function setRay('),source.indexOf("renderer.domElement.addEventListener('pointerdown'"));
function setup(){
  const buttons=[],handlers={},errors=[];
  const elements={bedSize:{value:'200'},snap:{value:'1'},palette:{append:b=>buttons.push(b)}};
  const camera=new THREE.OrthographicCamera(-100,100,100,-100,.1,1000);
  camera.position.set(0,0,100);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const context={THREE,findPlacement,exactWorldBounds,crypto,shapeSVG:{box:'',torus:''},camera,
    raycaster:new THREE.Raycaster(),pointer:new THREE.Vector2(),scene:new THREE.Scene(),
    objects:new Map(),nodes:[],selected:new Set(),busy:false,
    $:id=>elements[id],invalidate:()=>{},toast:m=>errors.push(m),
    task:(_label,fn)=>fn(),commit:fn=>fn(),
    bounds:()=>new THREE.Box3(new THREE.Vector3(-10,-10,0),new THREE.Vector3(10,10,20)),
    document:{createElement:()=>({dataset:{},listeners:{},addEventListener(name,fn){this.listeners[name]=fn;}})},
    renderer:{domElement:{getBoundingClientRect:()=>({left:0,top:0,width:200,height:200}),addEventListener:(name,fn)=>handlers[name]=fn}}
  };
  vm.createContext(context);vm.runInContext(newNode+setRay+binding,context);
  const event={clientX:100,clientY:100,preventDefault(){this.prevented=true;},dataTransfer:{setData(){},setDragImage(image,x,y){this.image=image;this.offset=[x,y];}}};
  return {context,buttons,handlers,event,errors};
}
test('actual palette drag bindings preview, create once on drop, and clean up',()=>{
  const f=setup();f.buttons[0].listeners.dragstart(f.event);
  f.handlers.dragover(f.event);
  assert.equal(f.event.dataTransfer.image.width,1);
  assert.equal(f.event.dataTransfer.image.height,1);
  assert.equal(f.context.scene.children.length,1);
  assert.equal(f.context.scene.children[0].visible,true);
  assert.equal(f.context.nodes.length,0);
  f.handlers.drop(f.event);f.buttons[0].listeners.dragend();
  assert.equal(f.context.nodes.length,1);
  assert.deepEqual(Array.from(f.context.nodes[0].position),[0,0,10]);
  assert.equal(f.context.scene.children.length,0);
});
test('cancelled palette drag creates nothing and releases preview',()=>{
  const f=setup();f.buttons[1].listeners.dragstart(f.event);
  f.handlers.dragover(f.event);f.buttons[1].listeners.dragend();
  assert.equal(f.context.nodes.length,0);assert.equal(f.context.scene.children.length,0);
});
test('click and drop both avoid existing world bounds',()=>{
  for(const mode of ['click','drop']){
    const f=setup(),mesh=new THREE.Mesh(new THREE.BoxGeometry(20,20,20));mesh.position.z=10;
    f.context.objects.set('existing',mesh);
    if(mode==='click')f.buttons[0].onclick();
    else {f.buttons[0].listeners.dragstart(f.event);f.handlers.dragover(f.event);f.handlers.drop(f.event);}
    const p=f.context.nodes[0].position;
    assert.equal(Math.hypot(p[0],p[1]),22,mode);
    assert.equal(p[2],10);
  }
});
