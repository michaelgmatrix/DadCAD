import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initGeometry,primitive,combine,importSTL,validateProject,previewCuts,checkClosedEdges} from '../src/geometry.js';
await initGeometry();
const node=(type='box',extra={})=>({id:'test',name:'Test',type,size:[20,20,20],position:[0,0,10],rotation:[0,0,0],segments:64,color:'#e6a06b',hole:false,...extra});
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<=e,`${a} differs from ${b} by ${Math.abs(a-b)} (allowed ${e})`);
function inspectSTL(buffer){const d=new DataView(buffer),count=d.getUint32(80,true);assert.equal(buffer.byteLength,84+count*50);const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],edges=new Map();let volume=0;for(let i=0;i<count;i++){const o=84+i*50,verts=[];for(let j=0;j<3;j++){const v=[];for(let k=0;k<3;k++){const x=d.getFloat32(o+12+j*12+k*4,true);assert.ok(Number.isFinite(x));v.push(x);min[k]=Math.min(min[k],x);max[k]=Math.max(max[k],x)}verts.push(v)}const [a,b,c]=verts,u=b.map((v,i)=>v-a[i]),w=c.map((v,i)=>v-a[i]),normal=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]],len=Math.hypot(...normal);assert.ok(len>0);normal.forEach((v,k)=>near(d.getFloat32(o+k*4,true),v/len,1e-6));volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;for(let j=0;j<3;j++){const from=verts[j].join(','),to=verts[(j+1)%3].join(','),key=from<to?from+'|'+to:to+'|'+from;const value=edges.get(key)||{count:0,balance:0};value.count++;value.balance+=from<to?1:-1;edges.set(key,value)}}for(const edge of edges.values()){assert.equal(edge.count,2,'Every edge must have exactly two incident triangles');assert.equal(edge.balance,0,'Incident faces must have opposite edge directions')}assert.ok(volume>0);return {min,max,size:max.map((v,i)=>v-min[i]),volume,count}}
test('known box exports exact 20 × 30 × 10 mm bounds and 6000 mm³ volume',()=>{const r=combine([node('box',{size:[20,30,10],position:[13,-21,5]})],'stl'),s=inspectSTL(r.buffer);assert.deepEqual(s.size,[20,30,10]);assert.deepEqual(s.min,[3,-36,0]);near(s.volume,6000)});
test('fractional dimensions survive binary STL within 0.00001 mm',()=>{const dimensions=[12.345,6.789,2.123];const r=combine([node('box',{size:dimensions,position:[-12.345,6.789,2.123/2]})],'stl'),s=inspectSTL(r.buffer);s.size.forEach((v,i)=>near(v,dimensions[i]));near(s.min[2],0)});
test('90 degree rotation swaps X and Y without changing volume',()=>{const r=combine([node('box',{size:[10,30,7],position:[0,0,3.5],rotation:[0,0,90]})],'stl'),s=inspectSTL(r.buffer);assert.deepEqual(s.size,[30,10,7]);near(s.volume,2100)});
test('arbitrary Euler rotation follows global X then Y then Z',()=>{const rotation=[27,43,19],size=[17,29,11],position=[12,-18,25],r=combine([node('box',{size,position,rotation})],'stl'),s=inspectSTL(r.buffer);const vs=[];for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){let [a,b,c]=[x*size[0],y*size[1],z*size[2]];let [rx,ry,rz]=rotation.map(d=>d*Math.PI/180);[b,c]=[b*Math.cos(rx)-c*Math.sin(rx),b*Math.sin(rx)+c*Math.cos(rx)];[a,c]=[a*Math.cos(ry)+c*Math.sin(ry),-a*Math.sin(ry)+c*Math.cos(ry)];[a,b]=[a*Math.cos(rz)-b*Math.sin(rz),a*Math.sin(rz)+b*Math.cos(rz)];vs.push([a+position[0],b+position[1],c+position[2]])}for(let k=0;k<3;k++){near(s.min[k],Math.min(...vs.map(v=>v[k])));near(s.max[k],Math.max(...vs.map(v=>v[k])))}near(s.volume,17*29*11,.005)});
test('overlapping solids are united without interior duplicate walls',()=>{const r=combine([node(),node('box',{id:'b',position:[10,0,10]})],'stl'),s=inspectSTL(r.buffer);assert.deepEqual(s.size,[30,20,20]);near(s.volume,12000);assert.equal(r.stats.shells,1)});
test('through hole removes the expected polygonal cylinder volume',()=>{const n=64,r=5,plate=node('box',{size:[40,30,10],position:[0,0,5]}),hole=node('cylinder',{id:'hole',size:[10,10,20],position:[0,0,5],hole:true});const result=combine([plate,hole],'stl'),s=inspectSTL(result.buffer),expected=12000-(n/2*r*r*Math.sin(2*Math.PI/n))*10;assert.deepEqual(s.size,[40,30,10]);near(s.volume,expected,.002);assert.equal(result.stats.shells,1)});
test('all eight primitives produce closed outward-facing scaled meshes',()=>{for(const type of ['box','cylinder','sphere','cone','paraboloid','wedge','torus','hex']){primitive(type,64);const s=inspectSTL(combine([node(type,{size:[13.4,21.2,7.8],position:[0,0,3.9]})],'stl').buffer);s.size.forEach((v,i)=>near(v,[13.4,21.2,7.8][i]));near(s.min[2],0)}});
test('STL round trip preserves physical dimensions and volume',()=>{const original=combine([node('cylinder',{size:[22,18,13],position:[4,-6,6.5]})],'stl');const imported=importSTL(original.buffer);const round=combine([node('mesh',{mesh:imported.mesh,size:imported.size,position:imported.center})],'stl');const a=inspectSTL(original.buffer),b=inspectSTL(round.buffer);b.size.forEach((v,i)=>near(v,a.size[i]));near(a.volume,b.volume,.002)});
test('STL unit conversions are explicit',()=>{const stl=combine([node('box',{size:[1,2,3]})],'stl').buffer;assert.deepEqual(importSTL(stl,25.4).size.map(v=>Number(v.toFixed(3))),[25.4,50.8,76.2]);assert.deepEqual(importSTL(stl,1000).size,[1000,2000,3000])});
test('OBJ uses meters and Y-up without reversing winding',()=>{const r=combine([node('box',{size:[100,200,300],position:[0,0,150]})],'obj');const vs=r.text.split('\n').filter(l=>l.startsWith('v ')).map(l=>l.split(' ').slice(1).map(Number));const size=[0,1,2].map(k=>Math.max(...vs.map(v=>v[k]))-Math.min(...vs.map(v=>v[k])));size.forEach((v,i)=>near(v,[.1,.3,.2][i],1e-9));let volume=0;for(const f of r.text.split('\n').filter(l=>l.startsWith('f '))){const [a,b,c]=f.split(' ').slice(1).map(i=>vs[Number(i)-1]);volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6}near(volume,.006,1e-9)});
test('disconnected solids are counted; empty/hole-only exports are rejected',()=>{assert.equal(combine([node(),node('box',{id:'b',position:[50,0,10]})]).stats.shells,2);assert.throws(()=>combine([node('box',{hole:true})]),/solid/);assert.throws(()=>combine([node(),node('box',{id:'b',size:[100,100,100],hole:true})]),/no positive/)});
test('open STL, NaN, invalid dimensions, and malformed projects are rejected',()=>{const open=new TextEncoder().encode('solid bad\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid bad').buffer;assert.throws(()=>importSTL(open));assert.throws(()=>combine([node('box',{size:[0,1,1]})]));assert.throws(()=>combine([node('box',{position:[NaN,0,0]})]));assert.throws(()=>validateProject({format:'thinkercad',version:1,units:'inch',nodes:[]}));assert.throws(()=>validateProject({format:'thinkercad',version:1,units:'mm',nodes:[node(),node()]}),/duplicate/)});
test('edge-only solid contact is rejected instead of exporting non-manifold STL',()=>{assert.throws(()=>combine([node(),node('box',{id:'b',position:[20,20,10]})],'stl'),/non-manifold edges/)});
test('point-only solid contact is rejected instead of exporting a non-manifold vertex',()=>{assert.throws(()=>combine([node(),node('box',{id:'b',position:[20,20,30]})],'stl'),/non-manifold vertex/)});
test('nearly aligned overlapping boxes repair float32 slivers for grouping and STL',()=>{
  for(const offset of [0,1e-9,1e-8,1e-7,1e-6,1e-5])for(const angle of [0,1e-7]){
    const nodes=[node('box',{id:'a',size:[20,60,20],position:[-50,-30,10],rotation:[0,0,angle]}),node('box',{id:'b',size:[40,20,20],position:[-40+offset,-50,10],rotation:[0,0,angle]})];
    const before=structuredClone(nodes),result=combine(nodes,'stl'),exported=inspectSTL(result.buffer);
    exported.size.forEach((v,i)=>near(v,[40,60,20][i],.00002));near(exported.volume,32000,.01);
    assert.equal(result.stats.shells,1);assert.equal(result.stats.triangles,exported.count);
    const group=combine(nodes),round=combine([node('group',{mesh:group.mesh,size:group.size,position:group.center})],'stl');
    near(inspectSTL(round.buffer).volume,exported.volume,.01);
    assert.deepEqual(nodes,before,'repair must not alter editable source nodes');
  }
});
test('precision repair refuses to erase a real disconnected thin feature',()=>{
  const solid=node('box',{id:'solid',size:[40,20,20],position:[-40,-50,10]});
  const cutter=node('box',{id:'hole',size:[20,30,30],position:[-50+1e-7,-50,10],hole:true});
  assert.throws(()=>combine([solid,cutter],'stl'),/cannot be repaired safely/);
});
test('precision checks reject collinear triangles even when all vertices differ',()=>{
  assert.throws(()=>checkClosedEdges({vertices:[0,0,0,1,0,0,2,0,0],triangles:[0,1,2]}),error=>error.code==='COORDINATE_PRECISION');
});
test('saved three-mesh model repairs residual slivers and survives grouping, saving and export',()=>{
  const {nodes}=JSON.parse(readFileSync(new URL('./fixtures/precision-three-mesh.json',import.meta.url),'utf8'));
  const original=structuredClone(nodes),result=combine(nodes,'stl'),stl=inspectSTL(result.buffer);
  const expectedMin=[-36.58699851881146,-56.7225918890686,-.000001232576579468514];
  const expectedMax=[36.41300225809567,-17.120268889068605,39.20303225809568];
  for(let axis=0;axis<3;axis++){near(stl.min[axis],expectedMin[axis],.000002);near(stl.max[axis],expectedMax[axis],.000002);}
  near(stl.volume,44722.14259398938,.002);assert.equal(result.stats.shells,1);
  const group=combine(nodes),saved=JSON.parse(JSON.stringify(node('group',{mesh:group.mesh,size:group.size,position:group.center})));
  const reexport=inspectSTL(combine([saved],'stl').buffer);
  near(reexport.volume,stl.volume,.002);reexport.size.forEach((v,i)=>near(v,stl.size[i],.000002));
  const imported=importSTL(result.buffer);
  assert.ok(imported.triangles>0);
  assert.deepEqual(nodes,original,'repairs must leave editable source objects intact');
});
test('project mesh with misleading dimensional normalization is rejected',()=>{const mesh={vertices:primitive('box').vertices.map(v=>v*2),triangles:primitive('box').triangles};assert.throws(()=>combine([node('mesh',{mesh})]),/normalized/)});

