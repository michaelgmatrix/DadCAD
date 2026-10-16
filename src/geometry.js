import Module from 'manifold-3d';
import {worldMesh,sharpEdges,edgeCutPlanes} from './edge-treatment.js';

let wasm;
const primitiveCache = new Map();
export async function initGeometry(wasmBinary) {
  wasm = await Module(wasmBinary ? {wasmBinary, locateFile:()=> 'manifold.wasm'} : {});
  wasm.setup();
}
const own = (list, obj) => (list.push(obj), obj);
const finite = x => typeof x === 'number' && Number.isFinite(x);
export function validateNode(n) {
  if (!n || !['box','cylinder','sphere','cone','paraboloid','wedge','torus','hex','mesh','group'].includes(n.type)) throw Error('Unsupported shape.');
  for (const k of ['size','position','rotation']) if (!Array.isArray(n[k]) || n[k].length !== 3 || !n[k].every(finite)) throw Error(`Invalid ${k}.`);
  if (n.size.some(x => x < 0.01 || x > 10000)) throw Error('Dimensions must be between 0.01 and 10,000 mm.');
  if (n.position.some(x => Math.abs(x) > 100000)) throw Error('Position exceeds the supported ±100,000 mm range.');
  if (!Number.isInteger(n.segments) || n.segments < 12 || n.segments > 256 || n.segments % 4) throw Error('Curve resolution must be a multiple of four from 12 to 256.');
  if(n.sourceTransform&&(!Array.isArray(n.sourceTransform)||n.sourceTransform.length!==16||!n.sourceTransform.every(finite)))throw Error('Invalid group source transform.');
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
  const triVerts = m.triVerts;
  const numProp = m.numProp;
  const vertProp = m.vertProperties;
  const remap = new Int32Array(vertProp.length / numProp).fill(-1);
  const vertices = [];
  const triangles = [];
  for (let i = 0; i < triVerts.length; i++) {
    const oldIdx = triVerts[i];
    let newIdx = remap[oldIdx];
    if (newIdx === -1) {
      newIdx = vertices.length / 3;
      remap[oldIdx] = newIdx;
      vertices.push(vertProp[oldIdx * numProp], vertProp[oldIdx * numProp + 1], vertProp[oldIdx * numProp + 2]);
    }
    triangles.push(newIdx);
  }
  return {vertices, triangles};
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
function checkedOutput(solid,held) {
  let mesh=readMesh(solid);
  try {checkClosedEdges(mesh);return {solid,mesh};}
  catch(error) {
    if(error.code!=='COORDINATE_PRECISION')throw error;
    const before=solid.boundingBox();
    const tolerance=Math.max(1e-7,...before.min.map(Math.abs),...before.max.map(Math.abs))*2**-22;
    // getMesh rounds positions to float32. Reconstruct with its merge/topology
    // metadata so Manifold can collapse the resulting zero-length edges safely.
    // Merely skipping those triangles can leave holes or lose entire features.
    let repaired=own(held,new wasm.Manifold(solid.getMesh()));
    check(repaired);mesh=readMesh(repaired);
    try {checkClosedEdges(mesh);}
    catch(roundingError) {
      if(roundingError.code!=='COORDINATE_PRECISION')throw roundingError;
      // Rounded, almost-coplanar faces can retain collinear slivers after a
      // mesh round-trip. Simplify the original solid within the coordinate
      // precision budget, then round-trip again to remove collapsed edges.
      const simplified=own(held,solid.simplify(tolerance));check(simplified);
      repaired=own(held,new wasm.Manifold(simplified.getMesh()));
      check(repaired);mesh=readMesh(repaired);checkClosedEdges(mesh);
    }
    const after=repaired.boundingBox();
    const partsBefore=solid.decompose(),partsAfter=repaired.decompose();
    const sameShells=partsBefore.length===partsAfter.length;
    partsBefore.forEach(p=>p.delete());partsAfter.forEach(p=>p.delete());
    if(!sameShells||solid.genus()!==repaired.genus()
      ||before.min.some((v,i)=>Math.abs(v-after.min[i])>tolerance)
      ||before.max.some((v,i)=>Math.abs(v-after.max[i])>tolerance)
      ||Math.abs(solid.volume()-repaired.volume())>solid.surfaceArea()*tolerance)throw error;
    return {solid:repaired,mesh};
  }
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
    if (type==='paraboloid') {
      // Closed solid z = 0.5 - 4r²: rounded apex above a flat circular base.
      const rings=Math.max(8,segments/4),vertices=[0,0,.5],triangles=[];
      for(let ring=1;ring<=rings;ring++){
        const radius=.5*ring/rings,z=.5-4*radius*radius;
        for(let j=0;j<segments;j++){const angle=2*Math.PI*j/segments;vertices.push(radius*Math.cos(angle),radius*Math.sin(angle),z);}
      }
      for(let j=0;j<segments;j++)triangles.push(0,1+j,1+(j+1)%segments);
      for(let ring=1;ring<rings;ring++)for(let j=0;j<segments;j++){
        const a=1+(ring-1)*segments+j,b=1+ring*segments+j,c=1+ring*segments+(j+1)%segments,d=1+(ring-1)*segments+(j+1)%segments;
        triangles.push(a,b,c,a,c,d);
      }
      const bottom=vertices.length/3;vertices.push(0,0,-.5);
      for(let j=0;j<segments;j++)triangles.push(bottom,1+(rings-1)*segments+(j+1)%segments,1+(rings-1)*segments+j);
      s=own(held,fromMesh({vertices,triangles}));
    }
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
      let h=own(held,wasm.Manifold.union(holes));
      const sb=result.boundingBox(), hb=h.boundingBox();
      if(hb.min[2] >= sb.min[2] - 0.05 && hb.min[2] <= sb.min[2] + 0.15) {
        h = own(held, wasm.Manifold.union([h, own(held, h.translate([0, 0, -0.2]))]));
      }
      result=own(held,result.subtract(h));
    }
    check(result);
    const output=checkedOutput(result,held);result=output.solid;
    const mesh=output.mesh, bounds=result.boundingBox();
    const stats={min:bounds.min,max:bounds.max,size:bounds.max.map((v,i)=>v-bounds.min[i]),volume:result.volume(),triangles:mesh.triangles.length/3};
    const parts=result.decompose();stats.shells=parts.length;parts.forEach(p=>p.delete());
    if(format==='stl') return {stats,buffer:writeSTL(mesh)};
    if(format==='obj') return {stats,text:writeOBJ(mesh)};
    if(format==='glb'||format==='gltf'||format==='raw') return {stats,mesh};
    return {stats,...normalizeMesh(mesh)};
  } finally {held.reverse().forEach(s=>s.delete());}
}
// Preview only the material inside both a solid and the cutters.
// Actual subtraction remains in combine(), for grouping and export.
export function previewCuts(nodes) {
  const held=[];
  try {
    const holes=nodes.filter(n=>n.hole).map(n=>evaluate(n,held));
    if(!holes.length)return [];
    const cutter=own(held,wasm.Manifold.union(holes)), hb=cutter.boundingBox(), cuts=[];
    for(const node of nodes.filter(n=>!n.hole)) {
      const solid=evaluate(node,held), sb=solid.boundingBox();
      if(sb.min.some((v,i)=>v>=hb.max[i]||sb.max[i]<=hb.min[i]))continue;
      let effectiveCutter = cutter;
      if(hb.min[2] >= sb.min[2] - 0.05 && hb.min[2] <= sb.min[2] + 0.15) {
        effectiveCutter = own(held, wasm.Manifold.union([cutter, own(held, cutter.translate([0, 0, -0.2]))]));
      }
      const result=own(held,solid.intersect(effectiveCutter));
      if(result.status()!=='NoError')throw Error('Could not calculate the hole intersection.');
      const removed=result.volume();
      if(removed<=Math.max(1e-10,solid.volume()*1e-10))continue;
      cuts.push({id:node.id,mesh:readMesh(result),removedVolume:removed});
    }
    return cuts;
  } finally {held.reverse().forEach(s=>s.delete());}
}

