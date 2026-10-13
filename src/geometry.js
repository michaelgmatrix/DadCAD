import Module from 'manifold-3d';

let wasm;
const primitiveCache = new Map();
export async function initGeometry(wasmBinary) {
  wasm = await Module(wasmBinary ? {wasmBinary, locateFile:()=> 'manifold.wasm'} : {});
  wasm.setup();
}
const own = (list, obj) => (list.push(obj), obj);
const finite = x => typeof x === 'number' && Number.isFinite(x);
export function validateNode(n) {
  if (!n || !['box','cylinder','sphere','cone','wedge','torus','hex','mesh','group'].includes(n.type)) throw Error('Unsupported shape.');
  for (const k of ['size','position','rotation']) if (!Array.isArray(n[k]) || n[k].length !== 3 || !n[k].every(finite)) throw Error(`Invalid ${k}.`);
  if (n.size.some(x => x < 0.01 || x > 10000)) throw Error('Dimensions must be between 0.01 and 10,000 mm.');
  if (n.position.some(x => Math.abs(x) > 100000)) throw Error('Position exceeds the supported ±100,000 mm range.');
  if (!Number.isInteger(n.segments) || n.segments < 12 || n.segments > 128 || n.segments % 4) throw Error('Curve resolution must be a multiple of four from 12 to 128.');
  if (['mesh','group'].includes(n.type)) {
    validateMesh(n.mesh);
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    n.mesh.vertices.forEach((v,i)=>{min[i%3]=Math.min(min[i%3],v);max[i%3]=Math.max(max[i%3],v)});
    if(min.some(v=>Math.abs(v+.5)>1e-5)||max.some(v=>Math.abs(v-.5)>1e-5))throw Error('Project mesh must use normalized, centered coordinates.');
  }
}
export function validateMesh(m) {
  if (!m || !Array.isArray(m.vertices) || !Array.isArray(m.triangles) || m.vertices.length < 12 || m.vertices.length % 3 || m.triangles.length < 12 || m.triangles.length % 3 || m.triangles.length > 1500000) throw Error('Invalid mesh or more than 500,000 triangles.');
  if (!m.vertices.every(finite) || !m.triangles.every(i => Number.isInteger(i) && i >= 0 && i < m.vertices.length / 3)) throw Error('Invalid mesh coordinates or indices.');
}
function readMesh(solid) {
  const m = solid.getMesh();
  const vertices=[];
  for (let i=0; i<m.vertProperties.length; i+=m.numProp) vertices.push(m.vertProperties[i],m.vertProperties[i+1],m.vertProperties[i+2]);
  return {vertices, triangles:Array.from(m.triVerts)};
}
function fromMesh(data) {
  const m = new wasm.Mesh({numProp:3, vertProperties:new Float32Array(data.vertices),triVerts:new Uint32Array(data.triangles)});
  m.merge();
  return new wasm.Manifold(m);
}
function check(s) {
  if (s.status() !== 'NoError') throw Error(`Geometry rejected: ${s.status()}. Use a closed, consistently oriented mesh.`);
  if (s.isEmpty() || !(s.volume() > 0)) throw Error('The operation produced no positive solid volume.');
  return s;
}
export function normalizeMesh(data) {
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
  data.vertices.forEach((v,i)=>{const a=i%3;min[a]=Math.min(min[a],v);max[a]=Math.max(max[a],v)});
  const size=max.map((v,i)=>v-min[i]), center=max.map((v,i)=>(v+min[i])/2);
  if (size.some(x=>x<0.01)) throw Error('Mesh has a dimension below 0.01 mm.');
  return {mesh:{vertices:data.vertices.map((v,i)=>(v-center[i%3])/size[i%3]),triangles:data.triangles},size,center};
}
export function primitive(type,segments=64) {
  const key=type+segments;
  if (primitiveCache.has(key)) return primitiveCache.get(key);
  const M=wasm.Manifold, C=wasm.CrossSection, held=[];
  try {
    let s;
    if (type==='box') s=own(held,M.cube([1,1,1],true));
    if (type==='cylinder'||type==='cone'||type==='hex') s=own(held,M.cylinder(1,0.5,type==='cone'?0:0.5,type==='hex'?6:segments,true));
    if (type==='sphere') s=own(held,M.sphere(0.5,segments));
    if (type==='wedge') {
      const c=own(held,new C([[0,0],[1,0],[0,1]]));
      const ex=own(held,c.extrude(1));
      s=own(held,ex.rotate([90,0,0]));
    }
    if (type==='torus') {
      const c=own(held,C.circle(0.15,Math.max(12,segments/2)));
      const t=own(held,c.translate([0.35,0]));
      s=own(held,t.revolve(segments));
    }
    if (!s) throw Error('Unknown primitive.');
    check(s);
    const normalized=normalizeMesh(readMesh(s)).mesh;
    primitiveCache.set(key,normalized);
    return normalized;
  } finally { held.reverse().forEach(s=>s.delete()); }
}
function evaluate(n,held) {
  validateNode(n);
  const s=own(held,fromMesh(n.mesh || primitive(n.type,n.segments)));
  check(s);
  const scaled=own(held,s.scale(n.size));
  const rotated=own(held,scaled.rotate(n.rotation));
  return own(held,rotated.translate(n.position));
}
export function combine(nodes, format='mesh') {
  if (!Array.isArray(nodes)||!nodes.length||nodes.length>300) throw Error('Choose between 1 and 300 objects.');
  const held=[];
  try {
    const solids=[],holes=[];
    for(const n of nodes) (n.hole?holes:solids).push(evaluate(n,held));
    if (!solids.length) throw Error('Select at least one solid. Hole objects cannot be exported alone.');
    let result=own(held,wasm.Manifold.union(solids));
    if(holes.length) {
      const h=own(held,wasm.Manifold.union(holes));
      result=own(held,result.subtract(h));
    }
    check(result);
    const mesh=readMesh(result), bounds=result.boundingBox();
    checkClosedEdges(mesh);
    const stats={min:bounds.min,max:bounds.max,size:bounds.max.map((v,i)=>v-bounds.min[i]),volume:result.volume(),triangles:mesh.triangles.length/3};
    const parts=result.decompose();stats.shells=parts.length;parts.forEach(p=>p.delete());
    if(format==='stl') return {stats,buffer:writeSTL(mesh)};
    if(format==='obj') return {stats,text:writeOBJ(mesh)};
    return {stats,...normalizeMesh(mesh)};
  } finally {held.reverse().forEach(s=>s.delete());}
}
export function checkClosedEdges({vertices:v,triangles:t}) {
  // STL has no vertex indices. Weld by the exact coordinates written to the file,
  // then require two oppositely oriented faces per edge. This also rejects
  // solids that meet only along an edge, which an indexed mesh can disguise.
  const unique=new Map(), ids=[];
  for(let i=0;i<v.length;i+=3){const key=`${Math.fround(v[i])},${Math.fround(v[i+1])},${Math.fround(v[i+2])}`;if(!unique.has(key))unique.set(key,unique.size);ids.push(unique.get(key))}
  const edges=new Map(),rings=Array.from({length:unique.size},()=>[]);
  for(let i=0;i<t.length;i+=3){const a=ids[t[i]],b=ids[t[i+1]],c=ids[t[i+2]];rings[a].push(b,c);rings[b].push(c,a);rings[c].push(a,b);if(a===b||b===c||c===a)throw Error('A triangle collapses at STL coordinate precision. Increase the feature size.');for(const [x,y]of [[a,b],[b,c],[c,a]]){const key=x<y?x+','+y:y+','+x,value=edges.get(key)||[0,0];value[0]++;value[1]+=x<y?1:-1;edges.set(key,value)}}
  for(const [count,balance]of edges.values())if(count!==2||balance!==0)throw Error('Export has non-manifold edges. Separate touching parts or overlap them to make a solid join.');
  for(const ring of rings){if(!ring.length)continue;const next=new Map();for(let i=0;i<ring.length;i+=2)next.set(ring[i],ring[i+1]);const start=ring[0];let current=start,count=0;do{current=next.get(current);count++}while(current!==start&&current!==undefined&&count<=next.size);if(count!==next.size||current!==start)throw Error('Export has a non-manifold vertex. Separate point-touching parts or overlap them.');}
}
export function writeSTL(mesh) {
  const {vertices:v,triangles:t}=mesh, buffer=new ArrayBuffer(84+t.length/3*50), d=new DataView(buffer);
  const header=new TextEncoder().encode('ThinkerCAD | coordinates in millimeters | Z up');
  new Uint8Array(buffer,0,header.length).set(header);d.setUint32(80,t.length/3,true);
  for(let i=0,o=84;i<t.length;i+=3,o+=50) {
    const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
    const u=[v[b]-v[a],v[b+1]-v[a+1],v[b+2]-v[a+2]],w=[v[c]-v[a],v[c+1]-v[a+1],v[c+2]-v[a+2]];
    const n=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]],len=Math.hypot(...n);
    if(!len) throw Error('Degenerate export triangle.');
    n.forEach((x,k)=>d.setFloat32(o+k*4,x/len,true));
    [a,b,c].forEach((idx,j)=>{for(let k=0;k<3;k++) d.setFloat32(o+12+j*12+k*4,v[idx+k],true)});
  }
  return buffer;
}
export function writeOBJ({vertices:v,triangles:t}) {
  // A proper rotation (x,y,z) -> (x,z,-y), determinant +1, preserves winding.
  const lines=['# ThinkerCAD — units: meters; Y up; right-handed OBJ','o ThinkerCAD'];
  for(let i=0;i<v.length;i+=3) lines.push(`v ${v[i]/1000} ${v[i+2]/1000} ${-v[i+1]/1000}`);
  for(let i=0;i<t.length;i+=3) lines.push(`f ${t[i]+1} ${t[i+1]+1} ${t[i+2]+1}`);
  return lines.join('\n')+'\n';
}
export function importSTL(buffer,scale=1) {
  if(![1,25.4,1000].includes(scale)) throw Error('Unsupported import units.');
  if(buffer.byteLength>30000000) throw Error('STL limit is 30 MB.');
  const d=new DataView(buffer),vertices=[],triangles=[];
  const count=buffer.byteLength>=84?d.getUint32(80,true):0;
  if(count>0 && 84+count*50===buffer.byteLength) {
    if(count>500000) throw Error('STL limit is 500,000 triangles.');
    for(let i=0;i<count;i++) for(let j=0;j<9;j++) vertices.push(d.getFloat32(84+i*50+12+j*4,true)*scale);
  } else {
    const text=new TextDecoder().decode(buffer);
    if(!/^\s*solid\b/i.test(text)||! /endsolid\b/i.test(text)) throw Error('Not a supported binary or ASCII STL.');
    const re=/\bvertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;
    for(const m of text.matchAll(re)) vertices.push(...m.slice(1).map(v=>Number(v)*scale));
  }
  if(vertices.length%9) throw Error('Incomplete STL triangles.');
  for(let i=0;i<vertices.length/3;i++)triangles.push(i);
  const data={vertices,triangles};validateMesh(data);
  let s=fromMesh(data);
  try {check(s);return {...normalizeMesh(readMesh(s)),triangles:s.numTri()};}
  finally{s.delete()}
}
export function validateProject(project) {
  if(project?.format!=='thinkercad'||project.version!==1||project.units!=='mm'||!Array.isArray(project.nodes)||project.nodes.length>300) throw Error('Not a supported ThinkerCAD project.');
  const ids=new Set();
  for(const n of project.nodes){validateNode(n);if(typeof n.id!=='string'||ids.has(n.id))throw Error('Invalid or duplicate object ID.');ids.add(n.id);if(n.sources){if(!Array.isArray(n.sources)||n.sources.length>300||!n.sources.length)throw Error('Invalid group sources.');for(const k of ['sourceSize','sourceCenter'])if(!Array.isArray(n[k])||n[k].length!==3||!n[k].every(finite))throw Error('Invalid group transform.');if(n.sourceSize.some(v=>v<.01||v>10000))throw Error('Invalid source dimensions.');for(const s of n.sources){validateNode(s);if(s.sources)throw Error('Nested source groups are not supported.');}}}
  return project;
}