test('hole preview matches committed cut volume without changing editable sources',()=>{
  const solid=node('box',{id:'solid'}),hole=node('cylinder',{id:'hole',size:[8,8,30],hole:true});
  const nodes=[solid,hole],before=structuredClone(nodes),cuts=previewCuts(nodes);
  assert.equal(cuts.length,1);assert.equal(cuts[0].id,'solid');
  near(8000-cuts[0].removedVolume,combine(nodes).stats.volume,1e-5);
  assert.ok(cuts[0].mesh.triangles.length>0);assert.deepEqual(nodes,before);
});
test('hole preview handles fully removed solids, disjoint holes, and multiple solids',()=>{
  const solid=node('box',{id:'solid'}),far=node('box',{id:'far',position:[80,0,10]});
  const hole=node('box',{id:'hole',size:[30,30,30],hole:true});
  const cuts=previewCuts([solid,far,hole]);assert.equal(cuts.length,1);assert.ok(cuts[0].mesh.triangles.length>0);near(cuts[0].removedVolume,8000);
  assert.deepEqual(previewCuts([far,hole]),[]);assert.deepEqual(previewCuts([solid]),[]);
});

test('paraboloid has a parabolic profile, a flat base, and the expected solid volume',()=>{
  for(const segments of [24,64,128,256]){
    const mesh=primitive('paraboloid',segments);
    for(let i=0;i<mesh.vertices.length;i+=3){
      const [x,y,z]=mesh.vertices.slice(i,i+3);
      if(Math.abs(z+.5)>1e-6)near(z,.5-4*(x*x+y*y),1e-6);
    }
    const result=combine([node('paraboloid',{size:[20,20,20],segments})],'stl');
    const exported=inspectSTL(result.buffer);
    assert.deepEqual(exported.size,[20,20,20]);near(exported.min[2],0);
    assert.ok(Math.abs(exported.volume-Math.PI*100*20/2)/(Math.PI*100*20/2)<.03);
  }
});
test('paraboloids can be holes and survive project validation',()=>{
  const solid=node('box',{id:'solid'}),hole=node('paraboloid',{id:'cut',size:[10,10,24],hole:true});
  const project={format:'dadcad',version:1,units:'mm',nodes:[solid,hole]};
  validateProject(JSON.parse(JSON.stringify(project)));
  const cut=combine(project.nodes);assert.ok(cut.stats.volume>0&&cut.stats.volume<8000);
});