export function checkClosedEdges({vertices,triangles:t}) {
  // STL has no vertex indices. Weld by the exact coordinates written to the file,
  // then require two oppositely oriented faces per edge. This also rejects
  // solids that meet only along an edge, which an indexed mesh can disguise.
  const v=vertices.map(Math.fround),unique=new Map(), ids=[];
  for(let i=0;i<v.length;i+=3){const key=`${v[i]},${v[i+1]},${v[i+2]}`;if(!unique.has(key))unique.set(key,unique.size);ids.push(unique.get(key))}
  const edges=new Map(),rings=Array.from({length:unique.size},()=>[]);
  for(let i=0;i<t.length;i+=3){
    const a=ids[t[i]],b=ids[t[i+1]],c=ids[t[i+2]],ai=t[i]*3,bi=t[i+1]*3,ci=t[i+2]*3;
    const ux=v[bi]-v[ai],uy=v[bi+1]-v[ai+1],uz=v[bi+2]-v[ai+2],wx=v[ci]-v[ai],wy=v[ci+1]-v[ai+1],wz=v[ci+2]-v[ai+2];
    if(a===b||b===c||c===a||Math.hypot(uy*wz-uz*wy,uz*wx-ux*wz,ux*wy-uy*wx)===0){
      const error=Error('A feature collapses at STL coordinate precision and cannot be repaired safely. Increase the feature size or move the model closer to the origin.');
      error.code='COORDINATE_PRECISION';throw error;
    }
    rings[a].push(b,c);rings[b].push(c,a);rings[c].push(a,b);
    for(const [x,y]of [[a,b],[b,c],[c,a]]){const key=x<y?x+','+y:y+','+x,value=edges.get(key)||[0,0];value[0]++;value[1]+=x<y?1:-1;edges.set(key,value)}
  }
  for(const [count,balance]of edges.values())if(count!==2||balance!==0)throw Error('Export has non-manifold edges. Separate touching parts or overlap them to make a solid join.');
  for(const ring of rings){if(!ring.length)continue;const next=new Map();for(let i=0;i<ring.length;i+=2)next.set(ring[i],ring[i+1]);const start=ring[0];let current=start,count=0;do{current=next.get(current);count++}while(current!==start&&current!==undefined&&count<=next.size);if(count!==next.size||current!==start)throw Error('Export has a non-manifold vertex. Separate point-touching parts or overlap them.');}
}
export function writeSTL(mesh) {
  const v=mesh.vertices.map(Math.fround),t=mesh.triangles;
  checkClosedEdges({vertices:v,triangles:t});
  const buffer=new ArrayBuffer(84+t.length/3*50), d=new DataView(buffer);
  const header=new TextEncoder().encode('DadCAD | coordinates in millimeters | Z up');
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
  const lines=['# DadCAD — units: meters; Y up; right-handed OBJ','o DadCAD'];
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
  if(!['dadcad','thinkercad'].includes(project?.format)||project.version!==1||project.units!=='mm'||!Array.isArray(project.nodes)||project.nodes.length>300) throw Error('Not a supported DadCAD project.');
  const ids=new Set();
  function checkSources(sources){
    if(!Array.isArray(sources)||sources.length>300||!sources.length)throw Error('Invalid group sources.');
    for(const s of sources){
      validateNode(s);
      if(s.sources){
        for(const k of ['sourceSize','sourceCenter'])if(!Array.isArray(s[k])||s[k].length!==3||!s[k].every(finite))throw Error('Invalid group transform.');
        if(s.sourceSize.some(v=>v<.01||v>10000))throw Error('Invalid source dimensions.');
        checkSources(s.sources);
      }
    }
  }
  for(const n of project.nodes){
    validateNode(n);
    if(typeof n.id!=='string'||ids.has(n.id))throw Error('Invalid or duplicate object ID.');
    ids.add(n.id);
    if(n.sources){
      for(const k of ['sourceSize','sourceCenter'])if(!Array.isArray(n[k])||n[k].length!==3||!n[k].every(finite))throw Error('Invalid group transform.');
      if(n.sourceSize.some(v=>v<.01||v>10000))throw Error('Invalid source dimensions.');
      checkSources(n.sources);
    }
  }
  return project;
}

