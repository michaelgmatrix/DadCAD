import * as THREE from 'three';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';

// Draw both hard edges and the view-dependent silhouette. Sharp-edge-only
// outlines disappear entirely on smooth closed cutters such as spheres.
export function createHoleOutline(source, color) {
  const geometry=source.geometry,positions=geometry.getAttribute('position'),index=geometry.index;
  const vertices=[],ids=[],weld=new Map(),normals=[],edgeMap=new Map();
  for(let i=0;i<positions.count;i++){
    const v=new THREE.Vector3().fromBufferAttribute(positions,i);
    const key=v.toArray().map(value=>Math.round(value*1e6)).join(',');
    if(!weld.has(key)){weld.set(key,vertices.length);vertices.push(v);}
    ids.push(weld.get(key));
  }
  const count=index?index.count:positions.count,ab=new THREE.Vector3(),ac=new THREE.Vector3();
  for(let i=0;i<count;i+=3){
    const tri=[0,1,2].map(j=>ids[index?index.getX(i+j):i+j]);
    const [a,b,c]=tri,normal=ab.subVectors(vertices[b],vertices[a]).cross(ac.subVectors(vertices[c],vertices[a])).clone();
    if(normal.lengthSq()<1e-20)continue;
    const face=normals.length;normals.push(normal.normalize());
    for(let j=0;j<3;j++){
      const a=tri[j],b=tri[(j+1)%3],key=a<b?`${a},${b}`:`${b},${a}`;
      const edge=edgeMap.get(key);
      if(edge)edge.second=face;else edgeMap.set(key,{a,b,first:face,second:-1});
    }
  }
  const edges=[...edgeMap.values()],threshold=Math.cos(25*Math.PI/180);
  for(const edge of edges)edge.sharp=edge.second===-1||normals[edge.first].dot(normals[edge.second])<threshold;
  const buffer=new Float32Array(edges.length*6),signs=new Float32Array(normals.length);
  const lineGeometry=new LineSegmentsGeometry().setPositions(buffer);
  lineGeometry.instanceCount=0;
  const initialColor = color || source.userData?.color || 0xa51f3a;
  const obscuredMaterial=new LineMaterial({
    color:initialColor,
    linewidth:1.0,
    worldUnits:false,
    transparent:true,
    opacity:0.25,
    depthTest:false,
    depthWrite:false
  });
  obscuredMaterial.toneMapped=false;
  const obscuredLine=new LineSegments2(lineGeometry,obscuredMaterial);
  obscuredLine.name='holeOutlineObscured';
  obscuredLine.renderOrder=10;
  obscuredLine.frustumCulled=false;

  const material=new LineMaterial({
    color:initialColor,
    linewidth:1.0,
    worldUnits:false,
    transparent:true,
    opacity:1,
    depthTest:true,
    depthWrite:false,
    depthFunc:THREE.LessEqualDepth,
    polygonOffset:true,
    polygonOffsetFactor:-1,
    polygonOffsetUnits:-1
  });
  material.toneMapped=false;
  const line=new LineSegments2(lineGeometry,material);
  line.name='holeOutline';
  line.renderOrder=11;
  line.frustumCulled=false;
  // Separate scene object: screen-space stroke geometry must never alter CAD bounds.
  line.matrixAutoUpdate=false;
  line.add(obscuredLine);

  line.userData.color=color||source.userData?.color;
  line.userData.obscuredLine=obscuredLine;
  line.userData.obscuredMaterial=obscuredMaterial;
  const origDispose=material.dispose.bind(material);
  material.dispose=()=>{
    origDispose();
    obscuredMaterial.dispose();
  };

  const inverse=new THREE.Matrix4(),direction=new THREE.Vector3(),previous=new THREE.Vector3(Infinity,0,0);
  line.userData.update=(camera,dark,selected,colorOverride)=>{
    source.updateWorldMatrix(true,false);
    line.matrix.copy(source.matrixWorld);line.matrixWorldNeedsUpdate=true;line.visible=source.visible;
    const resolvedColor=colorOverride||line.userData.color||source.userData?.color||(dark?0xff91a8:0xa51f3a);
    const linewidth=selected?1.4:1.0;
    material.color.set(resolvedColor);material.linewidth=linewidth;
    obscuredMaterial.color.set(resolvedColor);obscuredMaterial.linewidth=linewidth;
    camera.getWorldDirection(direction);
    direction.transformDirection(inverse.copy(source.matrixWorld).invert());
    if(direction.distanceToSquared(previous)<1e-12)return;
    previous.copy(direction);
    for(let i=0;i<normals.length;i++)signs[i]=normals[i].dot(direction);
    let cursor=0;
    for(const edge of edges){
      if(!edge.sharp&&signs[edge.first]*signs[edge.second]>0)continue;
      vertices[edge.a].toArray(buffer,cursor);vertices[edge.b].toArray(buffer,cursor+3);cursor+=6;
    }
    lineGeometry.instanceCount=cursor/6;
    lineGeometry.attributes.instanceStart.data.needsUpdate=true;
  };
  return line;
}