function previewVolume(mesh){
  let volume=0;
  for(let i=0;i<mesh.triangles.length;i+=3){
    const [a,b,c]=mesh.triangles.slice(i,i+3).map(index=>mesh.vertices.slice(index*3,index*3+3));
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
  }
  return volume;
}
test('preview mesh is the overlapping material, not the remaining solid or the full cutter',()=>{
  const solid=node('box',{id:'solid'}),hole=node('box',{id:'hole',hole:true,position:[15,0,10]});
  const [cut]=previewCuts([solid,hole]);
  near(cut.removedVolume,2000);near(previewVolume(cut.mesh),2000);
  const xs=cut.mesh.vertices.filter((_,i)=>i%3===0);
  near(Math.min(...xs),5);near(Math.max(...xs),10);
  near(combine([solid,hole]).stats.volume,6000);
});
test('rotated curved holes preview the exact volume that grouping removes',()=>{
  const solids=[node('box',{id:'a'}),node('hex',{id:'b',position:[24,0,10],rotation:[0,0,23]})];
  const holes=[node('cylinder',{id:'h1',hole:true,size:[16,16,40],position:[8,0,10],rotation:[18,24,12]}),node('sphere',{id:'h2',hole:true,size:[14,14,14],position:[24,0,10]})];
  const cuts=previewCuts([...solids,...holes]);assert.equal(cuts.length,2);
  for(const cut of cuts){
    const solid=solids.find(n=>n.id===cut.id);
    near(previewVolume(cut.mesh),cut.removedVolume,.002);
    near(combine([solid]).stats.volume-combine([solid,...holes]).stats.volume,cut.removedVolume,.002);
  }
});

