import * as THREE from 'three';

// Recompute complete planar faces in the current world orientation on every call.
// Choose the supporting face requiring the smallest rotation toward the plate.
// Face-center height is only a tie-breaker; a long tilted side must not win
// over a bottom face that is already almost parallel to the plate.
// A supporting plane keeps
// the entire mesh on its inner side, so flattening it cannot bury another part.
export function layLowestFaceOnBed(node, geometry) {
  const radians=Math.PI/180;
  const rotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(...node.rotation.map(v=>v*radians),'ZYX'));
  const matrix=new THREE.Matrix4().compose(new THREE.Vector3(...node.position),rotation,new THREE.Vector3(...node.size));
  const positions=geometry.getAttribute('position'),index=geometry.index;
  const vertices=Array.from({length:positions.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(positions,i).applyMatrix4(matrix));
  const planes=new Map(),ab=new THREE.Vector3(),ac=new THREE.Vector3();
  const center=new THREE.Vector3(...node.position);
  const tolerance=Math.max(...node.size)*1e-6;
  const count=index?index.count:positions.count;
  for(let i=0;i<count;i+=3){
    const a=vertices[index?index.getX(i):i],b=vertices[index?index.getX(i+1):i+1],c=vertices[index?index.getX(i+2):i+2];
    const normal=ab.subVectors(b,a).cross(ac.subVectors(c,a)).clone();
    const area=normal.length();if(area<1e-12)continue;normal.divideScalar(area);
    if(normal.z>=-1e-8)continue;
    const level=normal.dot(a);
    // Compare planes relative to the object center so translation cannot alter
    // grouping. Area-weighted face centers do not depend on triangle diagonals.
    const key=[...normal.toArray().map(v=>Math.round(v*1e6)),Math.round((level-normal.dot(center))/tolerance)].join(',');
    const height=(a.z+b.z+c.z)/3;
    const face=planes.get(key);
    if(face){face.weightedHeight+=height*area;face.area+=area;}
    else planes.set(key,{normal,level,weightedHeight:height*area,area});
  }
  const candidates=[...planes.values()];
  for(const face of candidates)face.height=face.weightedHeight/face.area;
  candidates.sort((a,b)=>{
    const tilt=a.normal.z-b.normal.z;
    if(Math.abs(tilt)>1e-8)return tilt;
    return Math.abs(a.height-b.height)>tolerance?a.height-b.height:b.area-a.area;
  });
  let chosen;
  for(const face of candidates){
    if(vertices.every(v=>face.normal.dot(v)-face.level<=tolerance)){chosen=face;break;}
  }
  if(!chosen)throw Error('No supporting mesh face could be laid flat.');
  const delta=new THREE.Quaternion().setFromUnitVectors(chosen.normal,new THREE.Vector3(0,0,-1));
  const nextRotation=delta.clone().multiply(rotation);
  let minZ=Infinity;
  for(const v of vertices){v.sub(center).applyQuaternion(delta).add(center);minZ=Math.min(minZ,v.z);}
  const euler=new THREE.Euler().setFromQuaternion(nextRotation,'ZYX');
  return {position:[node.position[0],node.position[1],node.position[2]-minZ],rotation:[euler.x/radians,euler.y/radians,euler.z/radians]};
}
