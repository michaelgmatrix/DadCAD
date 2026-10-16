import * as THREE from 'three';

const rad=Math.PI/180;
function matrix(n){return new THREE.Matrix4().compose(new THREE.Vector3(...n.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.rotation.map(v=>v*rad),'ZYX')),new THREE.Vector3(...n.size));}

// A world-Z stretch of a tilted object includes shear in its local frame.
// Bake the existing orientation once, then resize the world-aligned mesh.
export function prepareHeightResize(node, geometry) {
  const transform=matrix(node);
  const up=new THREE.Vector3(0,0,1).transformDirection(transform);
  if(Math.abs(up.z)>1-1e-10)return null;
  const vertices=[],bounds=new THREE.Box3(),v=new THREE.Vector3();
  const positions=geometry.getAttribute('position');
  for(let i=0;i<positions.count;i++){
    v.fromBufferAttribute(positions,i).applyMatrix4(transform);bounds.expandByPoint(v);vertices.push(v.x,v.y,v.z);
  }
  const size=bounds.getSize(new THREE.Vector3()).toArray(),center=bounds.getCenter(new THREE.Vector3()).toArray();
  const triangles=geometry.index?Array.from(geometry.index.array):Array.from({length:positions.count},(_,i)=>i);
  const prepared={...node,type:node.sources?'group':'mesh',rotation:[0,0,0],size,position:center,mesh:{vertices:vertices.map((value,i)=>(value-center[i%3])/size[i%3]),triangles}};
  if(node.sources){
    const sourceTransform=transform.clone().multiply(new THREE.Matrix4().makeScale(...node.sourceSize.map(value=>1/value))).multiply(new THREE.Matrix4().makeTranslation(...node.sourceCenter.map(value=>-value)));
    if(node.sourceTransform)sourceTransform.multiply(new THREE.Matrix4().fromArray(node.sourceTransform));
    prepared.sourceTransform=sourceTransform.toArray();prepared.sourceSize=[...size];prepared.sourceCenter=[...center];
  }
  return prepared;
}

export function resizeHeightFromStart(initial, initialBounds, height, proportional=false) {
  const ratio=height/initialBounds.size.z;
  const size=initial.size.map((value,i)=>value*(proportional||i===2?ratio:1));
  if(size.some(value=>!Number.isFinite(value)||value<.01||value>10000))return null;
  const position=[...initial.position];
  position[2]=initialBounds.min.z+(initial.position[2]-initialBounds.min.z)*ratio;
  if(proportional){for(let i=0;i<2;i++)position[i]=initialBounds.center.getComponent(i)+(initial.position[i]-initialBounds.center.getComponent(i))*ratio;}
  return {size,position};
}