test('grouping holes with solid objects calculates exact remaining bounds without cutter bounds',()=>{
  const solid=node('box',{id:'s',size:[30,30,10],position:[0,0,5]});
  const hole=node('paraboloid',{id:'h',size:[25,25,30],position:[-15,0,10],hole:true});
  const res=combine([solid,hole]);
  assert.ok(res.stats.min[0]>=-15);
  assert.ok(res.size[0]<=30);
  assert.ok(res.stats.size[0]<=30);
  near(res.stats.size[0],res.size[0]);
  near(res.stats.size[1],res.size[1]);
  near(res.stats.size[2],res.size[2]);
});

test('hole coplanar with solid base cuts through completely without leaving a thin uncut bottom',()=>{
  const box=node('box',{size:[40,40,10],position:[0,0,5]});
  const hole=node('paraboloid',{size:[30,30,20],position:[-10,-10,10],hole:true});
  const res=combine([box,hole]);
  assert.ok(res.stats.volume < 16000);
  assert.ok(res.stats.min[2] >= 0);
  // Ensure through cut doesn't leave zero-thickness or coplanar uncut bottom faces inside cutter
  const verts = res.mesh.vertices, tris = res.mesh.triangles;
  for(let i=0; i<tris.length; i+=3) {
    const a = tris[i]*3, b = tris[i+1]*3, c = tris[i+2]*3;
    const za = verts[a+2]*res.size[2]+res.center[2], zb = verts[b+2]*res.size[2]+res.center[2], zc = verts[c+2]*res.size[2]+res.center[2];
    if(Math.abs(za) < 1e-4 && Math.abs(zb) < 1e-4 && Math.abs(zc) < 1e-4) {
      const xa = (verts[a]+verts[b]+verts[c])/3 * res.size[0] + res.center[0];
      const ya = (verts[a+1]+verts[b+1]+verts[c+1])/3 * res.size[1] + res.center[1];
      assert.ok(Math.hypot(xa - (-10), ya - (-10)) > 5);
    }
  }
});

