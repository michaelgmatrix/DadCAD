import * as THREE from 'three';

// Translation does not change a mesh's extents. Keep precise vertex-derived
// bounds for each geometry/orientation/scale and translate them in constant time.
const cache=new WeakMap();
export function exactWorldBounds(object){
  object.updateWorldMatrix(true,false);
  const matrix=object.matrixWorld.elements,geometry=object.geometry;
  const position=geometry.getAttribute('position');
  let entry=cache.get(object);
  if(!entry||entry.geometry!==geometry||entry.position!==position||entry.version!==position.version||entry.linear.some((v,i)=>v!==matrix[i])){
    const box=new THREE.Box3().setFromObject(object,true);
    box.translate(new THREE.Vector3(-matrix[12],-matrix[13],-matrix[14]));
    entry={geometry,position,version:position.version,linear:matrix.slice(0,12),local:box,world:new THREE.Box3(),offset:new THREE.Vector3()};
    cache.set(object,entry);
  }
  return entry.world.copy(entry.local).translate(entry.offset.set(matrix[12],matrix[13],matrix[14]));
}
