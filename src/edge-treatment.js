// Edge topology and cutting planes shared by the worker and the editor.
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>mul(a,1/Math.hypot(...a));
export function worldMesh(node,mesh){
  const [rx,ry,rz]=node.rotation.map(v=>v*Math.PI/180);
  const vertices=[];
  for(let i=0;i<mesh.vertices.length;i+=3){
    let [x,y,z]=mesh.vertices.slice(i,i+3).map((v,k)=>v*node.size[k]);
    [y,z]=[y*Math.cos(rx)-z*Math.sin(rx),y*Math.sin(rx)+z*Math.cos(rx)];
    [x,z]=[x*Math.cos(ry)+z*Math.sin(ry),-x*Math.sin(ry)+z*Math.cos(ry)];
    [x,y]=[x*Math.cos(rz)-y*Math.sin(rz),x*Math.sin(rz)+y*Math.cos(rz)];
    vertices.push(x+node.position[0],y+node.position[1],z+node.position[2]);
  }
  return {vertices,triangles:mesh.triangles};
}
export function sharpEdges(mesh){
  const points=[],ids=[],weld=new Map(),edges=new Map();
  for(let i=0;i<mesh.vertices.length;i+=3){const p=mesh.vertices.slice(i,i+3),key=p.map(v=>v.toFixed(6)).join(',');if(!weld.has(key)){weld.set(key,points.length);points.push(p)}ids.push(weld.get(key));}
  for(let i=0;i<mesh.triangles.length;i+=3){const face=mesh.triangles.slice(i,i+3).map(v=>ids[v]),[a,b,c]=face.map(v=>points[v]);const normal=norm(cross(sub(b,a),sub(c,a)));if(!normal.every(Number.isFinite))continue;
    for(let j=0;j<3;j++){const a=face[j],b=face[(j+1)%3],key=[a,b].sort((a,b)=>a-b).join(',');if(!edges.has(key))edges.set(key,{a:points[a],b:points[b],faces:[]});edges.get(key).faces.push({normal,other:points[face[(j+2)%3]]});}
  }
  const candidates=[];
  for(const edge of edges.values()){
    if(edge.faces.length!==2)continue;
    const [f,g]=edge.faces,c=dot(f.normal,g.normal);
    if(c>Math.cos(15*Math.PI/180)||c<-.9999)continue;
    // Only outward convex edges; concave fillets require a different construction.
    if(dot(f.normal,sub(g.other,edge.a))>1e-6)continue;
    const normals=[f.normal,g.normal].sort((a,b)=>a.join(',').localeCompare(b.join(',')));
    candidates.push({a:edge.a,b:edge.b,normals,order:candidates.length});
  }
  if(candidates.length>4096)throw Error('This mesh has too many sharp edges. Use a simpler source shape for edge editing.');
  // Bucket by face normals so unrelated edges never trigger a quadratic merge scan.
  const buckets=new Map(),all=[];
  for(const edge of candidates){const key=edge.normals.flat().map(v=>v.toFixed(6)).join(',');if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(edge);}
  for(const bucket of buckets.values()){
  const merged=[];
  for(const edge of bucket){
    let current=edge,again=true;
    while(again){again=false;for(let i=0;i<merged.length;i++){
      const other=merged[i];if(!current.normals.every((n,k)=>dot(n,other.normals[k])>1-1e-8))continue;
      const endpoints=[current.a,current.b,other.a,other.b];let shared=false;
      for(const p of [current.a,current.b])for(const q of [other.a,other.b])if(Math.hypot(...sub(p,q))<1e-6)shared=true;
      if(!shared)continue;
      let best=[current.a,current.b],length=0;for(const p of endpoints)for(const q of endpoints){const d=Math.hypot(...sub(p,q));if(d>length){length=d;best=[p,q]}}
      current={...current,a:best[0],b:best[1],order:Math.min(current.order,other.order)};merged.splice(i,1);again=true;break;
    }}merged.push(current);
  }
  all.push(...merged);
  }
  return all.sort((a,b)=>a.order-b.order).map((e,id)=>({...e,id,length:Math.hypot(...sub(e.a,e.b))}));
}
export function edgeCutPlanes(mesh,edge,kind,amount,segments=12){
  if(!['bevel','chamfer'].includes(kind)||!Number.isFinite(amount)||amount<=0)throw Error('Enter a positive edge amount in millimeters.');
  if(!Number.isInteger(segments)||segments<2||segments>32)throw Error('Bevel smoothness must be 2–32 segments.');
  const [n1,n2]=edge.normals,c=dot(n1,n2),theta=Math.acos(Math.max(-1,Math.min(1,c))),bisector=norm(add(n1,n2));
  const setback=kind==='bevel'?amount*Math.tan(theta/2):amount;
  // Clipping planes are safe only for an exterior supporting edge.
  const tolerance=1e-5;
  for(let i=0;i<mesh.vertices.length;i+=3){const delta=sub(mesh.vertices.slice(i,i+3),edge.a);if(dot(n1,delta)>tolerance||dot(n2,delta)>tolerance)throw Error('This edge is recessed or belongs to a non-convex surface. Choose an exterior supporting edge.');}
  const inward1=norm(sub(mul(n1,c),n2)),inward2=norm(sub(mul(n2,c),n1));
  const p1=add(edge.a,mul(inward1,setback)),p2=add(edge.a,mul(inward2,setback));
  // Do not run the treatment past either adjacent face or into a remote edge.
  const direction=norm(sub(edge.b,edge.a));
  for(const [normal,inward]of [[n1,inward1],[n2,inward2]]){
    let width=Infinity;
    for(let i=0;i<mesh.vertices.length;i+=3){const d=sub(mesh.vertices.slice(i,i+3),edge.a),along=dot(direction,d),across=dot(inward,d);
      if(Math.abs(dot(normal,d))<tolerance&&along>=-tolerance&&along<=edge.length+tolerance&&across>tolerance)width=Math.min(width,across);
    }
    if(!Number.isFinite(width)||setback>=width-tolerance)throw Error('The amount reaches another edge. Reduce the width or radius.');
  }
  if(kind==='chamfer')return [{normal:bisector,offset:dot(bisector,p1)}];
  const center=sub(edge.a,mul(bisector,amount/Math.cos(theta/2))),planes=[];
  // Tangent planes bound a circular fillet. The source faces supply the endpoints.
  for(let i=1;i<segments;i++){const t=i/segments;const normal=norm(add(mul(n1,Math.sin((1-t)*theta)),mul(n2,Math.sin(t*theta))));planes.push({normal,offset:dot(normal,center)+amount});}
  return planes;
}