import * as THREE from 'three';
import {runInNewContext} from 'node:vm';
import {resizeWorldNode} from '../src/ruler.js';

const factory=readFileSync(new URL('../src/app.js',import.meta.url),'utf8').match(/^function newNode.*$/m)[0];
const newShape=runInNewContext('('+factory+')',{crypto:globalThis.crypto});
const makeShape=(...args)=>structuredClone(newShape(...args));
function renderedPoints(n){
  const vertices=(n.mesh||primitive(n.type,n.segments)).vertices;
  const object=new THREE.Object3D();
  object.position.fromArray(n.position);
  object.rotation.set(...n.rotation.map(v=>v*Math.PI/180),'ZYX');
  object.scale.fromArray(n.size);
  object.updateMatrix();
  return Array.from({length:vertices.length/3},(_,i)=>new THREE.Vector3().fromArray(vertices,i*3).applyMatrix4(object.matrix));
}
test('default hex has six equal sides and its rotated through cut matches preview and STL',()=>{
  const hole=makeShape('hex',{hole:true,rotation:[0,0,23]});
  const rim=renderedPoints(hole).filter(p=>p.z===20).sort((a,b)=>Math.atan2(a.y,a.x)-Math.atan2(b.y,b.x));
  assert.equal(rim.length,6);
  rim.forEach((p,i)=>near(p.distanceTo(rim[(i+1)%6]),10));
  const parts=[node('box',{size:[40,40,20]}),hole],removed=150*Math.sqrt(3)*20;
  near(previewCuts(parts)[0].removedVolume,removed,.001);
  near(inspectSTL(combine(parts,'stl').buffer).volume,32000-removed,.002);
  const vertices=combine(parts,'raw').mesh.vertices;
  for(const p of rim)assert.ok(vertices.some((v,i)=>i%3===0&&p.distanceTo(new THREE.Vector3().fromArray(vertices,i))<1e-5));
});
test('near-bottom cutters preserve the designed floor and do not extend other holes',()=>{
  const parts=[node(),node('hex',{id:'a',hole:true,size:[5,4,10],position:[-5,0,5.1],rotation:[0,0,31]}),
    node('box',{id:'b',hole:true,size:[3,4,5],position:[5,0,12]})];
  near(previewCuts(parts)[0].removedVolume,210);
  near(combine(parts).stats.volume,7790);
});
for(const type of ['box','hex','sphere','torus','cone','cylinder','paraboloid','wedge']){
  test(type+' preserves geometry through compound rotation and world-axis scaling',()=>{
    const n=makeShape(type,{segments:32,size:[13,21,9]});
    const volume=combine([n]).stats.volume;
    n.rotation=[37,-19,53];
    const expected=renderedPoints(n),result=combine([n],'raw');
    near(result.stats.volume,volume,.001);
    const v=result.mesh.vertices;
    for(let i=0;i<v.length;i+=3){
      const p=new THREE.Vector3().fromArray(v,i);
      assert.ok(expected.some(q=>q.distanceTo(p)<1e-5));
    }
    const raw=primitive(type,n.segments),g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(raw.vertices,3));
    g.setIndex(raw.triangles);
    const anchor=[2,-4,6],factors=[1.5,.7,1.2];
    const resized=resizeWorldNode(n,g,anchor,factors);
    renderedPoints(resized).forEach((p,i)=>p.toArray().forEach((x,j)=>
      near(x,anchor[j]+(expected[i].getComponent(j)-anchor[j])*factors[j])));
    near(combine([resized]).stats.volume,volume*1.5*.7*1.2,.002);
  });
}