export function treatEdges(node,edgeIds,kind,amount,segments=12){
  validateNode(node);
  if(!Array.isArray(edgeIds)||!edgeIds.length||edgeIds.length>128)throw Error('Choose between 1 and 128 edges.');
  const mesh=worldMesh(node,node.mesh||primitive(node.type,node.segments)),edges=sharpEdges(mesh),held=[];
  try{
    let result=own(held,fromMesh(mesh));check(result);
    for(const id of new Set(edgeIds)){
      const edge=edges[id];if(!edge)throw Error('An edge is no longer available. Select it again.');
      for(const plane of edgeCutPlanes(mesh,edge,kind,amount,segments)){
        result=own(held,result.trimByPlane(plane.normal.map(v=>-v),-plane.offset));check(result);
      }
    }
    const checked=checkedOutput(result,held),output=checked.mesh;result=checked.solid;
    return {...normalizeMesh(output),volume:result.volume()};
  }finally{held.reverse().forEach(s=>s.delete());}
}
export function getDuplicateName(sourceName, existingNames = []) {
  const clean = (sourceName || 'Object').replace(/(?:\s+copy)+$/i, '').trim() || 'Object';
  let base = clean, startNum = 2;
  const match = clean.match(/^(.*?)\s+(\d+)$/);
  if (match && match[1].trim()) {
    base = match[1].trim();
    startNum = parseInt(match[2], 10) + 1;
  }
  const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const numRegex = new RegExp(`^${esc}\\s+(\\d+)$`, 'i');
  const exactRegex = new RegExp(`^${esc}$`, 'i');
  const used = new Set();
  for (const name of existingNames) {
    if (!name) continue;
    const m = name.match(numRegex);
    if (m) used.add(parseInt(m[1], 10));
    else if (exactRegex.test(name)) used.add(1);
  }
  let counter = startNum;
  while (used.has(counter)) counter++;
  return `${base} ${counter}`;
}
